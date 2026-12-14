"use client";

import { useEffect, useRef, type RefObject } from "react";

const FOCUSABLE_SELECTOR = [
  "a[href]",
  "button:not([disabled])",
  "input:not([disabled]):not([type='hidden'])",
  "select:not([disabled])",
  "textarea:not([disabled])",
  "summary",
  "[tabindex]:not([tabindex='-1'])",
].join(", ");

let activeScrollLocks = 0;
let savedBodyOverflow: string | null = null;

function acquireBodyScrollLock(): void {
  if (typeof document === "undefined") return;
  if (activeScrollLocks === 0) {
    savedBodyOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
  }
  activeScrollLocks += 1;
}

function releaseBodyScrollLock(): void {
  if (typeof document === "undefined") return;
  activeScrollLocks = Math.max(0, activeScrollLocks - 1);
  if (activeScrollLocks === 0) {
    document.body.style.overflow = savedBodyOverflow ?? "";
    savedBodyOverflow = null;
  }
}

function getFocusableElements(container: HTMLElement): HTMLElement[] {
  const candidates = Array.from(
    container.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)
  );
  return candidates.filter((el) => {
    if (el.getAttribute("aria-hidden") === "true") return false;
    if (el.hasAttribute("inert")) return false;
    const style = window.getComputedStyle(el);
    if (style.display === "none" || style.visibility === "hidden") return false;
    return true;
  });
}

export interface UseFocusTrapOptions {
  active: boolean;
  initialFocusRef?: RefObject<HTMLElement | null>;
  onEscape?: () => void;
  lockScroll?: boolean;
  restoreFocus?: boolean;
  /** Optional ref that callers can set to false (e.g. before route navigation) to skip restoring focus on close. */
  shouldRestoreFocusRef?: RefObject<boolean>;
}

export function useFocusTrap(
  containerRef: RefObject<HTMLElement | null>,
  {
    active,
    initialFocusRef,
    onEscape,
    lockScroll = true,
    restoreFocus = true,
    shouldRestoreFocusRef,
  }: UseFocusTrapOptions
): void {
  const onEscapeRef = useRef(onEscape);
  onEscapeRef.current = onEscape;

  const previousFocusRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (!active || typeof document === "undefined") return;

    previousFocusRef.current =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;

    if (lockScroll) {
      acquireBodyScrollLock();
    }

    const frame = window.requestAnimationFrame(() => {
      const container = containerRef.current;
      if (!container) return;
      const explicit = initialFocusRef?.current;
      if (explicit && explicit.isConnected && container.contains(explicit)) {
        explicit.focus();
        return;
      }
      const focusables = getFocusableElements(container);
      if (focusables.length > 0) {
        focusables[0].focus();
      } else {
        container.focus();
      }
    });

    const handleKeyDown = (event: KeyboardEvent) => {
      const container = containerRef.current;
      if (!container) return;

      if (event.key === "Escape") {
        if (onEscapeRef.current) {
          event.preventDefault();
          event.stopPropagation();
          onEscapeRef.current();
        }
        return;
      }

      if (event.key !== "Tab") return;

      const focusables = getFocusableElements(container);
      if (focusables.length === 0) {
        event.preventDefault();
        container.focus();
        return;
      }

      const first = focusables[0];
      const last = focusables[focusables.length - 1];
      const activeEl =
        document.activeElement instanceof HTMLElement
          ? document.activeElement
          : null;

      if (!activeEl || !container.contains(activeEl)) {
        event.preventDefault();
        (event.shiftKey ? last : first).focus();
        return;
      }

      if (event.shiftKey) {
        if (activeEl === first) {
          event.preventDefault();
          last.focus();
        }
      } else if (activeEl === last) {
        event.preventDefault();
        first.focus();
      }
    };

    document.addEventListener("keydown", handleKeyDown, true);

    return () => {
      window.cancelAnimationFrame(frame);
      document.removeEventListener("keydown", handleKeyDown, true);
      if (lockScroll) {
        releaseBodyScrollLock();
      }
      const target = previousFocusRef.current;
      previousFocusRef.current = null;
      const allowRestore =
        restoreFocus && (shouldRestoreFocusRef?.current ?? true);
      if (allowRestore && target && target.isConnected) {
        target.focus();
      }
    };
  }, [
    active,
    containerRef,
    initialFocusRef,
    lockScroll,
    restoreFocus,
    shouldRestoreFocusRef,
  ]);
}
