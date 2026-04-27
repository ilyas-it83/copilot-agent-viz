import * as vscode from "vscode";
import { AgentSession, AgentEvent, MetaEvent, TranscriptSession, ToolCategory, TOOL_CATEGORY_META } from "./types";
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

    const children: TimelineItem[] = [];

    for (const e of element.session.events) {
      children.push({ session: element.session, event: e });
    }
    for (const m of element.session.metaEvents) {
      children.push({ session: element.session, meta: m });
    }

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

    // Add tool call count from transcript if available
    const toolCount = session.transcript?.allToolCalls.length ?? 0;
    const toolSuffix = toolCount > 0 ? `, ${toolCount} tools` : "";

    const label = `${time} — ${agentTurns} turns, ${subagentCalls} subagents${toolSuffix} (${duration}s)`;

    const item = new vscode.TreeItem(
      label,
      vscode.TreeItemCollapsibleState.Collapsed
    );

    item.iconPath = new vscode.ThemeIcon("pulse");
    item.description = session.models.join(", ");

    const toolBreakdown = session.transcript
      ? this.getToolBreakdown(session.transcript)
      : "";

    item.tooltip = new vscode.MarkdownString(
      `**Session ${session.id}**\n\n` +
        `- Start: ${session.startTime.toLocaleString()}\n` +
        `- End: ${session.endTime.toLocaleString()}\n` +
        `- Events: ${session.events.length}\n` +
        `- Models: ${session.models.join(", ")}\n` +
        `- Total latency: ${duration}s\n` +
        (toolCount > 0 ? `- Tool calls: ${toolCount}\n${toolBreakdown}` : "")
    );

    return item;
  }

  private getToolBreakdown(transcript: TranscriptSession): string {
    const cats = new Map<ToolCategory, number>();
    for (const tc of transcript.allToolCalls) {
      cats.set(tc.category, (cats.get(tc.category) ?? 0) + 1);
    }
    return Array.from(cats.entries())
      .sort((a, b) => b[1] - a[1])
      .map(([cat, count]) => `  - ${TOOL_CATEGORY_META[cat]?.label ?? cat}: ${count}`)
      .join("\n");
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
    if (event.status === "error") return "error";
    if (event.status === "cancelled") return "circle-slash";
    if (event.source === "panel/editAgent") return "robot";
    if (event.source === "executionSubagentTool") return "git-merge";
    if (event.source === "copilotLanguageModelWrapper") return "symbol-method";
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

/* ── Tool Usage tree view ── */

type ToolUsageItem =
  | { kind: "category"; category: ToolCategory; count: number }
  | { kind: "tool"; name: string; count: number; category: ToolCategory };

/** TreeView provider showing tool usage grouped by category. */
export class ToolUsageProvider
  implements vscode.TreeDataProvider<ToolUsageItem>
{
  private categories = new Map<ToolCategory, Map<string, number>>();

  private _onDidChangeTreeData = new vscode.EventEmitter<void>();
  readonly onDidChangeTreeData = this._onDidChangeTreeData.event;

  update(transcripts: TranscriptSession[]): void {
    this.categories.clear();

    for (const t of transcripts) {
      for (const tc of t.allToolCalls) {
        if (!this.categories.has(tc.category)) {
          this.categories.set(tc.category, new Map());
        }
        const tools = this.categories.get(tc.category)!;
        tools.set(tc.toolName, (tools.get(tc.toolName) ?? 0) + 1);
      }
    }

    this._onDidChangeTreeData.fire();
  }

  getTreeItem(element: ToolUsageItem): vscode.TreeItem {
    if (element.kind === "category") {
      const meta = TOOL_CATEGORY_META[element.category];
      const item = new vscode.TreeItem(
        `${meta?.label ?? element.category} (${element.count})`,
        vscode.TreeItemCollapsibleState.Collapsed
      );
      item.iconPath = new vscode.ThemeIcon(meta?.icon ?? "extensions");
      return item;
    }

    const item = new vscode.TreeItem(
      element.name,
      vscode.TreeItemCollapsibleState.None
    );
    item.description = `×${element.count}`;
    item.iconPath = new vscode.ThemeIcon(
      TOOL_CATEGORY_META[element.category]?.icon ?? "circle-outline"
    );
    return item;
  }

  getChildren(element?: ToolUsageItem): ToolUsageItem[] {
    if (!element) {
      // Top-level: categories sorted by count
      const cats: ToolUsageItem[] = [];
      for (const [cat, tools] of this.categories) {
        const count = Array.from(tools.values()).reduce((a, b) => a + b, 0);
        cats.push({ kind: "category", category: cat, count });
      }
      return cats.sort((a, b) => b.count - a.count);
    }

    if (element.kind === "category") {
      const tools = this.categories.get(element.category);
      if (!tools) return [];
      return Array.from(tools.entries())
        .map(([name, count]) => ({
          kind: "tool" as const,
          name,
          count,
          category: element.category,
        }))
        .sort((a, b) => b.count - a.count);
    }

    return [];
  }
}

/* ── Stats tree view (enhanced) ── */

/** TreeView provider for the Session Stats sidebar. */
export class AgentStatsProvider
  implements vscode.TreeDataProvider<{ label: string; value: string }>
{
  private stats: { label: string; value: string }[] = [];

  private _onDidChangeTreeData = new vscode.EventEmitter<void>();
  readonly onDidChangeTreeData = this._onDidChangeTreeData.event;

  update(
    sessions: AgentSession[],
    meta: MetaEvent[],
    transcripts: TranscriptSession[] = []
  ): void {
    const s = computeStats(sessions, meta, transcripts);
    this.stats = [
      { label: "Sessions", value: `${s.totalSessions}` },
      { label: "Agent Turns", value: `${s.totalAgentTurns}` },
      { label: "Subagent Calls", value: `${s.totalSubagentCalls}` },
      {
        label: "Total Latency",
        value: `${(s.totalLatencyMs / 1000).toFixed(1)}s`,
      },
      { label: "Models", value: s.modelsUsed.join(", ") || "—" },
      { label: "─── Tool Breakdown ───", value: "" },
      { label: "Total Tool Calls", value: `${s.totalToolCalls}` },
      { label: "File Operations", value: `${s.fileOpsCount}` },
      { label: "Browser Actions", value: `${s.browserOpsCount}` },
      { label: "Subagent Spawns", value: `${s.subagentSpawns}` },
      { label: "MCP / Unknown Tools", value: `${s.unknownToolCount}` },
      { label: "─── Health ───", value: "" },
      { label: "Errors", value: `${s.errorCount}` },
      { label: "Cancelled", value: `${s.cancelledCount}` },
      { label: "Tool Loop Stops", value: `${s.toolLoopStops}` },
      { label: "Tool Errors", value: `${s.toolErrors}` },
    ];

    // Add top tools
    if (s.topTools.length > 0) {
      this.stats.push({ label: "─── Top Tools ───", value: "" });
      for (const t of s.topTools.slice(0, 5)) {
        this.stats.push({ label: `  ${t.name}`, value: `×${t.count}` });
      }
    }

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
