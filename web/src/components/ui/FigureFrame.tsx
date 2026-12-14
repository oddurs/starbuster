import type { ReactNode } from "react";

export interface FigureFrameProps {
  figureNumber?: string | number;
  title?: ReactNode;
  subtitle?: ReactNode;
  caption?: ReactNode;
  sourceNote?: ReactNode;
  actions?: ReactNode;
  padded?: boolean;
  id?: string;
  className?: string;
  children: ReactNode;
}

export function FigureFrame({
  figureNumber,
  title,
  subtitle,
  caption,
  sourceNote,
  actions,
  padded = true,
  id,
  className = "",
  children,
}: FigureFrameProps) {
  const hasHeader = Boolean(
    title || subtitle || actions || (figureNumber !== undefined && !caption)
  );
  const hasFooter = Boolean(caption || sourceNote);
  const showNumberInHeader = figureNumber !== undefined && Boolean(title);
  const showNumberInCaption =
    figureNumber !== undefined && !title && Boolean(caption);

  return (
    <figure
      id={id}
      className={[
        "paper-avoid-break overflow-hidden rounded-[var(--radius-md)] border border-[var(--border-default)] bg-[var(--bg-canvas)]",
        id ? "scroll-mt-20" : "",
        className,
      ]
        .filter(Boolean)
        .join(" ")}
    >
      {hasHeader ? (
        <div className="flex flex-col gap-2 border-b border-[var(--border-default)] bg-[var(--bg-subtle)] px-4 py-3 sm:flex-row sm:items-start sm:justify-between">
          <div className="min-w-0">
            {title ? (
              <div className="text-sm font-medium leading-5 text-[var(--ink-primary)]">
                {showNumberInHeader ? (
                  <span className="mr-1.5 font-semibold text-[var(--ink-primary)] tnum">
                    Figure {figureNumber}.
                  </span>
                ) : null}
                <span>{title}</span>
              </div>
            ) : figureNumber !== undefined && !caption ? (
              <div className="text-sm font-semibold leading-5 text-[var(--ink-primary)] tnum">
                Figure {figureNumber}
              </div>
            ) : null}
            {subtitle ? (
              <p className="mt-0.5 text-xs leading-5 text-[var(--ink-secondary)] tnum">
                {subtitle}
              </p>
            ) : null}
          </div>
          {actions ? (
            <div className="no-print flex shrink-0 flex-wrap items-center gap-2">
              {actions}
            </div>
          ) : null}
        </div>
      ) : null}

      <div
        className={[
          "w-full overflow-x-auto bg-[var(--bg-canvas)]",
          padded ? "p-4 sm:p-5" : "",
        ]
          .filter(Boolean)
          .join(" ")}
      >
        {children}
      </div>

      {hasFooter ? (
        <figcaption className="space-y-1.5 border-t border-[var(--border-default)] bg-[var(--bg-subtle)] px-4 py-3 text-xs leading-5 text-[var(--ink-secondary)]">
          {caption ? (
            <p>
              {showNumberInCaption ? (
                <strong className="mr-1.5 font-semibold text-[var(--ink-primary)] tnum">
                  Figure {figureNumber}.
                </strong>
              ) : null}
              {caption}
            </p>
          ) : null}
          {sourceNote ? (
            <p className="text-[var(--ink-muted)]">{sourceNote}</p>
          ) : null}
        </figcaption>
      ) : null}
    </figure>
  );
}
