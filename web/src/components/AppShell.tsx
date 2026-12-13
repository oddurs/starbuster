"use client";

import { useState, type ReactNode } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  Activity,
  BookOpen,
  Cpu,
  FileArchive,
  FileText,
  Layers,
  Menu,
  Orbit,
  ShieldCheck,
  SlidersHorizontal,
  X,
} from "lucide-react";

export interface NavTelemetry {
  passed: number | null;
  screened: number | null;
  totalTargets: number | null;
  documentCount: number | null;
  draftCount: number | null;
  latestFittedAt: string | null;
}

interface NavItem {
  href: string;
  label: string;
  icon: typeof Orbit;
  matchPrefix?: string;
  count?: number;
}

interface NavGroup {
  label: string;
  items: NavItem[];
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

  const groups: NavGroup[] = [
    {
      label: "Observatory",
      items: [
        {
          href: "/",
          label: "Catalog",
          icon: Orbit,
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
      ],
    },
    {
      label: "Papers and reports",
      items: [
        {
          href: "/papers",
          label: "Library",
          icon: BookOpen,
          matchPrefix: "/papers",
          count: telemetry.documentCount ?? undefined,
        },
        {
          href: "/paper",
          label: "Manuscript",
          icon: FileText,
        },
        {
          href: "/submission",
          label: "Draft bundle",
          icon: FileArchive,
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
    if (item.href === "/") {
      return pathname === "/" || pathname.startsWith("/star/");
    }
    if (item.matchPrefix) {
      return (
        pathname === item.matchPrefix ||
        pathname.startsWith(`${item.matchPrefix}/`)
      );
    }
    return pathname === item.href;
  };

  const navContent = (
    <div className="flex h-full flex-col">
      <div className="flex h-14 items-center justify-between border-b border-zinc-200 px-4">
        <Link
          href="/"
          onClick={() => setMobileOpen(false)}
          className="flex items-baseline gap-2 text-zinc-900 hover:text-zinc-700"
        >
          <span className="text-[15px] font-semibold tracking-tight">
            Stjarna
          </span>
          <span className="text-xs text-zinc-500">Gaia DR4</span>
        </Link>
        <button
          type="button"
          onClick={() => setMobileOpen(false)}
          aria-label="Close navigation"
          className="rounded p-1 text-zinc-500 hover:bg-zinc-200/60 hover:text-zinc-900 lg:hidden"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      <nav
        aria-label="Primary navigation"
        className="flex-1 space-y-6 overflow-y-auto px-3 py-4"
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
                          ? "bg-zinc-200/75 font-medium text-zinc-950"
                          : "text-zinc-600 hover:bg-zinc-200/45 hover:text-zinc-950"
                      }`}
                    >
                      <span className="flex items-center gap-2.5">
                        <Icon
                          strokeWidth={1.6}
                          className={`h-4 w-4 shrink-0 ${
                            active ? "text-blue-700" : "text-zinc-400"
                          }`}
                        />
                        <span>{item.label}</span>
                      </span>
                      {typeof item.count === "number" ? (
                        <span className="text-xs text-zinc-500 tnum">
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

      <div className="border-t border-zinc-200 px-4 py-3 text-xs text-zinc-500">
        <div className="flex items-center gap-1.5 font-medium text-zinc-700">
          <Layers strokeWidth={1.6} className="h-3.5 w-3.5 text-zinc-400" />
          <span className="tnum">
            {telemetry.passed ?? "—"} passed · {telemetry.screened ?? "—"} screened
          </span>
        </div>
        <div className="mt-1 tnum text-zinc-500">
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
      <header className="no-print sticky top-0 z-30 flex h-13 items-center justify-between border-b border-zinc-200 bg-white px-4 lg:hidden">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => setMobileOpen(true)}
            aria-label="Open navigation"
            aria-expanded={mobileOpen}
            className="-ml-1.5 rounded-md p-1.5 text-zinc-600 hover:bg-zinc-100 hover:text-zinc-900"
          >
            <Menu className="h-5 w-5" />
          </button>
          <Link
            href="/"
            className="flex items-baseline gap-2 text-zinc-900"
          >
            <span className="text-[15px] font-semibold tracking-tight">
              Stjarna
            </span>
            <span className="text-xs text-zinc-500">Gaia DR4</span>
          </Link>
        </div>
        <span className="text-xs text-zinc-500 tnum">
          {telemetry.passed ?? "—"}/{telemetry.screened ?? "—"}
        </span>
      </header>

      {/* Mobile Drawer */}
      {mobileOpen ? (
        <div className="no-print fixed inset-0 z-40 flex lg:hidden">
          <button
            type="button"
            aria-label="Close navigation backdrop"
            onClick={() => setMobileOpen(false)}
            className="fixed inset-0 bg-zinc-950/25"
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
      <div className="min-h-screen lg:pl-60">
        <div className="mx-auto max-w-6xl px-4 py-7 sm:px-8 lg:py-9">
          {children}
        </div>
      </div>
    </div>
  );
}
