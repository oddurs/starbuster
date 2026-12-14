"use client";

import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode,
} from "react";
import Link from "next/link";
import { ChevronLeft, ChevronRight } from "lucide-react";

const useIsomorphicLayoutEffect =
  typeof window !== "undefined" ? useLayoutEffect : useEffect;

export type TabsVariant = "segmented" | "underline";

export interface TabItem<T extends string = string> {
  value: T;
  label: string;
  count?: number;
  disabled?: boolean;
  controlsId?: string;
}

export interface TabsProps<T extends string = string> {
  items: TabItem<T>[];
  value: T;
  onChange: (value: T) => void;
  variant?: TabsVariant;
  ariaLabel?: string;
  className?: string;
}

function UnderlineScrollContainer({
  children,
  className = "",
}: {
  children: ReactNode;
  className?: string;
}) {
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const [canScrollLeft, setCanScrollLeft] = useState(false);
  const [canScrollRight, setCanScrollRight] = useState(false);

  const updateScrollCue = useCallback(() => {
    const el = scrollRef.current;
    if (!el) return;
    const maxScroll = el.scrollWidth - el.clientWidth;
    setCanScrollLeft(el.scrollLeft > 2);
    setCanScrollRight(maxScroll > 2 && el.scrollLeft < maxScroll - 2);
  }, []);

  useIsomorphicLayoutEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    updateScrollCue();
    el.addEventListener("scroll", updateScrollCue, { passive: true });
    const observer =
      typeof ResizeObserver !== "undefined"
        ? new ResizeObserver(updateScrollCue)
        : null;
    observer?.observe(el);
    window.addEventListener("resize", updateScrollCue);
    return () => {
      el.removeEventListener("scroll", updateScrollCue);
      observer?.disconnect();
      window.removeEventListener("resize", updateScrollCue);
    };
  }, [updateScrollCue]);

  const scrollByDelta = (delta: number) => {
    const el = scrollRef.current;
    if (!el) return;
    const reduceMotion =
      typeof window !== "undefined" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    el.scrollBy({ left: delta, behavior: reduceMotion ? "auto" : "smooth" });
  };

  return (
    <div
      className={[
        "relative flex items-end border-b border-[var(--border-default)]",
        className,
      ]
        .filter(Boolean)
        .join(" ")}
    >
      {canScrollLeft ? (
        <button
          type="button"
          onClick={() => scrollByDelta(-160)}
          aria-label="Scroll tabs left"
          className="mb-1.5 mr-1.5 inline-flex h-6 w-6 shrink-0 cursor-pointer items-center justify-center rounded-[var(--radius-sm)] border border-[var(--border-default)] bg-[var(--bg-canvas)] text-[var(--ink-secondary)] transition-colors hover:border-[var(--border-strong)] hover:text-[var(--ink-primary)]"
        >
          <ChevronLeft
            strokeWidth={1.75}
            aria-hidden="true"
            className="h-3.5 w-3.5"
          />
        </button>
      ) : null}

      <div
        ref={scrollRef}
        className="min-w-0 flex-1 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
      >
        {children}
      </div>

      {canScrollRight ? (
        <button
          type="button"
          onClick={() => scrollByDelta(160)}
          aria-label="Scroll tabs right"
          className="mb-1.5 ml-1.5 inline-flex h-6 w-6 shrink-0 cursor-pointer items-center justify-center rounded-[var(--radius-sm)] border border-[var(--border-default)] bg-[var(--bg-canvas)] text-[var(--ink-secondary)] transition-colors hover:border-[var(--border-strong)] hover:text-[var(--ink-primary)]"
        >
          <ChevronRight
            strokeWidth={1.75}
            aria-hidden="true"
            className="h-3.5 w-3.5"
          />
        </button>
      ) : null}
    </div>
  );
}

export function Tabs<T extends string = string>({
  items,
  value,
  onChange,
  variant = "segmented",
  ariaLabel = "Tabs",
  className = "",
}: TabsProps<T>) {
  const buttonRefs = useRef<Array<HTMLButtonElement | null>>([]);

  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const enabledIndices = items
      .map((item, idx) => (!item.disabled ? idx : -1))
      .filter((idx) => idx !== -1);
    if (enabledIndices.length === 0) return;

    const currentIdx = items.findIndex((item) => item.value === value);
    const pos = Math.max(0, enabledIndices.indexOf(currentIdx));

    let nextIdx: number | null = null;
    if (event.key === "ArrowRight") {
      nextIdx = enabledIndices[(pos + 1) % enabledIndices.length];
    } else if (event.key === "ArrowLeft") {
      nextIdx =
        enabledIndices[(pos - 1 + enabledIndices.length) % enabledIndices.length];
    } else if (event.key === "Home") {
      nextIdx = enabledIndices[0];
    } else if (event.key === "End") {
      nextIdx = enabledIndices[enabledIndices.length - 1];
    }

    if (nextIdx !== null) {
      event.preventDefault();
      const target = items[nextIdx];
      if (target) {
        onChange(target.value);
        buttonRefs.current[nextIdx]?.focus();
      }
    }
  };

  if (variant === "underline") {
    return (
      <UnderlineScrollContainer className={className}>
        <div
          role="tablist"
          aria-label={ariaLabel}
          onKeyDown={handleKeyDown}
          className="inline-flex min-w-full items-center gap-5"
        >
          {items.map((item, idx) => {
            const active = item.value === value;
            return (
              <button
                key={item.value}
                ref={(el) => {
                  buttonRefs.current[idx] = el;
                }}
                type="button"
                role="tab"
                tabIndex={active ? 0 : -1}
                aria-selected={active}
                aria-controls={item.controlsId}
                disabled={item.disabled}
                onClick={() => onChange(item.value)}
                className={[
                  "inline-flex shrink-0 cursor-pointer items-center gap-1.5 border-b-2 pb-2.5 text-sm font-medium whitespace-nowrap transition-colors",
                  "disabled:pointer-events-none disabled:cursor-not-allowed disabled:opacity-50",
                  active
                    ? "border-[var(--accent)] text-[var(--ink-primary)]"
                    : "border-transparent text-[var(--ink-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--ink-primary)]",
                ].join(" ")}
              >
                <span>{item.label}</span>
                {typeof item.count === "number" ? (
                  <span className="text-xs text-[var(--ink-muted)] tnum">
                    {item.count}
                  </span>
                ) : null}
              </button>
            );
          })}
        </div>
      </UnderlineScrollContainer>
    );
  }

  return (
    <div
      role="tablist"
      aria-label={ariaLabel}
      onKeyDown={handleKeyDown}
      className={[
        "inline-flex max-w-full flex-wrap items-center gap-1 rounded-[var(--radius-md)] border border-[var(--border-default)] bg-[var(--bg-muted)] p-0.5",
        className,
      ]
        .filter(Boolean)
        .join(" ")}
    >
      {items.map((item, idx) => {
        const active = item.value === value;
        return (
          <button
            key={item.value}
            ref={(el) => {
              buttonRefs.current[idx] = el;
            }}
            type="button"
            role="tab"
            tabIndex={active ? 0 : -1}
            aria-selected={active}
            aria-controls={item.controlsId}
            disabled={item.disabled}
            onClick={() => onChange(item.value)}
            className={[
              "inline-flex cursor-pointer items-center gap-1.5 rounded-[var(--radius-sm)] border px-2.5 py-1 text-xs font-medium whitespace-nowrap transition-colors",
              "disabled:pointer-events-none disabled:cursor-not-allowed disabled:opacity-50",
              active
                ? "border-[var(--border-strong)] bg-[var(--bg-canvas)] text-[var(--ink-primary)]"
                : "border-transparent text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]",
            ].join(" ")}
          >
            <span>{item.label}</span>
            {typeof item.count === "number" ? (
              <span className="text-[var(--ink-muted)] tnum">{item.count}</span>
            ) : null}
          </button>
        );
      })}
    </div>
  );
}

export interface NavTabItem {
  href: string;
  label: string;
  active: boolean;
  count?: number;
}

export interface NavTabsProps {
  items: NavTabItem[];
  variant?: TabsVariant;
  ariaLabel?: string;
  className?: string;
}

export function NavTabs({
  items,
  variant = "underline",
  ariaLabel = "Section navigation",
  className = "",
}: NavTabsProps) {
  if (variant === "segmented") {
    return (
      <nav
        aria-label={ariaLabel}
        className={[
          "inline-flex max-w-full flex-wrap items-center gap-1 rounded-[var(--radius-md)] border border-[var(--border-default)] bg-[var(--bg-muted)] p-0.5",
          className,
        ]
          .filter(Boolean)
          .join(" ")}
      >
        {items.map((item) => (
          <Link
            key={item.href}
            href={item.href}
            aria-current={item.active ? "page" : undefined}
            className={[
              "inline-flex items-center gap-1.5 rounded-[var(--radius-sm)] border px-2.5 py-1 text-xs font-medium whitespace-nowrap transition-colors",
              item.active
                ? "border-[var(--border-strong)] bg-[var(--bg-canvas)] text-[var(--ink-primary)]"
                : "border-transparent text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]",
            ].join(" ")}
          >
            <span>{item.label}</span>
            {typeof item.count === "number" ? (
              <span className="text-[var(--ink-muted)] tnum">{item.count}</span>
            ) : null}
          </Link>
        ))}
      </nav>
    );
  }

  return (
    <UnderlineScrollContainer className={className}>
      <nav
        aria-label={ariaLabel}
        className="inline-flex min-w-full items-center gap-5"
      >
        {items.map((item) => (
          <Link
            key={item.href}
            href={item.href}
            aria-current={item.active ? "page" : undefined}
            className={[
              "inline-flex shrink-0 items-center gap-1.5 border-b-2 pb-2.5 text-sm font-medium whitespace-nowrap transition-colors",
              item.active
                ? "border-[var(--accent)] text-[var(--ink-primary)]"
                : "border-transparent text-[var(--ink-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--ink-primary)]",
            ].join(" ")}
          >
            <span>{item.label}</span>
            {typeof item.count === "number" ? (
              <span className="text-xs text-[var(--ink-muted)] tnum">
                {item.count}
              </span>
            ) : null}
          </Link>
        ))}
      </nav>
    </UnderlineScrollContainer>
  );
}
