import type { ReactNode } from "react";

export type BadgeTone = "pass" | "warn" | "fail" | "neutral" | "accent";
export type StatusTone = BadgeTone;
export type BadgeSize = "sm" | "md";

const TONE_CLASSES: Record<BadgeTone, string> = {
  pass: "border-[var(--tone-pass-border)] bg-[var(--tone-pass-bg)] text-[var(--tone-pass-ink)]",
  warn: "border-[var(--tone-warn-border)] bg-[var(--tone-warn-bg)] text-[var(--tone-warn-ink)]",
  fail: "border-[var(--tone-fail-border)] bg-[var(--tone-fail-bg)] text-[var(--tone-fail-ink)]",
  neutral:
    "border-[var(--tone-neutral-border)] bg-[var(--tone-neutral-bg)] text-[var(--tone-neutral-ink)]",
  accent:
    "border-[var(--accent-border)] bg-[var(--accent-subtle)] text-[var(--accent-ink)]",
};

const SIZE_CLASSES: Record<BadgeSize, string> = {
  sm: "px-1.5 py-0.5 text-xs leading-4",
  md: "px-2 py-0.5 text-xs leading-5",
};

export interface BadgeProps {
  tone?: BadgeTone;
  size?: BadgeSize;
  children: ReactNode;
  className?: string;
}

export function Badge({
  tone = "neutral",
  size = "sm",
  children,
  className = "",
}: BadgeProps) {
  return (
    <span
      className={[
        "inline-flex items-center rounded-[var(--radius-sm)] border font-medium whitespace-nowrap tnum",
        TONE_CLASSES[tone],
        SIZE_CLASSES[size],
        className,
      ]
        .filter(Boolean)
        .join(" ")}
    >
      {children}
    </span>
  );
}

export function verificationTone(
  status: string | null | undefined
): BadgeTone {
  if (status === "PASS" || status === "READY") return "pass";
  if (status === "WARN") return "warn";
  if (
    status === "FAIL" ||
    status === "ERROR" ||
    status === "BLOCKED" ||
    status === "REJECTED"
  ) {
    return "fail";
  }
  return "neutral";
}

export function formatTierLabel(tier: string): string {
  switch (tier) {
    case "GOLD":
      return "Gold";
    case "VERIFIED":
      return "Verified";
    case "PROVISIONAL":
      return "Provisional";
    case "REJECTED":
      return "Rejected";
    default:
      return tier;
  }
}

export function formatStatusLabel(status: string): string {
  switch (status) {
    case "PASS":
      return "Pass";
    case "WARN":
      return "Warn";
    case "FAIL":
      return "Fail";
    case "ERROR":
      return "Error";
    case "REJECTED":
      return "Rejected";
    case "UNAVAILABLE":
      return "Unavailable";
    case "NOT_APPLICABLE":
      return "Not applicable";
    case "READY":
      return "Ready";
    case "BLOCKED":
      return "Blocked";
    default:
      return status;
  }
}
