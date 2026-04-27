# Copilot Agent Flow Visualizer

A VS Code extension that visualizes GitHub Copilot coding agent orchestration in real-time.

## What It Does

Monitors Copilot Chat log files and displays:

- **Agent Timeline** — TreeView showing each conversation session with agent turns, subagent spawns, and tool events
- **Session Stats** — Live counts of sessions, agent turns, subagent calls, models used, errors
- **Flow Panel** — Visual WebView with a timeline of agent orchestration, color-coded bars showing latency per turn

## Data Sources

The extension reads Copilot Chat log files from VS Code's logs directory:

| Platform | Path |
|----------|------|
| macOS | `~/Library/Application Support/Code/logs/<date>/window*/exthost/GitHub.copilot-chat/` |
| Linux | `~/.config/Code/logs/<date>/window*/exthost/GitHub.copilot-chat/` |
| Windows | `%APPDATA%/Code/logs/<date>/window*/exthost/GitHub.copilot-chat/` |

It parses structured log entries like:
```
ccreq:9b2ba688 | success | gpt-5.4 -> gpt-5.4-2026-03-05 | 11176ms | [panel/editAgent]
ccreq:343b3810 | success | gpt-5.4 -> gpt-5.4-2026-03-05 | 4280ms | [executionSubagentTool]
[ToolCallingLoop] Stop hook result: shouldContinue=false
```

## Usage

1. Open VS Code with this extension installed
2. Use Copilot in agent/edit mode to generate activity
3. Click the **Agent Flow** icon in the Activity Bar (sidebar)
4. Or run `Copilot Agent Viz: Show Agent Flow` from the Command Palette (`Cmd+Shift+P`)

The extension auto-refreshes when new log data appears via FileSystemWatcher.

## Development

```bash
# Install dependencies
npm install

# Compile
npm run compile

# Watch mode
npm run watch

# Press F5 in VS Code to launch Extension Development Host
```

## Event Types Tracked

| Event | Source | Description |
|-------|--------|-------------|
| 🤖 Agent Turn | `panel/editAgent` | Main Copilot agent reasoning turn |
| 🔀 Subagent | `executionSubagentTool` | Spawned sub-agent execution |
| 🔗 LM Wrapper | `copilotLanguageModelWrapper` | Language model API call |
| 📝 Title | `title` | Conversation title generation |
| 💬 Progress | `progressMessages` | Progress message generation |
| ⏹️ Tool Loop Stop | `ToolCallingLoop` | Agent stopped calling tools |
| ❌ Tool Error | Error log | Tool execution failure |
| 🔌 MCP Started | `CopilotCLI` | MCP server initialization |

## License

MIT
