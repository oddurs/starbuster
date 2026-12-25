"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { ArrowUpRight, Menu, Search, X } from "lucide-react";
import type { NavTelemetry } from "./AppShell";
import {
  CommandPaletteTrigger,
  prefetchSearchIndex,
} from "./ui/CommandPalette";

export interface SiteHeaderProps {
  telemetry?: NavTelemetry;
  onOpenSearch?: () => void;
}

interface PublicNavLink {
  href: string;
  label: string;
  matchPrefix: string;
}

const PUBLIC_LINKS: PublicNavLink[] = [
  { href: "/research", label: "Research", matchPrefix: "/research" },
  { href: "/publications", label: "Publications", matchPrefix: "/publications" },
];

export function SiteHeader({ telemetry, onOpenSearch }: SiteHeaderProps) {
  const pathname = usePathname() || "/";
  const [mobileOpen, setMobileOpen] = useState(false);

  useEffect(() => {
    if (!mobileOpen) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setMobileOpen(false);
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [mobileOpen]);

  const isLinkActive = (matchPrefix: string) =>
    pathname === matchPrefix || pathname.startsWith(`${matchPrefix}/`);

  return (
    <header className="no-print sticky top-0 z-30 border-b border-[var(--border-default)] bg-[var(--bg-editorial)]">
      <div className="mx-auto flex h-14 max-w-[var(--measure-wide)] items-center justify-between gap-3 px-4 sm:px-8">
        <Link
          href="/"
          onClick={() => setMobileOpen(false)}
          className="flex min-w-0 items-baseline gap-2 text-[var(--ink-primary)] transition-colors hover:text-[var(--ink-secondary)]"
        >
          <span className="text-base font-semibold text-[var(--ink-primary)]">
            Starbuster
          </span>
          <span className="text-xs text-[var(--ink-muted)]">Gaia DR4</span>
        </Link>

        {/* Desktop navigation */}
        <nav
          aria-label="Site navigation"
          className="hidden h-full items-center gap-6 md:flex"
        >
          <div className="flex h-full items-center gap-6">
            {PUBLIC_LINKS.map((link) => {
              const active = isLinkActive(link.matchPrefix);
              return (
                <Link
                  key={link.href}
                  href={link.href}
                  aria-current={active ? "page" : undefined}
                  className={[
                    "-mb-px inline-flex h-14 items-center border-b-2 text-sm font-medium transition-colors",
                    active
                      ? "border-[var(--accent)] text-[var(--ink-primary)]"
                      : "border-transparent text-[var(--ink-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--ink-primary)]",
                  ].join(" ")}
                >
                  {link.label}
                </Link>
              );
            })}
          </div>

          <div className="flex items-center gap-2">
            {onOpenSearch ? (
              <CommandPaletteTrigger
                onClick={onOpenSearch}
                variant="header"
                label="Search"
                shortcut="⌘K"
              />
            ) : null}

            <Link
              href="/catalog"
              className="inline-flex h-8 items-center gap-1.5 rounded-[var(--radius-md)] border border-[var(--border-default)] bg-[var(--bg-canvas)] px-3 text-xs font-medium text-[var(--ink-primary)] transition-colors hover:border-[var(--border-strong)] hover:bg-[var(--bg-subtle)]"
            >
              <span>Workbench</span>
              {telemetry &&
              telemetry.passed !== null &&
              telemetry.passed > 0 ? (
                <span className="text-[var(--ink-muted)] tnum">
                  {telemetry.passed}
                </span>
              ) : null}
              <ArrowUpRight
                strokeWidth={1.65}
                aria-hidden="true"
                className="h-3.5 w-3.5 text-[var(--ink-muted)]"
              />
            </Link>
          </div>
        </nav>

        {/* Mobile controls */}
        <div className="flex items-center gap-1.5 md:hidden">
          {onOpenSearch ? (
            <CommandPaletteTrigger
              onClick={() => {
                setMobileOpen(false);
                onOpenSearch();
              }}
              variant="icon"
            />
          ) : null}
          <Link
            href="/catalog"
            onClick={() => setMobileOpen(false)}
            className="inline-flex h-8 items-center gap-1 rounded-[var(--radius-md)] border border-[var(--border-default)] bg-[var(--bg-canvas)] px-2.5 text-xs font-medium text-[var(--ink-primary)] hover:border-[var(--border-strong)] hover:bg-[var(--bg-subtle)]"
          >
            <span>Workbench</span>
            <ArrowUpRight
              strokeWidth={1.65}
              aria-hidden="true"
              className="h-3.5 w-3.5 text-[var(--ink-muted)]"
            />
          </Link>
          <button
            type="button"
            onClick={() => setMobileOpen((open) => !open)}
            aria-label={mobileOpen ? "Close menu" : "Open menu"}
            aria-expanded={mobileOpen}
            aria-controls="site-mobile-menu"
            className="inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-[var(--radius-md)] text-[var(--ink-secondary)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--ink-primary)]"
          >
            {mobileOpen ? (
              <X className="h-5 w-5" aria-hidden="true" />
            ) : (
              <Menu className="h-5 w-5" aria-hidden="true" />
            )}
          </button>
        </div>
      </div>

      {/* Mobile navigation panel */}
      {mobileOpen ? (
        <nav
          id="site-mobile-menu"
          aria-label="Mobile navigation"
          className="border-t border-[var(--border-default)] bg-[var(--bg-canvas)] px-4 py-3 md:hidden"
        >
          <ul className="space-y-1">
            <li>
              <Link
                href="/"
                onClick={() => setMobileOpen(false)}
                aria-current={pathname === "/" ? "page" : undefined}
                className={[
                  "block rounded-[var(--radius-md)] px-3 py-2 text-sm font-medium transition-colors",
                  pathname === "/"
                    ? "bg-[var(--accent-subtle)] text-[var(--ink-primary)]"
                    : "text-[var(--ink-secondary)] hover:bg-[var(--bg-subtle)] hover:text-[var(--ink-primary)]",
                ].join(" ")}
              >
                Overview
              </Link>
            </li>
            {PUBLIC_LINKS.map((link) => {
              const active = isLinkActive(link.matchPrefix);
              return (
                <li key={link.href}>
                  <Link
                    href={link.href}
                    onClick={() => setMobileOpen(false)}
                    aria-current={active ? "page" : undefined}
                    className={[
                      "block rounded-[var(--radius-md)] px-3 py-2 text-sm font-medium transition-colors",
                      active
                        ? "bg-[var(--accent-subtle)] text-[var(--ink-primary)]"
                        : "text-[var(--ink-secondary)] hover:bg-[var(--bg-subtle)] hover:text-[var(--ink-primary)]",
                    ].join(" ")}
                  >
                    {link.label}
                  </Link>
                </li>
              );
            })}
            {onOpenSearch ? (
              <li>
                <button
                  type="button"
                  onMouseEnter={() => {
                    void prefetchSearchIndex().catch(() => {});
                  }}
                  onFocus={() => {
                    void prefetchSearchIndex().catch(() => {});
                  }}
                  onClick={() => {
                    setMobileOpen(false);
                    onOpenSearch();
                  }}
                  className="flex w-full cursor-pointer items-center justify-between rounded-[var(--radius-md)] px-3 py-2 text-left text-sm text-[var(--ink-secondary)] transition-colors hover:bg-[var(--bg-subtle)] hover:text-[var(--ink-primary)]"
                >
                  <span className="inline-flex items-center gap-2">
                    <Search
                      strokeWidth={1.7}
                      aria-hidden="true"
                      className="h-4 w-4 text-[var(--ink-muted)]"
                    />
                    <span>Search catalog &amp; site</span>
                  </span>
                  <kbd className="rounded-[var(--radius-sm)] border border-[var(--border-default)] bg-[var(--bg-subtle)] px-1.5 py-0.5 text-[11px] font-medium text-[var(--ink-muted)]">
                    ⌘K
                  </kbd>
                </button>
              </li>
            ) : null}
            <li className="pt-1">
              <Link
                href="/catalog"
                onClick={() => setMobileOpen(false)}
                className="flex items-center justify-between rounded-[var(--radius-md)] border border-[var(--border-default)] bg-[var(--bg-subtle)] px-3 py-2 text-sm font-medium text-[var(--ink-primary)] hover:bg-[var(--bg-hover)]"
              >
                <span>Open observatory workbench</span>
                {telemetry &&
                telemetry.passed !== null &&
                telemetry.passed > 0 ? (
                  <span className="text-xs text-[var(--ink-muted)] tnum">
                    {telemetry.passed} passed
                  </span>
                ) : null}
              </Link>
            </li>
          </ul>
        </nav>
      ) : null}
    </header>
  );
}
