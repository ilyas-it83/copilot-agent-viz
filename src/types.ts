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

/** A session groups contiguous agent events into one conversation turn. */
export interface AgentSession {
  id: string;
  startTime: Date;
  endTime: Date;
  events: AgentEvent[];
  metaEvents: MetaEvent[];
  totalLatencyMs: number;
  models: string[];
}

export type ParsedLine =
  | { type: "agent"; event: AgentEvent }
  | { type: "meta"; event: MetaEvent }
  | { type: "unknown" };
