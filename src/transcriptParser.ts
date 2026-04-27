import {
  TranscriptEvent,
  TranscriptSession,
  TranscriptTurn,
  ToolCall,
  ToolCategory,
} from "./types";

/**
 * Known tool → category mapping.
 * Tools not listed here fall into "unknown" (likely MCP or new built-in).
 */
const TOOL_CATEGORIES: Record<string, ToolCategory> = {
  // File Operations
  read_file: "file_ops",
  create_file: "file_ops",
  apply_patch: "file_ops",
  replace_string_in_file: "file_ops",
  list_dir: "file_ops",
  get_changed_files: "file_ops",
  // Code Search
  grep_search: "search",
  file_search: "search",
  tool_search: "search",
  // Terminal
  run_in_terminal: "terminal",
  // Browser Automation
  open_browser_page: "browser",
  click_element: "browser",
  type_in_page: "browser",
  read_page: "browser",
  navigate_page: "browser",
  run_playwright_code: "browser",
  fetch_webpage: "browser",
  screenshot_page: "browser",
  handle_dialog: "browser",
  view_image: "browser",
  // Agents & Subagents
  execution_subagent: "agent",
  // Planning & Lifecycle
  task_complete: "planning",
  manage_todo_list: "planning",
  // IDE / Diagnostics
  get_errors: "ide",
  memory: "ide",
  vscode_askQuestions: "ide",
};

export function categorize(toolName: string): ToolCategory {
  return TOOL_CATEGORIES[toolName] ?? "unknown";
}

/**
 * Summarize tool arguments for display (privacy-first).
 * Shows structure hints without full content.
 */
function summarizeArgs(args: Record<string, unknown>): string {
  const keys = Object.keys(args);
  if (keys.length === 0) return "";

  const parts: string[] = [];
  for (const k of keys.slice(0, 3)) {
    const v = args[k];
    if (typeof v === "string") {
      // Show file paths, truncate long strings
      if (k === "path" || k === "url" || k === "query") {
        const display = v.length > 80 ? v.slice(0, 77) + "…" : v;
        parts.push(`${k}=${display}`);
      } else {
        parts.push(`${k}="${v.length > 40 ? v.slice(0, 37) + "…" : v}"`);
      }
    } else if (typeof v === "boolean" || typeof v === "number") {
      parts.push(`${k}=${v}`);
    } else {
      parts.push(k);
    }
  }
  if (keys.length > 3) parts.push(`+${keys.length - 3} more`);
  return parts.join(", ");
}

/**
 * Parse a single JSONL line into a TranscriptEvent.
 * Returns null for malformed lines.
 */
export function parseTranscriptLine(line: string): TranscriptEvent | null {
  try {
    const raw = JSON.parse(line);
    if (!raw.type || !raw.id) return null;
    return {
      id: raw.id,
      parentId: raw.parentId ?? undefined,
      timestamp: raw.timestamp ?? 0,
      type: raw.type,
      data: raw.data ?? {},
    };
  } catch {
    return null;
  }
}

/**
 * Parse an entire JSONL transcript file into a TranscriptSession.
 */
export function parseTranscript(
  content: string,
  sessionId: string,
  sourceFile: string,
  workspaceId: string
): TranscriptSession {
  const events: TranscriptEvent[] = [];

  for (const line of content.split("\n")) {
    if (!line.trim()) continue;
    const evt = parseTranscriptLine(line);
    if (evt) events.push(evt);
  }

  // Build tool call pairs (start → complete)
  const toolStarts = new Map<string, TranscriptEvent>();
  const toolCalls: ToolCall[] = [];

  for (const evt of events) {
    if (evt.type === "tool.execution_start") {
      const callId = (evt.data.toolCallId as string) ?? evt.id;
      toolStarts.set(callId, evt);
    }
    if (evt.type === "tool.execution_complete") {
      const callId = (evt.data.toolCallId as string) ?? "";
      const start = toolStarts.get(callId);
      const toolName = start
        ? (start.data.toolName as string) ?? "unknown"
        : "unknown";
      const args = start
        ? (start.data.arguments as Record<string, unknown>) ?? {}
        : {};

      toolCalls.push({
        toolCallId: callId,
        toolName,
        argsSummary: summarizeArgs(args),
        category: categorize(toolName),
        success: evt.data.success as boolean ?? null,
        startTime: start?.timestamp ?? evt.timestamp,
        endTime: evt.timestamp,
        durationMs: start
          ? evt.timestamp - start.timestamp
          : null,
        parentTurnId: start?.parentId ?? null,
      });

      toolStarts.delete(callId);
    }
  }

  // Orphaned starts (no matching complete)
  for (const [callId, start] of toolStarts) {
    const toolName = (start.data.toolName as string) ?? "unknown";
    const args = (start.data.arguments as Record<string, unknown>) ?? {};
    toolCalls.push({
      toolCallId: callId,
      toolName,
      argsSummary: summarizeArgs(args),
      category: categorize(toolName),
      success: null,
      startTime: start.timestamp,
      endTime: null,
      durationMs: null,
      parentTurnId: start.parentId ?? null,
    });
  }

  // Build turns from user.message → assistant.turn_end sequences
  const turns: TranscriptTurn[] = [];
  let currentTurnStart: TranscriptEvent | null = null;
  let currentTurnId = "";
  let userPreview = "";

  for (const evt of events) {
    if (evt.type === "user.message") {
      const content = (evt.data.content as string) ?? "";
      userPreview = content.slice(0, 120);
      currentTurnStart = evt;
    }
    if (evt.type === "assistant.turn_start") {
      currentTurnId = (evt.data.turnId as string) ?? evt.id;
    }
    if (evt.type === "assistant.turn_end" && currentTurnStart) {
      const turnToolCalls = toolCalls.filter(
        (tc) =>
          tc.startTime >= currentTurnStart!.timestamp &&
          tc.startTime <= evt.timestamp
      );

      turns.push({
        turnId: currentTurnId,
        userMessagePreview: userPreview,
        toolCalls: turnToolCalls,
        startTime: currentTurnStart.timestamp,
        endTime: evt.timestamp,
      });

      currentTurnStart = null;
      userPreview = "";
    }
  }

  const timestamps = events.map((e) => e.timestamp).filter((t) => t > 0);
  const startTime = timestamps.length > 0 ? Math.min(...timestamps) : 0;
  const endTime = timestamps.length > 0 ? Math.max(...timestamps) : 0;

  return {
    sessionId,
    sourceFile,
    workspaceId,
    turns,
    allToolCalls: toolCalls,
    startTime,
    endTime,
  };
}
