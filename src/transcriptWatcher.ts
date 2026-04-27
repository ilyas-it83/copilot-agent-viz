import * as vscode from "vscode";
import * as path from "path";
import * as fs from "fs";
import * as os from "os";
import { parseTranscript } from "./transcriptParser";
import { TranscriptSession } from "./types";

/**
 * Discovers and watches Copilot transcript JSONL files in workspaceStorage.
 * Parses them into TranscriptSessions with tool calls, turns, etc.
 */
export class TranscriptWatcher implements vscode.Disposable {
  private disposables: vscode.Disposable[] = [];
  private watchers: vscode.FileSystemWatcher[] = [];
  private lastSize = new Map<string, number>();

  private readonly _onDidUpdate = new vscode.EventEmitter<TranscriptSession[]>();
  readonly onDidUpdate = this._onDidUpdate.event;

  private sessions: TranscriptSession[] = [];

  constructor() {
    this.disposables.push(this._onDidUpdate);
  }

  async start(): Promise<void> {
    const baseDir = this.getWorkspaceStorageDir();
    if (!baseDir) {
      return;
    }

    await this.scanAll(baseDir);

    // Watch each discovered copilot-chat transcript directory
    const transcriptDirs = this.findTranscriptDirs(baseDir);
    for (const dir of transcriptDirs) {
      const pattern = new vscode.RelativePattern(dir, "*.jsonl");
      const watcher = vscode.workspace.createFileSystemWatcher(pattern);
      watcher.onDidChange((uri) => this.onFileChanged(uri, baseDir));
      watcher.onDidCreate((uri) => this.onFileChanged(uri, baseDir));
      this.watchers.push(watcher);
      this.disposables.push(watcher);
    }
  }

  private getWorkspaceStorageDir(): string | undefined {
    const platform = os.platform();
    let base: string;

    if (platform === "darwin") {
      base = path.join(
        os.homedir(),
        "Library",
        "Application Support",
        "Code",
        "User",
        "workspaceStorage"
      );
    } else if (platform === "linux") {
      base = path.join(os.homedir(), ".config", "Code", "User", "workspaceStorage");
    } else if (platform === "win32") {
      base = path.join(
        process.env.APPDATA || "",
        "Code",
        "User",
        "workspaceStorage"
      );
    } else {
      return undefined;
    }

    return fs.existsSync(base) ? base : undefined;
  }

  /**
   * Find all transcript directories across workspaces.
   * Only returns directories that actually contain JSONL files.
   */
  private findTranscriptDirs(baseDir: string): string[] {
    const dirs: string[] = [];
    try {
      for (const wsDir of fs.readdirSync(baseDir)) {
        const transcriptDir = path.join(
          baseDir,
          wsDir,
          "GitHub.copilot-chat",
          "transcripts"
        );
        if (fs.existsSync(transcriptDir)) {
          dirs.push(transcriptDir);
        }
      }
    } catch {
      // Skip unreadable
    }
    return dirs;
  }

  /**
   * Find all transcript JSONL files across all workspaces.
   * Returns them sorted by modification time (newest first), capped at 20.
   */
  private findTranscriptFiles(baseDir: string): { file: string; workspaceId: string }[] {
    const results: { file: string; workspaceId: string; mtime: number }[] = [];

    try {
      for (const wsDir of fs.readdirSync(baseDir)) {
        const transcriptDir = path.join(
          baseDir,
          wsDir,
          "GitHub.copilot-chat",
          "transcripts"
        );
        if (!fs.existsSync(transcriptDir)) continue;

        try {
          for (const f of fs.readdirSync(transcriptDir)) {
            if (!f.endsWith(".jsonl")) continue;
            const filePath = path.join(transcriptDir, f);
            try {
              const stat = fs.statSync(filePath);
              results.push({
                file: filePath,
                workspaceId: wsDir,
                mtime: stat.mtimeMs,
              });
            } catch {
              // Skip
            }
          }
        } catch {
          // Skip
        }
      }
    } catch {
      // Base dir unreadable
    }

    results.sort((a, b) => b.mtime - a.mtime);
    return results.slice(0, 20).map(({ file, workspaceId }) => ({ file, workspaceId }));
  }

  private async scanAll(baseDir: string): Promise<void> {
    const files = this.findTranscriptFiles(baseDir);
    this.sessions = [];

    for (const { file, workspaceId } of files) {
      try {
        const content = fs.readFileSync(file, "utf-8");
        this.lastSize.set(file, content.length);

        const sessionId = path.basename(file, ".jsonl");
        const session = parseTranscript(content, sessionId, file, workspaceId);

        if (session.turns.length > 0 || session.allToolCalls.length > 0) {
          this.sessions.push(session);
        }
      } catch {
        // Skip unreadable files
      }
    }

    this._onDidUpdate.fire(this.sessions);
  }

  private async onFileChanged(uri: vscode.Uri, baseDir: string): Promise<void> {
    const filePath = uri.fsPath;
    try {
      const content = fs.readFileSync(filePath, "utf-8");
      const prevSize = this.lastSize.get(filePath) || 0;
      if (content.length <= prevSize) return;

      this.lastSize.set(filePath, content.length);

      // Extract workspace ID from path
      const rel = path.relative(baseDir, filePath);
      const workspaceId = rel.split(path.sep)[0] || "unknown";
      const sessionId = path.basename(filePath, ".jsonl");

      // Re-parse the full file (JSONL events reference each other via parentId)
      const session = parseTranscript(content, sessionId, filePath, workspaceId);

      // Replace existing session or add new one
      const idx = this.sessions.findIndex((s) => s.sessionId === sessionId);
      if (idx >= 0) {
        this.sessions[idx] = session;
      } else {
        this.sessions.push(session);
      }

      this._onDidUpdate.fire(this.sessions);
    } catch {
      // Skip
    }
  }

  /** Force a full re-scan. */
  async refresh(): Promise<void> {
    const baseDir = this.getWorkspaceStorageDir();
    if (baseDir) {
      await this.scanAll(baseDir);
    }
  }

  getSessions(): TranscriptSession[] {
    return this.sessions;
  }

  dispose(): void {
    for (const d of this.disposables) {
      d.dispose();
    }
  }
}
