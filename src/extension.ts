import * as vscode from "vscode";
import { LogWatcher } from "./logWatcher";
import { FlowPanel } from "./flowPanel";
import { AgentTimelineProvider, AgentStatsProvider } from "./treeViews";

let logWatcher: LogWatcher;

export function activate(context: vscode.ExtensionContext): void {
  const timelineProvider = new AgentTimelineProvider();
  const statsProvider = new AgentStatsProvider();

  vscode.window.registerTreeDataProvider("agentTimeline", timelineProvider);
  vscode.window.registerTreeDataProvider("agentStats", statsProvider);

  logWatcher = new LogWatcher();
  context.subscriptions.push(logWatcher);

  // Wire up updates
  logWatcher.onDidUpdate(({ sessions, agents, meta }) => {
    timelineProvider.update(sessions, meta);
    statsProvider.update(sessions, meta);

    // Update webview if open
    if (FlowPanel.currentPanel) {
      FlowPanel.currentPanel.update(sessions, agents, meta);
    }
  });

  // Commands
  context.subscriptions.push(
    vscode.commands.registerCommand("copilotAgentViz.showFlow", () => {
      FlowPanel.createOrShow(context.extensionUri);
      // Trigger a refresh to populate the panel
      logWatcher.refresh();
    })
  );

  context.subscriptions.push(
    vscode.commands.registerCommand("copilotAgentViz.refresh", () => {
      logWatcher.refresh();
    })
  );

  // Start watching
  logWatcher.start();

  vscode.window.showInformationMessage(
    "Copilot Agent Viz: Monitoring Copilot agent activity"
  );
}

export function deactivate(): void {
  // LogWatcher is disposed via context.subscriptions
}
