import { AgentEvent, MetaEvent, ParsedLine } from "./types";

/**
 * Regex for agent request lines:
 * 2026-04-27 12:17:00.570 [info] ccreq:9b2ba688.copilotmd | success | gpt-5.4 -> gpt-5.4-2026-03-05 | 11176ms | [panel/editAgent]
 */
const AGENT_REQUEST_RE =
  /^(\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}\.\d{3}) \[info\] (ccreq:\w+)\.copilotmd \| (\w+) \| (.+?) \| (\d+)ms \| \[(.+?)\]/;

/**
 * Regex for agent request lines with model routing (arrow):
 * gpt-5.4 -> gpt-5.4-2026-03-05
 */
const MODEL_ARROW_RE = /^(.+?) -> (.+)$/;

/** MCP server started */
const MCP_START_RE =
  /^(\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}\.\d{3}) \[info\] \[CopilotCLI\] MCP server started\. Lock file: (.+)/;

/** Authentication */
const AUTH_RE =
  /^(\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}\.\d{3}) \[info\] Logged in as (.+)/;

/** OpenTelemetry */
const OTEL_RE =
  /^(\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}\.\d{3}) \[info\] \[CopilotCLI\] OpenTelemetry enabled/;

/** ToolCallingLoop stop */
const TOOL_LOOP_STOP_RE =
  /^(\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}\.\d{3}) \[info\] \[ToolCallingLoop\] Stop hook result: (.+)/;

/** Tool error */
const TOOL_ERROR_RE =
  /^(\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}\.\d{3}) \[error\] Error from tool (\w+).+?: (.+)/;

/** Registering default platform agent */
const AGENT_REG_RE =
  /^(\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}\.\d{3}) \[info\] Registering default platform agent/;

/** Virtual tools dropped */
const VIRTUAL_TOOLS_RE =
  /^(\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}\.\d{3}) \[warning\] \[virtual-tools\] Had to drop (\d+) tools/;

/** Session listing */
const SESSION_LIST_RE =
  /^(\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}\.\d{3}) \[info\] \[CopilotCLIChatSessionContentProvider\] listSessions took ([\d.]+)ms/;

function parseTimestamp(ts: string): Date {
  return new Date(ts.replace(" ", "T"));
}

export function parseLine(line: string): ParsedLine {
  // Agent request lines (the richest data)
  let m = line.match(AGENT_REQUEST_RE);
  if (m) {
    const modelField = m[4];
    let model = modelField;
    let resolvedModel = modelField;
    const arrow = modelField.match(MODEL_ARROW_RE);
    if (arrow) {
      model = arrow[1];
      resolvedModel = arrow[2];
    }
    return {
      type: "agent",
      event: {
        timestamp: parseTimestamp(m[1]),
        requestId: m[2],
        status: m[3] as AgentEvent["status"],
        model,
        resolvedModel,
        latencyMs: parseInt(m[5], 10),
        source: m[6],
      },
    };
  }

  // Meta events
  m = line.match(MCP_START_RE);
  if (m) {
    return {
      type: "meta",
      event: {
        timestamp: parseTimestamp(m[1]),
        kind: "mcp_start",
        detail: m[2],
      },
    };
  }

  m = line.match(AUTH_RE);
  if (m) {
    return {
      type: "meta",
      event: { timestamp: parseTimestamp(m[1]), kind: "auth", detail: m[2] },
    };
  }

  m = line.match(OTEL_RE);
  if (m) {
    return {
      type: "meta",
      event: {
        timestamp: parseTimestamp(m[1]),
        kind: "otel_enabled",
        detail: "OpenTelemetry file exporter",
      },
    };
  }

  m = line.match(TOOL_LOOP_STOP_RE);
  if (m) {
    return {
      type: "meta",
      event: {
        timestamp: parseTimestamp(m[1]),
        kind: "tool_loop_stop",
        detail: m[2],
      },
    };
  }

  m = line.match(TOOL_ERROR_RE);
  if (m) {
    return {
      type: "meta",
      event: {
        timestamp: parseTimestamp(m[1]),
        kind: "tool_error",
        detail: `${m[2]}: ${m[3]}`,
      },
    };
  }

  m = line.match(AGENT_REG_RE);
  if (m) {
    return {
      type: "meta",
      event: {
        timestamp: parseTimestamp(m[1]),
        kind: "agent_registered",
        detail: "default platform agent",
      },
    };
  }

  m = line.match(VIRTUAL_TOOLS_RE);
  if (m) {
    return {
      type: "meta",
      event: {
        timestamp: parseTimestamp(m[1]),
        kind: "virtual_tools_drop",
        detail: `Dropped ${m[2]} tools`,
      },
    };
  }

  m = line.match(SESSION_LIST_RE);
  if (m) {
    return {
      type: "meta",
      event: {
        timestamp: parseTimestamp(m[1]),
        kind: "session_list",
        detail: `${m[2]}ms`,
      },
    };
  }

  return { type: "unknown" };
}

/**
 * Parse a full log file into a stream of events.
 * Filters out unknown lines and session_list noise.
 */
export function parseLog(
  content: string
): { agents: AgentEvent[]; meta: MetaEvent[] } {
  const agents: AgentEvent[] = [];
  const meta: MetaEvent[] = [];

  for (const line of content.split("\n")) {
    const parsed = parseLine(line);
    if (parsed.type === "agent") {
      agents.push(parsed.event);
    } else if (parsed.type === "meta" && parsed.event.kind !== "session_list") {
      meta.push(parsed.event);
    }
  }

  return { agents, meta };
}
