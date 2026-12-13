"use client";

import { useState } from "react";

interface CorrelationHeatmapProps {
  paramNames: string[];
  matrix: number[][];
  ess?: number | null;
  method?: string | null;
}

const PARAM_LABELS: Record<string, string> = {
  period: "P",
  P: "P",
  eccentricity: "e",
  e: "e",
  t_periastron: "T0",
  T0: "T0",
  semi_major_axis: "a0",
  a0: "a0",
  inclination: "i",
  i: "i",
  arg_periastron: "ω",
  omega: "ω",
  pos_ascending_node: "Ω",
  Omega: "Ω",
  parallax: "ϖ",
  pmra: "μ_α*",
  pmdec: "μ_δ",
  jitter: "σ_jit",
  gamma_kms: "γ",
  semi_amplitude_kms: "K1",
  accel_ra: "a_α*",
  accel_dec: "a_δ",
  mass_function: "f(M)",
  m2: "M2",
};

function shortLabel(name: string): string {
  return PARAM_LABELS[name] ?? name;
}

function cellBackground(r: number, isDiag: boolean): string {
  if (isDiag) return "#f4f4f5";
  const clamped = Math.max(-1, Math.min(1, r));
  const intensity = Math.abs(clamped);
  const alpha = 0.06 + intensity * 0.48;
  if (clamped >= 0) {
    return `rgba(217, 119, 6, ${alpha.toFixed(3)})`;
  }
  return `rgba(29, 78, 216, ${alpha.toFixed(3)})`;
}

export function CorrelationHeatmap({
  paramNames,
  matrix,
  ess,
  method,
}: CorrelationHeatmapProps) {
  const [hovered, setHovered] = useState<{ i: number; j: number } | null>(null);

  const n = Math.min(paramNames.length, matrix.length);
  if (n === 0) return null;

  const activeVal =
    hovered !== null ? (matrix[hovered.i]?.[hovered.j] ?? null) : null;

  return (
    <section className="space-y-4 border-t border-zinc-200 pt-6">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h2 className="text-base font-semibold tracking-tight text-zinc-950">
            Parameter correlation matrix
          </h2>
          <p className="mt-0.5 text-xs text-zinc-500">
            Hover any cell to inspect the Pearson correlation coefficient from
            the conditional posterior samples.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3 text-xs text-zinc-600 tnum">
          {method ? (
            <code className="font-code rounded bg-zinc-100 px-1.5 py-0.5 text-[11px] text-zinc-700">
              {method}
            </code>
          ) : null}
          {typeof ess === "number" && Number.isFinite(ess) ? (
            <span>ESS {Math.round(ess)}</span>
          ) : null}
          <span className="text-blue-700">−1.0 blue</span>
          <span className="text-amber-700">+1.0 amber</span>
        </div>
      </div>

      {/* Live Hover Readout */}
      <div className="flex h-8 items-center justify-between rounded-md border border-zinc-200 bg-zinc-50 px-3 text-xs tnum">
        {hovered !== null && typeof activeVal === "number" ? (
          <>
            <span className="font-code text-zinc-700">
              corr({paramNames[hovered.i]}, {paramNames[hovered.j]})
            </span>
            <span className="font-semibold text-zinc-950">
              {activeVal >= 0 ? "+" : ""}
              {activeVal.toFixed(3)}
            </span>
          </>
        ) : (
          <span className="text-zinc-500">
            Hover a matrix cell for the exact correlation coefficient
          </span>
        )}
      </div>

      {/* Matrix Grid */}
      <div className="overflow-x-auto">
        <table className="border-collapse text-[11px] tnum">
          <thead>
            <tr>
              <th className="p-1.5 text-left text-zinc-500" />
              {paramNames.slice(0, n).map((name, j) => (
                <th
                  key={`col-${name}-${j}`}
                  className={`min-w-[44px] px-1.5 py-1 text-center font-medium ${
                    hovered?.j === j ? "text-blue-700" : "text-zinc-500"
                  }`}
                  title={name}
                >
                  {shortLabel(name)}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {paramNames.slice(0, n).map((rowName, i) => (
              <tr key={`row-${rowName}-${i}`}>
                <th
                  className={`py-1 pr-2.5 text-right font-medium whitespace-nowrap ${
                    hovered?.i === i ? "text-blue-700" : "text-zinc-500"
                  }`}
                  title={rowName}
                >
                  {shortLabel(rowName)}
                </th>
                {paramNames.slice(0, n).map((colName, j) => {
                  const val = Number(matrix[i]?.[j] ?? 0);
                  const isDiag = i === j;
                  const isHover = hovered?.i === i && hovered?.j === j;
                  return (
                    <td
                      key={`cell-${rowName}-${colName}-${i}-${j}`}
                      onMouseEnter={() => setHovered({ i, j })}
                      onMouseLeave={() => setHovered(null)}
                      style={{ backgroundColor: cellBackground(val, isDiag) }}
                      className={`h-8 min-w-[44px] cursor-crosshair border border-white px-1 text-center transition-all ${
                        isHover
                          ? "ring-1 ring-blue-700 font-semibold text-zinc-950"
                          : isDiag
                            ? "text-zinc-500"
                            : "text-zinc-900"
                      }`}
                    >
                      {Number.isFinite(val) ? val.toFixed(2) : "—"}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
