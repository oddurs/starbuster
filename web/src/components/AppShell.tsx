"use client";

import { useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  Activity,
  ArrowLeft,
  BookOpen,
  Columns2,
  Compass,
  Cpu,
  FileArchive,
  FileText,
  GraduationCap,
  Layers,
  Menu,
  Newspaper,
  Orbit,
  Palette,
  Search,
  ShieldCheck,
  SlidersHorizontal,
  X,
} from "lucide-react";
import { SiteHeader } from "./SiteHeader";
import {
  CommandPalette,
  CommandPaletteTrigger,
  type SearchIndexItem,
} from "./ui/CommandPalette";
import { useFocusTrap } from "./ui/useFocusTrap";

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
    <footer className="no-print border-t border-[var(--border-default)] bg-[var(--bg-subtle)]">
      <div className="mx-auto max-w-[var(--measure-wide)] px-4 py-10 sm:px-8">
        <div className="grid grid-cols-1 gap-8 md:grid-cols-12">
          <div className="space-y-3 md:col-span-6">
            <div className="flex items-baseline gap-2">
              <span className="text-sm font-semibold text-[var(--ink-primary)]">
                Starbuster
              </span>
              <span className="text-xs text-[var(--ink-muted)]">Gaia DR4</span>
            </div>
            <p className="max-w-lg text-xs leading-5 text-[var(--ink-secondary)]">
              Starbuster processes epoch astrometry, radial velocities, and
              photometry from the European Space Agency (ESA) mission Gaia
              (DR4), produced by the Gaia Data Processing and Analysis
              Consortium (DPAC). All candidate orbits remain provisional until
              confirmed by independent follow-up.
            </p>
            {telemetry.screened !== null && telemetry.screened > 0 ? (
              <p className="type-meta">
                {telemetry.passed ?? "—"} passed · {telemetry.screened} screened
                of {telemetry.totalTargets ?? "—"} targets
                {telemetry.latestFittedAt
                  ? ` · Updated ${telemetry.latestFittedAt.slice(0, 10)}`
                  : ""}
              </p>
            ) : null}
          </div>

          <div className="grid grid-cols-2 gap-6 sm:grid-cols-2 md:col-span-6">
            <div>
              <h2 className="text-xs font-semibold text-[var(--ink-primary)]">
                Research &amp; publications
              </h2>
              <ul className="mt-2.5 space-y-1.5 text-xs text-[var(--ink-secondary)]">
                <li>
                  <Link
                    href="/"
                    className="transition-colors hover:text-[var(--ink-primary)] hover:underline underline-offset-3"
                  >
                    Overview
                  </Link>
                </li>
                <li>
                  <Link
                    href="/research"
                    className="transition-colors hover:text-[var(--ink-primary)] hover:underline underline-offset-3"
                  >
                    Research releases
                  </Link>
                </li>
                <li>
                  <Link
                    href="/publications"
                    className="transition-colors hover:text-[var(--ink-primary)] hover:underline underline-offset-3"
                  >
                    Publications hub
                  </Link>
                </li>
                <li>
                  <Link
                    href="/submission"
                    className="transition-colors hover:text-[var(--ink-primary)] hover:underline underline-offset-3"
                  >
                    Draft bundle
                  </Link>
                </li>
              </ul>
            </div>

            <div>
              <h2 className="text-xs font-semibold text-[var(--ink-primary)]">
                Observatory workbench
              </h2>
              <ul className="mt-2.5 space-y-1.5 text-xs text-[var(--ink-secondary)]">
                <li>
                  <Link
                    href="/catalog"
                    className="transition-colors hover:text-[var(--ink-primary)] hover:underline underline-offset-3"
                  >
                    Orbital catalog
                  </Link>
                </li>
                <li>
                  <Link
                    href="/planner"
                    className="transition-colors hover:text-[var(--ink-primary)] hover:underline underline-offset-3"
                  >
                    Follow-up planner
                  </Link>
                </li>
                <li>
                  <Link
                    href="/verification"
                    className="transition-colors hover:text-[var(--ink-primary)] hover:underline underline-offset-3"
                  >
                    Verification matrix
                  </Link>
                </li>
                <li>
                  <Link
                    href="/scholarly"
                    className="transition-colors hover:text-[var(--ink-primary)] hover:underline underline-offset-3"
                  >
                    Scholarly review
                  </Link>
                </li>
                <li>
                  <Link
                    href="/velocities"
                    className="transition-colors hover:text-[var(--ink-primary)] hover:underline underline-offset-3"
                  >
                    RV alternatives
                  </Link>
                </li>
                <li>
                  <Link
                    href="/architecture"
                    className="transition-colors hover:text-[var(--ink-primary)] hover:underline underline-offset-3"
                  >
                    Architecture
                  </Link>
                </li>
                <li>
                  <Link
                    href="/methods"
                    className="transition-colors hover:text-[var(--ink-primary)] hover:underline underline-offset-3"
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
  searchIndex,
  children,
}: {
  telemetry: NavTelemetry;
  searchIndex?: SearchIndexItem[];
  children: ReactNode;
}) {
  const pathname = usePathname() || "/";
  const [mobileOpen, setMobileOpen] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const mobileDrawerRef = useRef<HTMLElement | null>(null);
  const closeDrawerButtonRef = useRef<HTMLButtonElement | null>(null);
  const surface = resolveSurface(pathname);

  useFocusTrap(mobileDrawerRef, {
    active: surface === "workbench" && mobileOpen,
    initialFocusRef: closeDrawerButtonRef,
    onEscape: () => setMobileOpen(false),
    lockScroll: true,
    restoreFocus: true,
  });

  const openSearch = () => {
    setMobileOpen(false);
    setPaletteOpen(true);
  };

  const skipToMainLink = (
    <a
      href="#main-content"
      className="no-print popover-elevation sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-[60] focus:rounded-[var(--radius-md)] focus:border focus:border-[var(--accent)] focus:bg-[var(--bg-canvas)] focus:px-3 focus:py-2 focus:text-xs focus:font-medium focus:text-[var(--ink-primary)]"
    >
      Skip to main content
    </a>
  );

  if (surface === "public") {
    return (
      <div className="surface-editorial flex min-h-screen flex-col">
        {skipToMainLink}
        <SiteHeader telemetry={telemetry} onOpenSearch={openSearch} />
        <main
          id="main-content"
          tabIndex={-1}
          className="mx-auto w-full max-w-[var(--measure-wide)] flex-1 px-4 py-10 sm:px-8 sm:py-14 print:max-w-none print:px-0 print:py-0"
        >
          {children}
        </main>
        <PublicFooter telemetry={telemetry} />
        <CommandPalette
          items={searchIndex}
          open={paletteOpen}
          onOpenChange={setPaletteOpen}
        />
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
          href: "/catalog/compare",
          label: "Compare",
          icon: Columns2,
        },
        {
          href: "/planner",
          label: "Follow-up planner",
          icon: Compass,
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
        {
          href: "/design",
          label: "Design system",
          icon: Palette,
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

  const renderNavContent = (isMobileDrawer: boolean) => (
    <div className="flex h-full flex-col">
      <div className="flex h-14 items-center justify-between border-b border-[var(--border-default)] px-4">
        <Link
          href="/"
          onClick={() => setMobileOpen(false)}
          className="flex items-baseline gap-2 text-[var(--ink-primary)] transition-colors hover:text-[var(--ink-secondary)]"
        >
          <span className="text-[15px] font-semibold">Starbuster</span>
          <span className="text-xs text-[var(--ink-muted)]">Gaia DR4</span>
        </Link>
        {isMobileDrawer ? (
          <button
            ref={closeDrawerButtonRef}
            type="button"
            onClick={() => setMobileOpen(false)}
            aria-label="Close navigation"
            className="cursor-pointer rounded-[var(--radius-sm)] p-1 text-[var(--ink-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--ink-primary)] lg:hidden"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        ) : null}
      </div>

      <div className="border-b border-[var(--border-default)] px-3 py-2.5">
        <CommandPaletteTrigger
          onClick={openSearch}
          variant="sidebar"
          label="Quick jump..."
          shortcut="⌘K"
        />
      </div>

      <nav
        aria-label="Workbench navigation"
        className="flex-1 space-y-5 overflow-y-auto overscroll-contain px-3 py-4"
      >
        {groups.map((group) => (
          <div key={group.label}>
            <div className="mb-1.5 px-2.5 text-xs font-medium text-[var(--ink-muted)]">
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
                      className={[
                        "flex items-center justify-between rounded-[var(--radius-md)] px-2.5 py-1.5 text-sm font-medium transition-colors",
                        active
                          ? "bg-[var(--accent-subtle)] text-[var(--ink-primary)]"
                          : "text-[var(--ink-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--ink-primary)]",
                      ].join(" ")}
                    >
                      <span className="flex min-w-0 items-center gap-2.5">
                        <Icon
                          strokeWidth={1.65}
                          aria-hidden="true"
                          className={[
                            "h-4 w-4 shrink-0",
                            active
                              ? "text-[var(--accent)]"
                              : "text-[var(--ink-muted)]",
                          ].join(" ")}
                        />
                        <span className="truncate">{item.label}</span>
                      </span>
                      {typeof item.count === "number" ? (
                        <span
                          className={[
                            "ml-2 shrink-0 text-xs tnum",
                            active
                              ? "text-[var(--accent-ink)]"
                              : "text-[var(--ink-muted)]",
                          ].join(" ")}
                        >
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

      <div className="border-t border-[var(--border-default)] px-3 py-2.5">
        <Link
          href="/"
          onClick={() => setMobileOpen(false)}
          className="flex items-center gap-2 rounded-[var(--radius-md)] px-2.5 py-1.5 text-xs font-medium text-[var(--ink-secondary)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--ink-primary)]"
        >
          <ArrowLeft
            strokeWidth={1.65}
            aria-hidden="true"
            className="h-3.5 w-3.5 text-[var(--ink-muted)]"
          />
          <span>Public home</span>
        </Link>
      </div>

      <div className="border-t border-[var(--border-default)] px-4 py-3 text-xs text-[var(--ink-secondary)]">
        <div className="flex items-center gap-1.5 font-medium text-[var(--ink-primary)]">
          <Layers
            strokeWidth={1.65}
            aria-hidden="true"
            className="h-3.5 w-3.5 text-[var(--ink-muted)]"
          />
          <span className="tnum">
            {telemetry.passed ?? "—"} passed · {telemetry.screened ?? "—"}{" "}
            screened
          </span>
        </div>
        <div className="mt-1 text-[var(--ink-muted)] tnum">
          {telemetry.totalTargets ?? "—"} targets ·{" "}
          {telemetry.draftCount ?? "—"} current{" "}
          {telemetry.draftCount === 1 ? "draft" : "drafts"}
        </div>
        {telemetry.latestFittedAt ? (
          <div className="mt-1 truncate text-[var(--ink-muted)] tnum">
            Updated {telemetry.latestFittedAt.slice(0, 10)}
          </div>
        ) : null}
      </div>
    </div>
  );

  return (
    <div className="surface-workbench min-h-screen">
      {skipToMainLink}
      {/* Mobile Header */}
      <header className="no-print sticky top-0 z-30 flex h-14 items-center justify-between gap-3 border-b border-[var(--border-default)] bg-[var(--bg-canvas)] px-4 lg:hidden">
        <div className="flex min-w-0 items-center gap-2.5">
          <button
            type="button"
            onClick={() => setMobileOpen(true)}
            aria-label="Open navigation"
            aria-expanded={mobileOpen}
            className="-ml-1.5 inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-[var(--radius-md)] text-[var(--ink-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--ink-primary)]"
          >
            <Menu className="h-5 w-5" aria-hidden="true" />
          </button>
          <Link
            href="/"
            className="flex min-w-0 items-baseline gap-2 text-[var(--ink-primary)]"
          >
            <span className="text-[15px] font-semibold">Starbuster</span>
            <span className="text-xs text-[var(--ink-muted)]">Workbench</span>
          </Link>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <CommandPaletteTrigger onClick={openSearch} variant="icon" />
          <span className="text-xs text-[var(--ink-secondary)] tnum">
            {telemetry.passed ?? "—"}/{telemetry.screened ?? "—"}
          </span>
        </div>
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
            tabIndex={-1}
            aria-label="Close navigation backdrop"
            onClick={() => setMobileOpen(false)}
            className="fixed inset-0 bg-[var(--bg-scrim)]"
          />
          <aside
            ref={mobileDrawerRef}
            tabIndex={-1}
            className="relative z-10 w-64 max-w-[82vw] overscroll-contain border-r border-[var(--border-default)] bg-[var(--bg-sidebar)]"
          >
            {renderNavContent(true)}
          </aside>
        </div>
      ) : null}

      {/* Desktop Fixed Sidebar */}
      <aside className="no-print fixed inset-y-0 left-0 z-20 hidden w-[var(--shell-sidebar-w)] border-r border-[var(--border-default)] bg-[var(--bg-sidebar)] lg:block">
        {renderNavContent(false)}
      </aside>

      {/* Main Content Workspace */}
      <div className="min-h-screen lg:pl-[var(--shell-sidebar-w)] print:pl-0">
        <main
          id="main-content"
          tabIndex={-1}
          className="mx-auto max-w-[var(--measure-wide)] px-4 py-7 sm:px-8 lg:py-9 print:max-w-none print:px-0 print:py-0"
        >
          {children}
        </main>
      </div>

      <CommandPalette
        items={searchIndex}
        open={paletteOpen}
        onOpenChange={setPaletteOpen}
      />
    </div>
  );
}
