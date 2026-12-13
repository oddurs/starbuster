"use client";

import { useEffect, useState, type ReactNode } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  Activity,
  ArrowLeft,
  BookOpen,
  Cpu,
  FileArchive,
  FileText,
  GraduationCap,
  Layers,
  Menu,
  Newspaper,
  Orbit,
  Search,
  ShieldCheck,
  SlidersHorizontal,
  X,
} from "lucide-react";
import { SiteHeader } from "./SiteHeader";

export interface NavTelemetry {
  passed: number | null;
  screened: number | null;
  totalTargets: number | null;
  documentCount: number | null;
  draftCount: number | null;
  researchCount: number | null;
  publicationCount: number | null;
  latestFittedAt: string | null;
}

export type ShellSurface = "public" | "workbench";

export function resolveSurface(pathname: string): ShellSurface {
  if (
    pathname === "/" ||
    pathname === "/research" ||
    pathname.startsWith("/research/") ||
    pathname === "/publications" ||
    pathname.startsWith("/publications/")
  ) {
    return "public";
  }
  return "workbench";
}

interface NavItem {
  href: string;
  label: string;
  icon: typeof Orbit;
  matchPrefix?: string;
  matchExact?: string[];
  count?: number;
}

interface NavGroup {
  label: string;
  items: NavItem[];
}

function PublicFooter({ telemetry }: { telemetry: NavTelemetry }) {
  return (
    <footer className="no-print border-t border-zinc-200 bg-zinc-50">
      <div className="mx-auto max-w-6xl px-4 py-10 sm:px-8">
        <div className="grid grid-cols-1 gap-8 md:grid-cols-12">
          <div className="space-y-3 md:col-span-6">
            <div className="flex items-baseline gap-2">
              <span className="text-sm font-semibold text-zinc-950">
                Stjarna
              </span>
              <span className="text-xs text-zinc-500">Gaia DR4</span>
            </div>
            <p className="max-w-lg text-xs leading-5 text-zinc-600">
              Stjarna processes epoch astrometry, radial velocities, and
              photometry from the European Space Agency (ESA) mission Gaia
              (DR4), produced by the Gaia Data Processing and Analysis
              Consortium (DPAC). All candidate orbits remain provisional until
              confirmed by independent follow-up.
            </p>
            {telemetry.screened !== null && telemetry.screened > 0 ? (
              <p className="text-xs text-zinc-500 tnum">
                {telemetry.passed ?? "—"} passed · {telemetry.screened} screened of{" "}
                {telemetry.totalTargets ?? "—"} targets
                {telemetry.latestFittedAt
                  ? ` · Updated ${telemetry.latestFittedAt.slice(0, 10)}`
                  : ""}
              </p>
            ) : null}
          </div>

          <div className="grid grid-cols-2 gap-6 sm:grid-cols-2 md:col-span-6">
            <div>
              <h2 className="text-xs font-semibold text-zinc-900">
                Research &amp; publications
              </h2>
              <ul className="mt-2.5 space-y-1.5 text-xs text-zinc-600">
                <li>
                  <Link href="/" className="hover:text-zinc-950 hover:underline">
                    Overview
                  </Link>
                </li>
                <li>
                  <Link
                    href="/research"
                    className="hover:text-zinc-950 hover:underline"
                  >
                    Research releases
                  </Link>
                </li>
                <li>
                  <Link
                    href="/publications"
                    className="hover:text-zinc-950 hover:underline"
                  >
                    Publications hub
                  </Link>
                </li>
                <li>
                  <Link
                    href="/submission"
                    className="hover:text-zinc-950 hover:underline"
                  >
                    Draft bundle
                  </Link>
                </li>
              </ul>
            </div>

            <div>
              <h2 className="text-xs font-semibold text-zinc-900">
                Observatory workbench
              </h2>
              <ul className="mt-2.5 space-y-1.5 text-xs text-zinc-600">
                <li>
                  <Link
                    href="/catalog"
                    className="hover:text-zinc-950 hover:underline"
                  >
                    Orbital catalog
                  </Link>
                </li>
                <li>
                  <Link
                    href="/verification"
                    className="hover:text-zinc-950 hover:underline"
                  >
                    Verification matrix
                  </Link>
                </li>
                <li>
                  <Link
                    href="/velocities"
                    className="hover:text-zinc-950 hover:underline"
                  >
                    RV alternatives
                  </Link>
                </li>
                <li>
                  <Link
                    href="/architecture"
                    className="hover:text-zinc-950 hover:underline"
                  >
                    Architecture
                  </Link>
                </li>
                <li>
                  <Link
                    href="/methods"
                    className="hover:text-zinc-950 hover:underline"
                  >
                    Calibration
                  </Link>
                </li>
              </ul>
            </div>
          </div>
        </div>
      </div>
    </footer>
  );
}

export function AppShell({
  telemetry,
  children,
}: {
  telemetry: NavTelemetry;
  children: ReactNode;
}) {
  const pathname = usePathname() || "/";
  const [mobileOpen, setMobileOpen] = useState(false);
  const surface = resolveSurface(pathname);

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

  if (surface === "public") {
    return (
      <div className="flex min-h-screen flex-col bg-white text-zinc-900">
        <SiteHeader telemetry={telemetry} />
        <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-10 sm:px-8 sm:py-14 print:max-w-none print:px-0 print:py-0">
          {children}
        </main>
        <PublicFooter telemetry={telemetry} />
      </div>
    );
  }

  const groups: NavGroup[] = [
    {
      label: "Observatory",
      items: [
        {
          href: "/catalog",
          label: "Catalog",
          icon: Orbit,
          matchExact: ["/catalog", "/workbench"],
          matchPrefix: "/star",
          count: telemetry.passed ?? undefined,
        },
        {
          href: "/velocities",
          label: "RV alternatives",
          icon: Activity,
        },
        {
          href: "/verification",
          label: "Verification",
          icon: ShieldCheck,
        },
        {
          href: "/scholarly",
          label: "Scholarly review",
          icon: Search,
        },
      ],
    },
    {
      label: "Research & output",
      items: [
        {
          href: "/research",
          label: "Research blog",
          icon: Newspaper,
          matchPrefix: "/research",
          count: telemetry.researchCount ?? undefined,
        },
        {
          href: "/publications",
          label: "Publications",
          icon: GraduationCap,
          matchPrefix: "/publications",
          count: telemetry.publicationCount ?? undefined,
        },
        {
          href: "/papers",
          label: "Raw library",
          icon: BookOpen,
          matchPrefix: "/papers",
          count: telemetry.documentCount ?? undefined,
        },
        {
          href: "/submission",
          label: "Draft bundle",
          icon: FileArchive,
        },
        {
          href: "/paper",
          label: "Manuscript",
          icon: FileText,
        },
      ],
    },
    {
      label: "System",
      items: [
        {
          href: "/architecture",
          label: "Architecture",
          icon: Cpu,
        },
        {
          href: "/methods",
          label: "Calibration",
          icon: SlidersHorizontal,
        },
      ],
    },
  ];

  const isActive = (item: NavItem) => {
    if (item.matchExact?.includes(pathname)) {
      return true;
    }
    if (
      item.matchPrefix &&
      (pathname === item.matchPrefix ||
        pathname.startsWith(`${item.matchPrefix}/`))
    ) {
      return true;
    }
    return pathname === item.href;
  };

  const navContent = (
    <div className="flex h-full flex-col">
      <div className="flex h-14 items-center justify-between border-b border-zinc-200 px-4">
        <Link
          href="/"
          onClick={() => setMobileOpen(false)}
          className="flex items-baseline gap-2 text-zinc-950 hover:text-zinc-700"
        >
          <span className="text-[15px] font-semibold">Stjarna</span>
          <span className="text-xs text-zinc-500">Gaia DR4</span>
        </Link>
        <button
          type="button"
          onClick={() => setMobileOpen(false)}
          aria-label="Close navigation"
          className="rounded p-1 text-zinc-600 hover:bg-zinc-200/60 hover:text-zinc-950 lg:hidden"
        >
          <X className="h-4 w-4" aria-hidden="true" />
        </button>
      </div>

      <nav
        aria-label="Workbench navigation"
        className="flex-1 space-y-5 overflow-y-auto px-3 py-4"
      >
        {groups.map((group) => (
          <div key={group.label}>
            <div className="mb-1.5 px-2.5 text-xs font-medium text-zinc-500">
              {group.label}
            </div>
            <ul className="space-y-0.5">
              {group.items.map((item) => {
                const Icon = item.icon;
                const active = isActive(item);
                return (
                  <li key={item.href}>
                    <Link
                      href={item.href}
                      onClick={() => setMobileOpen(false)}
                      aria-current={active ? "page" : undefined}
                      className={`flex items-center justify-between rounded-md px-2.5 py-1.5 text-sm transition-colors ${
                        active
                          ? "bg-zinc-200/80 font-medium text-zinc-950"
                          : "text-zinc-600 hover:bg-zinc-200/45 hover:text-zinc-950"
                      }`}
                    >
                      <span className="flex min-w-0 items-center gap-2.5">
                        <Icon
                          strokeWidth={1.6}
                          aria-hidden="true"
                          className={`h-4 w-4 shrink-0 ${
                            active ? "text-blue-700" : "text-zinc-400"
                          }`}
                        />
                        <span className="truncate">{item.label}</span>
                      </span>
                      {typeof item.count === "number" ? (
                        <span className="ml-2 shrink-0 text-xs text-zinc-500 tnum">
                          {item.count}
                        </span>
                      ) : null}
                    </Link>
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
      </nav>

      <div className="border-t border-zinc-200 px-3 py-2.5">
        <Link
          href="/"
          onClick={() => setMobileOpen(false)}
          className="flex items-center gap-2 rounded-md px-2.5 py-1.5 text-xs font-medium text-zinc-600 transition-colors hover:bg-zinc-200/45 hover:text-zinc-950"
        >
          <ArrowLeft
            strokeWidth={1.6}
            aria-hidden="true"
            className="h-3.5 w-3.5 text-zinc-400"
          />
          <span>Public home</span>
        </Link>
      </div>

      <div className="border-t border-zinc-200 px-4 py-3 text-xs text-zinc-600">
        <div className="flex items-center gap-1.5 font-medium text-zinc-800">
          <Layers
            strokeWidth={1.6}
            aria-hidden="true"
            className="h-3.5 w-3.5 text-zinc-400"
          />
          <span className="tnum">
            {telemetry.passed ?? "—"} passed · {telemetry.screened ?? "—"} screened
          </span>
        </div>
        <div className="mt-1 text-zinc-500 tnum">
          {telemetry.totalTargets ?? "—"} targets · {telemetry.draftCount ?? "—"} current{" "}
          {telemetry.draftCount === 1 ? "draft" : "drafts"}
        </div>
        {telemetry.latestFittedAt ? (
          <div className="mt-1 truncate text-zinc-500 tnum">
            Updated {telemetry.latestFittedAt.slice(0, 10)}
          </div>
        ) : null}
      </div>
    </div>
  );

  return (
    <div className="min-h-screen bg-white text-zinc-900">
      {/* Mobile Header */}
      <header className="no-print sticky top-0 z-30 flex h-14 items-center justify-between border-b border-zinc-200 bg-white px-4 lg:hidden">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => setMobileOpen(true)}
            aria-label="Open navigation"
            aria-expanded={mobileOpen}
            className="-ml-1.5 rounded-md p-1.5 text-zinc-600 hover:bg-zinc-100 hover:text-zinc-950"
          >
            <Menu className="h-5 w-5" aria-hidden="true" />
          </button>
          <Link href="/" className="flex items-baseline gap-2 text-zinc-950">
            <span className="text-[15px] font-semibold">Stjarna</span>
            <span className="text-xs text-zinc-500">Workbench</span>
          </Link>
        </div>
        <span className="text-xs text-zinc-600 tnum">
          {telemetry.passed ?? "—"}/{telemetry.screened ?? "—"}
        </span>
      </header>

      {/* Mobile Drawer */}
      {mobileOpen ? (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Workbench navigation"
          className="no-print fixed inset-0 z-40 flex lg:hidden"
        >
          <button
            type="button"
            aria-label="Close navigation backdrop"
            onClick={() => setMobileOpen(false)}
            className="fixed inset-0 bg-zinc-950/30"
          />
          <aside className="relative z-10 w-64 max-w-[82vw] border-r border-zinc-200 bg-zinc-50">
            {navContent}
          </aside>
        </div>
      ) : null}

      {/* Desktop Fixed Sidebar */}
      <aside className="no-print fixed inset-y-0 left-0 z-20 hidden w-60 border-r border-zinc-200 bg-zinc-50 lg:block">
        {navContent}
      </aside>

      {/* Main Content Workspace */}
      <div className="min-h-screen lg:pl-60 print:pl-0">
        <main className="mx-auto max-w-6xl px-4 py-7 sm:px-8 lg:py-9 print:max-w-none print:px-0 print:py-0">
          {children}
        </main>
      </div>
    </div>
  );
}
