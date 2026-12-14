import { Fragment, type ReactNode } from "react";
import { ExternalLink } from "lucide-react";
import type {
  CompanionSectionBlock,
  LatexInlineNode,
  LatexMathNode,
  ParsedBibEntry,
} from "@/lib/companion-papers";

const INLINE_LINK_CLASS =
  "text-[var(--accent)] underline decoration-[var(--accent-border)] underline-offset-3 transition-colors hover:text-[var(--accent-hover)] hover:decoration-[var(--accent-hover)]";

export function LatexMath({
  nodes,
  display = false,
}: {
  nodes: readonly LatexMathNode[];
  display?: boolean;
}) {
  return (
    <>
      {nodes.map((node, idx) => {
        switch (node.type) {
          case "text":
            return <Fragment key={idx}>{node.text}</Fragment>;
          case "roman":
            return (
              <span key={idx} className="not-italic font-normal">
                {node.text}
              </span>
            );
          case "bold":
            return (
              <strong key={idx} className="font-semibold">
                {node.text}
              </strong>
            );
          case "sup":
            return (
              <sup key={idx} className="text-[0.74em] leading-none">
                <LatexMath nodes={node.children} display={false} />
              </sup>
            );
          case "sub":
            return (
              <sub key={idx} className="text-[0.74em] leading-none">
                <LatexMath nodes={node.children} display={false} />
              </sub>
            );
          case "frac":
            return (
              <span
                key={idx}
                className={
                  display
                    ? "mx-1 inline-flex flex-col items-center align-middle leading-tight"
                    : "mx-0.5 inline-flex flex-col items-center align-middle leading-none"
                }
              >
                <span
                  className={
                    display
                      ? "border-b border-current px-1 pb-0.5 text-[0.88em]"
                      : "border-b border-current px-0.5 pb-px text-[0.74em]"
                  }
                >
                  <LatexMath nodes={node.num} display={false} />
                </span>
                <span
                  className={
                    display
                      ? "px-1 pt-0.5 text-[0.88em]"
                      : "px-0.5 pt-px text-[0.74em]"
                  }
                >
                  <LatexMath nodes={node.den} display={false} />
                </span>
              </span>
            );
        }
      })}
    </>
  );
}

function renderCitationNode(
  node: Extract<LatexInlineNode, { type: "citation" }>,
  key: number
): ReactNode {
  const { command, prefix, suffix, items } = node;
  if (items.length === 0) {
    return <Fragment key={key}>{node.text}</Fragment>;
  }

  const itemLinks = items.map((item, idx) => {
    const sep =
      idx === 0
        ? ""
        : command === "citet" && items.length === 2
          ? " and "
          : "; ";
    return (
      <Fragment key={`${item.key}-${idx}`}>
        {sep}
        <a href={item.href} className={`${INLINE_LINK_CLASS} tnum`}>
          {item.label}
        </a>
      </Fragment>
    );
  });

  if (command === "citet") {
    return (
      <span key={key} className="tnum">
        {prefix ? `${prefix} ` : null}
        {itemLinks}
        {items.length > 1 && suffix ? ` (${suffix})` : null}
      </span>
    );
  }

  return (
    <span key={key} className="tnum">
      ({prefix ? `${prefix} ` : null}
      {itemLinks}
      {suffix ? `, ${suffix}` : null})
    </span>
  );
}

export function LatexInlineNodes({
  nodes,
}: {
  nodes: readonly LatexInlineNode[];
}) {
  return (
    <>
      {nodes.map((node, idx) => {
        switch (node.type) {
          case "text":
            return <Fragment key={idx}>{node.text}</Fragment>;
          case "em":
            return (
              <em key={idx} className="italic">
                {node.text}
              </em>
            );
          case "strong":
            return (
              <strong
                key={idx}
                className="font-semibold text-[var(--ink-primary)]"
              >
                {node.text}
              </strong>
            );
          case "code":
            return (
              <code
                key={idx}
                className="font-code rounded-[var(--radius-sm)] bg-[var(--bg-muted)] px-1 py-0.5 text-[12px] text-[var(--ink-primary)]"
              >
                {node.text}
              </code>
            );
          case "math":
            return (
              <span
                key={idx}
                className="tnum text-[var(--ink-primary)]"
              >
                <LatexMath nodes={node.nodes} display={false} />
              </span>
            );
          case "citation":
            return renderCitationNode(node, idx);
          case "crossref":
            return (
              <a
                key={idx}
                href={node.href}
                className={`${INLINE_LINK_CLASS} font-medium tnum`}
              >
                {node.text}
              </a>
            );
          case "link":
            return (
              <a
                key={idx}
                href={node.href}
                target="_blank"
                rel="noopener noreferrer"
                className={`${INLINE_LINK_CLASS} inline-flex items-baseline gap-0.5 break-words`}
              >
                <span>{node.text}</span>
                <ExternalLink
                  strokeWidth={1.6}
                  aria-hidden="true"
                  className="inline h-3 w-3 shrink-0 self-center"
                />
              </a>
            );
        }
      })}
    </>
  );
}

export function LatexRichText({
  blocks,
  paragraphClassName = "text-sm leading-6 text-[var(--ink-secondary)]",
}: {
  blocks: readonly CompanionSectionBlock[];
  paragraphClassName?: string;
}) {
  return (
    <>
      {blocks.map((block, idx) => {
        if (block.type === "equation") {
          return (
            <div
              key={block.domId ?? `eq-${idx}`}
              id={block.domId ?? undefined}
              role="math"
              aria-label={block.text}
              className="paper-avoid-break my-4 flex items-center justify-between gap-4 overflow-x-auto rounded-[var(--radius-md)] border border-[var(--border-default)] bg-[var(--bg-subtle)] px-4 py-3 scroll-mt-24"
            >
              <div className="min-w-0 flex-1 overflow-x-auto text-center text-sm leading-7 text-[var(--ink-primary)] tnum">
                <LatexMath nodes={block.nodes} display />
              </div>
              {block.number !== null ? (
                <span className="shrink-0 text-xs font-medium text-[var(--ink-muted)] tnum">
                  ({block.number})
                </span>
              ) : null}
            </div>
          );
        }

        return (
          <p key={`p-${idx}`} className={paragraphClassName}>
            <LatexInlineNodes nodes={block.nodes} />
          </p>
        );
      })}
    </>
  );
}

function formatReferenceLinkLabel(entry: ParsedBibEntry): string {
  if (entry.doi) return `doi:${entry.doi}`;
  if (entry.eprint) {
    return entry.archivePrefix
      ? `${entry.archivePrefix}:${entry.eprint}`
      : `arXiv:${entry.eprint}`;
  }
  if (entry.resolvedUrl) {
    try {
      const parsed = new URL(entry.resolvedUrl);
      return parsed.hostname.replace(/^www\./, "");
    } catch {
      return "Link";
    }
  }
  return "Link";
}

export function PublicationReferences({
  references,
  headingId = "references-heading",
}: {
  references: readonly ParsedBibEntry[];
  headingId?: string;
}) {
  if (references.length === 0) return null;

  return (
    <section
      id="references"
      aria-labelledby={headingId}
      className="max-w-[68ch] space-y-4 border-t border-[var(--border-default)] pt-8 scroll-mt-20"
    >
      <h2
        id={headingId}
        className="text-base font-semibold text-[var(--ink-primary)] tnum"
      >
        References ({references.length})
      </h2>

      <ul className="space-y-3 text-sm leading-6 text-[var(--ink-secondary)]">
        {references.map((entry) => {
          const venue = entry.journal || entry.booktitle || entry.howpublished;
          const volumeParts: string[] = [];
          if (entry.volume) {
            volumeParts.push(
              entry.number ? `${entry.volume}(${entry.number})` : entry.volume
            );
          }
          if (entry.pages) {
            volumeParts.push(entry.pages);
          }
          const volPage = volumeParts.join(", ");
          const yearLabel = entry.citationYear || entry.year;

          return (
            <li
              key={entry.key}
              id={entry.domId}
              className="-mx-2 rounded-[var(--radius-sm)] px-2 py-1.5 transition-colors scroll-mt-24 target:bg-[var(--accent-subtle)]"
            >
              <span className="font-medium text-[var(--ink-primary)]">
                {entry.authors || entry.shortAuthor}
              </span>
              {yearLabel ? (
                <span className="text-[var(--ink-primary)] tnum">
                  {" "}
                  ({yearLabel})
                </span>
              ) : null}
              {entry.title ? (
                <span>
                  . {entry.title.replace(/\.$/, "")}.
                </span>
              ) : (
                <span>.</span>
              )}
              {venue ? (
                <>
                  {" "}
                  <em className="italic text-[var(--ink-primary)]">{venue}</em>
                  {volPage ? (
                    <span className="tnum">, {volPage}</span>
                  ) : null}
                  .
                </>
              ) : volPage ? (
                <span className="tnum"> {volPage}.</span>
              ) : null}
              {entry.note ? (
                <span className="text-xs text-[var(--ink-muted)]">
                  {" "}
                  {entry.note.replace(/\.$/, "")}.
                </span>
              ) : null}
              {entry.resolvedUrl ? (
                <>
                  {" "}
                  <a
                    href={entry.resolvedUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className={`${INLINE_LINK_CLASS} inline-flex items-baseline gap-1 text-xs font-medium break-all`}
                  >
                    <span className="font-code text-[11px]">
                      {formatReferenceLinkLabel(entry)}
                    </span>
                    <ExternalLink
                      strokeWidth={1.6}
                      aria-hidden="true"
                      className="inline h-3 w-3 shrink-0 self-center"
                    />
                  </a>
                </>
              ) : null}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
