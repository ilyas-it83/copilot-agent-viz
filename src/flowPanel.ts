import * as vscode from "vscode";
import { AgentSession, AgentEvent, MetaEvent, TranscriptSession, TOOL_CATEGORY_META, ToolCategory } from "./types";
import { computeStats, SessionStats } from "./sessionBuilder";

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
    meta: MetaEvent[],
    transcripts: TranscriptSession[] = []
  ): void {
    const stats = computeStats(sessions, meta, transcripts);
    this.panel.webview.html = this.getHtml(sessions, stats, transcripts);
  }

  private getHtml(
    sessions: AgentSession[],
    stats: SessionStats,
    transcripts: TranscriptSession[]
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
      toolCalls: s.transcript?.allToolCalls.map((tc) => ({
        toolName: tc.toolName,
        category: tc.category,
        argsSummary: tc.argsSummary,
        success: tc.success,
        durationMs: tc.durationMs,
      })) ?? [],
      turns: s.transcript?.turns.map((t) => ({
        turnId: t.turnId,
        userMessagePreview: t.userMessagePreview,
        toolCount: t.toolCalls.length,
      })) ?? [],
    }));

    // Build category chart data
    const categoryData = stats.toolCategories.map((c) => ({
      label: c.label,
      count: c.count,
      category: c.category,
    }));

    // Tool breakdown for chart
    const topToolsData = stats.topTools;

    // Transcript session summaries (standalone, not merged with log sessions)
    const transcriptData = transcripts.map((t) => ({
      sessionId: t.sessionId,
      turns: t.turns.length,
      tools: t.allToolCalls.length,
      startTime: t.startTime,
      endTime: t.endTime,
      turnSummaries: t.turns.map((turn) => ({
        preview: turn.userMessagePreview,
        toolCount: turn.toolCalls.length,
        tools: turn.toolCalls.map((tc) => ({
          name: tc.toolName,
          category: tc.category,
          success: tc.success,
          args: tc.argsSummary,
          durationMs: tc.durationMs,
        })),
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
      --file-ops: #4ec9b0;
      --search: #dcdcaa;
      --terminal: #ce9178;
      --browser: #569cd6;
      --agent-cat: #c586c0;
      --planning: #b5cea8;
      --ide: #9cdcfe;
      --unknown: #808080;
    }

    * { box-sizing: border-box; margin: 0; padding: 0; }

    body {
      background: var(--bg);
      color: var(--fg);
      font-family: var(--vscode-font-family, 'Segoe UI', sans-serif);
      font-size: 13px;
      padding: 16px;
    }

    h2 { font-size: 14px; margin: 16px 0 8px; opacity: 0.8; text-transform: uppercase; letter-spacing: 0.5px; }

    /* ── Stats bar ── */
    .stats-bar {
      display: flex;
      gap: 12px;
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
      min-width: 70px;
    }

    .stat-value { font-size: 20px; font-weight: bold; color: var(--accent); }
    .stat-label { font-size: 10px; opacity: 0.7; text-transform: uppercase; }

    /* ── Category chart ── */
    .chart-container {
      display: flex;
      gap: 16px;
      flex-wrap: wrap;
      margin-bottom: 16px;
    }

    .chart-card {
      flex: 1;
      min-width: 280px;
      padding: 12px 16px;
      background: var(--vscode-sideBar-background);
      border: 1px solid var(--border);
      border-radius: 6px;
    }

    .chart-card h3 { font-size: 12px; margin-bottom: 8px; opacity: 0.8; }

    .bar-row {
      display: flex;
      align-items: center;
      gap: 8px;
      margin-bottom: 4px;
    }

    .bar-label { min-width: 100px; font-size: 11px; text-align: right; }
    .bar-track { flex: 1; height: 18px; background: rgba(255,255,255,0.05); border-radius: 3px; overflow: hidden; }
    .bar-fill { height: 100%; border-radius: 3px; display: flex; align-items: center; padding: 0 6px; font-size: 10px; color: #fff; white-space: nowrap; transition: width 0.3s; }
    .bar-count { font-size: 11px; min-width: 30px; }

    .bar-fill.file_ops { background: var(--file-ops); }
    .bar-fill.search { background: var(--search); color: #1e1e1e; }
    .bar-fill.terminal { background: var(--terminal); }
    .bar-fill.browser { background: var(--browser); }
    .bar-fill.agent { background: var(--agent-cat); }
    .bar-fill.planning { background: var(--planning); color: #1e1e1e; }
    .bar-fill.ide { background: var(--ide); color: #1e1e1e; }
    .bar-fill.unknown { background: var(--unknown); }

    /* ── Session cards ── */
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

    .session-header:hover { background: var(--vscode-list-hoverBackground); }
    .session-header .chevron { transition: transform 0.2s; }
    .session.collapsed .chevron { transform: rotate(-90deg); }
    .session.collapsed .session-body { display: none; }
    .session-body { padding: 8px 16px; }

    /* ── Timeline ── */
    .timeline { position: relative; padding-left: 24px; }
    .timeline::before { content: ''; position: absolute; left: 8px; top: 0; bottom: 0; width: 2px; background: var(--border); }

    .event { position: relative; padding: 6px 0 6px 16px; display: flex; align-items: center; gap: 8px; }
    .event::before { content: ''; position: absolute; left: -20px; top: 50%; transform: translateY(-50%); width: 10px; height: 10px; border-radius: 50%; border: 2px solid var(--border); background: var(--bg); }

    .event.agent::before { background: var(--agent); border-color: var(--agent); }
    .event.subagent::before { background: var(--subagent); border-color: var(--subagent); }
    .event.support::before { background: var(--support); border-color: var(--support); }
    .event.error::before { background: var(--error); border-color: var(--error); }
    .event.cancelled::before { background: var(--warn); border-color: var(--warn); }
    .event.meta::before { background: transparent; border-color: var(--border); border-style: dashed; }
    .event.tool::before { background: var(--file-ops); border-color: var(--file-ops); width: 8px; height: 8px; }

    .event-source { font-weight: bold; min-width: 140px; }
    .event-bar { height: 20px; border-radius: 4px; display: flex; align-items: center; padding: 0 8px; font-size: 11px; color: #fff; white-space: nowrap; }
    .event-bar.agent { background: var(--agent); }
    .event-bar.subagent { background: var(--subagent); }
    .event-bar.support { background: var(--support); color: #1e1e1e; }
    .event-bar.error { background: var(--error); }
    .event-bar.cancelled { background: var(--warn); color: #1e1e1e; }
    .event-model { font-size: 11px; opacity: 0.7; }
    .meta-label { font-style: italic; opacity: 0.7; }

    /* ── Tool call chips in session ── */
    .tool-chips { display: flex; flex-wrap: wrap; gap: 4px; margin: 6px 0; }
    .tool-chip {
      font-size: 10px;
      padding: 2px 8px;
      border-radius: 10px;
      border: 1px solid var(--border);
      display: inline-flex;
      align-items: center;
      gap: 4px;
    }
    .tool-chip.success { border-color: var(--success); color: var(--success); }
    .tool-chip.fail { border-color: var(--error); color: var(--error); }
    .tool-chip .tool-name { font-weight: bold; }

    /* ── Transcript turns ── */
    .turn-card {
      background: rgba(255,255,255,0.03);
      border: 1px solid var(--border);
      border-radius: 6px;
      padding: 8px 12px;
      margin: 6px 0;
    }
    .turn-preview { font-size: 11px; opacity: 0.7; margin-bottom: 4px; font-style: italic; }

    .empty-state { text-align: center; padding: 48px 16px; opacity: 0.6; }
    .empty-state h2 { margin-bottom: 8px; text-transform: none; }

    /* ── Tabs ── */
    .tabs { display: flex; gap: 0; margin-bottom: 16px; border-bottom: 1px solid var(--border); }
    .tab { padding: 8px 16px; cursor: pointer; opacity: 0.6; border-bottom: 2px solid transparent; }
    .tab:hover { opacity: 0.8; }
    .tab.active { opacity: 1; border-bottom-color: var(--accent); }
    .tab-content { display: none; }
    .tab-content.active { display: block; }
  </style>
</head>
<body>
  <div id="app"></div>
  <script>
    const sessions = ${JSON.stringify(sessionData)};
    const stats = ${JSON.stringify(stats)};
    const categoryData = ${JSON.stringify(categoryData)};
    const topToolsData = ${JSON.stringify(topToolsData)};
    const transcriptData = ${JSON.stringify(transcriptData)};
    const app = document.getElementById('app');

    function render() {
      if (sessions.length === 0 && transcriptData.length === 0) {
        app.innerHTML = \`
          <div class="empty-state">
            <h2>No Copilot Agent Activity Found</h2>
            <p>Use Copilot in agent/edit mode to generate data.</p>
            <p>The extension monitors VS Code Copilot Chat logs and transcript files.</p>
          </div>
        \`;
        return;
      }

      let html = '';

      // ── Stats bar ──
      html += \`<div class="stats-bar">
        <div class="stat"><span class="stat-value">\${stats.totalSessions}</span><span class="stat-label">Sessions</span></div>
        <div class="stat"><span class="stat-value">\${stats.totalAgentTurns}</span><span class="stat-label">Agent Turns</span></div>
        <div class="stat"><span class="stat-value">\${stats.totalSubagentCalls + stats.subagentSpawns}</span><span class="stat-label">Subagents</span></div>
        <div class="stat"><span class="stat-value">\${stats.totalToolCalls}</span><span class="stat-label">Tool Calls</span></div>
        <div class="stat"><span class="stat-value">\${(stats.totalLatencyMs / 1000).toFixed(1)}s</span><span class="stat-label">Latency</span></div>
        <div class="stat"><span class="stat-value">\${stats.errorCount + stats.toolErrors}</span><span class="stat-label">Errors</span></div>
      </div>\`;

      // ── Tabs ──
      html += \`<div class="tabs">
        <div class="tab active" onclick="switchTab('overview')">📊 Overview</div>
        <div class="tab" onclick="switchTab('sessions')">🤖 Agent Sessions</div>
        <div class="tab" onclick="switchTab('transcripts')">🔧 Tool Transcripts</div>
      </div>\`;

      // ── Tab: Overview ──
      html += '<div id="tab-overview" class="tab-content active">';
      html += '<div class="chart-container">';

      // Category breakdown chart
      if (categoryData.length > 0) {
        const maxCat = Math.max(...categoryData.map(c => c.count));
        html += '<div class="chart-card"><h3>Tool Usage by Category</h3>';
        for (const cat of categoryData) {
          const pct = maxCat > 0 ? (cat.count / maxCat) * 100 : 0;
          html += \`<div class="bar-row">
            <span class="bar-label">\${cat.label}</span>
            <div class="bar-track"><div class="bar-fill \${cat.category}" style="width:\${pct}%">\${cat.count}</div></div>
          </div>\`;
        }
        html += '</div>';
      }

      // Top tools chart
      if (topToolsData.length > 0) {
        const maxTool = Math.max(...topToolsData.map(t => t.count));
        html += '<div class="chart-card"><h3>Top 10 Tools</h3>';
        for (const tool of topToolsData) {
          const pct = maxTool > 0 ? (tool.count / maxTool) * 100 : 0;
          html += \`<div class="bar-row">
            <span class="bar-label">\${tool.name}</span>
            <div class="bar-track"><div class="bar-fill file_ops" style="width:\${pct}%">\${tool.count}</div></div>
          </div>\`;
        }
        html += '</div>';
      }

      html += '</div>'; // chart-container

      // Models summary
      if (stats.modelsUsed.length > 0) {
        html += '<div class="chart-card" style="margin-bottom:16px"><h3>Models Used</h3>';
        html += '<div style="display:flex;gap:8px;flex-wrap:wrap">';
        for (const m of stats.modelsUsed) {
          html += \`<span class="tool-chip"><span class="tool-name">\${m}</span></span>\`;
        }
        html += '</div></div>';
      }

      html += '</div>'; // tab-overview

      // ── Tab: Agent Sessions (log-derived) ──
      html += '<div id="tab-sessions" class="tab-content">';

      let maxLatency = 0;
      for (const s of sessions) {
        for (const e of s.events) {
          if (e.latencyMs > maxLatency) maxLatency = e.latencyMs;
        }
      }

      const reversed = [...sessions].reverse();
      for (const session of reversed) {
        const agentTurns = session.events.filter(e => e.source === 'panel/editAgent').length;
        const subagentCalls = session.events.filter(e => e.source === 'executionSubagentTool').length;
        const duration = (session.totalMs / 1000).toFixed(1);
        const start = new Date(session.start);
        const timeStr = start.toLocaleTimeString('en-US', { hour12: false, hour: '2-digit', minute: '2-digit', second: '2-digit' });
        const toolCount = session.toolCalls.length;
        const toolSuffix = toolCount > 0 ? \`, \${toolCount} tools\` : '';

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
            eventsHtml += \`<div class="event \${cls}" title="\${e.requestId}\\nModel: \${e.model} → \${e.resolvedModel}\\nLatency: \${e.latencyMs}ms\\nStatus: \${e.status}">
              <span class="event-source">\${sourceLabel}</span>
              <div class="event-bar \${cls}" style="width: \${barWidth}px">\${latStr}</div>
              <span class="event-model">\${e.resolvedModel}</span>
            </div>\`;
          } else {
            const m = item.data;
            eventsHtml += \`<div class="event meta"><span class="meta-label">\${formatMetaKind(m.kind)}: \${m.detail}</span></div>\`;
          }
        }

        // Tool call chips from transcript
        let toolChipsHtml = '';
        if (session.toolCalls.length > 0) {
          toolChipsHtml = '<div class="tool-chips">';
          for (const tc of session.toolCalls) {
            const cls = tc.success === false ? 'fail' : tc.success === true ? 'success' : '';
            const dur = tc.durationMs != null ? \` \${tc.durationMs}ms\` : '';
            toolChipsHtml += \`<span class="tool-chip \${cls}" title="\${tc.argsSummary}"><span class="tool-name">\${tc.toolName}</span>\${dur}</span>\`;
          }
          toolChipsHtml += '</div>';
        }

        // Transcript turns
        let turnsHtml = '';
        if (session.turns.length > 0) {
          for (const turn of session.turns) {
            turnsHtml += \`<div class="turn-card">
              <div class="turn-preview">💬 \${turn.userMessagePreview || '(no message)'}</div>
              <div style="font-size:11px;opacity:0.7">\${turn.toolCount} tool calls</div>
            </div>\`;
          }
        }

        html += \`<div class="session" onclick="this.classList.toggle('collapsed')">
          <div class="session-header">
            <span class="chevron">▼</span>
            <strong>\${timeStr}</strong> —
            \${agentTurns} turns, \${subagentCalls} subagents\${toolSuffix}
            <span style="margin-left:auto;opacity:0.7">\${duration}s · \${session.models.join(', ')}</span>
          </div>
          <div class="session-body">
            \${toolChipsHtml}
            \${turnsHtml}
            <div class="timeline">\${eventsHtml}</div>
          </div>
        </div>\`;
      }

      html += '</div>'; // tab-sessions

      // ── Tab: Tool Transcripts ──
      html += '<div id="tab-transcripts" class="tab-content">';

      if (transcriptData.length === 0) {
        html += '<div class="empty-state"><p>No transcript data found. Use Copilot Chat to generate transcripts.</p></div>';
      } else {
        for (const t of transcriptData) {
          const startDate = t.startTime ? new Date(t.startTime).toLocaleString() : 'Unknown';
          html += \`<div class="session">
            <div class="session-header" onclick="this.parentElement.classList.toggle('collapsed')">
              <span class="chevron">▼</span>
              <strong>\${t.sessionId.slice(0, 8)}…</strong> —
              \${t.turns} turns, \${t.tools} tool calls
              <span style="margin-left:auto;opacity:0.7">\${startDate}</span>
            </div>
            <div class="session-body">\`;

          for (const turn of t.turnSummaries) {
            html += \`<div class="turn-card">
              <div class="turn-preview">💬 \${escapeHtml(turn.preview) || '(no message)'}</div>
              <div class="tool-chips">\`;

            for (const tc of turn.tools) {
              const cls = tc.success === false ? 'fail' : tc.success === true ? 'success' : '';
              const dur = tc.durationMs != null ? \` \${tc.durationMs}ms\` : '';
              html += \`<span class="tool-chip \${cls}" title="\${escapeHtml(tc.args)}">
                <span class="tool-name">\${tc.name}</span>\${dur}
              </span>\`;
            }

            html += '</div></div>';
          }

          html += '</div></div>';
        }
      }

      html += '</div>'; // tab-transcripts

      app.innerHTML = html;
    }

    function switchTab(tabId) {
      document.querySelectorAll('.tab').forEach(t => t.classList.remove('active'));
      document.querySelectorAll('.tab-content').forEach(t => t.classList.remove('active'));
      event.target.classList.add('active');
      document.getElementById('tab-' + tabId).classList.add('active');
    }

    function escapeHtml(str) {
      if (!str) return '';
      return str.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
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
