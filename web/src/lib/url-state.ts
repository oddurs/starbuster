"use client";

/**
 * Lightweight client-side URL query-parameter helpers.
 *
 * Components hydrate initial state from `window.location.search` inside a
 * `useEffect` (zero SSR hydration mismatch) and persist filter updates via
 * `window.history.replaceState` (zero Next.js router refetch), preserving
 * unrelated query parameters owned by sibling components on the same route
 * as well as any `#hash` fragment.
 */

export function readUrlParams(): URLSearchParams | null {
  if (typeof window === "undefined") return null;
  return new URLSearchParams(window.location.search);
}

export function readStringParam(
  params: URLSearchParams,
  key: string,
  fallback = ""
): string {
  const value = params.get(key);
  return value === null ? fallback : value;
}

export function readEnumParam<T extends string>(
  params: URLSearchParams,
  key: string,
  allowed: readonly T[],
  fallback: T
): T {
  const raw = params.get(key);
  if (raw === null) return fallback;
  if ((allowed as readonly string[]).includes(raw)) {
    return raw as T;
  }
  const lower = raw.toLowerCase();
  const match = allowed.find((item) => item.toLowerCase() === lower);
  return match ?? fallback;
}

export function readBoolParam(
  params: URLSearchParams,
  key: string,
  fallback = false
): boolean {
  const raw = params.get(key);
  if (raw === null) return fallback;
  const norm = raw.trim().toLowerCase();
  if (norm === "1" || norm === "true" || norm === "yes") return true;
  if (norm === "0" || norm === "false" || norm === "no") return false;
  return fallback;
}

export function syncUrlParams(
  updates: Record<string, string | null | undefined>,
  defaults: Record<string, string> = {}
): void {
  if (typeof window === "undefined") return;
  const url = new URL(window.location.href);
  const params = url.searchParams;

  for (const [key, rawValue] of Object.entries(updates)) {
    const value = rawValue ?? "";
    const defaultVal = defaults[key] ?? "";
    if (!value || value === defaultVal) {
      params.delete(key);
    } else {
      params.set(key, value);
    }
  }

  const nextSearch = params.toString();
  const nextHref = `${url.pathname}${nextSearch ? `?${nextSearch}` : ""}${url.hash}`;
  const currentHref = `${window.location.pathname}${window.location.search}${window.location.hash}`;
  if (nextHref !== currentHref) {
    window.history.replaceState(window.history.state, "", nextHref);
  }
}
