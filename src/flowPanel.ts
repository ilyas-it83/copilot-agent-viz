import * as vscode from "vscode";
import { AgentSession, AgentEvent, MetaEvent } from "./types";
import { computeStats } from "./sessionBuilder";

/** WebView panel showing a visual flow diagram of agent orchestration. */
export class FlowPanel {
  public static currentPanel: FlowPanel | undefined;
  private readonly panel: vscode.WebviewPanel;
  private disposables: vscode.Disposable[] = [];

  private constructor(
    panel: vscode.WebviewPanel,
    private extensionUri: vscode.Uri
  ) {
    this.panel = panel;

    this.panel.onDidDispose(
      () => {
        FlowPanel.currentPanel = undefined;
        for (const d of this.disposables) {
          d.dispose();
        }
      },
      null,
      this.disposables
    );
  }

  public static createOrShow(extensionUri: vscode.Uri): FlowPanel {
    if (FlowPanel.currentPanel) {
      FlowPanel.currentPanel.panel.reveal(vscode.ViewColumn.Beside);
      return FlowPanel.currentPanel;
    }

    const panel = vscode.window.createWebviewPanel(
      "copilotAgentFlow",
      "Copilot Agent Flow",
      vscode.ViewColumn.Beside,
      { enableScripts: true, retainContextWhenHidden: true }
    );

    FlowPanel.currentPanel = new FlowPanel(panel, extensionUri);
    return FlowPanel.currentPanel;
  }

  public update(
    sessions: AgentSession[],
    agents: AgentEvent[],
    meta: MetaEvent[]
  ): void {
    const stats = computeStats(sessions, meta);
    this.panel.webview.html = this.getHtml(sessions, stats);
  }

  private getHtml(
    sessions: AgentSession[],
    stats: ReturnType<typeof computeStats>
  ): string {
    const sessionData = sessions.map((s) => ({
      id: s.id,
      start: s.startTime.toISOString(),
      end: s.endTime.toISOString(),
      totalMs: s.totalLatencyMs,
      models: s.models,
      events: s.events.map((e) => ({
        requestId: e.requestId,
        status: e.status,
        model: e.model,
        resolvedModel: e.resolvedModel,
        latencyMs: e.latencyMs,
        source: e.source,
        timestamp: e.timestamp.toISOString(),
      })),
      metaEvents: s.metaEvents.map((m) => ({
        kind: m.kind,
        detail: m.detail,
        timestamp: m.timestamp.toISOString(),
      })),
    }));

    return /* html */ `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Copilot Agent Flow</title>
  <style>
    :root {
      --bg: var(--vscode-editor-background);
      --fg: var(--vscode-editor-foreground);
      --border: var(--vscode-panel-border);
      --accent: var(--vscode-textLink-foreground);
      --success: #4ec9b0;
      --error: #f44747;
      --warn: #cca700;
      --agent: #569cd6;
      --subagent: #c586c0;
      --support: #9cdcfe;
    }

    * { box-sizing: border-box; margin: 0; padding: 0; }

    body {
      background: var(--bg);
      color: var(--fg);
      font-family: var(--vscode-font-family, 'Segoe UI', sans-serif);
      font-size: 13px;
      padding: 16px;
    }

    .stats-bar {
      display: flex;
      gap: 16px;
      flex-wrap: wrap;
      padding: 12px 16px;
      background: var(--vscode-sideBar-background);
      border: 1px solid var(--border);
      border-radius: 6px;
      margin-bottom: 16px;
    }

    .stat {
      display: flex;
      flex-direction: column;
      align-items: center;
    }

    .stat-value {
      font-size: 20px;
      font-weight: bold;
      color: var(--accent);
    }

    .stat-label {
      font-size: 11px;
      opacity: 0.7;
      text-transform: uppercase;
    }

    .session {
      border: 1px solid var(--border);
      border-radius: 8px;
      margin-bottom: 12px;
      overflow: hidden;
    }

    .session-header {
      padding: 10px 16px;
      background: var(--vscode-sideBar-background);
      cursor: pointer;
      display: flex;
      align-items: center;
      gap: 8px;
    }

    .session-header:hover {
      background: var(--vscode-list-hoverBackground);
    }

    .session-header .chevron {
      transition: transform 0.2s;
    }

    .session.collapsed .chevron {
      transform: rotate(-90deg);
    }

    .session.collapsed .session-body {
      display: none;
    }

    .session-body {
      padding: 8px 16px;
    }

    .timeline {
      position: relative;
      padding-left: 24px;
    }

    .timeline::before {
      content: '';
      position: absolute;
      left: 8px;
      top: 0;
      bottom: 0;
      width: 2px;
      background: var(--border);
    }

    .event {
      position: relative;
      padding: 6px 0 6px 16px;
      display: flex;
      align-items: center;
      gap: 8px;
    }

    .event::before {
      content: '';
      position: absolute;
      left: -20px;
      top: 50%;
      transform: translateY(-50%);
      width: 10px;
      height: 10px;
      border-radius: 50%;
      border: 2px solid var(--border);
      background: var(--bg);
    }

    .event.agent::before { background: var(--agent); border-color: var(--agent); }
    .event.subagent::before { background: var(--subagent); border-color: var(--subagent); }
    .event.support::before { background: var(--support); border-color: var(--support); }
    .event.error::before { background: var(--error); border-color: var(--error); }
    .event.cancelled::before { background: var(--warn); border-color: var(--warn); }
    .event.meta::before { background: transparent; border-color: var(--border); border-style: dashed; }

    .event-source {
      font-weight: bold;
      min-width: 140px;
    }

    .event-bar {
      height: 20px;
      border-radius: 4px;
      display: flex;
      align-items: center;
      padding: 0 8px;
      font-size: 11px;
      color: #fff;
      white-space: nowrap;
    }

    .event-bar.agent { background: var(--agent); }
    .event-bar.subagent { background: var(--subagent); }
    .event-bar.support { background: var(--support); color: #1e1e1e; }
    .event-bar.error { background: var(--error); }
    .event-bar.cancelled { background: var(--warn); color: #1e1e1e; }

    .event-model {
      font-size: 11px;
      opacity: 0.7;
    }

    .meta-label {
      font-style: italic;
      opacity: 0.7;
    }

    .empty-state {
      text-align: center;
      padding: 48px 16px;
      opacity: 0.6;
    }

    .empty-state h2 { margin-bottom: 8px; }
  </style>
</head>
<body>
  <div id="app"></div>
  <script>
    const sessions = ${JSON.stringify(sessionData)};
    const stats = ${JSON.stringify(stats)};
    const app = document.getElementById('app');

    function render() {
      if (sessions.length === 0) {
        app.innerHTML = \`
          <div class="empty-state">
            <h2>No Copilot Agent Activity Found</h2>
            <p>Use Copilot in agent/edit mode to generate data.</p>
            <p>The extension monitors VS Code's Copilot Chat logs.</p>
          </div>
        \`;
        return;
      }

      let html = \`
        <div class="stats-bar">
          <div class="stat"><span class="stat-value">\${stats.totalSessions}</span><span class="stat-label">Sessions</span></div>
          <div class="stat"><span class="stat-value">\${stats.totalAgentTurns}</span><span class="stat-label">Agent Turns</span></div>
          <div class="stat"><span class="stat-value">\${stats.totalSubagentCalls}</span><span class="stat-label">Subagent Calls</span></div>
          <div class="stat"><span class="stat-value">\${(stats.totalLatencyMs / 1000).toFixed(1)}s</span><span class="stat-label">Total Latency</span></div>
          <div class="stat"><span class="stat-value">\${stats.modelsUsed.join(', ')}</span><span class="stat-label">Models</span></div>
          <div class="stat"><span class="stat-value">\${stats.errorCount}</span><span class="stat-label">Errors</span></div>
          <div class="stat"><span class="stat-value">\${stats.toolLoopStops}</span><span class="stat-label">Tool Stops</span></div>
        </div>
      \`;

      // Compute max latency for bar scaling
      let maxLatency = 0;
      for (const s of sessions) {
        for (const e of s.events) {
          if (e.latencyMs > maxLatency) maxLatency = e.latencyMs;
        }
      }

      // Render sessions (newest first)
      const reversed = [...sessions].reverse();
      for (const session of reversed) {
        const agentTurns = session.events.filter(e => e.source === 'panel/editAgent').length;
        const subagentCalls = session.events.filter(e => e.source === 'executionSubagentTool').length;
        const duration = (session.totalMs / 1000).toFixed(1);
        const start = new Date(session.start);
        const timeStr = start.toLocaleTimeString('en-US', { hour12: false, hour: '2-digit', minute: '2-digit', second: '2-digit' });

        // Merge events + meta, sort by time
        const allItems = [
          ...session.events.map(e => ({ type: 'event', data: e, time: new Date(e.timestamp) })),
          ...session.metaEvents.map(m => ({ type: 'meta', data: m, time: new Date(m.timestamp) }))
        ].sort((a, b) => a.time - b.time);

        let eventsHtml = '';
        for (const item of allItems) {
          if (item.type === 'event') {
            const e = item.data;
            const cls = getEventClass(e);
            const sourceLabel = formatSource(e.source);
            const barWidth = Math.max(30, (e.latencyMs / maxLatency) * 300);
            const latStr = e.latencyMs >= 1000 ? (e.latencyMs / 1000).toFixed(1) + 's' : e.latencyMs + 'ms';

            eventsHtml += \`
              <div class="event \${cls}" title="\${e.requestId}\\nModel: \${e.model} → \${e.resolvedModel}\\nLatency: \${e.latencyMs}ms\\nStatus: \${e.status}">
                <span class="event-source">\${sourceLabel}</span>
                <div class="event-bar \${cls}" style="width: \${barWidth}px">\${latStr}</div>
                <span class="event-model">\${e.resolvedModel}</span>
              </div>
            \`;
          } else {
            const m = item.data;
            eventsHtml += \`
              <div class="event meta">
                <span class="meta-label">\${formatMetaKind(m.kind)}: \${m.detail}</span>
              </div>
            \`;
          }
        }

        html += \`
          <div class="session" onclick="this.classList.toggle('collapsed')">
            <div class="session-header">
              <span class="chevron">▼</span>
              <strong>\${timeStr}</strong> —
              \${agentTurns} agent turns, \${subagentCalls} subagents
              <span style="margin-left:auto;opacity:0.7">\${duration}s · \${session.models.join(', ')}</span>
            </div>
            <div class="session-body">
              <div class="timeline">\${eventsHtml}</div>
            </div>
          </div>
        \`;
      }

      app.innerHTML = html;
    }

    function getEventClass(e) {
      if (e.status === 'error') return 'error';
      if (e.status === 'cancelled') return 'cancelled';
      if (e.source === 'panel/editAgent') return 'agent';
      if (e.source === 'executionSubagentTool') return 'subagent';
      return 'support';
    }

    function formatSource(source) {
      const map = {
        'panel/editAgent': '🤖 Agent Turn',
        'executionSubagentTool': '🔀 Subagent',
        'title': '📝 Title',
        'progressMessages': '💬 Progress',
        'promptCategorization': '🏷️ Categorize',
        'summarizeVirtualTools': '📋 Summarize',
        'copilotLanguageModelWrapper': '🔗 LM Wrapper',
      };
      return map[source] || '⚙️ ' + source;
    }

    function formatMetaKind(kind) {
      const map = {
        'tool_loop_stop': '⏹️ Tool Loop Stopped',
        'tool_error': '❌ Tool Error',
        'mcp_start': '🔌 MCP Started',
        'auth': '🔑 Auth',
        'otel_enabled': '📊 OTel',
        'agent_registered': '✅ Agent',
        'virtual_tools_drop': '⚠️ Tools Dropped',
      };
      return map[kind] || kind;
    }

    render();
  </script>
</body>
</html>`;
  }
}
