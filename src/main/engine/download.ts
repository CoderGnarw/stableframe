// Secure download handling.
// Downloads stream to a random temporary file, are size capped, support
// cancellation and timeouts, and are verified (sha256 and/or exact size)
// before being moved into place. A failed verification leaves no artifact.

import { createHash, randomBytes } from "node:crypto";
import { promises as fs } from "node:fs";
import * as path from "node:path";

export class DownloadError extends Error {
  readonly code: "timeout" | "aborted" | "integrity" | "too-large" | "http" | "network";

  constructor(code: DownloadError["code"], message: string) {
    super(message);
    this.name = "DownloadError";
    this.code = code;
  }
}

export interface DownloadOptions {
  /** Directory for the temporary file; must already exist. */
  destDir: string;
  onProgress?: (receivedBytes: number, totalBytes: number | null) => void;
  signal?: AbortSignal;
  timeoutMs?: number;
  /** Refuse bodies larger than this. */
  maxBytes?: number;
  expectedSha256?: string;
  expectedSizeBytes?: number;
  fetchImpl?: typeof fetch;
}

export interface DownloadResult {
  path: string;
  bytes: number;
  sha256: string;
}

const DEFAULT_TIMEOUT = 60_000;
const DEFAULT_MAX_BYTES = 8 * 1024 * 1024 * 1024;

/**
 * Download a URL to destDir under a random name, verify it, then rename to
 * the final file name chosen by the caller.
 */
export async function downloadFile(
  url: string,
  fileName: string,
  options: DownloadOptions,
): Promise<DownloadResult> {
  const fetchImpl = options.fetchImpl ?? fetch;
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT;
  const maxBytes = options.maxBytes ?? DEFAULT_MAX_BYTES;

  if (!/^https:\/\//i.test(url)) {
    throw new DownloadError("http", "Only https downloads are allowed.");
  }

  const safeName = fileName.replace(/[^A-Za-z0-9._-]/g, "_").slice(0, 120);
  if (!safeName || safeName.startsWith(".")) {
    throw new DownloadError("http", "Invalid destination file name.");
  }

  const tempName = `.sf-dl-${Date.now()}-${randomBytes(6).toString("hex")}.part`;
  const tempPath = path.join(options.destDir, tempName);

  const controller = new AbortController();
  const onOuterAbort = () => controller.abort();
  options.signal?.addEventListener("abort", onOuterAbort, { once: true });
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  let response: Response;
  try {
    response = await fetchImpl(url, {
      signal: controller.signal,
      redirect: "follow",
      headers: { "user-agent": "StableFrame/0.1 (+https://github.com/CoderGnarw/stableframe)" },
    });
  } catch (error) {
    clearTimeout(timer);
    options.signal?.removeEventListener("abort", onOuterAbort);
    if (options.signal?.aborted) throw new DownloadError("aborted", "Download cancelled.");
    if (controller.signal.aborted) throw new DownloadError("timeout", "Download timed out.");
    throw new DownloadError("network", `Network error: ${messageOf(error)}`);
  }

  // The timeout keeps covering body streaming below; the finally block in the
  // streaming section clears it once the download completes or fails.

  if (!response.ok) {
    clearTimeout(timer);
    options.signal?.removeEventListener("abort", onOuterAbort);
    throw new DownloadError("http", `Server responded with ${response.status}.`);
  }

  const contentLength = Number(response.headers.get("content-length"));
  const total = Number.isFinite(contentLength) && contentLength > 0 ? contentLength : null;
  if (total !== null && total > maxBytes) {
    clearTimeout(timer);
    options.signal?.removeEventListener("abort", onOuterAbort);
    throw new DownloadError("too-large", "Download exceeds the allowed size.");
  }

  const hash = createHash("sha256");
  let received = 0;
  let handle: fs.FileHandle | null = null;

  try {
    handle = await fs.open(tempPath, "wx", 0o600);
    const reader = response.body?.getReader();
    if (!reader) throw new DownloadError("network", "Response has no body.");

    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value) {
        received += value.byteLength;
        if (received > maxBytes) {
          throw new DownloadError("too-large", "Download exceeds the allowed size.");
        }
        hash.update(value);
        await handle.write(value);
        options.onProgress?.(received, total);
      }
    }
    await handle.close();
    handle = null;

    const digest = hash.digest("hex");
    if (options.expectedSizeBytes !== undefined && received !== options.expectedSizeBytes) {
      throw new DownloadError(
        "integrity",
        `Size mismatch: expected ${options.expectedSizeBytes} bytes, received ${received}.`,
      );
    }
    if (options.expectedSha256 && digest.toLowerCase() !== options.expectedSha256.toLowerCase()) {
      throw new DownloadError("integrity", "Checksum verification failed. The file was discarded.");
    }

    const finalPath = path.join(options.destDir, safeName);
    await fs.rm(finalPath, { force: true });
    await fs.rename(tempPath, finalPath);
    return { path: finalPath, bytes: received, sha256: digest };
  } catch (error) {
    if (handle) {
      await handle.close().catch(() => undefined);
    }
    await fs.rm(tempPath, { force: true }).catch(() => undefined);
    if (error instanceof DownloadError) throw error;
    if (options.signal?.aborted) throw new DownloadError("aborted", "Download cancelled.");
    if (controller.signal.aborted) throw new DownloadError("timeout", "Download timed out.");
    throw new DownloadError("network", `Download failed: ${messageOf(error)}`);
  } finally {
    clearTimeout(timer);
    options.signal?.removeEventListener("abort", onOuterAbort);
  }
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
