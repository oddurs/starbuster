import type { ReactNode } from "react";
import { AlertCircle, Database, Inbox } from "lucide-react";

export type EmptyStateTone = "empty" | "unavailable" | "error";

const CONTAINER_CLASSES: Record<EmptyStateTone, string> = {
  empty:
    "border-dashed border-[var(--border-strong)] bg-[var(--bg-subtle)] text-[var(--ink-secondary)]",
  unavailable:
    "border-dashed border-[var(--border-strong)] bg-[var(--bg-subtle)] text-[var(--ink-secondary)]",
  error:
    "border-solid border-[var(--tone-fail-border)] bg-[var(--tone-fail-bg)] text-[var(--tone-fail-ink)]",
};

const ICON_CLASSES: Record<EmptyStateTone, string> = {
  empty: "text-[var(--ink-muted)]",
  unavailable: "text-[var(--ink-muted)]",
  error: "text-[var(--tone-fail-ink)]",
};

export interface EmptyStateProps {
  title: string;
  description?: ReactNode;
  tone?: EmptyStateTone;
  action?: ReactNode;
  codeDetail?: string;
  compact?: boolean;
  className?: string;
}

export function EmptyState({
  title,
  description,
  tone = "empty",
  action,
  codeDetail,
  compact = false,
  className = "",
}: EmptyStateProps) {
  const Icon =
    tone === "error"
      ? AlertCircle
      : tone === "unavailable"
        ? Database
        : Inbox;

  return (
    <div
      role={tone === "error" ? "alert" : "status"}
      className={[
        "flex flex-col items-center justify-center rounded-[var(--radius-md)] border text-center",
        compact ? "px-4 py-6" : "px-6 py-10",
        CONTAINER_CLASSES[tone],
        className,
      ]
        .filter(Boolean)
        .join(" ")}
    >
      <Icon
        strokeWidth={1.6}
        aria-hidden="true"
        className={`h-5 w-5 ${ICON_CLASSES[tone]}`}
      />
      <p
        className={[
          "mt-2.5 text-sm font-medium",
          tone === "error"
            ? "text-[var(--tone-fail-ink)]"
            : "text-[var(--ink-primary)]",
        ].join(" ")}
      >
        {title}
      </p>
      {description ? (
        <p
          className={[
            "mt-1 max-w-md text-xs leading-5",
            tone === "error"
              ? "text-[var(--tone-fail-ink)]"
              : "text-[var(--ink-secondary)]",
          ].join(" ")}
        >
          {description}
        </p>
      ) : null}
      {codeDetail ? (
        <code className="font-code mt-2.5 inline-block max-w-full break-all rounded-[var(--radius-sm)] border border-[var(--border-default)] bg-[var(--bg-canvas)] px-2 py-0.5 text-[11px] text-[var(--ink-secondary)]">
          {codeDetail}
        </code>
      ) : null}
      {action ? (
        <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
          {action}
        </div>
      ) : null}
    </div>
  );
}
