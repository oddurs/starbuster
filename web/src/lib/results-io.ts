import fs from "node:fs";
import path from "node:path";

const SOURCE_ID_REGEX = /^\d+$/;

export function resolveResultsDir(): string {
  const candidates = [
    path.resolve(process.cwd(), "..", "results"),
    path.resolve(process.cwd(), "results"),
  ];
  for (const dir of candidates) {
    if (fs.existsSync(path.join(dir, "discoveries.json"))) {
      return dir;
    }
  }
  return candidates[0];
}

export function isValidSourceId(sourceId: string): boolean {
  return SOURCE_ID_REGEX.test(sourceId);
}

export function parsePythonJson(rawText: string): Record<string, unknown> {
  // Preserve 64-bit Gaia DR4 source_id integers without IEEE-754 precision loss.
  let sanitized = rawText.replace(/"source_id"\s*:\s*(\d+)/g, '"source_id": "$1"');
  // Convert Python's non-standard JSON Infinity/NaN literals into explicit strings.
  if (sanitized.includes("Infinity") || sanitized.includes("NaN")) {
    sanitized = sanitized.replace(
      /:\s*(-?Infinity|NaN)\b/g,
      (_, token: string) => `: "${token}"`
    );
  }
  return JSON.parse(sanitized) as Record<string, unknown>;
}
