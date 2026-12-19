// Source parsers for update metadata.
// Parsers are pure functions over text returned by documented, trusted
// sources (package managers, launcher CLIs, JSON manifests). They validate
// strictly, never execute content from metadata, and report parse errors
// instead of guessing.

export interface ParsedUpdate {
  name: string;
  publisher?: string;
  installedVersion?: string;
  availableVersion: string;
  sizeBytes?: number;
  releaseDate?: string;
  notes?: string;
  /** Free-form id from the source, for example a package name. */
  sourceId?: string;
}

export interface ParseResult {
  items: ParsedUpdate[];
  errors: string[];
}

const MAX_ITEMS = 500;
const MAX_FIELD = 300;

function clip(value: string): string {
  return value.length > MAX_FIELD ? value.slice(0, MAX_FIELD) : value;
}

function pushError(errors: string[], message: string): void {
  if (errors.length < 20) errors.push(message);
}

/**
 * Documented JSON manifest format used by vendor adapters and demo data:
 * { "updates": [ { "name", "version", "installed?", "publisher?", ... } ] }
 * Unknown fields are ignored. Content is treated as data only.
 */
export function parseJsonManifest(text: string): ParseResult {
  const items: ParsedUpdate[] = [];
  const errors: string[] = [];

  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return { items, errors: ["Manifest is not valid JSON."] };
  }

  const root = parsed as { updates?: unknown };
  if (!root || typeof root !== "object" || !Array.isArray(root.updates)) {
    return { items, errors: ["Manifest must be an object with an 'updates' array."] };
  }

  for (const [index, entry] of root.updates.entries()) {
    if (items.length >= MAX_ITEMS) {
      pushError(errors, `Manifest has more than ${MAX_ITEMS} entries; the rest were ignored.`);
      break;
    }
    if (!entry || typeof entry !== "object") {
      pushError(errors, `Entry ${index} is not an object.`);
      continue;
    }
    const record = entry as Record<string, unknown>;
    const name = typeof record.name === "string" ? record.name.trim() : "";
    const version = typeof record.version === "string" ? record.version.trim() : "";
    if (!name || !version) {
      pushError(errors, `Entry ${index} is missing a name or version.`);
      continue;
    }
    const item: ParsedUpdate = {
      name: clip(name),
      availableVersion: clip(version),
    };
    if (typeof record.installed === "string") item.installedVersion = clip(record.installed);
    if (typeof record.publisher === "string") item.publisher = clip(record.publisher);
    if (typeof record.sizeBytes === "number" && Number.isFinite(record.sizeBytes) && record.sizeBytes >= 0) {
      item.sizeBytes = Math.floor(record.sizeBytes);
    }
    if (typeof record.releaseDate === "string") item.releaseDate = clip(record.releaseDate);
    if (typeof record.notes === "string") item.notes = clip(record.notes);
    if (typeof record.id === "string") item.sourceId = clip(record.id);
    items.push(item);
  }

  return { items, errors };
}

/**
 * Parse `apt list --upgradable` output.
 * Example line: "firefox/stable 120.0.1-1 amd64 [upgradable from: 120.0]"
 */
export function parseAptUpgradable(text: string): ParseResult {
  const items: ParsedUpdate[] = [];
  const errors: string[] = [];
  const lines = text.split(/\r?\n/);

  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("WARNING") || !trimmed.includes("[upgradable from:")) {
      continue;
    }
    const match = /^([^\s/]+)\/(\S+)\s+(\S+)\s+\S+\s+\[upgradable from:\s*([^\]]+)\]$/.exec(trimmed);
    if (!match) {
      pushError(errors, `Could not parse line: ${clip(trimmed)}`);
      continue;
    }
    const [, name, , available, installed] = match;
    items.push({
      name: clip(name ?? ""),
      sourceId: clip(name ?? ""),
      availableVersion: clip(available ?? ""),
      installedVersion: clip((installed ?? "").trim()),
      publisher: clip(name ?? ""),
    });
    if (items.length >= MAX_ITEMS) break;
  }
  return { items, errors };
}

/**
 * Parse `pacman -Qu` output.
 * Example line: "linux 6.7.1.arch1-1 -> 6.7.2.arch1-1"
 */
export function parsePacmanUpdates(text: string): ParseResult {
  const items: ParsedUpdate[] = [];
  const errors: string[] = [];
  for (const line of text.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    const match = /^(\S+)\s+(\S+)\s+->\s+(\S+)$/.exec(trimmed);
    if (!match) {
      pushError(errors, `Could not parse line: ${clip(trimmed)}`);
      continue;
    }
    const [, name, installed, available] = match;
    items.push({
      name: clip(name ?? ""),
      sourceId: clip(name ?? ""),
      installedVersion: clip(installed ?? ""),
      availableVersion: clip(available ?? ""),
    });
    if (items.length >= MAX_ITEMS) break;
  }
  return { items, errors };
}

/**
 * Parse `dnf check-update` output (exit code 100 when updates exist).
 * Example line: "firefox.x86_64 120.0.1-1.fc39 updates"
 */
export function parseDnfUpdates(text: string): ParseResult {
  const items: ParsedUpdate[] = [];
  const errors: string[] = [];
  for (const line of text.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("Last metadata") || trimmed.startsWith("Repository")) continue;
    const match = /^(\S+)\s+(\S+)\s+(\S+)$/.exec(trimmed);
    if (!match) {
      pushError(errors, `Could not parse line: ${clip(trimmed)}`);
      continue;
    }
    const [, name, available, repo] = match;
    if (!name || !available) continue;
    // Skip repository metadata lines such as obsoleting packages lists.
    if (name.includes(":")) continue;
    items.push({
      name: clip(name.split(".")[0] ?? name),
      sourceId: clip(name),
      availableVersion: clip(available),
      publisher: clip(repo ?? ""),
    });
    if (items.length >= MAX_ITEMS) break;
  }
  return { items, errors };
}

/**
 * Parse `flatpak remote-ls --updates` columns output.
 * Example: "org.mozilla.firefox  org.mozilla.firefox  stable  x86_64  120.0.1"
 */
export function parseFlatpakUpdates(text: string): ParseResult {
  const items: ParsedUpdate[] = [];
  const errors: string[] = [];
  for (const line of text.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    const columns = trimmed.split(/\s{2,}|\t/).map((column) => column.trim()).filter(Boolean);
    if (columns.length < 2) continue;
    const ref = columns[0] ?? "";
    // Columns are application, branch, version[, age]. Version sits third
    // when present, otherwise the last column is the version.
    const version =
      columns.length >= 3 ? (columns[2] ?? "") : (columns[columns.length - 1] ?? "");
    if (!ref || !version || ref === "Ref") continue;
    const name = ref.split(".").pop() ?? ref;
    items.push({
      name: clip(name),
      sourceId: clip(ref),
      availableVersion: clip(version),
    });
    if (items.length >= MAX_ITEMS) break;
  }
  return { items, errors };
}

/**
 * Parse `softwareupdate --list` output.
 * Example:
 *   * Label: macOS-15.3-24D60
 *     Title: macOS 15.3, Version: 15.3, Size: 3400.0M, Recommended: YES,
 */
export function parseSoftwareUpdateList(text: string): ParseResult {
  const items: ParsedUpdate[] = [];
  const errors: string[] = [];

  const labelRe = /^\s*\*\s*Label:\s*(.+)$/gm;
  const blockRe =
    /Title:\s*([^,]+),\s*Version:\s*([^,]+),\s*Size:\s*([\d.]+)\s*([KMG])?/gi;

  const labels = [...text.matchAll(labelRe)].map((match) => (match[1] ?? "").trim());
  const blocks = [...text.matchAll(blockRe)];

  if (labels.length === 0 && blocks.length === 0) {
    // "No new software available" is a valid, empty result.
    if (/no new software/i.test(text)) return { items, errors };
    if (text.trim()) pushError(errors, "Could not find any update entries in the output.");
    return { items, errors };
  }

  for (const [index, block] of blocks.entries()) {
    const name = (block[1] ?? "").trim();
    const version = (block[2] ?? "").trim();
    const sizeValue = Number.parseFloat(block[3] ?? "");
    const unit = (block[4] ?? "").toUpperCase();
    if (!name || !version) continue;
    let sizeBytes: number | undefined;
    if (Number.isFinite(sizeValue)) {
      const multiplier = unit === "G" ? 1024 ** 3 : unit === "M" ? 1024 ** 2 : unit === "K" ? 1024 : 1;
      sizeBytes = Math.round(sizeValue * multiplier);
    }
    const item: ParsedUpdate = {
      name: clip(name),
      availableVersion: clip(version),
      sourceId: clip(labels[index] ?? name),
    };
    if (sizeBytes !== undefined) item.sizeBytes = sizeBytes;
    items.push(item);
    if (items.length >= MAX_ITEMS) break;
  }

  return { items, errors };
}

/**
 * Parse `winget list --upgrade` table output.
 * Columns are separated by two or more spaces. Lines that do not yield a
 * name plus a version are reported as errors rather than guessed.
 */
export function parseWingetUpgradeTable(text: string): ParseResult {
  const items: ParsedUpdate[] = [];
  const errors: string[] = [];
  for (const line of text.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || /^-/.test(trimmed)) continue;
    const columns = trimmed.split(/\s{2,}/).map((column) => column.trim()).filter(Boolean);
    if (columns.length === 0) continue;
    if (/^(Name|---)$/i.test(columns[0] ?? "")) continue;
    // Expected: Name, Id, Version, Available, Source
    if (columns.length < 4) {
      if (columns.length >= 2) pushError(errors, `Could not parse line: ${clip(trimmed)}`);
      continue;
    }
    const name = columns[0] ?? "";
    const id = columns[1] ?? "";
    const installed = columns[2] ?? "";
    const available = columns[3] ?? "";
    items.push({
      name: clip(name),
      sourceId: clip(id),
      installedVersion: clip(installed),
      availableVersion: clip(available),
    });
    if (items.length >= MAX_ITEMS) break;
  }
  return { items, errors };
}
