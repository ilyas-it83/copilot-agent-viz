import * as vscode from "vscode";
import { AgentSession, AgentEvent, MetaEvent } from "./types";
import { computeStats } from "./sessionBuilder";

type TimelineItem = {
  session: AgentSession;
  event?: AgentEvent;
  meta?: MetaEvent;
};

/** TreeView provider for the Agent Timeline sidebar. */
export class AgentTimelineProvider
  implements vscode.TreeDataProvider<TimelineItem>
{
  private sessions: AgentSession[] = [];
  private meta: MetaEvent[] = [];

  private _onDidChangeTreeData = new vscode.EventEmitter<
    TimelineItem | undefined | void
  >();
  readonly onDidChangeTreeData = this._onDidChangeTreeData.event;

  update(sessions: AgentSession[], meta: MetaEvent[]): void {
    // Show most recent sessions first
    this.sessions = [...sessions].reverse();
    this.meta = meta;
    this._onDidChangeTreeData.fire();
  }

  getTreeItem(element: TimelineItem): vscode.TreeItem {
    if (element.event) {
      return this.eventToTreeItem(element.event);
    }
    if (element.meta) {
      return this.metaToTreeItem(element.meta);
    }
    return this.sessionToTreeItem(element.session);
  }

  getChildren(element?: TimelineItem): TimelineItem[] {
    if (!element) {
      return this.sessions.map((s) => ({ session: s }));
    }

    // Children of a session: its agent events + relevant meta events
    const children: TimelineItem[] = [];

    for (const e of element.session.events) {
      children.push({ session: element.session, event: e });
    }
    for (const m of element.session.metaEvents) {
      children.push({ session: element.session, meta: m });
    }

    // Sort by timestamp
    children.sort((a, b) => {
      const ta = a.event?.timestamp || a.meta?.timestamp || new Date(0);
      const tb = b.event?.timestamp || b.meta?.timestamp || new Date(0);
      return ta.getTime() - tb.getTime();
    });

    return children;
  }

  private sessionToTreeItem(session: AgentSession): vscode.TreeItem {
    const agentTurns = session.events.filter(
      (e) => e.source === "panel/editAgent"
    ).length;
    const subagentCalls = session.events.filter(
      (e) => e.source === "executionSubagentTool"
    ).length;
    const time = this.formatTime(session.startTime);
    const duration = (session.totalLatencyMs / 1000).toFixed(1);

    const label = `${time} — ${agentTurns} turns, ${subagentCalls} subagents (${duration}s)`;

    const item = new vscode.TreeItem(
      label,
      vscode.TreeItemCollapsibleState.Collapsed
    );

    item.iconPath = new vscode.ThemeIcon("pulse");
    item.description = session.models.join(", ");
    item.tooltip = new vscode.MarkdownString(
      `**Session ${session.id}**\n\n` +
        `- Start: ${session.startTime.toLocaleString()}\n` +
        `- End: ${session.endTime.toLocaleString()}\n` +
        `- Events: ${session.events.length}\n` +
        `- Models: ${session.models.join(", ")}\n` +
        `- Total latency: ${duration}s`
    );

    return item;
  }

  private eventToTreeItem(event: AgentEvent): vscode.TreeItem {
    const icon = this.getEventIcon(event);
    const time = this.formatTime(event.timestamp);
    const latency = (event.latencyMs / 1000).toFixed(1);
    const sourceLabel = this.formatSource(event.source);

    const label = `${sourceLabel}  ${latency}s`;
    const item = new vscode.TreeItem(
      label,
      vscode.TreeItemCollapsibleState.None
    );

    item.iconPath = new vscode.ThemeIcon(icon);
    item.description = `${event.model} → ${event.resolvedModel}`;
    item.tooltip = new vscode.MarkdownString(
      `**${event.requestId}**\n\n` +
        `- Time: ${time}\n` +
        `- Status: ${event.status}\n` +
        `- Model: ${event.model} → ${event.resolvedModel}\n` +
        `- Latency: ${event.latencyMs}ms\n` +
        `- Source: ${event.source}`
    );

    return item;
  }

  private metaToTreeItem(meta: MetaEvent): vscode.TreeItem {
    const icons: Record<string, string> = {
      tool_loop_stop: "debug-stop",
      tool_error: "error",
      mcp_start: "server",
      auth: "key",
      otel_enabled: "graph-line",
      agent_registered: "account",
      virtual_tools_drop: "warning",
    };

    const label = this.formatMetaKind(meta.kind);
    const item = new vscode.TreeItem(
      label,
      vscode.TreeItemCollapsibleState.None
    );

    item.iconPath = new vscode.ThemeIcon(icons[meta.kind] || "info");
    item.description = meta.detail;
    item.tooltip = `${meta.kind}: ${meta.detail}`;

    return item;
  }

  private getEventIcon(event: AgentEvent): string {
    if (event.status === "error") {
      return "error";
    }
    if (event.status === "cancelled") {
      return "circle-slash";
    }
    if (event.source === "panel/editAgent") {
      return "robot";
    }
    if (event.source === "executionSubagentTool") {
      return "git-merge";
    }
    if (event.source === "copilotLanguageModelWrapper") {
      return "symbol-method";
    }
    return "circle-outline";
  }

  private formatSource(source: string): string {
    const map: Record<string, string> = {
      "panel/editAgent": "🤖 Agent Turn",
      executionSubagentTool: "🔀 Subagent",
      title: "📝 Title",
      progressMessages: "💬 Progress",
      promptCategorization: "🏷️ Categorize",
      summarizeVirtualTools: "📋 Summarize Tools",
      copilotLanguageModelWrapper: "🔗 LM Wrapper",
    };
    return map[source] || `⚙️ ${source}`;
  }

  private formatMetaKind(kind: string): string {
    const map: Record<string, string> = {
      tool_loop_stop: "⏹️ Tool Loop Stopped",
      tool_error: "❌ Tool Error",
      mcp_start: "🔌 MCP Started",
      auth: "🔑 Authenticated",
      otel_enabled: "📊 OTel Enabled",
      agent_registered: "✅ Agent Registered",
      virtual_tools_drop: "⚠️ Tools Dropped",
    };
    return map[kind] || kind;
  }

  private formatTime(date: Date): string {
    return date.toLocaleTimeString("en-US", {
      hour12: false,
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    });
  }
}

/** TreeView provider for the Session Stats sidebar. */
export class AgentStatsProvider
  implements vscode.TreeDataProvider<{ label: string; value: string }>
{
  private stats: { label: string; value: string }[] = [];

  private _onDidChangeTreeData = new vscode.EventEmitter<void>();
  readonly onDidChangeTreeData = this._onDidChangeTreeData.event;

  update(sessions: AgentSession[], meta: MetaEvent[]): void {
    const s = computeStats(sessions, meta);
    this.stats = [
      { label: "Sessions", value: `${s.totalSessions}` },
      { label: "Agent Turns", value: `${s.totalAgentTurns}` },
      { label: "Subagent Calls", value: `${s.totalSubagentCalls}` },
      {
        label: "Total Latency",
        value: `${(s.totalLatencyMs / 1000).toFixed(1)}s`,
      },
      { label: "Models", value: s.modelsUsed.join(", ") },
      { label: "Errors", value: `${s.errorCount}` },
      { label: "Cancelled", value: `${s.cancelledCount}` },
      { label: "Tool Loop Stops", value: `${s.toolLoopStops}` },
      { label: "Tool Errors", value: `${s.toolErrors}` },
    ];
    this._onDidChangeTreeData.fire();
  }

  getTreeItem(element: {
    label: string;
    value: string;
  }): vscode.TreeItem {
    const item = new vscode.TreeItem(
      element.label,
      vscode.TreeItemCollapsibleState.None
    );
    item.description = element.value;
    return item;
  }

  getChildren(): { label: string; value: string }[] {
    return this.stats;
  }
}
