import type { ReactNode } from "react";

export type MetricValueTone = "default" | "accent" | "pass" | "warn" | "fail";

export interface MetricStripItem {
  label: string;
  value: ReactNode;
  unit?: ReactNode;
  detail?: ReactNode;
  tone?: MetricValueTone;
  code?: boolean;
}

export interface MetricStripProps {
  items: MetricStripItem[];
  layout?: "grid" | "inline";
  bordered?: "top-bottom" | "bottom" | "none";
  columns?: 2 | 3 | 4 | 5 | "auto";
  className?: string;
}

const VALUE_TONE_CLASSES: Record<MetricValueTone, string> = {
  default: "text-[var(--ink-primary)]",
  accent: "text-[var(--accent)]",
  pass: "text-[var(--tone-pass-ink)]",
  warn: "text-[var(--tone-warn-ink)]",
  fail: "text-[var(--tone-fail-ink)]",
};

const BORDER_CLASSES: Record<"top-bottom" | "bottom" | "none", string> = {
  "top-bottom": "border-y border-[var(--border-default)] py-4",
  bottom: "border-b border-[var(--border-default)] pb-4",
  none: "",
};

function gridColumnClasses(
  columns: MetricStripProps["columns"],
  count: number
): string {
  if (columns === 2) return "grid-cols-1 sm:grid-cols-2";
  if (columns === 3) return "grid-cols-2 sm:grid-cols-3";
  if (columns === 4) return "grid-cols-2 lg:grid-cols-4";
  if (columns === 5) return "grid-cols-2 sm:grid-cols-3 lg:grid-cols-5";
  if (count <= 2) return "grid-cols-1 sm:grid-cols-2";
  if (count === 3) return "grid-cols-2 sm:grid-cols-3";
  if (count === 4) return "grid-cols-2 lg:grid-cols-4";
  return "grid-cols-2 sm:grid-cols-3 lg:grid-cols-5";
}

export function MetricStrip({
  items,
  layout = "grid",
  bordered = "bottom",
  columns = "auto",
  className = "",
}: MetricStripProps) {
  if (items.length === 0) return null;

  const isDense = columns === 5 || (columns === "auto" && items.length >= 5);

  if (layout === "inline") {
    return (
      <dl
        className={[
          "flex flex-wrap items-baseline gap-x-6 gap-y-2 text-xs text-[var(--ink-secondary)] tnum",
          BORDER_CLASSES[bordered],
          className,
        ]
          .filter(Boolean)
          .join(" ")}
      >
        {items.map((item) => (
          <div
            key={item.label}
            className="flex min-w-0 flex-wrap items-baseline gap-1.5"
          >
            <dt className="order-2 text-[var(--ink-secondary)]">
              {item.label}
            </dt>
            <dd
              className={[
                "order-1 font-semibold",
                item.code ? "font-code" : "tnum",
                VALUE_TONE_CLASSES[item.tone ?? "default"],
              ].join(" ")}
            >
              <span>{item.value}</span>
              {item.unit ? (
                <span className="ml-1 font-normal text-[var(--ink-secondary)]">
                  {item.unit}
                </span>
              ) : null}
            </dd>
            {item.detail ? (
              <dd className="order-3 text-[var(--ink-muted)]">
                ({item.detail})
              </dd>
            ) : null}
          </div>
        ))}
      </dl>
    );
  }

  return (
    <dl
      className={[
        "grid gap-x-6 gap-y-4 tnum",
        gridColumnClasses(columns, items.length),
        BORDER_CLASSES[bordered],
        className,
      ]
        .filter(Boolean)
        .join(" ")}
    >
      {items.map((item) => (
        <div key={item.label} className="min-w-0">
          <dt className="text-xs font-medium text-[var(--ink-muted)]">
            {item.label}
          </dt>
          <dd
            className={[
              "mt-1 break-words font-semibold leading-snug",
              item.code
                ? "font-code text-base sm:text-lg"
                : isDense
                  ? "text-lg sm:text-xl tnum"
                  : "text-xl sm:text-2xl tnum",
              VALUE_TONE_CLASSES[item.tone ?? "default"],
            ].join(" ")}
          >
            <span>{item.value}</span>
            {item.unit ? (
              <span className="ml-1 text-sm font-normal text-[var(--ink-secondary)]">
                {item.unit}
              </span>
            ) : null}
          </dd>
          {item.detail ? (
            <dd className="mt-0.5 text-xs leading-5 text-[var(--ink-muted)]">
              {item.detail}
            </dd>
          ) : null}
        </div>
      ))}
    </dl>
  );
}
