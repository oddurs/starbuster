import type { ReactNode } from "react";
import { AlertCircle, AlertTriangle, Info } from "lucide-react";

export type CalloutTone = "neutral" | "info" | "warn" | "fail";

const CONTAINER_CLASSES: Record<CalloutTone, string> = {
  neutral: "border-zinc-200 bg-zinc-50 text-zinc-800",
  info: "border-blue-200 bg-blue-50/70 text-blue-950",
  warn: "border-amber-200 bg-amber-50/80 text-amber-950",
  fail: "border-red-200 bg-red-50/80 text-red-950",
};

const TITLE_CLASSES: Record<CalloutTone, string> = {
  neutral: "text-zinc-950",
  info: "text-blue-950",
  warn: "text-amber-950",
  fail: "text-red-950",
};

const ICON_CLASSES: Record<CalloutTone, string> = {
  neutral: "text-zinc-500",
  info: "text-blue-700",
  warn: "text-amber-700",
  fail: "text-red-700",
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
        : Info;

  return (
    <div
      role={resolvedRole}
      className={[
        "rounded-md border px-4 py-3 text-sm leading-6",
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
            <div className="flex flex-wrap items-center gap-2 pt-1">
              {actions}
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
}
