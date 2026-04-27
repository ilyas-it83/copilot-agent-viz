import * as vscode from "vscode";
import { LogWatcher } from "./logWatcher";
import { TranscriptWatcher } from "./transcriptWatcher";
import { FlowPanel } from "./flowPanel";
import {
  AgentTimelineProvider,
  AgentStatsProvider,
  ToolUsageProvider,
} from "./treeViews";
import { TranscriptSession } from "./types";

let logWatcher: LogWatcher;
let transcriptWatcher: TranscriptWatcher;

export function activate(context: vscode.ExtensionContext): void {
  const timelineProvider = new AgentTimelineProvider();
  const statsProvider = new AgentStatsProvider();
  const toolUsageProvider = new ToolUsageProvider();

  vscode.window.registerTreeDataProvider("agentTimeline", timelineProvider);
  vscode.window.registerTreeDataProvider("agentStats", statsProvider);
  vscode.window.registerTreeDataProvider("toolUsage", toolUsageProvider);

  logWatcher = new LogWatcher();
  transcriptWatcher = new TranscriptWatcher();
  context.subscriptions.push(logWatcher, transcriptWatcher);

  // Keep a local ref to latest transcripts
  let latestTranscripts: TranscriptSession[] = [];

  // When transcripts update, inject into logWatcher and refresh
  transcriptWatcher.onDidUpdate((transcripts) => {
    latestTranscripts = transcripts;
    logWatcher.setTranscripts(transcripts);
    toolUsageProvider.update(transcripts);

    // Trigger log watcher re-emit so sessions get merged transcript data
    logWatcher.refresh();
  });

  // Wire up log-derived updates
  logWatcher.onDidUpdate(({ sessions, agents, meta }) => {
    timelineProvider.update(sessions, meta);
    statsProvider.update(sessions, meta, latestTranscripts);

    // Update webview if open
    if (FlowPanel.currentPanel) {
      FlowPanel.currentPanel.update(sessions, agents, meta, latestTranscripts);
    }
  });

  // Commands
  context.subscriptions.push(
    vscode.commands.registerCommand("copilotAgentViz.showFlow", () => {
      FlowPanel.createOrShow(context.extensionUri);
      logWatcher.refresh();
    })
  );

  context.subscriptions.push(
    vscode.commands.registerCommand("copilotAgentViz.refresh", () => {
      transcriptWatcher.refresh();
      logWatcher.refresh();
    })
  );

  // Start watching both sources
  logWatcher.start();
  transcriptWatcher.start();

  vscode.window.showInformationMessage(
    "Copilot Agent Viz: Monitoring agent activity + tool calls"
  );
}

export function deactivate(): void {
  // Watchers are disposed via context.subscriptions
}
