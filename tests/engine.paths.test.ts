import { mkdtemp, mkdir, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import * as path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  assertNoTraversal,
  guardPath,
  isAbsoluteLike,
  isPathInside,
  PathSafetyError,
} from "../src/main/engine/paths";

let root: string;
let allowed: string;
let outside: string;

beforeAll(async () => {
  root = await mkdtemp(path.join(tmpdir(), "sf-paths-"));
  allowed = path.join(root, "allowed");
  outside = path.join(root, "outside");
  await mkdir(allowed, { recursive: true });
  await mkdir(outside, { recursive: true });
  await writeFile(path.join(allowed, "file.txt"), "inside");
  await writeFile(path.join(outside, "file.txt"), "outside");
});

afterAll(async () => {
  await rm(root, { recursive: true, force: true });
});

describe("isAbsoluteLike", () => {
  it("accepts posix and windows absolute paths", () => {
    expect(isAbsoluteLike("/tmp/x")).toBe(true);
    expect(isAbsoluteLike("C:/Users/x")).toBe(true);
  });

  it("rejects relative paths", () => {
    expect(isAbsoluteLike("relative/x")).toBe(false);
    expect(isAbsoluteLike("./x")).toBe(false);
  });
});

describe("assertNoTraversal", () => {
  it("rejects parent segments", () => {
    expect(() => assertNoTraversal("/a/../b")).toThrow(PathSafetyError);
    expect(() => assertNoTraversal("/a/..")).toThrow(PathSafetyError);
  });

  it("rejects null bytes", () => {
    expect(() => assertNoTraversal("/a/\0b")).toThrow(PathSafetyError);
  });

  it("accepts ordinary paths", () => {
    expect(() => assertNoTraversal("/a/b/c.txt")).not.toThrow();
    expect(() => assertNoTraversal("C:/Users/alex/Temp/x")).not.toThrow();
  });
});

describe("isPathInside", () => {
  it("detects containment", () => {
    expect(isPathInside("/a/b/c", "/a/b")).toBe(true);
    expect(isPathInside("/a/b", "/a/b")).toBe(true);
    expect(isPathInside("/a", "/a/b")).toBe(false);
    expect(isPathInside("/ab", "/a")).toBe(false);
  });
});

describe("guardPath", () => {
  it("accepts a path inside an allowed root", async () => {
    const result = await guardPath(path.join(allowed, "file.txt"), { allowedRoots: [allowed] });
    expect(result).toBe(path.join(allowed, "file.txt"));
  });

  it("rejects paths outside every allowed root", async () => {
    await expect(
      guardPath(path.join(outside, "file.txt"), { allowedRoots: [allowed] }),
    ).rejects.toThrow(PathSafetyError);
  });

  it("rejects traversal before touching the filesystem", async () => {
    await expect(
      guardPath(`${allowed}/../outside/file.txt`, { allowedRoots: [allowed] }),
    ).rejects.toThrow(/\.\./);
  });

  it("rejects an empty allowed root list", async () => {
    await expect(guardPath("/tmp/x", { allowedRoots: [] })).rejects.toThrow(/roots/);
  });

  it("rejects relative paths", async () => {
    await expect(guardPath("relative/file", { allowedRoots: [allowed] })).rejects.toThrow(
      /absolute/,
    );
  });

  it("rejects symlinks that escape the allowed roots", async () => {
    const linkPath = path.join(allowed, "escape-link");
    await symlink(outside, linkPath);
    await expect(guardPath(linkPath, { allowedRoots: [allowed] })).rejects.toThrow(
      /outside the locations/,
    );
    await rm(linkPath, { force: true });
  });

  it("allows symlinks that stay inside the allowed roots", async () => {
    const target = path.join(allowed, "file.txt");
    const linkPath = path.join(allowed, "inner-link");
    await symlink(target, linkPath);
    await expect(guardPath(linkPath, { allowedRoots: [allowed] })).resolves.toBe(linkPath);
    await rm(linkPath, { force: true });
  });

  it("allows paths whose parents do not exist yet inside the root", async () => {
    const future = path.join(allowed, "nested", "deep", "new.txt");
    await expect(guardPath(future, { allowedRoots: [allowed] })).resolves.toBe(future);
  });
});
