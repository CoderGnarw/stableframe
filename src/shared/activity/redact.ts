// Activity log redaction.
// The activity log records what StableFrame did, never file contents,
// credentials, or unnecessary device identifiers. Everything that enters the
// log passes through here.

const MAX_TITLE = 120;
const MAX_DETAIL = 240;

const EMAIL_RE = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;
const LONG_HEX_RE = /\b[0-9a-fA-F]{32,}\b/g;
const TOKENISH_RE = /\b(?:token|secret|password|apikey|api_key|authorization)["'=:\s]+[^\s",;]+/gi;
const SERIAL_RE = /\b(?:serial|uuid|guid)["'=:\s]+[^\s",;]+/gi;

/** Replace a home directory prefix with a tilde. */
export function redactPath(path: string, homeDir?: string): string {
  let result = path;
  if (homeDir && homeDir.length > 1) {
    const normalizedHome = homeDir.replace(/\\/g, "/").replace(/\/+$/, "");
    result = result.replace(new RegExp(`^${escapeRegExp(normalizedHome)}`, "i"), "~");
    const windowsHome = normalizedHome.split("/").pop();
    if (windowsHome && /^[A-Za-z]:/.test(path)) {
      result = result.replace(new RegExp(`([A-Za-z]:/Users/|/Users/)${escapeRegExp(windowsHome)}`, "i"), "$1~");
    }
  }
  return result;
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** Strip likely secrets and personal identifiers from free text. */
export function redactText(text: string): string {
  return text
    .replace(TOKENISH_RE, "[redacted]")
    .replace(SERIAL_RE, "[redacted]")
    .replace(EMAIL_RE, "[email]")
    .replace(LONG_HEX_RE, "[hash]");
}

export function clipText(text: string, max: number): string {
  const clean = text.replace(/\s+/g, " ").trim();
  return clean.length > max ? `${clean.slice(0, Math.max(0, max - 1))}…` : clean;
}

/** Prepare a title for the activity log. */
export function safeTitle(title: string): string {
  return clipText(redactText(title), MAX_TITLE);
}

/** Prepare a detail line for the activity log. */
export function safeDetail(detail: string, homeDir?: string): string {
  return clipText(redactText(redactPath(detail, homeDir)), MAX_DETAIL);
}

/** True when a string looks like it contains raw file contents (multi-line bodies). */
export function looksLikeFileContent(value: string): boolean {
  const lines = value.split(/\r?\n/).filter((line) => line.trim().length > 0);
  return lines.length > 2;
}
