export type CitationCommand = "citep" | "citet" | "cite";

export interface ParsedBibEntry {
  key: string;
  entryType: string;
  /** Short in-text citation author label (e.g., "Gaia Collaboration", "Halbwachs et al.", "Golub & Pereyra"). */
  shortAuthor: string;
  /** Formatted display author string for bibliography entries. */
  authors: string;
  /** Individual cleaned author display names. */
  authorList: string[];
  title: string;
  year: string;
  /** Year label disambiguated with a/b/c when multiple entries share shortAuthor and year. */
  citationYear: string;
  journal: string | null;
  booktitle: string | null;
  howpublished: string | null;
  volume: string | null;
  number: string | null;
  pages: string | null;
  doi: string | null;
  eprint: string | null;
  archivePrefix: string | null;
  url: string | null;
  note: string | null;
  /** Preferred canonical link: DOI -> arXiv -> verified http(s) URL. */
  resolvedUrl: string | null;
  /** Plain-text bibliography string for fallback Markdown and accessibility. */
  formattedReference: string;
  /** DOM anchor ID (`ref-${key}`) targeted by in-text citation links. */
  domId: string;
}

export interface ResolvedCitationItem {
  key: string;
  label: string;
  href: string;
  entry: ParsedBibEntry | null;
}

export interface ResolvedCitation {
  command: CitationCommand;
  prefix: string;
  suffix: string;
  items: ResolvedCitationItem[];
  plainText: string;
}

const ACCENT_MAPS: Record<string, Record<string, string>> = {
  "'": {
    a: "á",
    e: "é",
    i: "í",
    o: "ó",
    u: "ú",
    y: "ý",
    c: "ć",
    n: "ń",
    s: "ś",
    z: "ź",
    A: "Á",
    E: "É",
    I: "Í",
    O: "Ó",
    U: "Ú",
    Y: "Ý",
    C: "Ć",
    N: "Ń",
    S: "Ś",
    Z: "Ź",
  },
  "`": {
    a: "à",
    e: "è",
    i: "ì",
    o: "ò",
    u: "ù",
    A: "À",
    E: "È",
    I: "Ì",
    O: "Ò",
    U: "Ù",
  },
  '"': {
    a: "ä",
    e: "ë",
    i: "ï",
    o: "ö",
    u: "ü",
    y: "ÿ",
    A: "Ä",
    E: "Ë",
    I: "Ï",
    O: "Ö",
    U: "Ü",
    Y: "Ÿ",
  },
  "^": {
    a: "â",
    e: "ê",
    i: "î",
    o: "ô",
    u: "û",
    A: "Â",
    E: "Ê",
    I: "Î",
    O: "Ô",
    U: "Û",
  },
  "~": {
    a: "ã",
    n: "ñ",
    o: "õ",
    A: "Ã",
    N: "Ñ",
    O: "Õ",
  },
  c: {
    c: "ç",
    C: "Ç",
    s: "ş",
    S: "Ş",
  },
  v: {
    c: "č",
    C: "Č",
    s: "š",
    S: "Š",
    z: "ž",
    Z: "Ž",
    r: "ř",
    R: "Ř",
    e: "ě",
    E: "Ě",
  },
  "=": {
    a: "ā",
    e: "ē",
    i: "ī",
    o: "ō",
    u: "ū",
    A: "Ā",
    E: "Ē",
    I: "Ī",
    O: "Ō",
    U: "Ū",
  },
  r: {
    a: "å",
    A: "Å",
    u: "ů",
    U: "Ů",
  },
};

const NAME_PARTICLES = new Set([
  "da",
  "de",
  "del",
  "della",
  "der",
  "di",
  "du",
  "la",
  "le",
  "van",
  "von",
]);

function applyAccent(command: string, letter: string): string {
  const normalizedLetter = letter === "\\i" ? "i" : letter === "\\j" ? "j" : letter;
  return ACCENT_MAPS[command]?.[normalizedLetter] ?? normalizedLetter;
}

/**
 * Decode LaTeX accents, punctuation, escaped symbols, and protective BibTeX
 * braces into clean UTF-8 text.
 */
export function cleanBibtexLatex(raw: string): string {
  if (!raw) return "";
  let text = raw;

  // Braced accents: {\'e}, {\'{e}}, {\"o}, {\~n}, {\c{c}}, {\v{s}}, etc.
  text = text.replace(
    /\{\\(['`"^~])\{?(\\i|\\j|[A-Za-z])\}?\}/g,
    (_, cmd: string, ch: string) => applyAccent(cmd, ch)
  );
  text = text.replace(
    /\{\\([cvr=])(?:\s+|\{)(\\i|\\j|[A-Za-z])\}?\}/g,
    (_, cmd: string, ch: string) => applyAccent(cmd, ch)
  );

  // Unbraced accents: \'e, \'{e}, \`e, \"u, \~n, \c{c}, \v{s}
  text = text.replace(
    /\\(['`"^~])\{?(\\i|\\j|[A-Za-z])\}?/g,
    (_, cmd: string, ch: string) => applyAccent(cmd, ch)
  );
  text = text.replace(
    /\\([cvr=])\{(\\i|\\j|[A-Za-z])\}/g,
    (_, cmd: string, ch: string) => applyAccent(cmd, ch)
  );

  // Special European letters and ligatures.
  text = text
    .replace(/\{\\aa\}|\\aa\b/g, "å")
    .replace(/\{\\AA\}|\\AA\b/g, "Å")
    .replace(/\{\\ae\}|\\ae\b/g, "æ")
    .replace(/\{\\AE\}|\\AE\b/g, "Æ")
    .replace(/\{\\oe\}|\\oe\b/g, "œ")
    .replace(/\{\\OE\}|\\OE\b/g, "Œ")
    .replace(/\{\\o\}|\\o\b/g, "ø")
    .replace(/\{\\O\}|\\O\b/g, "Ø")
    .replace(/\{\\l\}|\\l\b/g, "ł")
    .replace(/\{\\L\}|\\L\b/g, "Ł")
    .replace(/\{\\ss\}|\\ss\b/g, "ß");

  // Preserve literal escaped braces via sentinels while stripping protective braces.
  const OPEN_BRACE = "\uE000";
  const CLOSE_BRACE = "\uE001";
  text = text
    .replace(/\\\{/g, OPEN_BRACE)
    .replace(/\\\}/g, CLOSE_BRACE)
    .replace(/\\&/g, "&")
    .replace(/\\%/g, "%")
    .replace(/\\_/g, "_")
    .replace(/\\\$/g, "$")
    .replace(/\\#/g, "#")
    .replace(/\\,/g, " ")
    .replace(/~/g, " ")
    .replace(/---/g, "—")
    .replace(/--/g, "–")
    .replace(/[{}]/g, "")
    .replaceAll(OPEN_BRACE, "{")
    .replaceAll(CLOSE_BRACE, "}")
    .replace(/\s+/g, " ")
    .trim();

  return text;
}

function isTopLevelWrappedInBraces(raw: string): boolean {
  const trimmed = raw.trim();
  if (!trimmed.startsWith("{") || !trimmed.endsWith("}")) return false;
  let depth = 0;
  for (let i = 0; i < trimmed.length; i += 1) {
    const ch = trimmed[i];
    if (ch === "\\" && i + 1 < trimmed.length) {
      i += 1;
      continue;
    }
    if (ch === "{") depth += 1;
    else if (ch === "}") {
      depth -= 1;
      if (depth === 0 && i < trimmed.length - 1) {
        return false;
      }
    }
  }
  return depth === 0;
}

function splitTopLevelAuthors(raw: string): string[] {
  const parts: string[] = [];
  let depth = 0;
  let start = 0;
  let i = 0;

  while (i < raw.length) {
    const ch = raw[i];
    if (ch === "\\" && i + 1 < raw.length) {
      i += 2;
      continue;
    }
    if (ch === "{") {
      depth += 1;
      i += 1;
      continue;
    }
    if (ch === "}") {
      depth = Math.max(0, depth - 1);
      i += 1;
      continue;
    }
    if (depth === 0) {
      const rest = raw.slice(i);
      const andMatch = rest.match(/^\s+and\s+/i);
      if (andMatch) {
        const piece = raw.slice(start, i).trim();
        if (piece) parts.push(piece);
        i += andMatch[0].length;
        start = i;
        continue;
      }
    }
    i += 1;
  }

  const tail = raw.slice(start).trim();
  if (tail) parts.push(tail);
  return parts;
}

function findTopLevelComma(raw: string): number {
  let depth = 0;
  for (let i = 0; i < raw.length; i += 1) {
    const ch = raw[i];
    if (ch === "\\" && i + 1 < raw.length) {
      i += 1;
      continue;
    }
    if (ch === "{") depth += 1;
    else if (ch === "}") depth = Math.max(0, depth - 1);
    else if (ch === "," && depth === 0) return i;
  }
  return -1;
}

interface ParsedAuthorAtom {
  display: string;
  surname: string;
  isCorporate: boolean;
}

function parseSingleAuthor(raw: string): ParsedAuthorAtom | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;

  if (isTopLevelWrappedInBraces(trimmed)) {
    const corporate = cleanBibtexLatex(trimmed);
    if (!corporate) return null;
    return {
      display: corporate,
      surname: corporate,
      isCorporate: true,
    };
  }

  const commaIdx = findTopLevelComma(trimmed);
  if (commaIdx !== -1) {
    const family = cleanBibtexLatex(trimmed.slice(0, commaIdx));
    const given = cleanBibtexLatex(trimmed.slice(commaIdx + 1));
    if (!family && !given) return null;
    const display = given ? `${family}, ${given}` : family;
    return {
      display,
      surname: family || given,
      isCorporate: false,
    };
  }

  const cleaned = cleanBibtexLatex(trimmed);
  if (!cleaned) return null;
  const tokens = cleaned.split(/\s+/);
  if (tokens.length === 1) {
    return { display: cleaned, surname: cleaned, isCorporate: false };
  }

  let surnameStart = tokens.length - 1;
  while (
    surnameStart > 1 &&
    NAME_PARTICLES.has(tokens[surnameStart - 1].toLowerCase())
  ) {
    surnameStart -= 1;
  }
  const surname = tokens.slice(surnameStart).join(" ");
  const given = tokens.slice(0, surnameStart).join(" ");
  return {
    display: given ? `${surname}, ${given}` : surname,
    surname,
    isCorporate: false,
  };
}

function parseBibtexAuthors(raw: string): {
  shortAuthor: string;
  authors: string;
  authorList: string[];
} {
  const rawParts = splitTopLevelAuthors(raw);
  let hasOthers = false;
  const parsed: ParsedAuthorAtom[] = [];

  for (const part of rawParts) {
    if (part.trim().toLowerCase() === "others") {
      hasOthers = true;
      continue;
    }
    const atom = parseSingleAuthor(part);
    if (atom) parsed.push(atom);
  }

  if (parsed.length === 0) {
    return { shortAuthor: "", authors: "", authorList: [] };
  }

  const authorList = parsed.map((a) => a.display);
  const first = parsed[0];

  let shortAuthor: string;
  if (first.isCorporate) {
    shortAuthor = first.surname;
  } else if (parsed.length === 1 && !hasOthers) {
    shortAuthor = first.surname;
  } else if (parsed.length === 2 && !hasOthers) {
    shortAuthor = `${parsed[0].surname} & ${parsed[1].surname}`;
  } else {
    shortAuthor = `${first.surname} et al.`;
  }

  let authors: string;
  if (hasOthers) {
    const shown = authorList.slice(0, 5);
    authors = `${shown.join("; ")}; et al.`;
  } else if (authorList.length === 1) {
    authors = authorList[0];
  } else if (authorList.length === 2) {
    authors = `${authorList[0]} & ${authorList[1]}`;
  } else if (authorList.length <= 5) {
    authors = `${authorList.slice(0, -1).join("; ")}; & ${authorList[authorList.length - 1]}`;
  } else {
    authors = `${authorList.slice(0, 5).join("; ")}; et al.`;
  }

  return { shortAuthor, authors, authorList };
}

function sanitizeSafeHttpUrl(raw: string | null): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed.startsWith("https://") && !trimmed.startsWith("http://")) {
    return null;
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.username || parsed.password) return null;
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") return null;
    return parsed.toString();
  } catch {
    return null;
  }
}

function resolveCanonicalUrl(fields: {
  doi: string | null;
  eprint: string | null;
  archivePrefix: string | null;
  url: string | null;
}): string | null {
  if (fields.doi) {
    const cleanDoi = fields.doi
      .trim()
      .replace(/^https?:\/\/(?:dx\.)?doi\.org\//i, "")
      .replace(/^doi:\s*/i, "");
    if (cleanDoi) {
      return sanitizeSafeHttpUrl(`https://doi.org/${cleanDoi}`);
    }
  }
  if (fields.eprint) {
    const prefix = (fields.archivePrefix ?? "arxiv").trim().toLowerCase();
    const cleanEprint = fields.eprint.trim().replace(/^arxiv:\s*/i, "");
    if (cleanEprint && prefix === "arxiv") {
      return sanitizeSafeHttpUrl(`https://arxiv.org/abs/${cleanEprint}`);
    }
  }
  return sanitizeSafeHttpUrl(fields.url);
}

function formatPlainReference(entry: {
  authors: string;
  citationYear: string;
  title: string;
  journal: string | null;
  booktitle: string | null;
  howpublished: string | null;
  volume: string | null;
  number: string | null;
  pages: string | null;
  doi: string | null;
  eprint: string | null;
  archivePrefix: string | null;
  note: string | null;
}): string {
  const parts: string[] = [];
  if (entry.authors) {
    parts.push(
      entry.citationYear
        ? `${entry.authors} (${entry.citationYear}).`
        : `${entry.authors}.`
    );
  }
  if (entry.title) {
    const titled = /[.?!]$/.test(entry.title) ? entry.title : `${entry.title}.`;
    parts.push(titled);
  }

  const venue = entry.journal ?? entry.booktitle ?? entry.howpublished;
  if (venue) {
    let venueStr = venue;
    if (entry.volume) {
      venueStr += `, ${entry.volume}`;
      if (entry.number) {
        venueStr += `(${entry.number})`;
      }
    }
    if (entry.pages) {
      venueStr += `, ${entry.pages}`;
    }
    parts.push(`${venueStr}.`);
  }

  if (entry.doi) {
    parts.push(`DOI: ${entry.doi}.`);
  } else if (entry.eprint) {
    const label = entry.archivePrefix ? `${entry.archivePrefix}:` : "arXiv:";
    parts.push(`${label}${entry.eprint}.`);
  }

  if (entry.note) {
    const noted = /[.?!]$/.test(entry.note) ? entry.note : `${entry.note}.`;
    parts.push(noted);
  }

  return parts.join(" ").replace(/\s+/g, " ").trim();
}

function readBalancedBibValue(
  input: string,
  start: number
): { value: string; end: number } | null {
  let i = start;
  const skipWs = () => {
    while (i < input.length && /\s/.test(input[i])) i += 1;
  };
  skipWs();
  if (i >= input.length) return null;

  const chunks: string[] = [];

  while (i < input.length) {
    skipWs();
    if (i >= input.length) break;
    const ch = input[i];

    if (ch === "{") {
      let depth = 1;
      const contentStart = i + 1;
      i += 1;
      while (i < input.length && depth > 0) {
        const cur = input[i];
        if (cur === "\\" && i + 1 < input.length) {
          i += 2;
          continue;
        }
        if (cur === "{") depth += 1;
        else if (cur === "}") depth -= 1;
        i += 1;
      }
      if (depth !== 0) return null;
      chunks.push(input.slice(contentStart, i - 1));
    } else if (ch === '"') {
      const contentStart = i + 1;
      let depth = 0;
      i += 1;
      while (i < input.length) {
        const cur = input[i];
        if (cur === "\\" && i + 1 < input.length) {
          i += 2;
          continue;
        }
        if (cur === "{") depth += 1;
        else if (cur === "}") depth = Math.max(0, depth - 1);
        else if (cur === '"' && depth === 0) {
          i += 1;
          break;
        }
        i += 1;
      }
      chunks.push(input.slice(contentStart, i - 1));
    } else {
      const tokenStart = i;
      while (i < input.length && !/[,})\s#]/.test(input[i])) {
        i += 1;
      }
      chunks.push(input.slice(tokenStart, i));
    }

    skipWs();
    if (i < input.length && input[i] === "#") {
      i += 1;
      continue;
    }
    break;
  }

  return { value: chunks.join(""), end: i };
}

function parseBibFields(body: string): Record<string, string> {
  const fields: Record<string, string> = {};
  let i = 0;

  while (i < body.length) {
    while (i < body.length && (/\s/.test(body[i]) || body[i] === ",")) {
      i += 1;
    }
    if (i >= body.length) break;

    if (body[i] === "%") {
      while (i < body.length && body[i] !== "\n") i += 1;
      continue;
    }

    const nameStart = i;
    while (i < body.length && /[A-Za-z0-9_-]/.test(body[i])) {
      i += 1;
    }
    const fieldName = body.slice(nameStart, i).trim().toLowerCase();
    if (!fieldName) {
      i += 1;
      continue;
    }

    while (i < body.length && /\s/.test(body[i])) i += 1;
    if (body[i] !== "=") {
      while (i < body.length && body[i] !== ",") i += 1;
      continue;
    }
    i += 1;

    const val = readBalancedBibValue(body, i);
    if (!val) break;
    fields[fieldName] = val.value;
    i = val.end;
  }

  return fields;
}

/**
 * Parse a BibTeX bibliography string into structured entries with decoded
 * LaTeX accents, short citation labels, disambiguated years, and canonical URLs.
 */
export function parseBibtex(bibSource: string): ParsedBibEntry[] {
  const rawEntries: Array<{
    entryType: string;
    key: string;
    fields: Record<string, string>;
  }> = [];

  let i = 0;
  while (i < bibSource.length) {
    const at = bibSource.indexOf("@", i);
    if (at === -1) break;

    // Ignore '@' inside full-line comments.
    const lineStart = bibSource.lastIndexOf("\n", at) + 1;
    if (bibSource.slice(lineStart, at).trimStart().startsWith("%")) {
      i = at + 1;
      continue;
    }

    let j = at + 1;
    while (j < bibSource.length && /[A-Za-z]/.test(bibSource[j])) j += 1;
    const entryType = bibSource.slice(at + 1, j).trim().toLowerCase();
    while (j < bibSource.length && /\s/.test(bibSource[j])) j += 1;

    const openChar = bibSource[j];
    const closeChar = openChar === "{" ? "}" : openChar === "(" ? ")" : null;
    if (!entryType || !closeChar) {
      i = at + 1;
      continue;
    }

    // Find the balanced end of this entry.
    let depth = 1;
    let k = j + 1;
    let inQuote = false;
    while (k < bibSource.length && depth > 0) {
      const ch = bibSource[k];
      if (ch === "\\" && k + 1 < bibSource.length) {
        k += 2;
        continue;
      }
      if (ch === '"' && depth === 1) {
        inQuote = !inQuote;
      } else if (!inQuote) {
        if (ch === openChar) depth += 1;
        else if (ch === closeChar) depth -= 1;
      }
      k += 1;
    }

    if (depth !== 0) {
      i = at + 1;
      continue;
    }

    const inner = bibSource.slice(j + 1, k - 1);
    i = k;

    if (
      entryType === "comment" ||
      entryType === "preamble" ||
      entryType === "string"
    ) {
      continue;
    }

    const comma = inner.indexOf(",");
    if (comma === -1) continue;
    const key = inner.slice(0, comma).trim();
    if (!key) continue;

    const fields = parseBibFields(inner.slice(comma + 1));
    rawEntries.push({ entryType, key, fields });
  }

  // First pass: build parsed metadata and detect duplicate (shortAuthor, year) pairs.
  const intermediate = rawEntries.map(({ entryType, key, fields }) => {
    const rawAuthor = fields.author ?? fields.editor ?? "";
    const { shortAuthor, authors, authorList } = parseBibtexAuthors(rawAuthor);
    const title = cleanBibtexLatex(fields.title ?? "");
    const year = cleanBibtexLatex(fields.year ?? "");
    const journal = fields.journal ? cleanBibtexLatex(fields.journal) : null;
    const booktitle = fields.booktitle
      ? cleanBibtexLatex(fields.booktitle)
      : null;
    const howpublished = fields.howpublished
      ? cleanBibtexLatex(fields.howpublished)
      : null;
    const volume = fields.volume ? cleanBibtexLatex(fields.volume) : null;
    const number = fields.number ? cleanBibtexLatex(fields.number) : null;
    const pages = fields.pages ? cleanBibtexLatex(fields.pages) : null;
    const doi = fields.doi ? fields.doi.trim() : null;
    const eprint = fields.eprint ? fields.eprint.trim() : null;
    const archivePrefix = fields.archiveprefix
      ? cleanBibtexLatex(fields.archiveprefix)
      : null;
    const url = fields.url ? fields.url.trim() : null;
    const note = fields.note ? cleanBibtexLatex(fields.note) : null;
    const resolvedUrl = resolveCanonicalUrl({ doi, eprint, archivePrefix, url });

    return {
      key,
      entryType,
      shortAuthor: shortAuthor || key,
      authors: authors || shortAuthor || key,
      authorList,
      title,
      year,
      journal,
      booktitle,
      howpublished,
      volume,
      number,
      pages,
      doi,
      eprint,
      archivePrefix,
      url,
      note,
      resolvedUrl,
      domId: `ref-${key}`,
    };
  });

  const groupTotals = new Map<string, number>();
  for (const item of intermediate) {
    if (!item.shortAuthor || !item.year) continue;
    const sig = `${item.shortAuthor.toLowerCase()}::${item.year}`;
    groupTotals.set(sig, (groupTotals.get(sig) ?? 0) + 1);
  }

  const groupSeen = new Map<string, number>();
  return intermediate.map((item) => {
    let citationYear = item.year;
    if (item.shortAuthor && item.year) {
      const sig = `${item.shortAuthor.toLowerCase()}::${item.year}`;
      if ((groupTotals.get(sig) ?? 0) > 1) {
        const idx = groupSeen.get(sig) ?? 0;
        groupSeen.set(sig, idx + 1);
        citationYear = `${item.year}${String.fromCharCode(97 + idx)}`;
      }
    }
    const formattedReference = formatPlainReference({
      ...item,
      citationYear,
    });
    return {
      ...item,
      citationYear,
      formattedReference,
    };
  });
}

export function buildBibtexIndex(
  entries: readonly ParsedBibEntry[]
): Map<string, ParsedBibEntry> {
  const index = new Map<string, ParsedBibEntry>();
  for (const entry of entries) {
    index.set(entry.key, entry);
  }
  return index;
}

/**
 * Resolve a natbib/LaTeX citation command (`\citep`, `\citet`, `\cite`) with
 * zero, one (`[post]`), or two (`[pre][post]`) optional arguments against a
 * parsed bibliography map.
 */
export function resolveCitation(
  command: CitationCommand,
  keysRaw: string,
  bibIndex: ReadonlyMap<string, ParsedBibEntry>,
  opt1?: string,
  opt2?: string
): ResolvedCitation {
  let prefix = "";
  let suffix = "";
  if (opt1 !== undefined && opt2 !== undefined) {
    prefix = opt1.trim();
    suffix = opt2.trim();
  } else if (opt1 !== undefined) {
    suffix = opt1.trim();
  }

  const keys = keysRaw
    .split(",")
    .map((k) => k.trim())
    .filter(Boolean);

  const items: ResolvedCitationItem[] = keys.map((key) => {
    const entry = bibIndex.get(key) ?? null;
    if (!entry) {
      return {
        key,
        label: key,
        href: `#ref-${key}`,
        entry: null,
      };
    }

    let label: string;
    if (command === "citet") {
      if (entry.citationYear) {
        label =
          keys.length === 1 && suffix
            ? `${entry.shortAuthor} (${entry.citationYear}, ${suffix})`
            : `${entry.shortAuthor} (${entry.citationYear})`;
      } else {
        label = entry.shortAuthor;
      }
    } else {
      label = entry.citationYear
        ? `${entry.shortAuthor} ${entry.citationYear}`
        : entry.shortAuthor;
    }

    return {
      key,
      label,
      href: `#${entry.domId}`,
      entry,
    };
  });

  let plainText: string;
  if (command === "citet") {
    const joined =
      items.length === 2
        ? `${items[0].label} and ${items[1].label}`
        : items.map((item) => item.label).join("; ");
    const withPrefix = prefix ? `${prefix} ${joined}` : joined;
    plainText =
      keys.length > 1 && suffix ? `${withPrefix} (${suffix})` : withPrefix;
  } else {
    const joined = items.map((item) => item.label).join("; ");
    const withPrefix = prefix ? `${prefix} ${joined}` : joined;
    const withSuffix = suffix ? `${withPrefix}, ${suffix}` : withPrefix;
    plainText = `(${withSuffix})`;
  }

  return {
    command,
    prefix,
    suffix,
    items,
    plainText,
  };
}
