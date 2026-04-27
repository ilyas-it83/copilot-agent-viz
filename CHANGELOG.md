# Changelog

## [0.1.0] - 2026-04-27

### Added
- **Agent Timeline** — sidebar tree showing sessions, agent turns, subagent calls, and meta events
- **Tool Usage** — sidebar tree showing all tool calls grouped by category (File Ops, Search, Terminal, Browser, Agents, Planning, IDE, MCP/Unknown)
- **Session Stats** — live dashboard with total tool calls, file operations, browser actions, subagent spawns, top 10 tools
- **Flow Panel** — WebView dashboard with 3 tabs:
  - **Overview** — bar charts for tool categories and top tools
  - **Agent Sessions** — merged log + transcript view with color-coded latency bars and tool call chips
  - **Tool Transcripts** — per-turn breakdown with user message preview and tool execution details
- Dual data source architecture:
  - Copilot Chat `.log` files for agent request events, model routing, and meta events
  - Transcript `.jsonl` files for structured tool calls, arguments, success/fail, and duration
- Cross-platform support (macOS, Linux, Windows)
- Incremental log parsing via FileSystemWatcher
- Privacy-first: tool arguments truncated, file paths shown but content redacted
- 26+ built-in tools tracked across 8 categories with auto-detection for new/MCP tools
