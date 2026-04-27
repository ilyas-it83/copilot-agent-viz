/* ── Log-derived types (from GitHub Copilot Chat.log) ── */

/** Structured event parsed from Copilot Chat log lines. */
export interface AgentEvent {
  timestamp: Date;
  requestId: string;
  status: "success" | "error" | "cancelled";
  model: string;
  resolvedModel: string;
  latencyMs: number;
  /** Where the request originated */
  source:
    | "panel/editAgent"
    | "executionSubagentTool"
    | "title"
    | "progressMessages"
    | "promptCategorization"
    | "summarizeVirtualTools"
    | "copilotLanguageModelWrapper"
    | string;
}

/** Meta events (MCP start, auth, tool loop stops, errors). */
export interface MetaEvent {
  timestamp: Date;
  kind:
    | "mcp_start"
    | "auth"
    | "tool_loop_stop"
    | "tool_error"
    | "otel_enabled"
    | "agent_registered"
    | "session_list"
    | "virtual_tools_drop";
  detail: string;
}

export type ParsedLine =
  | { type: "agent"; event: AgentEvent }
  | { type: "meta"; event: MetaEvent }
  | { type: "unknown" };

/* ── Transcript-derived types (from workspaceStorage JSONL) ── */

/** Raw JSONL event from a transcript file. */
export interface TranscriptEvent {
  id: string;
  parentId?: string;
  timestamp: number;
  type: TranscriptEventType;
  data: Record<string, unknown>;
}

export type TranscriptEventType =
  | "session.start"
  | "user.message"
  | "assistant.turn_start"
  | "assistant.message"
  | "assistant.turn_end"
  | "tool.execution_start"
  | "tool.execution_complete";

/** A single tool invocation with start/complete pairing. */
export interface ToolCall {
  toolCallId: string;
  toolName: string;
  /** Truncated/redacted for privacy */
  argsSummary: string;
  category: ToolCategory;
  success: boolean | null;
  startTime: number;
  endTime: number | null;
  durationMs: number | null;
  parentTurnId: string | null;
}

export type ToolCategory =
  | "file_ops"
  | "search"
  | "terminal"
  | "browser"
  | "agent"
  | "planning"
  | "ide"
  | "unknown";

/** A user→assistant conversation turn with associated tool calls. */
export interface TranscriptTurn {
  turnId: string;
  /** First 120 chars of user message, redacted */
  userMessagePreview: string;
  toolCalls: ToolCall[];
  startTime: number;
  endTime: number;
}

/** A full transcript session from one JSONL file. */
export interface TranscriptSession {
  sessionId: string;
  sourceFile: string;
  workspaceId: string;
  turns: TranscriptTurn[];
  allToolCalls: ToolCall[];
  startTime: number;
  endTime: number;
}

/* ── Merged session for UI display ── */

export interface AgentSession {
  id: string;
  startTime: Date;
  endTime: Date;
  events: AgentEvent[];
  metaEvents: MetaEvent[];
  totalLatencyMs: number;
  models: string[];
  /** Linked transcript session (if found by workspace correlation) */
  transcript: TranscriptSession | null;
}

/* ── Stats ── */

export interface ToolCategoryStats {
  category: ToolCategory;
  label: string;
  count: number;
  tools: Map<string, number>;
}

/** Category metadata for display */
export const TOOL_CATEGORY_META: Record<ToolCategory, { label: string; icon: string }> = {
  file_ops: { label: "File Operations", icon: "file" },
  search: { label: "Code Search", icon: "search" },
  terminal: { label: "Terminal", icon: "terminal" },
  browser: { label: "Browser", icon: "globe" },
  agent: { label: "Agents & Subagents", icon: "git-merge" },
  planning: { label: "Planning", icon: "checklist" },
  ide: { label: "IDE & Diagnostics", icon: "lightbulb" },
  unknown: { label: "Other / MCP", icon: "extensions" },
};
