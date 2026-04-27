# Copilot Agent Flow Visualizer

> See everything your Copilot coding agent does — every tool call, every subagent, every file operation — in real-time.

![VS Code](https://img.shields.io/badge/VS_Code-1.117+-blue) ![License](https://img.shields.io/badge/License-MIT-green)

## Features

### 📊 Overview Dashboard
- **Tool Usage by Category** — bar chart showing File Ops, Search, Terminal, Browser, Agents, Planning, IDE, and MCP/Unknown tools
- **Top 10 Tools** — ranked by usage count across all sessions
- **Models Used** — all LLM models the agent routed to

### 🤖 Agent Sessions
- Timeline view with color-coded latency bars per agent turn
- Subagent spawns, tool loop stops, MCP events
- **Tool call chips** showing success/fail status and duration
- **Transcript turns** with user message preview

### 🔧 Tool Transcripts
- Per-turn tool breakdown from Copilot's structured transcript JSONL files
- 26+ tools tracked: `read_file`, `apply_patch`, `grep_search`, `run_in_terminal`, `execution_subagent`, and more
- Privacy-first: arguments truncated, content redacted

### 📋 Sidebar Views
- **Agent Timeline** — collapsible sessions → events tree
- **Tool Usage** — tools grouped by category with counts
- **Session Stats** — live counters for turns, tools, errors, models

## Data Sources

The extension reads from **two** Copilot data sources:

| Source | What it captures |
|--------|-----------------|
| **Copilot Chat `.log`** | Agent requests (ccreq), model routing, latency, subagent calls, MCP events, tool errors |
| **Transcript `.jsonl`** | Every tool call with name, arguments, success/fail, duration, user messages |

| Platform | Log Path |
|----------|----------|
| macOS | `~/Library/Application Support/Code/logs/` |
| Linux | `~/.config/Code/logs/` |
| Windows | `%APPDATA%/Code/logs/` |

Transcripts are in `workspaceStorage/*/GitHub.copilot-chat/transcripts/`.

## Usage

1. Install the extension
2. Use Copilot in **agent/edit mode** to generate activity
3. Click the **Agent Flow** icon in the Activity Bar
4. Or run `Copilot Agent Viz: Show Agent Flow` from the Command Palette

The extension auto-refreshes via FileSystemWatcher when new data appears.

## Tool Categories

| Category | Icon | Tools |
|----------|------|-------|
| File Operations | 📁 | read_file, create_file, apply_patch, replace_string_in_file, list_dir, get_changed_files |
| Code Search | 🔍 | grep_search, file_search, tool_search |
| Terminal | 💻 | run_in_terminal |
| Browser | 🌐 | open_browser_page, click_element, type_in_page, read_page, navigate_page, fetch_webpage, etc. |
| Agents & Subagents | 🔀 | execution_subagent |
| Planning | 📋 | task_complete, manage_todo_list |
| IDE & Diagnostics | 💡 | get_errors, memory, vscode_askQuestions |
| Other / MCP | 🔌 | Any unrecognized tools (auto-detected) |

New tools (including MCP server tools) are automatically categorized as "Other / MCP" and appear in the dashboard.

## Development

```bash
npm install
npm run compile
# Press F5 to launch Extension Development Host
```

## License

MIT
