// Settings persistence.
// Settings live in a JSON file inside the app data directory. Writes are
// atomic (temp file + rename) so a crash cannot corrupt the file. The file
// contains preferences only: no identifiers, no telemetry, no secrets.

import { promises as fs } from "node:fs";
import * as path from "node:path";
import { mergeSettings } from "../../shared/settings";
import type { Settings } from "../../shared/types";

export class SettingsStore {
  private readonly filePath: string;
  private cache: Settings | null = null;
  private writeQueue: Promise<void> = Promise.resolve();

  constructor(filePath: string) {
    this.filePath = filePath;
  }

  async load(): Promise<Settings> {
    if (this.cache) return this.cache;
    try {
      const raw = await fs.readFile(this.filePath, "utf8");
      const parsed = JSON.parse(raw) as Partial<Settings>;
      this.cache = mergeSettings(parsed);
    } catch {
      this.cache = mergeSettings(null);
    }
    return this.cache;
  }

  async get(): Promise<Settings> {
    return this.load();
  }

  async update(patch: Partial<Settings>): Promise<Settings> {
    const current = await this.load();
    const next = mergeSettings({ ...current, ...patch });
    this.cache = next;
    this.writeQueue = this.writeQueue.then(() => this.write(next));
    await this.writeQueue;
    return next;
  }

  private async write(settings: Settings): Promise<void> {
    await fs.mkdir(path.dirname(this.filePath), { recursive: true });
    const tempPath = `${this.filePath}.${process.pid}.tmp`;
    await fs.writeFile(tempPath, JSON.stringify(settings, null, 2), { mode: 0o600 });
    await fs.rename(tempPath, this.filePath);
  }
}
