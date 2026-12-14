"use client";

import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";
import {
  METRIC_GLOSSARY_BY_KEY,
  type MetricGlossaryEntry,
} from "@/lib/copy";

export type GlossaryKey = MetricGlossaryEntry["key"];

export interface GlossaryTermProps {
  term: GlossaryKey;
  children?: ReactNode;
  className?: string;
}

interface PopoverCoords {
  top: number;
  left: number;
  width: number;
  placement: "bottom" | "top";
}

const VIEWPORT_MARGIN = 12;
const VERTICAL_GAP = 8;
const MAX_POPOVER_WIDTH = 352;
const ESTIMATED_POPOVER_HEIGHT = 230;

export function GlossaryTerm({
  term,
  children,
  className = "",
}: GlossaryTermProps) {
  const entry = METRIC_GLOSSARY_BY_KEY[term];
  const popoverId = useId();
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const panelRef = useRef<HTMLDivElement | null>(null);
  const closeButtonRef = useRef<HTMLButtonElement | null>(null);
  const [open, setOpen] = useState(false);
  const [coords, setCoords] = useState<PopoverCoords | null>(null);

  const updatePosition = useCallback(() => {
    const trigger = triggerRef.current;
    if (!trigger || typeof window === "undefined") return;

    const rect = trigger.getBoundingClientRect();
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const panelWidth = Math.min(MAX_POPOVER_WIDTH, vw - VIEWPORT_MARGIN * 2);
    const panelHeight =
      panelRef.current?.offsetHeight ?? ESTIMATED_POPOVER_HEIGHT;

    const spaceBelow = vh - rect.bottom - VIEWPORT_MARGIN;
    const spaceAbove = rect.top - VIEWPORT_MARGIN;
    const placement: "bottom" | "top" =
      spaceBelow >= panelHeight || spaceBelow >= spaceAbove ? "bottom" : "top";

    const rawTop =
      placement === "bottom"
        ? rect.bottom + VERTICAL_GAP
        : rect.top - panelHeight - VERTICAL_GAP;
    const top = Math.max(
      VIEWPORT_MARGIN,
      Math.min(rawTop, vh - panelHeight - VIEWPORT_MARGIN)
    );

    const centeredLeft = rect.left + rect.width / 2 - panelWidth / 2;
    const left = Math.max(
      VIEWPORT_MARGIN,
      Math.min(centeredLeft, vw - panelWidth - VIEWPORT_MARGIN)
    );

    setCoords({ top, left, width: panelWidth, placement });
  }, []);

  useLayoutEffect(() => {
    if (!open) return;
    updatePosition();
  }, [open, updatePosition]);

  useEffect(() => {
    if (!open) return;

    const focusFrame = window.requestAnimationFrame(() => {
      closeButtonRef.current?.focus();
    });

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        setOpen(false);
        triggerRef.current?.focus();
        return;
      }
      if (event.key === "Tab") {
        const panel = panelRef.current;
        const activeEl = document.activeElement;
        if (panel && activeEl && panel.contains(activeEl)) {
          event.preventDefault();
          setOpen(false);
          triggerRef.current?.focus();
        }
      }
    };

    const handleFocusIn = (event: FocusEvent) => {
      const target = event.target as Node | null;
      if (!target) return;
      if (
        triggerRef.current?.contains(target) ||
        panelRef.current?.contains(target)
      ) {
        return;
      }
      setOpen(false);
    };

    const handlePointerDown = (event: PointerEvent) => {
      const target = event.target as Node | null;
      if (!target) return;
      if (
        triggerRef.current?.contains(target) ||
        panelRef.current?.contains(target)
      ) {
        return;
      }
      setOpen(false);
    };

    const handleReposition = () => updatePosition();

    window.addEventListener("keydown", handleKeyDown);
    document.addEventListener("focusin", handleFocusIn);
    window.addEventListener("pointerdown", handlePointerDown);
    window.addEventListener("resize", handleReposition);
    window.addEventListener("scroll", handleReposition, true);

    return () => {
      window.cancelAnimationFrame(focusFrame);
      window.removeEventListener("keydown", handleKeyDown);
      document.removeEventListener("focusin", handleFocusIn);
      window.removeEventListener("pointerdown", handlePointerDown);
      window.removeEventListener("resize", handleReposition);
      window.removeEventListener("scroll", handleReposition, true);
    };
  }, [open, updatePosition]);

  if (!entry) {
    return <span>{children ?? term}</span>;
  }

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        aria-expanded={open}
        aria-controls={open ? popoverId : undefined}
        onClick={() => setOpen((prev) => !prev)}
        className={[
          "inline cursor-pointer rounded-[2px] p-0 text-left text-inherit",
          "underline decoration-dotted decoration-[var(--border-strong)] decoration-1 underline-offset-3",
          "transition-colors hover:text-[var(--accent)] hover:decoration-[var(--accent)]",
          open ? "text-[var(--accent)] decoration-[var(--accent)]" : "",
          className,
        ]
          .filter(Boolean)
          .join(" ")}
      >
        {children ?? entry.symbol}
      </button>

      {open && typeof document !== "undefined"
        ? createPortal(
            <div
              ref={panelRef}
              id={popoverId}
              role="dialog"
              aria-label={entry.term}
              style={{
                position: "fixed",
                top: coords ? `${coords.top}px` : "-9999px",
                left: coords ? `${coords.left}px` : "-9999px",
                width: coords ? `${coords.width}px` : `${MAX_POPOVER_WIDTH}px`,
              }}
              className="popover-elevation z-50 rounded-[var(--radius-md)] border border-[var(--border-default)] bg-[var(--bg-canvas)] p-3.5 text-left text-xs text-[var(--ink-primary)]"
            >
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                    <span className="text-sm font-semibold text-[var(--ink-primary)] tnum">
                      {entry.symbol}
                    </span>
                    <span className="text-[11px] text-[var(--ink-muted)]">
                      {entry.unit}
                    </span>
                  </div>
                  <div className="mt-0.5 text-xs font-medium text-[var(--ink-secondary)]">
                    {entry.term}
                  </div>
                </div>
                <button
                  ref={closeButtonRef}
                  type="button"
                  onClick={() => {
                    setOpen(false);
                    triggerRef.current?.focus();
                  }}
                  aria-label={`Close ${entry.symbol} definition`}
                  className="-mr-1 -mt-1 inline-flex h-6 w-6 shrink-0 cursor-pointer items-center justify-center rounded-[var(--radius-sm)] text-[var(--ink-muted)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--ink-primary)]"
                >
                  <X strokeWidth={1.75} aria-hidden="true" className="h-3.5 w-3.5" />
                </button>
              </div>

              <p className="mt-2.5 leading-5 text-[var(--ink-secondary)]">
                {entry.definition}
              </p>

              <dl className="mt-3 space-y-2 border-t border-[var(--border-default)] pt-2.5">
                <div>
                  <dt className="font-medium text-[var(--ink-primary)]">
                    Threshold
                  </dt>
                  <dd className="mt-0.5 leading-5 text-[var(--ink-secondary)] tnum">
                    {entry.threshold}
                  </dd>
                </div>
                <div>
                  <dt className="font-medium text-[var(--ink-primary)]">
                    Caveat
                  </dt>
                  <dd className="mt-0.5 leading-5 text-[var(--ink-muted)]">
                    {entry.limitNote}
                  </dd>
                </div>
              </dl>
            </div>,
            document.body
          )
        : null}
    </>
  );
}
