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
  const hasHeader = Boolean(title || subtitle || actions || (figureNumber !== undefined && !caption));
  const hasFooter = Boolean(caption || sourceNote);
  const showNumberInHeader = figureNumber !== undefined && Boolean(title);
  const showNumberInCaption = figureNumber !== undefined && !title && Boolean(caption);

  return (
    <figure
      id={id}
      className={[
        "paper-avoid-break overflow-hidden rounded-md border border-zinc-200 bg-white",
        className,
      ]
        .filter(Boolean)
        .join(" ")}
    >
      {hasHeader ? (
        <div className="flex flex-col gap-2 border-b border-zinc-200 bg-zinc-50 px-4 py-3 sm:flex-row sm:items-start sm:justify-between">
          <div className="min-w-0">
            {title ? (
              <div className="text-sm font-medium leading-5 text-zinc-950">
                {showNumberInHeader ? (
                  <span className="mr-1.5 font-semibold text-zinc-950 tnum">
                    Figure {figureNumber}.
                  </span>
                ) : null}
                <span>{title}</span>
              </div>
            ) : figureNumber !== undefined && !caption ? (
              <div className="text-sm font-semibold leading-5 text-zinc-950 tnum">
                Figure {figureNumber}
              </div>
            ) : null}
            {subtitle ? (
              <p className="mt-0.5 text-xs leading-5 text-zinc-600 tnum">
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
          "w-full overflow-x-auto bg-white",
          padded ? "p-4 sm:p-5" : "",
        ]
          .filter(Boolean)
          .join(" ")}
      >
        {children}
      </div>

      {hasFooter ? (
        <figcaption className="space-y-1.5 border-t border-zinc-200 bg-zinc-50/70 px-4 py-3 text-xs leading-5 text-zinc-600">
          {caption ? (
            <p>
              {showNumberInCaption ? (
                <strong className="mr-1.5 font-semibold text-zinc-900 tnum">
                  Figure {figureNumber}.
                </strong>
              ) : null}
              {caption}
            </p>
          ) : null}
          {sourceNote ? (
            <p className="text-zinc-500">{sourceNote}</p>
          ) : null}
        </figcaption>
      ) : null}
    </figure>
  );
}
