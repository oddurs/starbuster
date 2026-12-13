import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";

// Read once and serve the checked bytes. Filenames always come from the application.
export function regularText(dir: string, name: string): string | null {
  const file = path.resolve(dir, name);
  try {
    if (path.dirname(file) !== path.resolve(dir) || fs.realpathSync(file) !== file ||
        !fs.lstatSync(file).isFile()) return null;
    return fs.readFileSync(file, "utf8");
  } catch (error) {
    if (error instanceof Error && "code" in error) return null;
    throw error;
  }
}

export function matchesHash(content: string, hash: unknown): boolean {
  return createHash("sha256").update(content).digest("hex") === hash;
}

export function readDraft(dir: string, sourceId: string, hash: string) {
  const rawManifest = regularText(dir, "manifest.json");
  if (!rawManifest || !/^[0-9a-f]{64}$/.test(hash)) return null;
  try {
    const manifest = JSON.parse(rawManifest);
    if (manifest?.status !== "DRAFT_UNSUBMITTED" || manifest.schema_version !== 1 ||
        manifest.source_id !== sourceId || manifest.dossier_sha256 !== hash ||
        manifest.files?.["evidence.json"] !== hash) return null;
    const files: Record<string, string> = {};
    for (const name of ["evidence.json", "manuscript.md", "manuscript.tex", "claim-ledger.json", "references.json"]) {
      const content = regularText(dir, name);
      if (!content || !matchesHash(content, manifest.files[name])) return null;
      files[name] = content;
    }
    const evidence = JSON.parse(files["evidence.json"]);
    const ledger = JSON.parse(files["claim-ledger.json"]);
    const references = JSON.parse(files["references.json"]);
    if (typeof manifest.policy_sha256 !== "string" || !/^[0-9a-f]{64}$/.test(manifest.policy_sha256) ||
        evidence?.source_id !== sourceId || evidence.qualification?.policy_sha256 !== manifest.policy_sha256 ||
        evidence.qualification?.status !== "READY" || ledger?.source_id !== sourceId ||
        ledger.dossier_sha256 !== hash || !Array.isArray(ledger.facts) ||
        !ledger.facts.every((fact: {pointer?: string}) => typeof fact?.pointer === "string") ||
        typeof ledger.claim_scope !== "string" ||
        ![ledger.allowed_claims, ledger.prohibited_claims, ledger.submission_blockers].every((list) => Array.isArray(list) && list.every((claim) => typeof claim === "string")) ||
        !Array.isArray(references) || !references.every((ref) => typeof ref?.title === "string" && typeof ref.url === "string" && ref.url.startsWith("https://"))) return null;
    return { content: files["manuscript.md"], ledger, references, policy: manifest.policy_sha256 };
  } catch (error) {
    if (error instanceof SyntaxError) return null;
    throw error;
  }
}

const SUBMISSION_FILES = [
  ".zenodo.json", "catalog_publishable.ecsv", "catalog_publishable.vot",
  "excluded_systems.json", "manuscript_rnaas.tex", "references.bib",
];

export function readSubmission(dir: string, requested: string): string | null {
  const manifest = regularText(dir, "SHA256SUMS.txt");
  if (!manifest) return null;
  const lines = manifest.trimEnd().split(/\r?\n/);
  if (lines.length !== SUBMISSION_FILES.length) return null;
  let result = requested === "SHA256SUMS.txt" ? manifest : null;
  for (const name of SUBMISSION_FILES) {
    const line = lines.find((entry) => entry.slice(64) === "  " + name);
    const content = regularText(dir, name);
    if (!line || content === null || !matchesHash(content, line.slice(0, 64))) return null;
    if (name === requested) result = content;
  }
  return result;
}
