// Activity log store.
// A bounded, persisted record of scans, downloads, installs, cleanup,
// failures, and restores. Everything is redacted on entry: no file contents,
// no credentials, no device identifiers.

import { promises as fs } from "node:fs";
import * as path from "node:path";
import type { ActivityEntry, ActivityKind, ActivityLevel } from "../../shared/types";
import { safeDetail, safeTitle } from "../../shared/activity/redact";

const MAX_ENTRIES = 500;

export class ActivityStore {
  private readonly filePath: string;
  private readonly homeDir: string;
  private entries: ActivityEntry[] = [];
  private loaded = false;
  private seq = 0;
  private listeners: ((entry: ActivityEntry) => void)[] = [];

  constructor(filePath: string, homeDir: string) {
    this.filePath = filePath;
    this.homeDir = homeDir;
  }

  onChange(listener: (entry: ActivityEntry) => void): () => void {
    this.listeners.push(listener);
    return () => {
      this.listeners = this.listeners.filter((item) => item !== listener);
    };
  }

  async load(): Promise<void> {
    if (this.loaded) return;
    try {
      const raw = await fs.readFile(this.filePath, "utf8");
      const parsed = JSON.parse(raw) as ActivityEntry[];
      if (Array.isArray(parsed)) {
        this.entries = parsed.slice(-MAX_ENTRIES);
        this.seq = this.entries.length;
      }
    } catch {
      this.entries = [];
    }
    this.loaded = true;
  }

  async list(): Promise<ActivityEntry[]> {
    await this.load();
    return [...this.entries].reverse();
  }

  async record(
    kind: ActivityKind,
    level: ActivityLevel,
    title: string,
    detail?: string,
  ): Promise<ActivityEntry> {
    await this.load();
    this.seq += 1;
    const entry: ActivityEntry = {
      id: `act-${this.seq}-${Date.now().toString(36)}`,
      at: new Date().toISOString(),
      kind,
      level,
      title: safeTitle(title),
      detail: detail ? safeDetail(detail, this.homeDir) : undefined,
    };
    this.entries.push(entry);
    if (this.entries.length > MAX_ENTRIES) {
      this.entries = this.entries.slice(-MAX_ENTRIES);
    }
    this.listeners.forEach((listener) => listener(entry));
    void this.persist();
    return entry;
  }

  async clear(): Promise<void> {
    await this.load();
    this.entries = [];
    await this.persist();
  }

  private async persist(): Promise<void> {
    try {
      await fs.mkdir(path.dirname(this.filePath), { recursive: true });
      const tempPath = `${this.filePath}.${process.pid}.tmp`;
      await fs.writeFile(tempPath, JSON.stringify(this.entries, null, 2), { mode: 0o600 });
      await fs.rename(tempPath, this.filePath);
    } catch (error) {
      // Losing the log must never break an operation.
      console.warn("activity log persist failed:", error instanceof Error ? error.message : error);
    }
  }
}
