// Minimal Valve VDF parsing for Steam app manifests.
// Only the keys StableFrame needs are read: appid, name, StateFlags,
// SizeOnDisk. Values are treated as data, never executed.

export interface SteamAppManifest {
  appid: string;
  name: string;
  stateFlags: number;
  sizeOnDisk: number;
}

/**
 * Parse a flat VDF document into nested objects.
 * Supports quoted strings and braces, which covers appmanifest and
 * libraryfolders files.
 */
export function parseVdf(text: string): Record<string, unknown> {
  let index = 0;
  const root: Record<string, unknown> = {};
  const stack: Record<string, unknown>[] = [root];

  const skipWs = () => {
    while (index < text.length && /\s/.test(text[index] as string)) index += 1;
  };

  const readToken = (): string => {
    skipWs();
    if (text[index] === '"') {
      index += 1;
      let value = "";
      while (index < text.length) {
        const char = text[index] as string;
        if (char === "\\" && index + 1 < text.length) {
          value += text[index + 1];
          index += 2;
          continue;
        }
        if (char === '"') {
          index += 1;
          break;
        }
        value += char;
        index += 1;
      }
      return value;
    }
    const start = index;
    while (index < text.length && !/[\s{}"]/.test(text[index] as string)) index += 1;
    return text.slice(start, index);
  };

  for (;;) {
    skipWs();
    if (index >= text.length) break;
    const char = text[index] as string;
    if (char === "}") {
      index += 1;
      if (stack.length > 1) stack.pop();
      continue;
    }
    if (char === "{") {
      index += 1;
      continue;
    }
    const key = readToken();
    if (!key) break;
    skipWs();
    if (text[index] === "{") {
      index += 1;
      const child: Record<string, unknown> = {};
      const parent = stack[stack.length - 1] as Record<string, unknown>;
      parent[key] = child;
      stack.push(child);
    } else {
      const value = readToken();
      const parent = stack[stack.length - 1] as Record<string, unknown>;
      parent[key] = value;
    }
  }

  return root;
}

/**
 * Extract app entries from an appmanifest_*.acf file.
 * StateFlags bit 0x02 means an update is required; bit 0x04 means fully
 * installed. Returns null when the file does not look like a manifest.
 */
export function parseAppManifest(text: string): SteamAppManifest | null {
  const root = parseVdf(text);
  const appState = (root.AppState ?? root.appstate) as Record<string, unknown> | undefined;
  if (!appState || typeof appState !== "object") return null;

  const appid = String(appState.appid ?? appState.appID ?? "");
  const name = String(appState.name ?? "");
  if (!appid || !name) return null;

  const stateFlags = Number.parseInt(String(appState.StateFlags ?? "0"), 10) || 0;
  const sizeOnDisk = Number.parseInt(String(appState.SizeOnDisk ?? "0"), 10) || 0;
  return { appid, name, stateFlags, sizeOnDisk };
}

/** Extract library root paths from libraryfolders.vdf. */
export function parseLibraryFolders(text: string): string[] {
  const root = parseVdf(text);
  const folders = (root.libraryfolders ?? root.LibraryFolders) as Record<string, unknown> | undefined;
  if (!folders) return [];
  const paths: string[] = [];
  for (const [key, value] of Object.entries(folders)) {
    if (!/^\d+$/.test(key)) continue;
    if (typeof value === "string") {
      paths.push(value);
    } else if (value && typeof value === "object") {
      const pathValue = (value as Record<string, unknown>).path;
      if (typeof pathValue === "string") paths.push(pathValue);
    }
  }
  return paths;
}

export interface SteamLibrary {
  root: string;
  manifests: SteamAppManifest[];
}

export function steamUpdateAvailable(manifest: SteamAppManifest): boolean {
  return (manifest.stateFlags & 0x02) !== 0;
}
