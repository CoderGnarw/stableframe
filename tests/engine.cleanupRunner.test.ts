import { mkdtemp, mkdir, readFile, rm, stat, symlink, writeFile } from "node:fs/promises";
import * as fs from "node:fs/promises";
import { tmpdir } from "node:os";
import * as path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  CleanupError,
  executeCleanup,
  restoreQuarantineBatch,
} from "../src/main/engine/cleanupRunner";

let root: string;
let allowed: string;
let outside: string;
let quarantineDir: string;
const trashed: string[] = [];

async function trashImpl(target: string): Promise<void> {
  // Mimic shell.trashItem: the file leaves its original location.
  trashed.push(target);
  await fs.rm(target, { recursive: true, force: true });
}

function options(overrides: Partial<Parameters<typeof executeCleanup>[1]> = {}) {
  return {
    platform: "linux" as const,
    allowedRoots: [allowed],
    quarantineDir,
    trash: trashImpl,
    ...overrides,
  };
}

beforeEach(async () => {
  root = await mkdtemp(path.join(tmpdir(), "sf-clean-"));
  allowed = path.join(root, "allowed");
  outside = path.join(root, "outside");
  quarantineDir = path.join(root, "quarantine");
  await mkdir(allowed, { recursive: true });
  await mkdir(outside, { recursive: true });
  trashed.length = 0;
});

afterEach(async () => {
  await rm(root, { recursive: true, force: true });
});

describe("executeCleanup", () => {
  it("rejects an empty selection", async () => {
    await expect(executeCleanup([], options())).rejects.toThrow(CleanupError);
  });

  it("moves trash mode items through the injected trash implementation", async () => {
    const file = path.join(allowed, "temp.txt");
    await writeFile(file, "junk");
    const result = await executeCleanup(
      [{ id: "1", path: file, categoryId: "temp-files", sizeBytes: 4, mode: "trash" }],
      options(),
    );
    expect(result.trashed).toHaveLength(1);
    expect(trashed).toEqual([file]);
    await expect(stat(file)).rejects.toThrow();
  });

  it("quarantines items and writes restorable metadata", async () => {
    const file = path.join(allowed, "cache.bin");
    await writeFile(file, "cache");
    const result = await executeCleanup(
      [{ id: "1", path: file, categoryId: "browser-cache", sizeBytes: 5, mode: "quarantine" }],
      options(),
    );
    expect(result.quarantined).toHaveLength(1);
    expect(result.quarantined[0]?.originalPath).toBe(file);
    await expect(stat(file)).rejects.toThrow();

    const metaPath = path.join(quarantineDir, result.batchId, "quarantine.json");
    const meta = JSON.parse(await readFile(metaPath, "utf8")) as {
      allowedRoots: string[];
      entries: unknown[];
    };
    expect(meta.allowedRoots).toEqual([allowed]);
    expect(meta.entries).toHaveLength(1);
  });

  it("restores a quarantine batch back to the original paths", async () => {
    const file = path.join(allowed, "restore-me.txt");
    await writeFile(file, "data");
    const result = await executeCleanup(
      [{ id: "1", path: file, categoryId: "temp-files", sizeBytes: 4, mode: "quarantine" }],
      options(),
    );
    const restored = await restoreQuarantineBatch(quarantineDir, result.batchId);
    expect(restored.restoredCount).toBe(1);
    expect(restored.failedCount).toBe(0);
    const content = await readFile(file, "utf8");
    expect(content).toBe("data");
  });

  it("rejects tampered restore metadata pointing outside the allowed roots", async () => {
    const file = path.join(allowed, "a.txt");
    await writeFile(file, "data");
    const result = await executeCleanup(
      [{ id: "1", path: file, categoryId: "temp-files", sizeBytes: 4, mode: "quarantine" }],
      options(),
    );
    const metaPath = path.join(quarantineDir, result.batchId, "quarantine.json");
    const meta = JSON.parse(await readFile(metaPath, "utf8")) as Record<string, unknown>;
    meta.entries = [
      {
        originalPath: path.join(outside, "hijacked.txt"),
        storedName: "0000-a.txt",
        categoryId: "temp-files",
        sizeBytes: 4,
        movedAt: "now",
      },
    ];
    await writeFile(metaPath, JSON.stringify(meta));
    const restored = await restoreQuarantineBatch(quarantineDir, result.batchId);
    expect(restored.restoredCount).toBe(0);
    expect(restored.failedCount).toBe(1);
    expect(restored.failures[0]?.reason).toMatch(/outside the locations/);
    await expect(stat(path.join(outside, "hijacked.txt"))).rejects.toThrow();
  });

  it("removes permanent mode items with fs.rm", async () => {
    const file = path.join(allowed, "bin.txt");
    await writeFile(file, "x");
    const result = await executeCleanup(
      [{ id: "1", path: file, categoryId: "recycle-bin", sizeBytes: 1, mode: "permanent" }],
      options(),
    );
    expect(result.permanentlyRemoved).toHaveLength(1);
    await expect(stat(file)).rejects.toThrow();
  });

  it("fails closed for paths outside the allowed roots", async () => {
    const file = path.join(outside, "protected.txt");
    await writeFile(file, "keep");
    const result = await executeCleanup(
      [{ id: "1", path: file, categoryId: "temp-files", sizeBytes: 4, mode: "permanent" }],
      options(),
    );
    expect(result.failures).toHaveLength(1);
    expect(result.failures[0]?.reason).toMatch(/outside the locations/);
    await expect(stat(file)).resolves.toBeTruthy();
  });

  it("skips symlinks instead of deleting through them", async () => {
    const target = path.join(allowed, "real.txt");
    await writeFile(target, "real data");
    const link = path.join(allowed, "link.txt");
    await symlink(target, link);
    const result = await executeCleanup(
      [{ id: "1", path: link, categoryId: "temp-files", sizeBytes: 4, mode: "permanent" }],
      options(),
    );
    expect(result.failures[0]?.reason).toMatch(/symbolic link/);
    await expect(stat(target)).resolves.toBeTruthy();
    await expect(stat(link)).resolves.toBeTruthy();
  });

  it("rejects symlinks that escape the allowed roots during the guard step", async () => {
    const target = path.join(outside, "real.txt");
    await writeFile(target, "real data");
    const link = path.join(allowed, "escape.txt");
    await symlink(target, link);
    const result = await executeCleanup(
      [{ id: "1", path: link, categoryId: "temp-files", sizeBytes: 4, mode: "permanent" }],
      options(),
    );
    expect(result.failures[0]?.reason).toMatch(/outside the locations/);
    await expect(stat(target)).resolves.toBeTruthy();
  });

  it("skips missing files with a clear reason", async () => {
    const result = await executeCleanup(
      [
        {
          id: "1",
          path: path.join(allowed, "already-gone.txt"),
          categoryId: "temp-files",
          sizeBytes: 1,
          mode: "trash",
        },
      ],
      options(),
    );
    expect(result.failures[0]?.reason).toMatch(/No longer exists/);
  });

  it("reports progress for each item", async () => {
    const seen: number[] = [];
    await writeFile(path.join(allowed, "a.txt"), "a");
    await writeFile(path.join(allowed, "b.txt"), "b");
    await executeCleanup(
      [
        { id: "1", path: path.join(allowed, "a.txt"), categoryId: "temp-files", sizeBytes: 1, mode: "trash" },
        { id: "2", path: path.join(allowed, "b.txt"), categoryId: "temp-files", sizeBytes: 1, mode: "trash" },
      ],
      options({ onProgress: (done) => seen.push(done) }),
    );
    expect(seen).toEqual([1, 2]);
  });

  it("stops between items when cancelled and reports partial work", async () => {
    await writeFile(path.join(allowed, "a.txt"), "a");
    await writeFile(path.join(allowed, "b.txt"), "b");
    const controller = new AbortController();
    const result = await executeCleanup(
      [
        { id: "1", path: path.join(allowed, "a.txt"), categoryId: "temp-files", sizeBytes: 1, mode: "trash" },
        { id: "2", path: path.join(allowed, "b.txt"), categoryId: "temp-files", sizeBytes: 1, mode: "trash" },
      ],
      options({
        signal: controller.signal,
        onProgress: (done) => {
          if (done === 1) controller.abort();
        },
      }),
    );
    expect(result.cancelled).toBe(true);
    expect(result.trashed).toHaveLength(1);
    await expect(stat(path.join(allowed, "b.txt"))).resolves.toBeTruthy();
  });

  it("rejects invalid batch ids on restore", async () => {
    await expect(restoreQuarantineBatch(quarantineDir, "../../etc")).rejects.toThrow(CleanupError);
  });
});
