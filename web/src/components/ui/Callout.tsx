import type { ReactNode } from "react";
import { AlertCircle, AlertTriangle, CheckCircle2, Info } from "lucide-react";

export type CalloutTone = "neutral" | "info" | "pass" | "warn" | "fail";

const CONTAINER_CLASSES: Record<CalloutTone, string> = {
  neutral:
    "border-[var(--border-default)] bg-[var(--bg-subtle)] text-[var(--ink-secondary)]",
  info: "border-[var(--accent-border)] bg-[var(--accent-subtle)] text-[#172554]",
  pass: "border-[var(--tone-pass-border)] bg-[var(--tone-pass-bg)] text-[#064e3b]",
  warn: "border-[var(--tone-warn-border)] bg-[var(--tone-warn-bg)] text-[#451a03]",
  fail: "border-[var(--tone-fail-border)] bg-[var(--tone-fail-bg)] text-[#450a0a]",
};

const TITLE_CLASSES: Record<CalloutTone, string> = {
  neutral: "text-[var(--ink-primary)]",
  info: "text-[#172554]",
  pass: "text-[var(--tone-pass-ink)]",
  warn: "text-[var(--tone-warn-ink)]",
  fail: "text-[var(--tone-fail-ink)]",
};

const ICON_CLASSES: Record<CalloutTone, string> = {
  neutral: "text-[var(--ink-muted)]",
  info: "text-[var(--accent)]",
  pass: "text-[var(--tone-pass-ink)]",
  warn: "text-[var(--tone-warn-ink)]",
  fail: "text-[var(--tone-fail-ink)]",
};

export interface CalloutProps {
  tone?: CalloutTone;
  title?: ReactNode;
  actions?: ReactNode;
  hideIcon?: boolean;
  role?: "note" | "status" | "alert";
  children: ReactNode;
  className?: string;
}

export function Callout({
  tone = "neutral",
  title,
  actions,
  hideIcon = false,
  role,
  children,
  className = "",
}: CalloutProps) {
  const resolvedRole = role ?? (tone === "fail" ? "alert" : "note");
  const Icon =
    tone === "fail"
      ? AlertCircle
      : tone === "warn"
        ? AlertTriangle
        : tone === "pass"
          ? CheckCircle2
          : Info;

  return (
    <div
      role={resolvedRole}
      className={[
        "rounded-[var(--radius-md)] border px-4 py-3 text-sm leading-6",
        CONTAINER_CLASSES[tone],
        className,
      ]
        .filter(Boolean)
        .join(" ")}
    >
      <div className="flex items-start gap-3">
        {!hideIcon ? (
          <Icon
            strokeWidth={1.75}
            aria-hidden="true"
            className={`mt-1 h-4 w-4 shrink-0 ${ICON_CLASSES[tone]}`}
          />
        ) : null}
        <div className="min-w-0 flex-1 space-y-1">
          {title ? (
            <div className={`font-medium leading-5 ${TITLE_CLASSES[tone]}`}>
              {title}
            </div>
          ) : null}
          <div className="text-sm leading-6">{children}</div>
          {actions ? (
            <div className="no-print flex flex-wrap items-center gap-2 pt-1">
              {actions}
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
}
