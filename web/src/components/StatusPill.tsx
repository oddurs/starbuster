import type { ReactNode } from "react";

export type StatusTone = "pass" | "warn" | "fail" | "neutral" | "accent";

const TONE_CLASSES: Record<StatusTone, string> = {
  pass: "border-emerald-200 bg-emerald-50 text-emerald-800",
  warn: "border-amber-200 bg-amber-50 text-amber-800",
  fail: "border-red-200 bg-red-50 text-red-800",
  neutral: "border-zinc-200 bg-zinc-100 text-zinc-700",
  accent: "border-blue-200 bg-blue-50 text-blue-800",
};

export function StatusPill({
  tone = "neutral",
  children,
  className = "",
}: {
  tone?: StatusTone;
  children: ReactNode;
  className?: string;
}) {
  return (
    <span
      className={`inline-flex items-center rounded border px-1.5 py-0.5 text-xs font-medium leading-none tnum ${TONE_CLASSES[tone]} ${className}`}
    >
      {children}
    </span>
  );
}

export function verificationTone(
  status: string | null | undefined
): StatusTone {
  if (status === "PASS" || status === "READY") return "pass";
  if (status === "WARN") return "warn";
  if (status === "FAIL" || status === "ERROR" || status === "BLOCKED") {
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
