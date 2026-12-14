"use client";

import { useEffect, useRef, useState } from "react";
import { AlertCircle, Check, Copy } from "lucide-react";
import { Button, type ButtonSize, type ButtonVariant } from "./Button";

export interface CopyButtonProps {
  text: string;
  label?: string;
  copiedLabel?: string;
  ariaLabel?: string;
  variant?: ButtonVariant;
  size?: ButtonSize;
  iconOnly?: boolean;
  resetMs?: number;
  className?: string;
  onCopied?: () => void;
}

type CopyState = "idle" | "copied" | "error";

async function copyTextToClipboard(text: string): Promise<boolean> {
  if (
    typeof navigator !== "undefined" &&
    navigator.clipboard &&
    typeof navigator.clipboard.writeText === "function"
  ) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // Fall through to selection fallback below.
    }
  }

  if (typeof document === "undefined") return false;
  const textarea = document.createElement("textarea");
  textarea.value = text;
  textarea.setAttribute("readonly", "");
  textarea.style.position = "fixed";
  textarea.style.opacity = "0";
  textarea.style.pointerEvents = "none";
  document.body.appendChild(textarea);
  textarea.select();
  let ok = false;
  try {
    ok = document.execCommand("copy");
  } catch {
    ok = false;
  } finally {
    document.body.removeChild(textarea);
  }
  return ok;
}

export function CopyButton({
  text,
  label = "Copy",
  copiedLabel = "Copied",
  ariaLabel,
  variant = "secondary",
  size = "sm",
  iconOnly = false,
  resetMs = 1800,
  className = "",
  onCopied,
}: CopyButtonProps) {
  const [state, setState] = useState<CopyState>("idle");
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (timerRef.current) {
        clearTimeout(timerRef.current);
      }
    };
  }, []);

  const handleCopy = async () => {
    if (timerRef.current) {
      clearTimeout(timerRef.current);
    }
    const ok = await copyTextToClipboard(text);
    if (ok) {
      setState("copied");
      onCopied?.();
    } else {
      setState("error");
    }
    timerRef.current = setTimeout(() => {
      setState("idle");
    }, resetMs);
  };

  const resolvedAriaLabel =
    ariaLabel ??
    (state === "copied"
      ? copiedLabel
      : state === "error"
        ? "Copy failed"
        : label);

  return (
    <>
      <Button
        variant={variant}
        size={size}
        onClick={handleCopy}
        aria-label={iconOnly ? resolvedAriaLabel : ariaLabel}
        title={iconOnly ? resolvedAriaLabel : undefined}
        className={[
          iconOnly ? (size === "sm" ? "w-8 px-0" : "w-9 px-0") : "",
          className,
        ]
          .filter(Boolean)
          .join(" ")}
      >
        {state === "copied" ? (
          <Check
            strokeWidth={1.85}
            aria-hidden="true"
            className="h-3.5 w-3.5 shrink-0 text-[var(--tone-pass-ink)]"
          />
        ) : state === "error" ? (
          <AlertCircle
            strokeWidth={1.85}
            aria-hidden="true"
            className="h-3.5 w-3.5 shrink-0 text-[var(--tone-fail-ink)]"
          />
        ) : (
          <Copy
            strokeWidth={1.65}
            aria-hidden="true"
            className="h-3.5 w-3.5 shrink-0 text-[var(--ink-muted)]"
          />
        )}
        {!iconOnly ? (
          <span className="inline-grid place-items-center">
            <span
              aria-hidden={state !== "idle" ? true : undefined}
              className={[
                "col-start-1 row-start-1",
                state === "idle" ? "" : "invisible",
              ]
                .filter(Boolean)
                .join(" ")}
            >
              {label}
            </span>
            <span
              aria-hidden={state !== "copied" ? true : undefined}
              className={[
                "col-start-1 row-start-1",
                state === "copied" ? "" : "invisible",
              ]
                .filter(Boolean)
                .join(" ")}
            >
              {copiedLabel}
            </span>
            {state === "error" ? (
              <span className="col-start-1 row-start-1">Copy failed</span>
            ) : null}
          </span>
        ) : null}
      </Button>
      <span className="sr-only" role="status" aria-live="polite">
        {state === "copied"
          ? `${copiedLabel} to clipboard`
          : state === "error"
            ? "Could not copy to clipboard"
            : ""}
      </span>
    </>
  );
}
