import type { ReactNode } from "react";
import Link from "next/link";
import { slugifyHeading } from "@/lib/documents";
import { figureHref } from "@/lib/figures";
import { collectListItems } from "@/lib/markdown-list";

interface MarkdownArticleProps {
  markdown: string;
  currentRelPath?: string;
  pathToHref?: Record<string, string>;
  stripFirstH1?: boolean;
}

function resolveRelativeRepoPath(
  currentRelPath: string,
  target: string
): string {
  const baseParts = currentRelPath.split("/").slice(0, -1);
  for (const seg of target.split("/")) {
    if (!seg || seg === ".") continue;
    if (seg === "..") {
      baseParts.pop();
    } else {
      baseParts.push(seg);
    }
  }
  return baseParts.join("/");
}

function unescapeProse(text: string): string {
  return text.replace(/\\([_*()[\]])/g, "$1");
}

function renderInline(
  text: string,
  currentRelPath?: string,
  pathToHref?: Record<string, string>
): ReactNode[] {
  const nodes: ReactNode[] = [];
  // Match inline code, markdown links (including angle-bracketed URLs), bold, or italic.
  const tokenRe =
    /(`[^`]+`|\[([^\]]+)\]\(<?([^)>]+)>?\)|\*\*([^*]+)\*\*|\*([^*\n]+)\*)/g;

  let lastIndex = 0;
  let match: RegExpExecArray | null;
  let key = 0;

  while ((match = tokenRe.exec(text)) !== null) {
    if (match.index > lastIndex) {
      nodes.push(unescapeProse(text.slice(lastIndex, match.index)));
    }

    const token = match[0];
    if (token.startsWith("`")) {
      nodes.push(
        <code
          key={`c-${key++}`}
          className="font-code rounded bg-zinc-100 px-1 py-0.5 text-[12.5px] text-zinc-800"
        >
          {token.slice(1, -1)}
        </code>
      );
    } else if (match[2] !== undefined && match[3] !== undefined) {
      const label = unescapeProse(match[2]);
      const rawUrl = match[3].trim();
      const isExternal = /^https?:\/\//i.test(rawUrl);

      if (isExternal) {
        nodes.push(
          <a
            key={`a-${key++}`}
            href={rawUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="text-blue-700 underline decoration-blue-300 underline-offset-3 hover:text-blue-900 hover:decoration-blue-700"
          >
            {label}
          </a>
        );
      } else if (
        currentRelPath &&
        pathToHref &&
        rawUrl.split("#")[0].endsWith(".md")
      ) {
        const cleanTarget = rawUrl.split("#")[0];
        const hash = rawUrl.includes("#") ? `#${rawUrl.split("#")[1]}` : "";
        const resolved = resolveRelativeRepoPath(currentRelPath, cleanTarget);
        const mapped = pathToHref[resolved];
        if (mapped) {
          nodes.push(
            <Link
              key={`l-${key++}`}
              href={`${mapped}${hash}`}
              className="text-blue-700 underline decoration-blue-300 underline-offset-3 hover:text-blue-900 hover:decoration-blue-700"
            >
              {label}
            </Link>
          );
        } else {
          nodes.push(
            <span key={`s-${key++}`} className="font-medium text-zinc-800">
              {label}
            </span>
          );
        }
      } else if (rawUrl.startsWith("/")) {
        nodes.push(
          <Link
            key={`l-${key++}`}
            href={rawUrl}
            className="text-blue-700 underline decoration-blue-300 underline-offset-3 hover:text-blue-900 hover:decoration-blue-700"
          >
            {label}
          </Link>
        );
      } else {
        nodes.push(
          <span
            key={`s-${key++}`}
            className="font-code rounded bg-zinc-100 px-1 py-0.5 text-[12.5px] text-zinc-700"
            title={rawUrl}
          >
            {label}
          </span>
        );
      }
    } else if (match[4] !== undefined) {
      nodes.push(
        <strong key={`b-${key++}`} className="font-semibold text-zinc-950">
          {renderInline(match[4], currentRelPath, pathToHref)}
        </strong>
      );
    } else if (match[5] !== undefined) {
      nodes.push(
        <em key={`i-${key++}`} className="italic">
          {renderInline(match[5], currentRelPath, pathToHref)}
        </em>
      );
    }

    lastIndex = match.index + token.length;
  }

  if (lastIndex < text.length) {
    nodes.push(unescapeProse(text.slice(lastIndex)));
  }

  return nodes;
}

function splitTableCells(line: string): string[] {
  const trimmed = line.trim().replace(/^\|/, "").replace(/\|$/, "");
  return trimmed.split("|").map((cell) => cell.trim());
}

function isTableSeparator(line: string): boolean {
  const trimmed = line.trim();
  if (!trimmed.includes("-")) return false;
  const cells = splitTableCells(trimmed);
  return cells.length > 0 && cells.every((cell) => /^:?-{2,}:?$/.test(cell));
}

function parseAlignments(line: string): Array<"left" | "right" | "center"> {
  return splitTableCells(line).map((cell) => {
    if (cell.startsWith(":") && cell.endsWith(":")) return "center";
    if (cell.endsWith(":")) return "right";
    return "left";
  });
}

export function MarkdownArticle({
  markdown,
  currentRelPath,
  pathToHref,
  stripFirstH1 = false,
}: MarkdownArticleProps) {
  const lines = markdown.split(/\r?\n/);
  const blocks: ReactNode[] = [];
  const seenHeadings = new Map<string, number>();

  let i = 0;
  let key = 0;
  let strippedFirstH1 = false;

  const nextHeadingId = (rawText: string) => {
    const clean = unescapeProse(rawText.replace(/[`*_]/g, ""));
    const base = slugifyHeading(clean) || "section";
    const count = seenHeadings.get(base) ?? 0;
    seenHeadings.set(base, count + 1);
    return count === 0 ? base : `${base}-${count}`;
  };

  while (i < lines.length) {
    const raw = lines[i];
    const line = raw.trim();

    if (!line) {
      i += 1;
      continue;
    }

    // Fenced code block
    if (line.startsWith("```")) {
      const codeLines: string[] = [];
      i += 1;
      while (i < lines.length && !lines[i].trim().startsWith("```")) {
        codeLines.push(lines[i]);
        i += 1;
      }
      if (i < lines.length) i += 1;
      blocks.push(
        <pre
          key={`code-${key++}`}
          className="font-code my-4 overflow-x-auto rounded-md border border-zinc-200 bg-zinc-50 px-4 py-3 text-xs leading-5 text-zinc-800"
        >
          <code>{codeLines.join("\n")}</code>
        </pre>
      );
      continue;
    }

    // Figure: an image alone on its line
    const figure = /^!\[([^\]]+)\]\(([^)\s]+)\)$/.exec(line);
    const figureSrc =
      figure && currentRelPath
        ? figureHref(resolveRelativeRepoPath(currentRelPath, figure[2]))
        : null;
    if (figure && figureSrc) {
      blocks.push(
        <figure
          key={`fig-${key++}`}
          className="my-6 overflow-x-auto rounded-md border border-[var(--border-default)] bg-white p-3"
        >
          <img src={figureSrc} alt={figure[1]} className="w-full min-w-[620px]" />
        </figure>
      );
      i += 1;
      continue;
    }

    // Horizontal rule
    if (/^(-{3,}|\*{3,}|_{3,})$/.test(line)) {
      blocks.push(<hr key={`hr-${key++}`} className="my-6 border-zinc-200" />);
      i += 1;
      continue;
    }

    // Headings
    if (line.startsWith("# ")) {
      i += 1;
      if (stripFirstH1 && !strippedFirstH1) {
        strippedFirstH1 = true;
        continue;
      }
      blocks.push(
        <h1
          key={`h1-${key++}`}
          className="mt-8 mb-3 text-2xl font-semibold text-[var(--ink-primary)] first:mt-0"
        >
          {renderInline(line.slice(2), currentRelPath, pathToHref)}
        </h1>
      );
      continue;
    }

    if (line.startsWith("## ")) {
      const headingText = line.slice(3);
      const id = nextHeadingId(headingText);
      blocks.push(
        <h2
          key={`h2-${key++}`}
          id={id}
          className="mt-9 mb-3 scroll-mt-16 border-b border-[var(--border-default)] pb-2 text-base font-semibold text-[var(--ink-primary)]"
        >
          {renderInline(headingText, currentRelPath, pathToHref)}
        </h2>
      );
      i += 1;
      continue;
    }

    if (line.startsWith("### ")) {
      const headingText = line.slice(4);
      const id = nextHeadingId(headingText);
      blocks.push(
        <h3
          key={`h3-${key++}`}
          id={id}
          className="mt-6 mb-2 scroll-mt-16 text-sm font-semibold text-zinc-950"
        >
          {renderInline(headingText, currentRelPath, pathToHref)}
        </h3>
      );
      i += 1;
      continue;
    }

    if (line.startsWith("#### ")) {
      blocks.push(
        <h4
          key={`h4-${key++}`}
          className="mt-5 mb-1.5 text-sm font-medium text-zinc-900"
        >
          {renderInline(line.slice(5), currentRelPath, pathToHref)}
        </h4>
      );
      i += 1;
      continue;
    }

    // GFM table
    if (
      line.includes("|") &&
      i + 1 < lines.length &&
      isTableSeparator(lines[i + 1])
    ) {
      const headers = splitTableCells(line);
      const aligns = parseAlignments(lines[i + 1]);
      i += 2;
      const rows: string[][] = [];
      while (i < lines.length && lines[i].trim().includes("|")) {
        const rowLine = lines[i].trim();
        if (!rowLine) break;
        rows.push(splitTableCells(rowLine));
        i += 1;
      }

      blocks.push(
        <div
          key={`tbl-${key++}`}
          className="my-5 overflow-x-auto rounded-md border border-zinc-200"
        >
          <table
            className={`w-full border-collapse text-left text-xs tnum [overflow-wrap:normal] ${headers.length > 4 ? "min-w-[620px]" : ""}`}
          >
            <thead>
              <tr className="border-b border-zinc-200 bg-zinc-50 text-zinc-600">
                {headers.map((head, idx) => (
                  <th
                    key={idx}
                    className={`px-3 py-2 font-medium whitespace-nowrap ${
                      aligns[idx] === "right"
                        ? "text-right"
                        : aligns[idx] === "center"
                          ? "text-center"
                          : "text-left"
                    }`}
                  >
                    {renderInline(head, currentRelPath, pathToHref)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-200 bg-white">
              {rows.map((cells, rIdx) => (
                <tr key={rIdx} className="hover:bg-zinc-50/80">
                  {cells.map((cell, cIdx) => (
                    <td
                      key={cIdx}
                      className={`px-3 py-2 align-top text-zinc-800 ${
                        aligns[cIdx] === "right"
                          ? "text-right"
                          : aligns[cIdx] === "center"
                            ? "text-center"
                            : "text-left"
                      }`}
                    >
                      {renderInline(cell, currentRelPath, pathToHref)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      );
      continue;
    }

    // Blockquote
    if (line.startsWith(">")) {
      const quoteLines: string[] = [];
      while (i < lines.length && lines[i].trim().startsWith(">")) {
        quoteLines.push(lines[i].trim().replace(/^>\s?/, ""));
        i += 1;
      }
      blocks.push(
        <blockquote
          key={`bq-${key++}`}
          className="my-4 border-l-2 border-zinc-300 pl-4 text-sm leading-6 text-zinc-600"
        >
          {renderInline(quoteLines.join(" "), currentRelPath, pathToHref)}
        </blockquote>
      );
      continue;
    }

    // Unordered list
    if (/^[-*]\s+/.test(line)) {
      const { items, next } = collectListItems(lines, i, /^[-*]\s+/);
      i = next;
      blocks.push(
        <ul
          key={`ul-${key++}`}
          className="my-3 list-disc space-y-1.5 pl-5 text-sm leading-6 text-zinc-700"
        >
          {items.map((item, idx) => (
            <li key={idx}>
              {renderInline(item, currentRelPath, pathToHref)}
            </li>
          ))}
        </ul>
      );
      continue;
    }

    // Ordered list
    if (/^\d+\.\s+/.test(line)) {
      const { items, next } = collectListItems(lines, i, /^\d+\.\s+/);
      i = next;
      blocks.push(
        <ol
          key={`ol-${key++}`}
          className="my-3 list-decimal space-y-1.5 pl-5 text-sm leading-6 text-zinc-700"
        >
          {items.map((item, idx) => (
            <li key={idx}>
              {renderInline(item, currentRelPath, pathToHref)}
            </li>
          ))}
        </ol>
      );
      continue;
    }

    // Paragraph (collect contiguous lines, preserving Markdown trailing two-space hard breaks)
    const paraLines: string[] = [];
    while (i < lines.length) {
      const rawCur = lines[i];
      const cur = rawCur.trim();
      if (
        !cur ||
        cur.startsWith("#") ||
        cur.startsWith("```") ||
        cur.startsWith(">") ||
        /^[-*]\s+/.test(cur) ||
        /^\d+\.\s+/.test(cur) ||
        /^(-{3,}|\*{3,}|_{3,})$/.test(cur) ||
        (cur.includes("|") &&
          i + 1 < lines.length &&
          isTableSeparator(lines[i + 1]))
      ) {
        break;
      }
      paraLines.push(rawCur);
      i += 1;
    }
    if (paraLines.length > 0) {
      const segments: ReactNode[] = [];
      let segBuf: string[] = [];
      for (let idx = 0; idx < paraLines.length; idx += 1) {
        const rawSeg = paraLines[idx];
        const hasHardBreak = /  $/.test(rawSeg);
        segBuf.push(rawSeg.trim());
        if (hasHardBreak || idx === paraLines.length - 1) {
          segments.push(
            ...renderInline(segBuf.join(" "), currentRelPath, pathToHref)
          );
          if (hasHardBreak && idx < paraLines.length - 1) {
            segments.push(<br key={`br-${idx}`} />);
          }
          segBuf = [];
        }
      }
      blocks.push(
        <p
          key={`p-${key++}`}
          className="my-3.5 text-sm leading-6 text-zinc-700"
        >
          {segments}
        </p>
      );
    } else {
      i += 1;
    }
  }

  return <div className="min-w-0 [overflow-wrap:anywhere]">{blocks}</div>;
}
