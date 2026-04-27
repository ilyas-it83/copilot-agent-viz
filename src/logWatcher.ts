import * as vscode from "vscode";
import * as path from "path";
import * as fs from "fs";
import * as os from "os";
import { parseLog } from "./logParser";
import { buildSessions } from "./sessionBuilder";
import { AgentEvent, MetaEvent, AgentSession, TranscriptSession } from "./types";

/**
 * Discovers and watches Copilot Chat log files.
 * Emits parsed events when new data appears.
 */
export class LogWatcher implements vscode.Disposable {
  private watcher: vscode.FileSystemWatcher | undefined;
  private disposables: vscode.Disposable[] = [];
  private lastSize = new Map<string, number>();

  private readonly _onDidUpdate = new vscode.EventEmitter<{
    sessions: AgentSession[];
    agents: AgentEvent[];
    meta: MetaEvent[];
  }>();
  readonly onDidUpdate = this._onDidUpdate.event;

  /** All parsed data across all log files */
  private allAgents: AgentEvent[] = [];
  private allMeta: MetaEvent[] = [];
  /** Transcript sessions injected from TranscriptWatcher for merged session building */
  private transcripts: TranscriptSession[] = [];

  constructor() {
    this.disposables.push(this._onDidUpdate);
  }

  setTranscripts(transcripts: TranscriptSession[]): void {
    this.transcripts = transcripts;
  }

  async start(): Promise<void> {
    const logDir = this.getLogBaseDir();
    if (!logDir) {
      vscode.window.showWarningMessage(
        "Copilot Agent Viz: Could not locate VS Code logs directory"
      );
      return;
    }

    // Initial scan — find the latest log directory and parse
    await this.scanAndParse(logDir);

    // Watch for changes
    const pattern = new vscode.RelativePattern(
      logDir,
      "**/GitHub Copilot Chat.log"
    );
    this.watcher = vscode.workspace.createFileSystemWatcher(pattern);

    this.watcher.onDidChange((uri) => this.onLogChanged(uri));
    this.watcher.onDidCreate((uri) => this.onLogChanged(uri));
    this.disposables.push(this.watcher);
  }

  private getLogBaseDir(): string | undefined {
    const platform = os.platform();
    let base: string;

    if (platform === "darwin") {
      base = path.join(
        os.homedir(),
        "Library",
        "Application Support",
        "Code",
        "logs"
      );
    } else if (platform === "linux") {
      base = path.join(os.homedir(), ".config", "Code", "logs");
    } else if (platform === "win32") {
      base = path.join(
        process.env.APPDATA || "",
        "Code",
        "logs"
      );
    } else {
      return undefined;
    }

    return fs.existsSync(base) ? base : undefined;
  }

  private async scanAndParse(logDir: string): Promise<void> {
    // Find all Copilot Chat log files, sorted by modification time (newest first)
    const logFiles = this.findLogFiles(logDir);
    if (logFiles.length === 0) {
      return;
    }

    this.allAgents = [];
    this.allMeta = [];

    // Parse the latest log files (limit to 5 most recent to avoid loading too much)
    for (const logFile of logFiles.slice(0, 5)) {
      try {
        const content = fs.readFileSync(logFile, "utf-8");
        this.lastSize.set(logFile, content.length);
        const { agents, meta } = parseLog(content);
        this.allAgents.push(...agents);
        this.allMeta.push(...meta);
      } catch {
        // Skip unreadable files
      }
    }

    this.emitUpdate();
  }

  private findLogFiles(baseDir: string): string[] {
    const results: string[] = [];

    try {
      // Enumerate date directories (e.g., 20260424T142107)
      const dateDirs = fs
        .readdirSync(baseDir)
        .filter((d) => /^\d{8}T\d{6}$/.test(d))
        .sort()
        .reverse();

      for (const dateDir of dateDirs.slice(0, 3)) {
        const datePath = path.join(baseDir, dateDir);
        // Enumerate window directories
        try {
          const windowDirs = fs
            .readdirSync(datePath)
            .filter((d) => d.startsWith("window"));

          for (const windowDir of windowDirs) {
            const logPath = path.join(
              datePath,
              windowDir,
              "exthost",
              "GitHub.copilot-chat",
              "GitHub Copilot Chat.log"
            );
            if (fs.existsSync(logPath)) {
              results.push(logPath);
            }
          }
        } catch {
          // Skip
        }
      }
    } catch {
      // Base dir not readable
    }

    // Sort by mtime, newest first
    results.sort((a, b) => {
      try {
        return fs.statSync(b).mtimeMs - fs.statSync(a).mtimeMs;
      } catch {
        return 0;
      }
    });

    return results;
  }

  private async onLogChanged(uri: vscode.Uri): Promise<void> {
    const filePath = uri.fsPath;
    try {
      const content = fs.readFileSync(filePath, "utf-8");
      const prevSize = this.lastSize.get(filePath) || 0;

      if (content.length <= prevSize) {
        return; // No new data
      }

      // Parse only the new portion
      const newContent = content.substring(prevSize);
      this.lastSize.set(filePath, content.length);

      const { agents, meta } = parseLog(newContent);
      this.allAgents.push(...agents);
      this.allMeta.push(...meta);

      if (agents.length > 0 || meta.length > 0) {
        this.emitUpdate();
      }
    } catch {
      // File read error — skip
    }
  }

  private emitUpdate(): void {
    const sessions = buildSessions(this.allAgents, this.allMeta, this.transcripts);
    this._onDidUpdate.fire({
      sessions,
      agents: this.allAgents,
      meta: this.allMeta,
    });
  }

  /** Force a full re-scan. */
  async refresh(): Promise<void> {
    const logDir = this.getLogBaseDir();
    if (logDir) {
      await this.scanAndParse(logDir);
    }
  }

  dispose(): void {
    for (const d of this.disposables) {
      d.dispose();
    }
  }
}
