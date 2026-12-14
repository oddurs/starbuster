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

const useIsomorphicLayoutEffect =
  typeof window !== "undefined" ? useLayoutEffect : useEffect;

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

  const closePopover = useCallback(() => {
    setOpen(false);
    setCoords(null);
  }, []);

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
    const top = Math.round(
      Math.max(
        VIEWPORT_MARGIN,
        Math.min(rawTop, vh - panelHeight - VIEWPORT_MARGIN)
      )
    );

    const centeredLeft = rect.left + rect.width / 2 - panelWidth / 2;
    const left = Math.round(
      Math.max(
        VIEWPORT_MARGIN,
        Math.min(centeredLeft, vw - panelWidth - VIEWPORT_MARGIN)
      )
    );
    const width = Math.round(panelWidth);

    setCoords((prev) => {
      if (
        prev &&
        prev.top === top &&
        prev.left === left &&
        prev.width === width &&
        prev.placement === placement
      ) {
        return prev;
      }
      return { top, left, width, placement };
    });
  }, []);

  useIsomorphicLayoutEffect(() => {
    if (!open) {
      setCoords(null);
      return;
    }
    updatePosition();
  }, [open, updatePosition]);

  useEffect(() => {
    if (!open) return;

    const focusFrame = window.requestAnimationFrame(() => {
      closeButtonRef.current?.focus({ preventScroll: true });
    });

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        closePopover();
        triggerRef.current?.focus({ preventScroll: true });
        return;
      }
      if (event.key === "Tab") {
        const panel = panelRef.current;
        const activeEl = document.activeElement;
        if (panel && activeEl && panel.contains(activeEl)) {
          event.preventDefault();
          closePopover();
          triggerRef.current?.focus({ preventScroll: true });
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
      closePopover();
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
      closePopover();
    };

    let rafId: number | null = null;
    const handleReposition = () => {
      if (rafId !== null) return;
      rafId = window.requestAnimationFrame(() => {
        rafId = null;
        updatePosition();
      });
    };

    window.addEventListener("keydown", handleKeyDown);
    document.addEventListener("focusin", handleFocusIn);
    window.addEventListener("pointerdown", handlePointerDown);
    window.addEventListener("resize", handleReposition);
    window.addEventListener("scroll", handleReposition, true);

    return () => {
      window.cancelAnimationFrame(focusFrame);
      if (rafId !== null) {
        window.cancelAnimationFrame(rafId);
      }
      window.removeEventListener("keydown", handleKeyDown);
      document.removeEventListener("focusin", handleFocusIn);
      window.removeEventListener("pointerdown", handlePointerDown);
      window.removeEventListener("resize", handleReposition);
      window.removeEventListener("scroll", handleReposition, true);
    };
  }, [open, updatePosition, closePopover]);

  if (!entry) {
    return <span>{children ?? term}</span>;
  }

  const initialWidth =
    typeof window !== "undefined"
      ? Math.min(MAX_POPOVER_WIDTH, window.innerWidth - VIEWPORT_MARGIN * 2)
      : MAX_POPOVER_WIDTH;

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        aria-expanded={open}
        aria-controls={open ? popoverId : undefined}
        onClick={() => {
          if (open) {
            closePopover();
          } else {
            setCoords(null);
            setOpen(true);
          }
        }}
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
                top: coords ? `${coords.top}px` : `${VIEWPORT_MARGIN}px`,
                left: coords ? `${coords.left}px` : `${VIEWPORT_MARGIN}px`,
                width: `${coords ? coords.width : initialWidth}px`,
                visibility: coords ? "visible" : "hidden",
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
                    closePopover();
                    triggerRef.current?.focus({ preventScroll: true });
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
