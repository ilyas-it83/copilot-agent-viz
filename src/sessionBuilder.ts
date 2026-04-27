import { AgentEvent, MetaEvent, AgentSession, TranscriptSession, ToolCall, ToolCategory, ToolCategoryStats, TOOL_CATEGORY_META } from "./types";

/** Gap in milliseconds to split separate conversation turns into sessions. */
const SESSION_GAP_MS = 30_000;

/**
 * Group agent events + meta events into logical sessions.
 * A new session starts when there's a >30s gap between events.
 */
export function buildSessions(
  agents: AgentEvent[],
  meta: MetaEvent[],
  transcripts: TranscriptSession[] = []
): AgentSession[] {
  if (agents.length === 0) {
    return [];
  }

  const sorted = [...agents].sort(
    (a, b) => a.timestamp.getTime() - b.timestamp.getTime()
  );

  const sessions: AgentSession[] = [];
  let current: AgentEvent[] = [sorted[0]];

  for (let i = 1; i < sorted.length; i++) {
    const gap =
      sorted[i].timestamp.getTime() -
      sorted[i - 1].timestamp.getTime() -
      sorted[i - 1].latencyMs;

    if (gap > SESSION_GAP_MS) {
      sessions.push(createSession(current, meta, sessions.length, transcripts));
      current = [];
    }
    current.push(sorted[i]);
  }

  if (current.length > 0) {
    sessions.push(createSession(current, meta, sessions.length, transcripts));
  }

  return sessions;
}

function createSession(
  events: AgentEvent[],
  allMeta: MetaEvent[],
  index: number,
  transcripts: TranscriptSession[]
): AgentSession {
  const start = events[0].timestamp;
  const lastEvt = events[events.length - 1];
  const end = new Date(lastEvt.timestamp.getTime() + lastEvt.latencyMs);

  // Attach meta events that fall within this session's time range
  const sessionMeta = allMeta.filter(
    (m) => m.timestamp >= start && m.timestamp <= end
  );

  const totalLatency = events.reduce((sum, e) => sum + e.latencyMs, 0);
  const models = [...new Set(events.map((e) => e.model))];

  // Try to find a matching transcript session by time overlap
  const startMs = start.getTime();
  const endMs = end.getTime();
  const matchedTranscript = transcripts.find((t) => {
    if (t.startTime === 0 || t.endTime === 0) return false;
    // Overlap check with 5s tolerance
    return t.startTime <= endMs + 5000 && t.endTime >= startMs - 5000;
  }) ?? null;

  return {
    id: `session-${index}`,
    startTime: start,
    endTime: end,
    events,
    metaEvents: sessionMeta,
    totalLatencyMs: totalLatency,
    models,
    transcript: matchedTranscript,
  };
}

/** Compute summary stats for display. */
export interface SessionStats {
  totalSessions: number;
  totalAgentTurns: number;
  totalSubagentCalls: number;
  totalLatencyMs: number;
  modelsUsed: string[];
  errorCount: number;
  cancelledCount: number;
  toolLoopStops: number;
  toolErrors: number;
  // Transcript-derived stats
  totalToolCalls: number;
  totalTranscriptTurns: number;
  toolCategories: ToolCategoryStats[];
  topTools: { name: string; count: number }[];
  fileOpsCount: number;
  browserOpsCount: number;
  subagentSpawns: number;
  unknownToolCount: number;
}

export function computeStats(
  sessions: AgentSession[],
  meta: MetaEvent[],
  transcripts: TranscriptSession[] = []
): SessionStats {
  let totalAgentTurns = 0;
  let totalSubagentCalls = 0;
  let totalLatencyMs = 0;
  let errorCount = 0;
  let cancelledCount = 0;
  const modelSet = new Set<string>();

  for (const s of sessions) {
    for (const e of s.events) {
      if (e.source === "panel/editAgent") {
        totalAgentTurns++;
      } else if (e.source === "executionSubagentTool") {
        totalSubagentCalls++;
      }
      if (e.status === "error") {
        errorCount++;
      }
      if (e.status === "cancelled") {
        cancelledCount++;
      }
      modelSet.add(e.model);
      totalLatencyMs += e.latencyMs;
    }
  }

  const toolLoopStops = meta.filter(
    (m) => m.kind === "tool_loop_stop"
  ).length;
  const toolErrors = meta.filter((m) => m.kind === "tool_error").length;

  // Aggregate tool calls from all transcripts
  const allToolCalls: ToolCall[] = [];
  let totalTranscriptTurns = 0;
  for (const t of transcripts) {
    allToolCalls.push(...t.allToolCalls);
    totalTranscriptTurns += t.turns.length;
  }

  // Build category stats
  const catMap = new Map<ToolCategory, Map<string, number>>();
  for (const tc of allToolCalls) {
    if (!catMap.has(tc.category)) {
      catMap.set(tc.category, new Map());
    }
    const tools = catMap.get(tc.category)!;
    tools.set(tc.toolName, (tools.get(tc.toolName) ?? 0) + 1);
  }

  const toolCategories: ToolCategoryStats[] = [];
  for (const [cat, tools] of catMap) {
    const count = Array.from(tools.values()).reduce((a, b) => a + b, 0);
    toolCategories.push({
      category: cat,
      label: TOOL_CATEGORY_META[cat]?.label ?? cat,
      count,
      tools,
    });
  }
  toolCategories.sort((a, b) => b.count - a.count);

  // Top tools overall
  const toolCounts = new Map<string, number>();
  for (const tc of allToolCalls) {
    toolCounts.set(tc.toolName, (toolCounts.get(tc.toolName) ?? 0) + 1);
  }
  const topTools = Array.from(toolCounts.entries())
    .map(([name, count]) => ({ name, count }))
    .sort((a, b) => b.count - a.count)
    .slice(0, 10);

  const fileOpsCount = catMap.get("file_ops")
    ? Array.from(catMap.get("file_ops")!.values()).reduce((a, b) => a + b, 0)
    : 0;
  const browserOpsCount = catMap.get("browser")
    ? Array.from(catMap.get("browser")!.values()).reduce((a, b) => a + b, 0)
    : 0;
  const subagentSpawns = allToolCalls.filter(
    (tc) => tc.toolName === "execution_subagent"
  ).length;
  const unknownToolCount = catMap.get("unknown")
    ? Array.from(catMap.get("unknown")!.values()).reduce((a, b) => a + b, 0)
    : 0;

  return {
    totalSessions: sessions.length,
    totalAgentTurns,
    totalSubagentCalls,
    totalLatencyMs,
    modelsUsed: [...modelSet],
    errorCount,
    cancelledCount,
    toolLoopStops,
    toolErrors,
    totalToolCalls: allToolCalls.length,
    totalTranscriptTurns,
    toolCategories,
    topTools,
    fileOpsCount,
    browserOpsCount,
    subagentSpawns,
    unknownToolCount,
  };
}
