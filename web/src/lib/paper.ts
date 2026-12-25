import { matchesHash, readSubmission, regularText } from "./integrity";
import fs from "node:fs";
import path from "node:path";

export type ExportFormat =
  | "latex"
  | "bibtex"
  | "ecsv"
  | "votable"
  | "provenance"
  | "calibration"
  | "submission-bibtex"
  | "rnaas"
  | "zenodo"
  | "publishable-ecsv"
  | "publishable-votable"
  | "excluded"
  | "checksums";

export interface ExportSpec {
  format: ExportFormat;
  subdir: "paper" | "submission";
  filename: string;
  downloadName: string;
  contentType: string;
}

export const EXPORT_ALLOWLIST: Record<ExportFormat, ExportSpec> = {
  latex: {
    format: "latex",
    subdir: "paper",
    filename: "discoveries_table.tex",
    downloadName: "starbuster_discoveries.tex",
    contentType: "application/x-tex; charset=utf-8",
  },
  bibtex: {
    format: "bibtex",
    subdir: "paper",
    filename: "references.bib",
    downloadName: "starbuster_references.bib",
    contentType: "application/x-bibtex; charset=utf-8",
  },
  ecsv: {
    format: "ecsv",
    subdir: "paper",
    filename: "discoveries.ecsv",
    downloadName: "starbuster_discoveries.ecsv",
    contentType: "text/plain; charset=utf-8",
  },
  votable: {
    format: "votable",
    subdir: "paper",
    filename: "discoveries.vot",
    downloadName: "starbuster_discoveries.vot",
    contentType: "application/x-votable+xml; charset=utf-8",
  },
  provenance: {
    format: "provenance",
    subdir: "paper",
    filename: "provenance.json",
    downloadName: "starbuster_provenance.json",
    contentType: "application/json; charset=utf-8",
  },
  calibration: {
    format: "calibration",
    subdir: "paper",
    filename: "calibration.json",
    downloadName: "starbuster_calibration.json",
    contentType: "application/json; charset=utf-8",
  },
  "submission-bibtex": {
    format: "submission-bibtex",
    subdir: "submission",
    filename: "references.bib",
    downloadName: "references.bib",
    contentType: "application/x-bibtex; charset=utf-8",
  },
  rnaas: {
    format: "rnaas",
    subdir: "submission",
    filename: "manuscript_rnaas.tex",
    downloadName: "manuscript_rnaas.tex",
    contentType: "application/x-tex; charset=utf-8",
  },
  zenodo: {
    format: "zenodo",
    subdir: "submission",
    filename: ".zenodo.json",
    downloadName: "starbuster_zenodo.json",
    contentType: "application/json; charset=utf-8",
  },
  "publishable-ecsv": {
    format: "publishable-ecsv",
    subdir: "submission",
    filename: "catalog_publishable.ecsv",
    downloadName: "catalog_publishable.ecsv",
    contentType: "text/plain; charset=utf-8",
  },
  "publishable-votable": {
    format: "publishable-votable",
    subdir: "submission",
    filename: "catalog_publishable.vot",
    downloadName: "catalog_publishable.vot",
    contentType: "application/x-votable+xml; charset=utf-8",
  },
  excluded: {
    format: "excluded",
    subdir: "submission",
    filename: "excluded_systems.json",
    downloadName: "excluded_systems.json",
    contentType: "application/json; charset=utf-8",
  },
  checksums: {
    format: "checksums",
    subdir: "submission",
    filename: "SHA256SUMS.txt",
    downloadName: "SHA256SUMS.txt",
    contentType: "text/plain; charset=utf-8",
  },
};

export function isExportFormat(value: string): value is ExportFormat {
  return Object.prototype.hasOwnProperty.call(EXPORT_ALLOWLIST, value);
}

function resolveRepoDir(relSegments: string[]): string {
  const candidates = [
    path.resolve(process.cwd(), "..", ...relSegments),
    path.resolve(process.cwd(), ...relSegments),
  ];
  for (const dir of candidates) {
    if (fs.existsSync(dir)) {
      return dir;
    }
  }
  return candidates[0];
}

export function resolvePaperDir(): string {
  return resolveRepoDir(["results", "paper"]);
}

export function resolveSubmissionDir(): string {
  return resolveRepoDir(["results", "submission"]);
}

export function readPaperArtifact(
  format: ExportFormat
): { spec: ExportSpec; content: string } | null {
  const spec = EXPORT_ALLOWLIST[format];
  const baseDir =
    spec.subdir === "submission" ? resolveSubmissionDir() : resolvePaperDir();
  const content = spec.subdir === "submission"
    ? readSubmission(baseDir, spec.filename)
    : readScreeningFile(baseDir, spec.filename);
  return content === null ? null : { spec, content };
}

function readScreeningFile(dir: string, name: string): string | null {
  const content = regularText(dir, name);
  if (content === null || name === "provenance.json" || name === "calibration.json") return content;
  const provenance = regularText(dir, "provenance.json");
  if (!provenance) return null;
  try {
    const hashes = JSON.parse(provenance)?.metadata?.artifact_sha256;
    // Older screening archives predate the digest index.
    return hashes === undefined || matchesHash(content, hashes?.[name]) ? content : null;
  } catch (error) {
    if (error instanceof SyntaxError) return null;
    throw error;
  }
}

function parsePythonJsonSafe(rawText: string): Record<string, unknown> {
  const sanitized = rawText
    .replace(/"source_id"\s*:\s*(\d+)/g, '"source_id": "$1"')
    .replace(/:\s*(-?Infinity|NaN)\b/g, (_, token: string) => `: "${token}"`);
  return JSON.parse(sanitized) as Record<string, unknown>;
}

export function loadCalibrationJson(): Record<string, unknown> | null {
  const artifact = readPaperArtifact("calibration");
  if (!artifact) return null;
  try {
    return parsePythonJsonSafe(artifact.content);
  } catch {
    return null;
  }
}

export function loadProvenanceJson(): Record<string, unknown> | null {
  const artifact = readPaperArtifact("provenance");
  if (!artifact) return null;
  try {
    return parsePythonJsonSafe(artifact.content);
  } catch {
    return null;
  }
}

export function loadMethodsSummaryMd(): string | null {
  return readScreeningFile(resolvePaperDir(), "methods_summary.md");
}

export function loadExcludedSystemsJson(): Record<string, unknown> | null {
  const artifact = readPaperArtifact("excluded");
  if (!artifact) return null;
  try {
    const payload = parsePythonJsonSafe(artifact.content);
    const { n_total_vetted: total, n_excluded: rejected, n_publishable: kept, excluded } = payload;
    if (![total, rejected, kept].every((n) => Number.isSafeInteger(n) && Number(n) >= 0) ||
        total !== Number(rejected) + Number(kept) || !Array.isArray(excluded) ||
        excluded.length !== rejected || !excluded.every((row) =>
          typeof row?.source_id === "string" && /^\d+$/.test(row.source_id))) return null;
    return payload;
  } catch (error) {
    if (error instanceof SyntaxError || error instanceof TypeError) return null;
    throw error;
  }
}

export function loadZenodoJson(): Record<string, unknown> | null {
  const artifact = readPaperArtifact("zenodo");
  if (!artifact) return null;
  try {
    return parsePythonJsonSafe(artifact.content);
  } catch {
    return null;
  }
}
