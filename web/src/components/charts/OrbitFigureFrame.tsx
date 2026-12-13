"use client";

import { useState } from "react";
import { Download, ExternalLink } from "lucide-react";
import { fmtNum } from "@/lib/format";
import { downloadSvgUrl } from "@/lib/charts";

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
  className?: string;
}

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
  className = "",
}: OrbitFigureFrameProps) {
  const resolvedUrl = plotUrl ?? `/api/plots/${sourceId}`;
  const [loadError, setLoadError] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [downloadError, setDownloadError] = useState<string | null>(null);

  const hasRvPanel = mode === "joint" || (typeof nRv === "number" && nRv > 0);
  const isTriple = mode === "triple";

  const handleDownload = async () => {
    setDownloading(true);
    setDownloadError(null);
    try {
      const slug = designation
        ? `${designation.toLowerCase()}-${sourceId}`
        : `gaia-dr4-${sourceId}`;
      await downloadSvgUrl(resolvedUrl, `stjarna-orbit-${slug}.svg`);
    } catch {
      setDownloadError("Could not download SVG plot.");
    } finally {
      setDownloading(false);
    }
  };

  return (
    <figure
      className={`rounded-md border border-[var(--border-default,#e4e4e7)] bg-[var(--bg-canvas,#ffffff)] ${className}`}
    >
      {/* Header & Controls */}
      <div className="flex flex-col gap-3 border-b border-[var(--border-default,#e4e4e7)] px-4 py-3.5 sm:flex-row sm:items-center sm:justify-between sm:px-5">
        <div className="min-w-0">
          <h3 className="text-sm font-semibold text-[var(--ink-primary,#18181b)]">
            {figureNumber !== undefined ? (
              <span className="mr-1.5 font-medium text-[var(--ink-muted,#71717a)] tnum">
                Figure {figureNumber}.
              </span>
            ) : null}
            {title}
          </h3>
          <p className="mt-0.5 text-xs text-[var(--ink-muted,#71717a)] tnum">
            {designation ? `${designation} · ` : ""}
            Gaia DR4 <code className="font-code text-[11px]">{sourceId}</code>
            {typeof nTransits === "number" ? ` · ${nTransits} transits` : ""}
            {hasRvPanel && typeof nRv === "number" ? ` · ${nRv} RVs` : ""}
            {typeof rmsMas === "number" ? ` · RMS ${fmtNum(rmsMas, 3)} mas` : ""}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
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
          className="border-b border-[var(--border-default,#e4e4e7)] bg-[var(--bg-subtle,#fafafa)] px-4 py-2 text-xs text-[var(--dv-vermilion,#d55e00)] sm:px-5"
        >
          {downloadError}
        </div>
      ) : null}

      {/* Paper Figure Frame */}
      <div className="p-3 sm:p-4">
        {loadError ? (
          <div className="rounded border border-dashed border-[var(--border-default,#e4e4e7)] bg-[var(--bg-subtle,#fafafa)] px-4 py-10 text-center text-xs text-[var(--ink-muted,#71717a)]">
            Diagnostic orbit SVG is not available for Gaia DR4{" "}
            <code className="font-code">{sourceId}</code>.
          </div>
        ) : (
          <div className="overflow-x-auto bg-white">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={resolvedUrl}
              alt={`Multi-panel diagnostic orbit plot for ${designation ? `${designation}, ` : ""}Gaia DR4 ${sourceId}`}
              onError={() => setLoadError(true)}
              className="block h-auto w-full min-w-[640px]"
            />
          </div>
        )}
      </div>

      {/* Academic Caption */}
      <figcaption className="border-t border-[var(--border-default,#e4e4e7)] px-4 py-3 text-xs leading-5 text-[var(--ink-muted,#71717a)] tnum sm:px-5">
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
        barycenter cross, red periastron epoch marker{isTriple ? ", and outer acceleration vector" : ""}.{" "}
        {hasRvPanel ? "Center" : "Right"}: phase-folded Gaia along-scan orbital signal (w_orb, mas)
        with 1σ transit error bars, periastron phase φ = 0 vertical line, and normalized (O − C)/σ
        residuals (shaded ±1σ band, dashed ±3σ bounds).
        {hasRvPanel
          ? " Right: phase-folded radial-velocity model (km s⁻¹) and normalized RV residuals."
          : ""}
        {typeof tuweSingle === "number" && typeof tuweOrbit === "number"
          ? ` Transit unit-weight error drops from TUWE = ${fmtNum(tuweSingle, 2)} (single star) to ${fmtNum(tuweOrbit, 2)} (orbit).`
          : ""}
      </figcaption>
    </figure>
  );
}
