import { AgentEvent, MetaEvent, AgentSession } from "./types";

/** Gap in milliseconds to split separate conversation turns into sessions. */
const SESSION_GAP_MS = 30_000;

/**
 * Group agent events + meta events into logical sessions.
 * A new session starts when there's a >30s gap between events.
 */
export function buildSessions(
  agents: AgentEvent[],
  meta: MetaEvent[]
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
      sessions.push(createSession(current, meta, sessions.length));
      current = [];
    }
    current.push(sorted[i]);
  }

  if (current.length > 0) {
    sessions.push(createSession(current, meta, sessions.length));
  }

  return sessions;
}

function createSession(
  events: AgentEvent[],
  allMeta: MetaEvent[],
  index: number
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

  return {
    id: `session-${index}`,
    startTime: start,
    endTime: end,
    events,
    metaEvents: sessionMeta,
    totalLatencyMs: totalLatency,
    models,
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
}

export function computeStats(
  sessions: AgentSession[],
  meta: MetaEvent[]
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
  };
}
