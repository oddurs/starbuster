"use client";

import { useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import Link from "next/link";
import {
  ChevronLeft,
  ChevronRight,
  Download,
  ExternalLink,
  Maximize2,
  X,
} from "lucide-react";
import type { CompanionFigure } from "@/lib/companion-papers";
import { FigureFrame, useFocusTrap } from "@/components/ui";

export interface CompanionFigureGalleryProps {
  figures: readonly CompanionFigure[];
  reportTitlesBySlug?: Readonly<Record<string, string>>;
  layout?: "grid" | "single";
  startNumber?: number;
}

export function CompanionFigureGallery({
  figures,
  reportTitlesBySlug,
  layout = "grid",
  startNumber = 1,
}: CompanionFigureGalleryProps) {
  const [activeIndex, setActiveIndex] = useState<number | null>(null);
  const dialogPanelRef = useRef<HTMLDivElement | null>(null);
  const closeButtonRef = useRef<HTMLButtonElement | null>(null);
  const dialogTitleId = useId();

  const isOpen = activeIndex !== null && activeIndex >= 0 && activeIndex < figures.length;
  const activeFigure = isOpen ? figures[activeIndex] : null;
  const activeNumber = isOpen ? startNumber + activeIndex : startNumber;

  useFocusTrap(dialogPanelRef, {
    active: isOpen,
    initialFocusRef: closeButtonRef,
    onEscape: () => setActiveIndex(null),
    lockScroll: true,
    restoreFocus: true,
  });

  useEffect(() => {
    if (!isOpen || figures.length <= 1) return;

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "ArrowLeft") {
        event.preventDefault();
        setActiveIndex((prev) =>
          prev === null ? null : (prev - 1 + figures.length) % figures.length
        );
      } else if (event.key === "ArrowRight") {
        event.preventDefault();
        setActiveIndex((prev) =>
          prev === null ? null : (prev + 1) % figures.length
        );
      }
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [isOpen, figures.length]);

  if (figures.length === 0) return null;

  const stepFigure = (delta: -1 | 1) => {
    setActiveIndex((prev) =>
      prev === null
        ? null
        : (prev + delta + figures.length) % figures.length
    );
  };

  return (
    <>
      <div
        className={
          layout === "grid"
            ? "grid grid-cols-1 gap-6 lg:grid-cols-2"
            : "space-y-6"
        }
      >
        {figures.map((fig, idx) => {
          const figNum = startNumber + idx;
          const formatLinks = [
            { label: "SVG", href: fig.formats.svg.downloadHref },
            { label: "PNG", href: fig.formats.png.downloadHref },
            { label: "PDF", href: fig.formats.pdf.downloadHref },
            { label: "JSON", href: fig.formats.json.downloadHref },
          ];

          return (
            <FigureFrame
              key={fig.id}
              id={`figure-${fig.id}`}
              figureNumber={figNum}
              title={fig.title}
              subtitle={
                <>
                  <span>{fig.cohort}</span>
                  {" · "}
                  <code className="font-code text-[11px]">{fig.id}</code>
                </>
              }
              actions={
                <button
                  type="button"
                  onClick={() => setActiveIndex(idx)}
                  aria-label={`Inspect Figure ${figNum} (${fig.title}) full screen`}
                  className="no-print inline-flex cursor-pointer items-center gap-1.5 rounded-[var(--radius-md)] border border-[var(--border-default)] bg-[var(--bg-canvas)] px-2.5 py-1 text-xs font-medium text-[var(--ink-primary)] transition-colors hover:border-[var(--border-strong)] hover:bg-[var(--bg-subtle)]"
                >
                  <Maximize2
                    strokeWidth={1.65}
                    aria-hidden="true"
                    className="h-3.5 w-3.5 text-[var(--ink-muted)]"
                  />
                  <span>Inspect</span>
                </button>
              }
              caption={fig.caption}
              sourceNote={
                <span className="no-print flex flex-wrap items-center justify-between gap-x-4 gap-y-2 pt-1">
                  <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
                    {formatLinks.map((fmt) => (
                      <a
                        key={fmt.label}
                        href={fmt.href}
                        download
                        className="editorial-link inline-flex items-center gap-1 text-[var(--ink-primary)]"
                      >
                        <Download
                          strokeWidth={1.6}
                          aria-hidden="true"
                          className="h-3 w-3 text-[var(--ink-muted)]"
                        />
                        <span>{fmt.label}</span>
                      </a>
                    ))}
                  </span>

                  {reportTitlesBySlug && fig.usedInReportSlugs.length > 0 ? (
                    <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
                      <span className="text-[var(--ink-muted)]">In:</span>
                      {fig.usedInReportSlugs.map((slug) => (
                        <Link
                          key={slug}
                          href={`/publications/${slug}#figure-${fig.id}`}
                          className="editorial-link text-[var(--ink-secondary)]"
                        >
                          {reportTitlesBySlug[slug] ?? slug}
                        </Link>
                      ))}
                    </span>
                  ) : null}
                </span>
              }
              padded={false}
            >
              <button
                type="button"
                onClick={() => setActiveIndex(idx)}
                aria-label={`Enlarge Figure ${figNum}: ${fig.title}`}
                className="block w-full cursor-zoom-in bg-[var(--bg-canvas)] p-3 text-left sm:p-4"
              >
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={fig.formats.svg.inlineHref}
                  alt={`Figure ${figNum}. ${fig.title}`}
                  width={Math.round(fig.widthInches * 96)}
                  height={Math.round(fig.heightInches * 96)}
                  style={{
                    aspectRatio: `${fig.widthInches} / ${fig.heightInches}`,
                  }}
                  loading={idx < 2 ? undefined : "lazy"}
                  className="mx-auto block h-auto w-full max-w-full"
                />
              </button>
            </FigureFrame>
          );
        })}
      </div>

      {activeFigure && activeIndex !== null && typeof document !== "undefined"
        ? createPortal(
            <div
              role="dialog"
              aria-modal="true"
              aria-labelledby={dialogTitleId}
              onClick={() => setActiveIndex(null)}
              className="no-print fixed inset-0 z-50 flex items-center justify-center bg-[var(--bg-scrim)] p-3 sm:p-6"
            >
              <div
                ref={dialogPanelRef}
                tabIndex={-1}
                onClick={(e) => e.stopPropagation()}
                className="popover-elevation flex max-h-[94vh] w-full max-w-[1360px] flex-col overflow-hidden rounded-[var(--radius-md)] border border-[var(--border-strong)] bg-[var(--bg-canvas)]"
              >
                <div className="flex flex-col gap-3 border-b border-[var(--border-default)] bg-[var(--bg-subtle)] px-4 py-3 sm:flex-row sm:items-center sm:justify-between sm:px-5">
                  <div className="min-w-0">
                    <h2
                      id={dialogTitleId}
                      className="text-sm font-semibold leading-5 text-[var(--ink-primary)]"
                    >
                      <span className="mr-1.5 text-[var(--ink-secondary)] tnum">
                        Figure {activeNumber}.
                      </span>
                      {activeFigure.title}
                    </h2>
                    <p className="mt-0.5 text-xs text-[var(--ink-muted)] tnum">
                      {activeFigure.cohort} ·{" "}
                      <code className="font-code text-[11px]">
                        {activeFigure.id}
                      </code>{" "}
                      · {activeFigure.widthInches.toFixed(1)} ×{" "}
                      {activeFigure.heightInches.toFixed(1)} in
                      {figures.length > 1
                        ? ` · ${activeIndex + 1} of ${figures.length}`
                        : ""}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    {figures.length > 1 ? (
                      <div
                        role="group"
                        aria-label="Step between figures"
                        className="inline-flex items-center gap-1"
                      >
                        <button
                          type="button"
                          onClick={() => stepFigure(-1)}
                          aria-label="Previous figure (Left arrow)"
                          title="Previous figure (←)"
                          className="inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded-[var(--radius-md)] border border-[var(--border-default)] bg-[var(--bg-canvas)] text-[var(--ink-secondary)] transition-colors hover:border-[var(--border-strong)] hover:text-[var(--ink-primary)]"
                        >
                          <ChevronLeft
                            strokeWidth={1.75}
                            aria-hidden="true"
                            className="h-3.5 w-3.5"
                          />
                        </button>
                        <button
                          type="button"
                          onClick={() => stepFigure(1)}
                          aria-label="Next figure (Right arrow)"
                          title="Next figure (→)"
                          className="inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded-[var(--radius-md)] border border-[var(--border-default)] bg-[var(--bg-canvas)] text-[var(--ink-secondary)] transition-colors hover:border-[var(--border-strong)] hover:text-[var(--ink-primary)]"
                        >
                          <ChevronRight
                            strokeWidth={1.75}
                            aria-hidden="true"
                            className="h-3.5 w-3.5"
                          />
                        </button>
                      </div>
                    ) : null}
                    <a
                      href={activeFigure.formats.svg.inlineHref}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 rounded-[var(--radius-md)] border border-[var(--border-default)] bg-[var(--bg-canvas)] px-2.5 py-1 text-xs font-medium text-[var(--ink-secondary)] transition-colors hover:border-[var(--border-strong)] hover:text-[var(--ink-primary)]"
                    >
                      <span>Open SVG</span>
                      <ExternalLink
                        strokeWidth={1.6}
                        aria-hidden="true"
                        className="h-3.5 w-3.5"
                      />
                    </a>
                    {(
                      [
                        ["SVG", activeFigure.formats.svg.downloadHref],
                        ["PNG", activeFigure.formats.png.downloadHref],
                        ["PDF", activeFigure.formats.pdf.downloadHref],
                        ["JSON", activeFigure.formats.json.downloadHref],
                      ] as const
                    ).map(([label, href]) => (
                      <a
                        key={label}
                        href={href}
                        download
                        className="inline-flex items-center gap-1 rounded-[var(--radius-md)] border border-[var(--border-default)] bg-[var(--bg-canvas)] px-2 py-1 text-xs font-medium text-[var(--ink-secondary)] transition-colors hover:border-[var(--border-strong)] hover:text-[var(--ink-primary)]"
                      >
                        <Download
                          strokeWidth={1.6}
                          aria-hidden="true"
                          className="h-3 w-3 text-[var(--ink-muted)]"
                        />
                        <span>{label}</span>
                      </a>
                    ))}
                    <button
                      ref={closeButtonRef}
                      type="button"
                      onClick={() => setActiveIndex(null)}
                      aria-label="Close figure preview"
                      className="inline-flex cursor-pointer items-center gap-1 rounded-[var(--radius-md)] border border-[var(--border-default)] bg-[var(--bg-canvas)] px-2.5 py-1 text-xs font-medium text-[var(--ink-primary)] transition-colors hover:bg-[var(--bg-hover)]"
                    >
                      <X
                        strokeWidth={1.75}
                        aria-hidden="true"
                        className="h-3.5 w-3.5"
                      />
                      <span>Close</span>
                    </button>
                  </div>
                </div>

                <div className="flex-1 overflow-auto overscroll-contain bg-[var(--bg-canvas)] p-4 sm:p-8">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={activeFigure.formats.svg.inlineHref}
                    alt={`Full-size Figure ${activeNumber}. ${activeFigure.title}`}
                    width={Math.round(activeFigure.widthInches * 96)}
                    height={Math.round(activeFigure.heightInches * 96)}
                    style={{
                      aspectRatio: `${activeFigure.widthInches} / ${activeFigure.heightInches}`,
                    }}
                    className="mx-auto block h-auto w-full max-w-[1220px]"
                  />
                </div>

                <div className="space-y-1 border-t border-[var(--border-default)] bg-[var(--bg-subtle)] px-4 py-3 text-xs leading-5 text-[var(--ink-secondary)] sm:px-5">
                  <p>{activeFigure.caption}</p>
                  {activeFigure.inputs.length > 0 ? (
                    <p className="text-[11px] text-[var(--ink-muted)]">
                      Inputs:{" "}
                      {activeFigure.inputs.map((inp, i) => (
                        <span key={inp.file}>
                          {i > 0 ? " · " : ""}
                          <code className="font-code">{inp.file}</code> (
                          <code className="font-code">
                            {inp.sha256.slice(0, 10)}
                          </code>
                          )
                        </span>
                      ))}
                    </p>
                  ) : null}
                </div>
              </div>
            </div>,
            document.body
          )
        : null}
    </>
  );
}
