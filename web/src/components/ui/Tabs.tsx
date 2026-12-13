"use client";

import Link from "next/link";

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

export function Tabs<T extends string = string>({
  items,
  value,
  onChange,
  variant = "segmented",
  ariaLabel = "Tabs",
  className = "",
}: TabsProps<T>) {
  if (variant === "underline") {
    return (
      <div
        role="tablist"
        aria-label={ariaLabel}
        className={[
          "flex items-center gap-5 overflow-x-auto border-b border-zinc-200",
          className,
        ]
          .filter(Boolean)
          .join(" ")}
      >
        {items.map((item) => {
          const active = item.value === value;
          return (
            <button
              key={item.value}
              type="button"
              role="tab"
              aria-selected={active}
              aria-controls={item.controlsId}
              disabled={item.disabled}
              onClick={() => onChange(item.value)}
              className={[
                "-mb-px inline-flex shrink-0 items-center gap-1.5 border-b-2 pb-2.5 text-sm whitespace-nowrap transition-colors",
                "disabled:pointer-events-none disabled:opacity-50",
                active
                  ? "border-blue-700 font-medium text-zinc-950"
                  : "border-transparent text-zinc-600 hover:border-zinc-300 hover:text-zinc-950",
              ].join(" ")}
            >
              <span>{item.label}</span>
              {typeof item.count === "number" ? (
                <span className="text-xs text-zinc-500 tnum">{item.count}</span>
              ) : null}
            </button>
          );
        })}
      </div>
    );
  }

  return (
    <div
      role="tablist"
      aria-label={ariaLabel}
      className={[
        "inline-flex max-w-full flex-wrap items-center gap-1 rounded-md bg-zinc-100 p-1",
        className,
      ]
        .filter(Boolean)
        .join(" ")}
    >
      {items.map((item) => {
        const active = item.value === value;
        return (
          <button
            key={item.value}
            type="button"
            role="tab"
            aria-selected={active}
            aria-controls={item.controlsId}
            disabled={item.disabled}
            onClick={() => onChange(item.value)}
            className={[
              "inline-flex items-center gap-1.5 rounded px-2.5 py-1 text-xs font-medium whitespace-nowrap transition-colors",
              "disabled:pointer-events-none disabled:opacity-50",
              active
                ? "bg-white text-zinc-950"
                : "text-zinc-600 hover:text-zinc-950",
            ].join(" ")}
          >
            <span>{item.label}</span>
            {typeof item.count === "number" ? (
              <span className="text-zinc-500 tnum">{item.count}</span>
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
          "inline-flex max-w-full flex-wrap items-center gap-1 rounded-md bg-zinc-100 p-1",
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
              "inline-flex items-center gap-1.5 rounded px-2.5 py-1 text-xs font-medium whitespace-nowrap transition-colors",
              item.active
                ? "bg-white text-zinc-950"
                : "text-zinc-600 hover:text-zinc-950",
            ].join(" ")}
          >
            <span>{item.label}</span>
            {typeof item.count === "number" ? (
              <span className="text-zinc-500 tnum">{item.count}</span>
            ) : null}
          </Link>
        ))}
      </nav>
    );
  }

  return (
    <nav
      aria-label={ariaLabel}
      className={[
        "flex items-center gap-5 overflow-x-auto border-b border-zinc-200",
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
            "-mb-px inline-flex shrink-0 items-center gap-1.5 border-b-2 pb-2.5 text-sm whitespace-nowrap transition-colors",
            item.active
              ? "border-blue-700 font-medium text-zinc-950"
              : "border-transparent text-zinc-600 hover:border-zinc-300 hover:text-zinc-950",
          ].join(" ")}
        >
          <span>{item.label}</span>
          {typeof item.count === "number" ? (
            <span className="text-xs text-zinc-500 tnum">{item.count}</span>
          ) : null}
        </Link>
      ))}
    </nav>
  );
}
