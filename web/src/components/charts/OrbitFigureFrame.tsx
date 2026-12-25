"use client";

import { useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Download, ExternalLink, Maximize2, X } from "lucide-react";
import { fmtNum } from "@/lib/format";
import { downloadSvgUrl } from "@/lib/charts";
import { useFocusTrap } from "@/components/ui/useFocusTrap";

export interface OrbitFigureFrameProps {
  sourceId: string;
  plotUrl?: string;
  designation?: string | null;
  mode?: string;
  period?: number;
  eccentricity?: number;
  semiMajorAxis?: number;
  nTransits?: number;
  nRv?: number;
  rmsMas?: number;
  tuweSingle?: number;
  tuweOrbit?: number;
  figureNumber?: string | number;
  title?: string;
  headingLevel?: "h2" | "h3";
  className?: string;
}

const ZOOM_LEVELS = [100, 125, 175, 250] as const;
type ZoomLevel = (typeof ZOOM_LEVELS)[number];

export function OrbitFigureFrame({
  sourceId,
  plotUrl,
  designation,
  mode,
  period,
  eccentricity,
  semiMajorAxis,
  nTransits,
  nRv,
  rmsMas,
  tuweSingle,
  tuweOrbit,
  figureNumber,
  title = "Orbit and residual diagnostics",
  headingLevel = "h3",
  className = "",
}: OrbitFigureFrameProps) {
  const resolvedUrl = plotUrl ?? `/api/plots/${sourceId}`;
  const dialogTitleId = useId();
  const lightboxPanelRef = useRef<HTMLDivElement | null>(null);
  const closeButtonRef = useRef<HTMLButtonElement | null>(null);

  const [loadError, setLoadError] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [downloadError, setDownloadError] = useState<string | null>(null);
  const [lightboxOpen, setLightboxOpen] = useState(false);
  const [zoom, setZoom] = useState<ZoomLevel>(100);

  const hasRvPanel = mode === "joint" || (typeof nRv === "number" && nRv > 0);
  const plotIntrinsicWidth = hasRvPanel ? 1150 : 772;
  const plotIntrinsicHeight = 382;
  const plotAspectRatio = hasRvPanel ? "1150 / 382" : "772 / 382";
  const isTriple = mode === "triple";
  const HeadingTag = headingLevel;

  useFocusTrap(lightboxPanelRef, {
    active: lightboxOpen,
    initialFocusRef: closeButtonRef,
    onEscape: () => setLightboxOpen(false),
    lockScroll: true,
    restoreFocus: true,
  });

  const handleDownload = async () => {
    setDownloading(true);
    setDownloadError(null);
    try {
      const slug = designation
        ? `${designation.toLowerCase()}-${sourceId}`
        : `gaia-dr4-${sourceId}`;
      await downloadSvgUrl(resolvedUrl, `starbuster-orbit-${slug}.svg`);
    } catch {
      setDownloadError("Could not download SVG plot.");
    } finally {
      setDownloading(false);
    }
  };

  const openLightbox = () => {
    if (loadError) return;
    setZoom(100);
    setLightboxOpen(true);
  };

  const captionBody = (
    <>
      {hasRvPanel ? "Three-panel" : "Two-panel"} orbital solution for{" "}
      {designation ? `${designation} (` : ""}Gaia DR4{" "}
      <code className="font-code text-[11px]">{sourceId}</code>
      {designation ? ")" : ""}
      {typeof period === "number" && typeof eccentricity === "number"
        ? ` (P = ${fmtNum(period, 2)} d, e = ${fmtNum(eccentricity, 3)}${
            typeof semiMajorAxis === "number" ? `, a₀ = ${fmtNum(semiMajorAxis, 3)} mas` : ""
          })`
        : ""}
      . Left: sky-plane photocenter Keplerian ellipse (Δα* East left, Δδ North up, mas) with
      barycenter cross, red periastron epoch marker
      {isTriple ? ", and outer acceleration vector" : ""}. {hasRvPanel ? "Center" : "Right"}:
      phase-folded Gaia along-scan orbital signal (w_orb, mas) with 1σ transit error bars,
      periastron phase φ = 0 vertical line, and normalized (O − C)/σ residuals (shaded ±1σ band,
      dashed ±3σ bounds).
      {hasRvPanel
        ? " Right: phase-folded radial-velocity model (km s⁻¹) and normalized RV residuals."
        : ""}
      {typeof tuweSingle === "number" && typeof tuweOrbit === "number"
        ? ` Transit unit-weight error drops from TUWE = ${fmtNum(tuweSingle, 2)} (single star) to ${fmtNum(tuweOrbit, 2)} (orbit).`
        : ""}
    </>
  );

  return (
    <>
      <figure
        className={`paper-avoid-break overflow-hidden rounded-md border border-[var(--border-default,#e4e4e7)] bg-[var(--bg-canvas,#ffffff)] ${className}`}
      >
        {/* Header & Controls */}
        <div className="flex flex-col gap-3 border-b border-[var(--border-default,#e4e4e7)] px-4 py-3.5 sm:flex-row sm:items-start sm:justify-between sm:px-5 sm:py-4">
          <div className="min-w-0">
            <HeadingTag className="text-sm font-semibold leading-5 text-[var(--ink-primary,#18181b)]">
              {figureNumber !== undefined ? (
                <span className="mr-1.5 font-semibold text-[var(--ink-secondary,#52525b)] tnum">
                  Figure {figureNumber}.
                </span>
              ) : null}
              {title}
            </HeadingTag>
            <p className="mt-1 text-xs leading-5 text-[var(--ink-muted,#71717a)] tnum">
              {designation ? `${designation} · ` : ""}
              Gaia DR4 <code className="font-code text-[11px]">{sourceId}</code>
              {typeof nTransits === "number" ? ` · ${nTransits} transits` : ""}
              {hasRvPanel && typeof nRv === "number" ? ` · ${nRv} RVs` : ""}
              {typeof rmsMas === "number" ? ` · RMS ${fmtNum(rmsMas, 3)} mas` : ""}
            </p>
          </div>

          <div className="no-print flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={loadError}
              onClick={openLightbox}
              className="inline-flex items-center gap-1.5 rounded-md border border-[var(--accent-border,#bfdbfe)] bg-[var(--accent-subtle,#eff6ff)] px-2.5 py-1 text-xs font-medium text-[var(--accent,#1d4ed8)] hover:border-[var(--accent,#1d4ed8)] disabled:cursor-not-allowed disabled:opacity-50"
            >
              <Maximize2 className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Inspect full screen</span>
            </button>

            <a
              href={resolvedUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 rounded-md border border-[var(--border-default,#e4e4e7)] bg-[var(--bg-canvas,#ffffff)] px-2.5 py-1 text-xs font-medium text-[var(--ink-secondary,#52525b)] hover:bg-[var(--bg-subtle,#fafafa)] hover:text-[var(--ink-primary,#18181b)]"
            >
              <span>Open full SVG</span>
              <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
            </a>

            <button
              type="button"
              disabled={downloading || loadError}
              onClick={handleDownload}
              className="inline-flex items-center gap-1.5 rounded-md border border-[var(--border-default,#e4e4e7)] bg-[var(--bg-canvas,#ffffff)] px-2.5 py-1 text-xs font-medium text-[var(--ink-secondary,#52525b)] hover:bg-[var(--bg-subtle,#fafafa)] hover:text-[var(--ink-primary,#18181b)] disabled:cursor-not-allowed disabled:opacity-50"
            >
              <Download className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{downloading ? "Downloading..." : "Download SVG"}</span>
            </button>
          </div>
        </div>

        {downloadError ? (
          <div
            role="alert"
            className="border-b border-[var(--border-default,#e4e4e7)] bg-[var(--bg-subtle,#fafafa)] px-4 py-2 text-xs font-medium text-[#b84b00] sm:px-5"
          >
            {downloadError}
          </div>
        ) : null}

        {/* Paper Figure Frame */}
        <div className="bg-white p-3 sm:p-4">
          {loadError ? (
            <div className="bg-[var(--bg-subtle,#fafafa)]/50 px-4 py-10 text-center text-xs text-[var(--ink-muted,#71717a)]">
              Diagnostic orbit SVG is not available for Gaia DR4{" "}
              <code className="font-code">{sourceId}</code>.
            </div>
          ) : (
            <>
              <div className="overflow-x-auto bg-white">
                <button
                  type="button"
                  onClick={openLightbox}
                  aria-label={`Inspect full-screen orbit and residual figure for ${designation ? `${designation}, ` : ""}Gaia DR4 ${sourceId}`}
                  className="block w-full cursor-zoom-in bg-white text-left"
                >
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={resolvedUrl}
                    alt={`Multi-panel diagnostic orbit plot for ${designation ? `${designation}, ` : ""}Gaia DR4 ${sourceId}`}
                    width={plotIntrinsicWidth}
                    height={plotIntrinsicHeight}
                    style={{ aspectRatio: plotAspectRatio }}
                    onError={() => setLoadError(true)}
                    className="block h-auto w-full min-w-[640px]"
                  />
                </button>
              </div>
              <p className="no-print mt-2 text-xs text-[var(--ink-muted,#71717a)] sm:hidden">
                Swipe horizontally to pan panels, or select Inspect full screen to zoom residuals.
              </p>
            </>
          )}
        </div>

        {/* Academic Caption */}
        <figcaption className="border-t border-[var(--border-default,#e4e4e7)] bg-[var(--bg-subtle,#fafafa)]/60 px-4 py-3 text-xs leading-5 text-[var(--ink-muted,#71717a)] tnum sm:px-5">
          {captionBody}
        </figcaption>
      </figure>

      {/* Full-screen Paper Mat Lightbox & Residual Zoom */}
      {lightboxOpen && typeof document !== "undefined"
        ? createPortal(
            <div
              role="dialog"
              aria-modal="true"
              aria-labelledby={dialogTitleId}
              onClick={() => setLightboxOpen(false)}
              className="no-print fixed inset-0 z-50 flex items-center justify-center bg-zinc-950/75 p-2 sm:p-6"
            >
              <div
                ref={lightboxPanelRef}
                tabIndex={-1}
                onClick={(e) => e.stopPropagation()}
                className="flex max-h-[94vh] w-full max-w-[1440px] flex-col overflow-hidden rounded-md border border-[var(--border-strong,#d4d4d8)] bg-white"
              >
            {/* Lightbox Toolbar */}
            <div className="flex flex-col gap-3 border-b border-[var(--border-default,#e4e4e7)] bg-[var(--bg-subtle,#fafafa)] px-4 py-3 sm:flex-row sm:items-center sm:justify-between sm:px-5">
              <div className="min-w-0">
                <h2
                  id={dialogTitleId}
                  className="text-sm font-semibold leading-5 text-[var(--ink-primary,#18181b)]"
                >
                  {figureNumber !== undefined ? (
                    <span className="mr-1.5 font-semibold text-[var(--ink-secondary,#52525b)] tnum">
                      Figure {figureNumber}.
                    </span>
                  ) : null}
                  {title}
                </h2>
                <p className="mt-0.5 text-xs text-[var(--ink-muted,#71717a)] tnum">
                  {designation ? `${designation} · ` : ""}
                  Gaia DR4 <code className="font-code text-[11px]">{sourceId}</code>
                  {typeof period === "number" ? ` · P = ${fmtNum(period, 2)} d` : ""}
                  {typeof eccentricity === "number" ? ` · e = ${fmtNum(eccentricity, 3)}` : ""}
                  {typeof rmsMas === "number" ? ` · RMS ${fmtNum(rmsMas, 3)} mas` : ""}
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <div
                  role="group"
                  aria-label="Residual zoom scale"
                  className="inline-flex items-center rounded-md border border-[var(--border-default,#e4e4e7)] bg-[var(--bg-canvas,#ffffff)] p-0.5 text-xs tnum"
                >
                  {ZOOM_LEVELS.map((level) => {
                    const selected = zoom === level;
                    return (
                      <button
                        key={level}
                        type="button"
                        onClick={() => setZoom(level)}
                        aria-pressed={selected}
                        className={`rounded px-2 py-0.5 font-medium transition-colors ${
                          selected
                            ? "bg-[var(--accent-subtle,#eff6ff)] text-[var(--accent,#1d4ed8)] ring-1 ring-inset ring-[var(--accent-border,#bfdbfe)]"
                            : "text-[var(--ink-secondary,#52525b)] hover:text-[var(--ink-primary,#18181b)]"
                        }`}
                      >
                        {level === 100 ? "Fit" : `${level}%`}
                      </button>
                    );
                  })}
                </div>

                <button
                  type="button"
                  disabled={downloading}
                  onClick={handleDownload}
                  className="inline-flex items-center gap-1.5 rounded-md border border-[var(--border-default,#e4e4e7)] bg-[var(--bg-canvas,#ffffff)] px-2.5 py-1 text-xs font-medium text-[var(--ink-secondary,#52525b)] hover:bg-[var(--bg-subtle,#fafafa)] hover:text-[var(--ink-primary,#18181b)] disabled:cursor-not-allowed disabled:opacity-50"
                >
                  <Download className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>{downloading ? "Downloading..." : "Download SVG"}</span>
                </button>

                <button
                  ref={closeButtonRef}
                  type="button"
                  onClick={() => setLightboxOpen(false)}
                  aria-label="Close full-screen orbit figure"
                  className="inline-flex items-center gap-1 rounded-md border border-[var(--border-default,#e4e4e7)] bg-[var(--bg-canvas,#ffffff)] px-2.5 py-1 text-xs font-medium text-[var(--ink-primary,#18181b)] hover:bg-[var(--bg-subtle,#fafafa)]"
                >
                  <X className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Close</span>
                </button>
              </div>
            </div>

            {/* Lightbox download error alert */}
            {downloadError ? (
              <div
                role="alert"
                className="border-b border-[var(--border-default,#e4e4e7)] bg-[var(--bg-subtle,#fafafa)] px-4 py-2 text-xs font-medium text-[#b84b00] sm:px-5"
              >
                {downloadError}
              </div>
            ) : null}

            {/* White Paper Mat */}
            <div className="flex-1 overflow-auto overscroll-contain bg-white p-4 sm:p-8">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={resolvedUrl}
                alt={`Full-screen diagnostic orbit plot for ${designation ? `${designation}, ` : ""}Gaia DR4 ${sourceId}`}
                width={plotIntrinsicWidth}
                height={plotIntrinsicHeight}
                style={
                  zoom === 100
                    ? { aspectRatio: plotAspectRatio }
                    : {
                        aspectRatio: plotAspectRatio,
                        width: `${zoom}%`,
                        minWidth: `${Math.round(9.6 * zoom)}px`,
                      }
                }
                className={
                  zoom === 100
                    ? "mx-auto block h-auto w-full max-w-[1360px]"
                    : "block h-auto max-w-none"
                }
              />
            </div>

            {/* Lightbox Caption Footer */}
            <div className="border-t border-[var(--border-default,#e4e4e7)] bg-[var(--bg-subtle,#fafafa)] px-4 py-2.5 text-xs leading-5 text-[var(--ink-muted,#71717a)] tnum sm:px-5">
              {captionBody}
            </div>
          </div>
        </div>,
            document.body
          )
        : null}
    </>
  );
}
