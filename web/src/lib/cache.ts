import fs from "node:fs";
import path from "node:path";

interface CacheEntry<T> {
  signature: string;
  value: T;
}

const MAX_CACHE_ENTRIES = 512;
const cacheStore = new Map<string, CacheEntry<unknown>>();

export function statSignature(stat: fs.Stats): string {
  return `${stat.mtimeMs}:${stat.size}:${stat.ino}`;
}

export function clearFileCache(): void {
  cacheStore.clear();
}

export function invalidateCacheKey(cacheKey: string): void {
  cacheStore.delete(cacheKey);
}

export function memoizeBySignature<T>(
  cacheKey: string,
  signature: string,
  loader: () => T
): T {
  const existing = cacheStore.get(cacheKey);
  if (existing && existing.signature === signature) {
    return existing.value as T;
  }
  const value = loader();
  if (cacheStore.size >= MAX_CACHE_ENTRIES && !cacheStore.has(cacheKey)) {
    const oldestKey = cacheStore.keys().next().value;
    if (oldestKey !== undefined) {
      cacheStore.delete(oldestKey);
    }
  }
  cacheStore.set(cacheKey, { signature, value });
  return value;
}

export type RegularFileCheckResult =
  | { ok: true; absPath: string; stat: fs.Stats; signature: string }
  | { ok: false; error: "missing" | "invalid" };

/**
 * Resolve a relative path under baseDir and confirm it is a regular file
 * with no symlinks on the target or intermediate path components inside baseDir.
 */
export function validateRegularFileInDir(
  baseDir: string,
  relPath: string
): RegularFileCheckResult {
  if (
    !relPath ||
    relPath.includes("\0") ||
    relPath.includes("\\") ||
    path.isAbsolute(relPath)
  ) {
    return { ok: false, error: "invalid" };
  }

  const segments = relPath.split("/");
  if (segments.some((seg) => seg === "" || seg === "." || seg === "..")) {
    return { ok: false, error: "invalid" };
  }

  let realBase: string;
  try {
    realBase = fs.realpathSync(baseDir);
  } catch (error) {
    if (error instanceof Error && "code" in error && error.code === "ENOENT") {
      return { ok: false, error: "missing" };
    }
    return { ok: false, error: "invalid" };
  }

  const candidate = path.resolve(realBase, ...segments);
  if (!candidate.startsWith(realBase + path.sep)) {
    return { ok: false, error: "invalid" };
  }

  let lstat: fs.Stats;
  try {
    lstat = fs.lstatSync(candidate);
  } catch (error) {
    if (error instanceof Error && "code" in error && error.code === "ENOENT") {
      return { ok: false, error: "missing" };
    }
    return { ok: false, error: "invalid" };
  }

  if (lstat.isSymbolicLink() || !lstat.isFile()) {
    return { ok: false, error: "invalid" };
  }

  let realTarget: string;
  try {
    realTarget = fs.realpathSync(candidate);
  } catch {
    return { ok: false, error: "invalid" };
  }

  if (realTarget !== candidate || !realTarget.startsWith(realBase + path.sep)) {
    return { ok: false, error: "invalid" };
  }

  return {
    ok: true,
    absPath: realTarget,
    stat: lstat,
    signature: statSignature(lstat),
  };
}

export type MemoizedFileResult<T> =
  | { ok: true; value: T; signature: string; absPath: string }
  | { ok: false; error: "missing" | "invalid" };

export function memoizeRegularFile<T>(
  baseDir: string,
  relPath: string,
  cacheKeyPrefix: string,
  loader: (absPath: string) => T
): MemoizedFileResult<T> {
  const checked = validateRegularFileInDir(baseDir, relPath);
  if (!checked.ok) {
    return checked;
  }
  const cacheKey = `${cacheKeyPrefix}:${checked.absPath}`;
  const value = memoizeBySignature(cacheKey, checked.signature, () =>
    loader(checked.absPath)
  );
  return {
    ok: true,
    value,
    signature: checked.signature,
    absPath: checked.absPath,
  };
}
