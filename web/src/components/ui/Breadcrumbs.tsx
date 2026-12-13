import Link from "next/link";
import { ChevronRight } from "lucide-react";

export interface BreadcrumbItem {
  label: string;
  href?: string;
  code?: boolean;
}

export interface BreadcrumbsProps {
  items: readonly BreadcrumbItem[];
  className?: string;
}

export function Breadcrumbs({ items, className = "" }: BreadcrumbsProps) {
  if (items.length === 0) return null;

  return (
    <nav
      aria-label="Breadcrumb"
      className={["no-print", className].filter(Boolean).join(" ")}
    >
      <ol className="flex flex-wrap items-center gap-1.5 text-xs text-[var(--ink-muted)]">
        {items.map((item, idx) => {
          const isLast = idx === items.length - 1;
          const labelClass = item.code ? "font-code" : "";
          return (
            <li
              key={`${item.label}-${idx}`}
              className="inline-flex min-w-0 items-center gap-1.5"
            >
              {idx > 0 ? (
                <ChevronRight
                  strokeWidth={1.6}
                  aria-hidden="true"
                  className="h-3.5 w-3.5 shrink-0 text-[var(--border-strong)]"
                />
              ) : null}
              {item.href && !isLast ? (
                <Link
                  href={item.href}
                  className={[
                    "truncate transition-colors hover:text-[var(--ink-primary)] hover:underline underline-offset-3",
                    labelClass,
                  ]
                    .filter(Boolean)
                    .join(" ")}
                >
                  {item.label}
                </Link>
              ) : (
                <span
                  aria-current={isLast ? "page" : undefined}
                  className={[
                    "max-w-[16rem] truncate sm:max-w-[28rem]",
                    isLast
                      ? "font-medium text-[var(--ink-primary)]"
                      : "text-[var(--ink-secondary)]",
                    labelClass,
                  ]
                    .filter(Boolean)
                    .join(" ")}
                >
                  {item.label}
                </span>
              )}
            </li>
          );
        })}
      </ol>
    </nav>
  );
}
