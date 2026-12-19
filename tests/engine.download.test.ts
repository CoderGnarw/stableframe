import { createHash } from "node:crypto";
import { promises as fs } from "node:fs";
import { createServer, type Server } from "node:http";
import { tmpdir } from "node:os";
import * as path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { downloadFile } from "../src/main/engine/download";

const PAYLOAD = Buffer.from("StableFrame download payload for tests. ".repeat(200));
const GOOD_SHA = createHash("sha256").update(PAYLOAD).digest("hex");

let server: Server;
let baseUrl: string;
let destDir: string;
let hits = 0;

beforeAll(async () => {
  destDir = await fs.mkdtemp(path.join(tmpdir(), "sf-dl-"));
  server = createServer((req, res) => {
    hits += 1;
    if (req.url === "/file.bin") {
      res.writeHead(200, { "content-length": String(PAYLOAD.length) });
      res.end(PAYLOAD);
      return;
    }
    if (req.url === "/wrong-hash.bin") {
      res.writeHead(200);
      res.end(Buffer.from("tampered payload"));
      return;
    }
    if (req.url === "/slow.bin") {
      res.writeHead(200, { "content-length": String(PAYLOAD.length) });
      let offset = 0;
      const chunkSize = 2048;
      const timer = setInterval(() => {
        if (offset >= PAYLOAD.length) {
          clearInterval(timer);
          res.end();
          return;
        }
        res.write(PAYLOAD.subarray(offset, offset + chunkSize));
        offset += chunkSize;
      }, 40);
      req.on("close", () => clearInterval(timer));
      return;
    }
    if (req.url === "/missing") {
      res.writeHead(404).end("nope");
      return;
    }
    res.writeHead(404).end();
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  if (address && typeof address === "object") {
    baseUrl = `http://127.0.0.1:${address.port}`;
  }
});

afterAll(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
  await fs.rm(destDir, { recursive: true, force: true });
});

async function listDest(): Promise<string[]> {
  return fs.readdir(destDir);
}

describe("downloadFile", () => {
  it("refuses non https urls", async () => {
    await expect(
      downloadFile(`${baseUrl}/file.bin`, "ok.bin", { destDir }),
    ).rejects.toMatchObject({ code: "http" });
    expect(hits).toBe(0);
  });

  it("downloads, verifies, and lands the final file", async () => {
    const result = await downloadFile(`https://example.invalid/file.bin`, "ok.bin", {
      destDir,
      fetchImpl: (async (input: RequestInfo | URL, init?: RequestInit) =>
        fetch(String(input).replace("https://example.invalid", baseUrl), init)) as typeof fetch,
      expectedSha256: GOOD_SHA,
      expectedSizeBytes: PAYLOAD.length,
    });
    expect(result.bytes).toBe(PAYLOAD.length);
    expect(result.sha256).toBe(GOOD_SHA);
    const written = await fs.readFile(result.path);
    expect(written.equals(PAYLOAD)).toBe(true);
    expect((await listDest()).filter((name) => name.endsWith(".part"))).toHaveLength(0);
  });

  it("discards the file when the checksum does not match", async () => {
    const before = await listDest();
    await expect(
      downloadFile(`https://example.invalid/wrong-hash.bin`, "bad.bin", {
        destDir,
        fetchImpl: (async (input: RequestInfo | URL, init?: RequestInit) =>
          fetch(String(input).replace("https://example.invalid", baseUrl), init)) as typeof fetch,
        expectedSha256: GOOD_SHA,
      }),
    ).rejects.toMatchObject({ code: "integrity" });
    const after = await listDest();
    expect(after).toEqual(before);
    expect(after).not.toContain("bad.bin");
  });

  it("reports http errors without leaving artifacts", async () => {
    const before = await listDest();
    await expect(
      downloadFile(`https://example.invalid/missing`, "missing.bin", {
        destDir,
        fetchImpl: (async (input: RequestInfo | URL, init?: RequestInit) =>
          fetch(String(input).replace("https://example.invalid", baseUrl), init)) as typeof fetch,
      }),
    ).rejects.toMatchObject({ code: "http" });
    expect(await listDest()).toEqual(before);
  });

  it("enforces the size cap", async () => {
    await expect(
      downloadFile(`https://example.invalid/file.bin`, "huge.bin", {
        destDir,
        maxBytes: 10,
        fetchImpl: (async (input: RequestInfo | URL, init?: RequestInit) =>
          fetch(String(input).replace("https://example.invalid", baseUrl), init)) as typeof fetch,
      }),
    ).rejects.toMatchObject({ code: "too-large" });
    expect(await listDest()).not.toContain("huge.bin");
  });

  it("cancels mid download through an AbortSignal and cleans up", async () => {
    const controller = new AbortController();
    setTimeout(() => controller.abort(), 120);
    await expect(
      downloadFile(`https://example.invalid/slow.bin`, "slow.bin", {
        destDir,
        signal: controller.signal,
        timeoutMs: 10_000,
        fetchImpl: (async (input: RequestInfo | URL, init?: RequestInit) =>
          fetch(String(input).replace("https://example.invalid", baseUrl), init)) as typeof fetch,
      }),
    ).rejects.toMatchObject({ code: "aborted" });
    const files = await listDest();
    expect(files).not.toContain("slow.bin");
    expect(files.filter((name) => name.endsWith(".part"))).toHaveLength(0);
  });

  it("times out when the server is too slow", async () => {
    await expect(
      downloadFile(`https://example.invalid/slow.bin`, "timeout.bin", {
        destDir,
        timeoutMs: 150,
        fetchImpl: (async (input: RequestInfo | URL, init?: RequestInit) =>
          fetch(String(input).replace("https://example.invalid", baseUrl), init)) as typeof fetch,
      }),
    ).rejects.toMatchObject({ code: "timeout" });
    const files = await listDest();
    expect(files).not.toContain("timeout.bin");
    expect(files.filter((name) => name.endsWith(".part"))).toHaveLength(0);
  });

  it("rejects unsafe destination names", async () => {
    await expect(
      downloadFile(`https://example.invalid/file.bin`, "../../escape.bin", { destDir }),
    ).rejects.toMatchObject({ code: "http" });
  });
});
