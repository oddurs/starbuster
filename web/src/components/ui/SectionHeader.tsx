import type { ReactNode } from "react";

export type SectionHeadingLevel = "h1" | "h2" | "h3";
export type SectionHeaderSize = "display" | "page" | "section" | "compact";

const HEADING_CLASSES: Record<SectionHeaderSize, string> = {
  display: "type-display",
  page: "type-page",
  section: "type-section",
  compact: "text-base font-semibold leading-snug text-[var(--ink-primary)]",
};

const DESCRIPTION_CLASSES: Record<SectionHeaderSize, string> = {
  display:
    "mt-3 max-w-[var(--measure-prose)] text-base leading-7 text-[var(--ink-secondary)]",
  page: "mt-2 max-w-[var(--measure-prose)] text-sm leading-6 text-[var(--ink-secondary)] sm:text-[15px]",
  section:
    "mt-1 max-w-[var(--measure-prose)] text-sm leading-6 text-[var(--ink-secondary)]",
  compact:
    "mt-0.5 max-w-2xl text-xs leading-5 text-[var(--ink-secondary)]",
};

export interface SectionHeaderProps {
  title: ReactNode;
  description?: ReactNode;
  actions?: ReactNode;
  meta?: ReactNode;
  as?: SectionHeadingLevel;
  size?: SectionHeaderSize;
  bordered?: boolean;
  id?: string;
  className?: string;
}

export function SectionHeader({
  title,
  description,
  actions,
  meta,
  as = "h2",
  size,
  bordered,
  id,
  className = "",
}: SectionHeaderProps) {
  const resolvedSize: SectionHeaderSize =
    size ?? (as === "h1" ? "page" : as === "h2" ? "section" : "compact");
  const showBorder = bordered ?? as === "h1";
  const Heading = as;

  return (
    <header
      className={[
        showBorder ? "border-b border-[var(--border-default)] pb-5" : "",
        className,
      ]
        .filter(Boolean)
        .join(" ")}
    >
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div className="min-w-0">
          <Heading id={id} className={HEADING_CLASSES[resolvedSize]}>
            {title}
          </Heading>
          {description ? (
            <p className={DESCRIPTION_CLASSES[resolvedSize]}>{description}</p>
          ) : null}
          {meta ? (
            <div className="type-meta mt-2 flex flex-wrap items-center gap-x-4 gap-y-1">
              {meta}
            </div>
          ) : null}
        </div>
        {actions ? (
          <div className="no-print flex shrink-0 flex-wrap items-center gap-2">
            {actions}
          </div>
        ) : null}
      </div>
    </header>
  );
}
