"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { ArrowUpRight, Menu, X } from "lucide-react";
import type { NavTelemetry } from "./AppShell";

export interface SiteHeaderProps {
  telemetry?: NavTelemetry;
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

export function SiteHeader({ telemetry }: SiteHeaderProps) {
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
    <header className="no-print sticky top-0 z-30 border-b border-zinc-200 bg-white">
      <div className="mx-auto flex h-14 max-w-6xl items-center justify-between gap-4 px-4 sm:px-8">
        <Link
          href="/"
          onClick={() => setMobileOpen(false)}
          className="flex min-w-0 items-baseline gap-2 text-zinc-950 transition-colors hover:text-zinc-700"
        >
          <span className="text-base font-semibold text-zinc-950">Stjarna</span>
          <span className="text-xs text-zinc-500">Gaia DR4</span>
        </Link>

        {/* Desktop navigation */}
        <nav
          aria-label="Site navigation"
          className="hidden h-full items-center gap-6 md:flex"
        >
          {PUBLIC_LINKS.map((link) => {
            const active = isLinkActive(link.matchPrefix);
            return (
              <Link
                key={link.href}
                href={link.href}
                aria-current={active ? "page" : undefined}
                className={[
                  "-mb-px inline-flex h-14 items-center border-b-2 text-sm transition-colors",
                  active
                    ? "border-blue-700 font-medium text-zinc-950"
                    : "border-transparent text-zinc-600 hover:border-zinc-300 hover:text-zinc-950",
                ].join(" ")}
              >
                {link.label}
              </Link>
            );
          })}

          <Link
            href="/catalog"
            className="inline-flex items-center gap-1.5 rounded-md border border-zinc-200 bg-white px-3 py-1.5 text-sm font-medium text-zinc-800 transition-colors hover:border-zinc-300 hover:bg-zinc-50 hover:text-zinc-950"
          >
            <span>Workbench</span>
            {telemetry && telemetry.passed !== null && telemetry.passed > 0 ? (
              <span className="text-xs text-zinc-500 tnum">
                {telemetry.passed}
              </span>
            ) : null}
            <ArrowUpRight
              strokeWidth={1.6}
              aria-hidden="true"
              className="h-3.5 w-3.5 text-zinc-500"
            />
          </Link>
        </nav>

        {/* Mobile controls */}
        <div className="flex items-center gap-2 md:hidden">
          <Link
            href="/catalog"
            onClick={() => setMobileOpen(false)}
            className="inline-flex items-center gap-1 rounded-md border border-zinc-200 bg-white px-2.5 py-1 text-xs font-medium text-zinc-800 hover:bg-zinc-50"
          >
            <span>Workbench</span>
            <ArrowUpRight
              strokeWidth={1.6}
              aria-hidden="true"
              className="h-3.5 w-3.5 text-zinc-500"
            />
          </Link>
          <button
            type="button"
            onClick={() => setMobileOpen((open) => !open)}
            aria-label={mobileOpen ? "Close menu" : "Open menu"}
            aria-expanded={mobileOpen}
            aria-controls="site-mobile-menu"
            className="inline-flex items-center justify-center rounded-md p-1.5 text-zinc-600 transition-colors hover:bg-zinc-100 hover:text-zinc-950"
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
          className="border-t border-zinc-200 bg-white px-4 py-3 md:hidden"
        >
          <ul className="space-y-1">
            <li>
              <Link
                href="/"
                onClick={() => setMobileOpen(false)}
                aria-current={pathname === "/" ? "page" : undefined}
                className={[
                  "block rounded-md px-3 py-2 text-sm transition-colors",
                  pathname === "/"
                    ? "bg-zinc-100 font-medium text-zinc-950"
                    : "text-zinc-700 hover:bg-zinc-50 hover:text-zinc-950",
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
                      "block rounded-md px-3 py-2 text-sm transition-colors",
                      active
                        ? "bg-zinc-100 font-medium text-zinc-950"
                        : "text-zinc-700 hover:bg-zinc-50 hover:text-zinc-950",
                    ].join(" ")}
                  >
                    {link.label}
                  </Link>
                </li>
              );
            })}
            <li className="pt-1">
              <Link
                href="/catalog"
                onClick={() => setMobileOpen(false)}
                className="flex items-center justify-between rounded-md border border-zinc-200 bg-zinc-50 px-3 py-2 text-sm font-medium text-zinc-900 hover:bg-zinc-100"
              >
                <span>Open observatory workbench</span>
                {telemetry && telemetry.passed !== null && telemetry.passed > 0 ? (
                  <span className="text-xs text-zinc-600 tnum">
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
