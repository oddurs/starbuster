import type { ReactNode } from "react";
import { AlertCircle, Database, Inbox } from "lucide-react";

export type EmptyStateTone = "empty" | "unavailable" | "error";

const CONTAINER_CLASSES: Record<EmptyStateTone, string> = {
  empty: "border-dashed border-zinc-300 bg-zinc-50/70 text-zinc-700",
  unavailable: "border-dashed border-zinc-300 bg-zinc-50/70 text-zinc-700",
  error: "border-solid border-red-200 bg-red-50/60 text-red-900",
};

const ICON_CLASSES: Record<EmptyStateTone, string> = {
  empty: "text-zinc-400",
  unavailable: "text-zinc-400",
  error: "text-red-700",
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
        "flex flex-col items-center justify-center rounded-md border text-center",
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
          tone === "error" ? "text-red-950" : "text-zinc-900",
        ].join(" ")}
      >
        {title}
      </p>
      {description ? (
        <p
          className={[
            "mt-1 max-w-md text-xs leading-5",
            tone === "error" ? "text-red-800" : "text-zinc-600",
          ].join(" ")}
        >
          {description}
        </p>
      ) : null}
      {codeDetail ? (
        <code className="font-code mt-2 inline-block max-w-full break-all rounded border border-zinc-200 bg-white px-2 py-0.5 text-[11px] text-zinc-700">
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
