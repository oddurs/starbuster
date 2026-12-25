"use client";

import { useState } from "react";
import Link from "next/link";
import { ArrowRight, Search } from "lucide-react";
import {
  Badge,
  Breadcrumbs,
  Button,
  ButtonLink,
  Callout,
  CopyButton,
  DataTable,
  DataTableBody,
  DataTableCell,
  DataTableCodeCell,
  DataTableHead,
  DataTableHeaderCell,
  DataTableNumericCell,
  DataTableRow,
  EmptyState,
  FigureFrame,
  GlossaryTerm,
  Input,
  MetricStrip,
  SearchInput,
  SectionHeader,
  Select,
  Tabs,
  formatStatusLabel,
  formatTierLabel,
  openCommandPalette,
  verificationTone,
  type DataTableDensity,
  type MetricValueTone,
  type TabItem,
} from "./ui";

export interface SpecimenStarRow {
  sourceId: string;
  designation: string;
  simbadId: string | null;
  tier: string;
  mode: string;
  periodDays: string;
  eccentricity: string;
  massLabel: string;
  verificationStatus: string | null;
}

export interface SpecimenFeaturedStar {
  sourceId: string;
  designation: string;
  periodValue: string;
  cyclesDetail: string;
  massValue: string;
  massFunctionDetail: string;
  verdictValue: string;
  verdictDetail: string;
  verdictStatus: string | null;
  eccentricity: string;
  tuweOrbit: string;
  rmsMas: string;
  singleRmsMas: string;
  fittedDate: string;
}

export interface SpecimenLiveCounts {
  modeAll: number | null;
  modeJoint: number | null;
  modeAstro: number | null;
  modeTriple: number | null;
  postsAll: number | null;
  postsDiscovery: number | null;
  postsMethods: number | null;
  postsAudit: number | null;
  postsStrategy: number | null;
}

export interface DesignSpecimenProps {
  sampleStars: SpecimenStarRow[];
  featuredStar: SpecimenFeaturedStar | null;
  counts: SpecimenLiveCounts;
  totalIndexedItems: number;
}

interface TokenSpec {
  token: string;
  hex: string;
  role: string;
  contrastNote: string;
}

const SURFACE_AND_INK_TOKENS: readonly TokenSpec[] = [
  {
    token: "--bg-editorial",
    hex: "#fcfcfb",
    role: "Public research and publication paper canvas",
    contrastNote: "17.3 : 1 AAA with --ink-primary",
  },
  {
    token: "--bg-canvas",
    hex: "#ffffff",
    role: "Workbench canvas, data tables, figures, and inputs",
    contrastNote: "17.7 : 1 AAA with --ink-primary",
  },
  {
    token: "--bg-subtle",
    hex: "#fafafa",
    role: "Sidebar, table headers, figure headers, and neutral callouts",
    contrastNote: "17.0 : 1 AAA with --ink-primary",
  },
  {
    token: "--bg-muted",
    hex: "#f4f4f5",
    role: "Segmented control tracks, hover states, and neutral badges",
    contrastNote: "4.9 : 1 AA with --ink-muted",
  },
  {
    token: "--bg-inset",
    hex: "#f8fafc",
    role: "Code blocks, BibTeX containers, and secondary panes",
    contrastNote: "16.9 : 1 AAA with --ink-primary",
  },
  {
    token: "--border-default",
    hex: "#e4e4e7",
    role: "Primary 1 px hairline divider and frame outline",
    contrastNote: "Single edge rule across both surfaces",
  },
  {
    token: "--border-strong",
    hex: "#d4d4d8",
    role: "Hover borders, active segmented tabs, and link underlines",
    contrastNote: "Interactive edge emphasis",
  },
  {
    token: "--ink-primary",
    hex: "#18181b",
    role: "Headings, table values, and primary controls",
    contrastNote: "17.7 : 1 on canvas · 17.3 : 1 on paper",
  },
  {
    token: "--ink-secondary",
    hex: "#52525b",
    role: "Body prose, captions, and secondary labels",
    contrastNote: "7.7 : 1 AAA on canvas · 7.5 : 1 on paper",
  },
  {
    token: "--ink-muted",
    hex: "#696973",
    role: "Metadata, timestamps, units, and subtle hints",
    contrastNote: "5.4 : 1 AA on canvas · 4.9 : 1 on muted",
  },
  {
    token: "--accent",
    hex: "#1d4ed8",
    role: "Single cobalt action color, active tabs, and focus rings",
    contrastNote: "6.7 : 1 AA white-on-cobalt and on canvas",
  },
  {
    token: "--tone-pass-ink",
    hex: "#065f46",
    role: "Passed verification checks and READY qualification",
    contrastNote: "7.3 : 1 AAA on --tone-pass-bg (#ecfdf5)",
  },
  {
    token: "--tone-warn-ink",
    hex: "#92400e",
    role: "Warnings, unsubmitted drafts, and incomplete checks",
    contrastNote: "6.8 : 1 AA on --tone-warn-bg (#fffbeb)",
  },
  {
    token: "--tone-fail-ink",
    hex: "#991b1b",
    role: "Failed checks, rejected cuts, and fit errors",
    contrastNote: "7.6 : 1 AAA on --tone-fail-bg (#fef2f2)",
  },
];

const DV_PALETTE = [
  {
    token: "--dv-blue",
    hex: "#0072b2",
    encoding: "Primary joint astrometry+RV solutions and main curves",
    shape: "Filled circle",
  },
  {
    token: "--dv-vermilion",
    hex: "#d55e00",
    encoding: "Orbit + acceleration triple fits and high-pull warnings",
    shape: "Filled triangle",
  },
  {
    token: "--dv-teal",
    hex: "#009e73",
    encoding: "Astrometry-only fits and passing verification pillars",
    shape: "Filled diamond",
  },
  {
    token: "--dv-amber",
    hex: "#e69f00",
    encoding: "Warning states, alias markers, and provisional highlights",
    shape: "Open square",
  },
  {
    token: "--dv-sky",
    hex: "#56b4e9",
    encoding: "Secondary comparison series and auxiliary bands",
    shape: "Open circle",
  },
  {
    token: "--dv-purple",
    hex: "#cc79a7",
    encoding: "Restricted strictly to extra chart series; never UI chrome",
    shape: "Plus / cross",
  },
  {
    token: "--dv-neutral",
    hex: "#64748b",
    encoding: "Rejected targets, reference baselines, and unavailable checks",
    shape: "Small muted dot",
  },
  {
    token: "--dv-grid",
    hex: "#e4e4e7",
    encoding: "Subtle plot gridlines and panel dividers",
    shape: "Hairline rule",
  },
  {
    token: "--dv-axis",
    hex: "#52525b",
    encoding: "Axis spines, ticks, and quantitative coordinate labels",
    shape: "Solid stroke",
  },
] as const;

const SPACING_SCALE = [
  { token: "--space-1", px: "4 px", use: "Tight badge padding, icon offsets" },
  { token: "--space-2", px: "8 px", use: "Control gaps, inline clusters" },
  { token: "--space-3", px: "12 px", use: "Compact cell padding, toolbar spacing" },
  { token: "--space-4", px: "16 px", use: "Mobile horizontal gutters, callout padding" },
  { token: "--space-6", px: "24 px", use: "Section interior gaps, column gutters" },
  { token: "--space-8", px: "32 px", use: "Desktop horizontal gutters, panel spacing" },
  { token: "--space-12", px: "48 px", use: "Major workbench section breaks" },
  { token: "--space-16", px: "64 px", use: "Editorial section cadence on public routes" },
] as const;

const SECTION_LINKS = [
  { href: "#tokens", label: "Surfaces & contrast" },
  { href: "#typography", label: "Typography" },
  { href: "#spacing", label: "Spacing & rules" },
  { href: "#palette", label: "Okabe-Ito palette" },
  { href: "#components", label: "Components" },
  { href: "#adaptation", label: "Surface adaptation" },
] as const;

function verdictMetricTone(status: string | null): MetricValueTone {
  const t = verificationTone(status);
  if (t === "pass" || t === "warn" || t === "fail") return t;
  return "default";
}

export function DesignSpecimen({
  sampleStars,
  featuredStar,
  counts,
  totalIndexedItems,
}: DesignSpecimenProps) {
  const defaultSourceId =
    featuredStar?.sourceId ?? sampleStars[0]?.sourceId ?? "1864682733293254016";
  const defaultDesignation =
    featuredStar?.designation ?? sampleStars[0]?.designation ?? defaultSourceId;

  const [searchDemo, setSearchDemo] = useState("");
  const [tierFilter, setTierFilter] = useState("all");
  const [sourceInput, setSourceInput] = useState(defaultSourceId);
  const [segmentedTab, setSegmentedTab] = useState<
    "all" | "joint" | "astro" | "triple"
  >("all");
  const [underlineTab, setUnderlineTab] = useState<
    "overview" | "releases" | "methods" | "audits" | "strategy"
  >("overview");
  const [tableDensity, setTableDensity] = useState<DataTableDensity>("default");

  const segmentedItems: TabItem<"all" | "joint" | "astro" | "triple">[] = [
    {
      value: "all",
      label: "All modes",
      count: counts.modeAll ?? undefined,
    },
    {
      value: "joint",
      label: "Joint astro+RV",
      count: counts.modeJoint ?? undefined,
    },
    {
      value: "astro",
      label: "Astrometry",
      count: counts.modeAstro ?? undefined,
    },
    {
      value: "triple",
      label: "Orbit + accel",
      count: counts.modeTriple ?? undefined,
    },
  ];

  const underlineItems: TabItem<
    "overview" | "releases" | "methods" | "audits" | "strategy"
  >[] = [
    {
      value: "overview",
      label: "All releases",
      count: counts.postsAll ?? undefined,
    },
    {
      value: "releases",
      label: "Discovery release",
      count: counts.postsDiscovery ?? undefined,
    },
    {
      value: "methods",
      label: "Methods & validation",
      count: counts.postsMethods ?? undefined,
    },
    {
      value: "audits",
      label: "Negative result & audit",
      count: counts.postsAudit ?? undefined,
    },
    {
      value: "strategy",
      label: "Research strategy",
      count: counts.postsStrategy ?? undefined,
    },
  ];

  return (
    <div className="space-y-14">
      {/* Section jump index */}
      <nav
        aria-label="Design specimen sections"
        className="flex flex-wrap items-center gap-x-5 gap-y-2 border-b border-[var(--border-default)] pb-4 text-xs"
      >
        {SECTION_LINKS.map((item) => (
          <a
            key={item.href}
            href={item.href}
            className="editorial-link font-medium text-[var(--ink-secondary)]"
          >
            {item.label}
          </a>
        ))}
      </nav>

      {/* 1. Surface & Ink Tokens */}
      <section
        id="tokens"
        aria-labelledby="tokens-heading"
        className="space-y-5"
      >
        <SectionHeader
          id="tokens-heading"
          as="h2"
          title="Surfaces, borders, ink, and semantic tones"
          description="Every component consumes these CSS custom properties from globals.css. All ink pairings meet WCAG AA or AAA across both warm editorial paper and crisp workbench surfaces."
        />

        <DataTable
          caption="Design system color and contrast tokens"
          minWidthClassName="min-w-[680px]"
        >
          <DataTableHead>
            <DataTableRow>
              <DataTableHeaderCell>Swatch</DataTableHeaderCell>
              <DataTableHeaderCell>Token</DataTableHeaderCell>
              <DataTableHeaderCell>Value</DataTableHeaderCell>
              <DataTableHeaderCell>Role</DataTableHeaderCell>
              <DataTableHeaderCell>Contrast &amp; rule</DataTableHeaderCell>
              <DataTableHeaderCell align="right">Copy</DataTableHeaderCell>
            </DataTableRow>
          </DataTableHead>
          <DataTableBody>
            {SURFACE_AND_INK_TOKENS.map((spec) => (
              <DataTableRow key={spec.token} interactive>
                <DataTableCell nowrap>
                  <span
                    aria-hidden="true"
                    style={{ backgroundColor: spec.hex }}
                    className="inline-block h-5 w-8 rounded-[var(--radius-sm)] border border-[var(--border-strong)] align-middle"
                  />
                </DataTableCell>
                <DataTableCodeCell>{spec.token}</DataTableCodeCell>
                <DataTableCodeCell>{spec.hex}</DataTableCodeCell>
                <DataTableCell>{spec.role}</DataTableCell>
                <DataTableCell muted nowrap className="tnum text-xs">
                  {spec.contrastNote}
                </DataTableCell>
                <DataTableCell align="right" nowrap>
                  <CopyButton
                    text={`var(${spec.token})`}
                    label="Copy"
                    ariaLabel={`Copy var(${spec.token})`}
                    variant="ghost"
                    size="sm"
                    iconOnly
                  />
                </DataTableCell>
              </DataTableRow>
            ))}
          </DataTableBody>
        </DataTable>
      </section>

      {/* 2. Typography Scale */}
      <section
        id="typography"
        aria-labelledby="typography-heading"
        className="space-y-5"
      >
        <SectionHeader
          id="typography-heading"
          as="h2"
          title="Typography and voice discipline"
          description="Two type voices serve distinct jobs: Inter sans handles all headings, prose, labels, and tabular numbers; monospace is reserved strictly for machine-readable identifiers, file paths, hashes, and code. Sentence case applies everywhere with zero uppercase transforms or letter-spacing."
        />

        <div className="divide-y divide-[var(--border-default)] border-y border-[var(--border-default)]">
          <div className="grid grid-cols-1 gap-2 py-5 md:grid-cols-12 md:gap-6">
            <div className="space-y-0.5 md:col-span-4">
              <code className="font-code text-xs text-[var(--ink-primary)]">
                .type-display
              </code>
              <p className="type-meta">
                30–40 px fluid · Semibold · 1.15 leading · Editorial hero
              </p>
            </div>
            <div className="md:col-span-8">
              <p className="type-display">
                Gaia DR4 orbit discovery and verification
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-2 py-5 md:grid-cols-12 md:gap-6">
            <div className="space-y-0.5 md:col-span-4">
              <code className="font-code text-xs text-[var(--ink-primary)]">
                .type-page
              </code>
              <p className="type-meta">
                24–30 px fluid · Semibold · 1.22 leading · Workbench &amp; article H1
              </p>
            </div>
            <div className="md:col-span-8">
              <p className="type-page">
                Candidate catalog and verification matrix
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-2 py-5 md:grid-cols-12 md:gap-6">
            <div className="space-y-0.5 md:col-span-4">
              <code className="font-code text-xs text-[var(--ink-primary)]">
                .type-section
              </code>
              <p className="type-meta">
                18 px · Semibold · 1.35 leading · Section headings
              </p>
            </div>
            <div className="md:col-span-8">
              <p className="type-section">
                Ten-pillar verification and chronological holdout validation
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-2 py-5 md:grid-cols-12 md:gap-6">
            <div className="space-y-0.5 md:col-span-4">
              <code className="font-code text-xs text-[var(--ink-primary)]">
                .type-body
              </code>
              <p className="type-meta">
                15 px · Regular · 1.65 leading · Max measure 68ch
              </p>
            </div>
            <div className="md:col-span-8">
              <p className="type-body">
                Starbuster fits astrometric, joint radial-velocity, and
                eclipse-motion orbits from Gaia DR4 epoch data, audits every
                candidate across ten independent checks, and records explicit
                coverage limits.
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-2 py-5 md:grid-cols-12 md:gap-6">
            <div className="space-y-0.5 md:col-span-4">
              <code className="font-code text-xs text-[var(--ink-primary)]">
                .type-meta · .tnum
              </code>
              <p className="type-meta">
                12 px · Tabular Inter figures · Solar symbol calibrated via U+2609 rule
              </p>
            </div>
            <div className="space-y-2 md:col-span-8">
              {featuredStar ? (
                <>
                  <p className="type-meta">
                    {featuredStar.designation} · Fitted {featuredStar.fittedDate}{" "}
                    · P = {featuredStar.periodValue} d · e ={" "}
                    {featuredStar.eccentricity} · M₂ = {featuredStar.massValue}{" "}
                    M☉ · TUWE = {featuredStar.tuweOrbit}
                  </p>
                  <div className="flex flex-wrap gap-6 text-sm text-[var(--ink-primary)] tnum">
                    <span>Orbit RMS {featuredStar.rmsMas} mas</span>
                    <span>Single-star RMS {featuredStar.singleRmsMas} mas</span>
                    <span>{featuredStar.massFunctionDetail}</span>
                  </div>
                </>
              ) : (
                <p className="type-meta">
                  Tabular Inter figures align decimal points and units (d, mas,
                  M☉) across strips and tables.
                </p>
              )}
            </div>
          </div>

          <div className="grid grid-cols-1 gap-2 py-5 md:grid-cols-12 md:gap-6">
            <div className="space-y-0.5 md:col-span-4">
              <code className="font-code text-xs text-[var(--ink-primary)]">
                .font-code
              </code>
              <p className="type-meta">
                System monospace · Machine-read IDs, paths, hashes, and commands only
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-3 md:col-span-8">
              <code className="font-code rounded-[var(--radius-sm)] border border-[var(--border-default)] bg-[var(--bg-inset)] px-2 py-0.5 text-xs text-[var(--ink-primary)]">
                {defaultSourceId}
              </code>
              <code className="font-code rounded-[var(--radius-sm)] border border-[var(--border-default)] bg-[var(--bg-inset)] px-2 py-0.5 text-xs text-[var(--ink-secondary)]">
                results/discoveries.json
              </code>
              <code className="font-code rounded-[var(--radius-sm)] border border-[var(--border-default)] bg-[var(--bg-inset)] px-2 py-0.5 text-xs text-[var(--ink-secondary)]">
                SHA256SUMS.txt
              </code>
            </div>
          </div>
        </div>
      </section>

      {/* 3. Spacing, Measure & Hairline Rules */}
      <section
        id="spacing"
        aria-labelledby="spacing-heading"
        className="space-y-5"
      >
        <SectionHeader
          id="spacing-heading"
          as="h2"
          title="Spacing, measure, radii, and elevation"
          description="Layout structure relies on whitespace and 1 px hairline dividers rather than stacked card shadows. Elevation (--shadow-popover) is restricted to floating disclosures and the command palette."
        />

        <div className="grid grid-cols-1 gap-8 lg:grid-cols-12">
          <div className="space-y-2 lg:col-span-7">
            <h3 className="text-sm font-semibold text-[var(--ink-primary)]">
              Spacing scale
            </h3>
            <ul className="divide-y divide-[var(--border-default)] border-y border-[var(--border-default)]">
              {SPACING_SCALE.map((step) => (
                <li
                  key={step.token}
                  className="grid grid-cols-12 items-center gap-3 py-2 text-xs"
                >
                  <code className="font-code col-span-4 text-[var(--ink-primary)] sm:col-span-3">
                    {step.token}
                  </code>
                  <span className="col-span-2 text-[var(--ink-muted)] tnum">
                    {step.px}
                  </span>
                  <div className="col-span-6 flex items-center gap-3 sm:col-span-7">
                    <span
                      aria-hidden="true"
                      style={{ width: `var(${step.token})` }}
                      className="inline-block h-2.5 shrink-0 rounded-[2px] bg-[var(--accent)]"
                    />
                    <span className="truncate text-[var(--ink-secondary)]">
                      {step.use}
                    </span>
                  </div>
                </li>
              ))}
            </ul>
          </div>

          <div className="space-y-4 lg:col-span-5">
            <h3 className="text-sm font-semibold text-[var(--ink-primary)]">
              Geometry and single elevation token
            </h3>
            <dl className="divide-y divide-[var(--border-default)] border-y border-[var(--border-default)] text-xs">
              <div className="flex items-baseline justify-between gap-4 py-2.5">
                <dt className="font-code text-[var(--ink-primary)]">
                  --measure-prose
                </dt>
                <dd className="text-[var(--ink-secondary)] tnum">
                  68ch (articles, leads, glossary prose)
                </dd>
              </div>
              <div className="flex items-baseline justify-between gap-4 py-2.5">
                <dt className="font-code text-[var(--ink-primary)]">
                  --measure-wide
                </dt>
                <dd className="text-[var(--ink-secondary)] tnum">
                  72rem / 1152 px (max page width)
                </dd>
              </div>
              <div className="flex items-baseline justify-between gap-4 py-2.5">
                <dt className="font-code text-[var(--ink-primary)]">
                  --radius-sm / md / lg
                </dt>
                <dd className="text-[var(--ink-secondary)] tnum">
                  4 px · 6 px · 8 px
                </dd>
              </div>
              <div className="flex items-baseline justify-between gap-4 py-2.5">
                <dt className="font-code text-[var(--ink-primary)]">
                  :focus-visible
                </dt>
                <dd className="text-[var(--ink-secondary)]">
                  2 px solid cobalt, 2 px offset
                </dd>
              </div>
            </dl>

            <div className="popover-elevation rounded-[var(--radius-md)] border border-[var(--border-default)] bg-[var(--bg-canvas)] p-3.5 text-xs">
              <div className="font-medium text-[var(--ink-primary)]">
                Popover elevation sample
              </div>
              <p className="mt-1 leading-5 text-[var(--ink-secondary)]">
                Used only on floating layers (
                <code className="font-code">GlossaryTerm</code> and{" "}
                <code className="font-code">CommandPalette</code>) without glass
                blur.
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* 4. Academic Data-Vis Palette (Okabe-Ito) */}
      <section
        id="palette"
        aria-labelledby="palette-heading"
        className="space-y-5"
      >
        <SectionHeader
          id="palette-heading"
          as="h2"
          title="Academic data-visualization palette (Okabe-Ito)"
          description="Colorblind-safe hues paired with redundant geometric marker shapes for astrometric plots, mass-period diagrams, sky projections, and pillar audits. These hues belong strictly inside figures; UI chrome uses cobalt and neutral zinc."
        />

        <DataTable
          caption="Okabe-Ito data visualization tokens"
          minWidthClassName="min-w-[640px]"
        >
          <DataTableHead>
            <DataTableRow>
              <DataTableHeaderCell>Hue</DataTableHeaderCell>
              <DataTableHeaderCell>Token</DataTableHeaderCell>
              <DataTableHeaderCell>Hex</DataTableHeaderCell>
              <DataTableHeaderCell>Redundant shape</DataTableHeaderCell>
              <DataTableHeaderCell>Scientific encoding</DataTableHeaderCell>
            </DataTableRow>
          </DataTableHead>
          <DataTableBody>
            {DV_PALETTE.map((item) => (
              <DataTableRow key={item.token}>
                <DataTableCell nowrap>
                  <span
                    aria-hidden="true"
                    style={{ backgroundColor: item.hex }}
                    className="inline-block h-4 w-7 rounded-[var(--radius-sm)] border border-black/10 align-middle"
                  />
                </DataTableCell>
                <DataTableCodeCell>{item.token}</DataTableCodeCell>
                <DataTableCodeCell>{item.hex}</DataTableCodeCell>
                <DataTableCell
                  nowrap
                  className="text-xs text-[var(--ink-secondary)]"
                >
                  {item.shape}
                </DataTableCell>
                <DataTableCell>{item.encoding}</DataTableCell>
              </DataTableRow>
            ))}
          </DataTableBody>
        </DataTable>
      </section>

      {/* 5. Interactive Component Kit */}
      <section
        id="components"
        aria-labelledby="components-heading"
        className="space-y-10"
      >
        <SectionHeader
          id="components-heading"
          as="h2"
          title="Interactive component kit"
          description="Every control shares unified heights (32 px small, 36 px medium), border tokens, and keyboard focus outlines."
        />

        {/* Buttons & Quick Jump */}
        <div className="space-y-4 border-t border-[var(--border-default)] pt-6">
          <div className="flex flex-col gap-1 sm:flex-row sm:items-baseline sm:justify-between">
            <h3 className="text-sm font-semibold text-[var(--ink-primary)]">
              Buttons and command palette trigger
            </h3>
            <span className="type-meta">
              One cobalt primary action per view; secondary and ghost carry supporting actions
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <Button variant="primary" size="md">
              Primary action
            </Button>
            <Button variant="secondary" size="md">
              Secondary action
            </Button>
            <Button variant="ghost" size="md">
              Ghost action
            </Button>
            <Button variant="secondary" size="md" disabled>
              Disabled
            </Button>
            <ButtonLink href="/catalog" variant="secondary" size="md">
              <span>ButtonLink</span>
              <ArrowRight
                strokeWidth={1.7}
                aria-hidden="true"
                className="h-3.5 w-3.5"
              />
            </ButtonLink>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <Button variant="primary" size="sm">
              Small primary
            </Button>
            <Button variant="secondary" size="sm">
              Small secondary
            </Button>
            <Button variant="ghost" size="sm">
              Small ghost
            </Button>
            <Button
              variant="secondary"
              size="sm"
              onClick={() => openCommandPalette()}
            >
              <Search
                strokeWidth={1.7}
                aria-hidden="true"
                className="h-3.5 w-3.5 text-[var(--ink-muted)]"
              />
              <span>Open command palette</span>
              <span className="text-[var(--ink-muted)] tnum">
                ({totalIndexedItems} items · ⌘K)
              </span>
            </Button>
          </div>
        </div>

        {/* Badges & Status Formatters */}
        <div className="space-y-4 border-t border-[var(--border-default)] pt-6">
          <div className="flex flex-col gap-1 sm:flex-row sm:items-baseline sm:justify-between">
            <h3 className="text-sm font-semibold text-[var(--ink-primary)]">
              Badges and status label formatters
            </h3>
            <span className="type-meta">
              Sentence case labels via formatTierLabel and formatStatusLabel
            </span>
          </div>

          <div className="space-y-3">
            <div className="flex flex-wrap items-center gap-2">
              <Badge tone="pass">Pass</Badge>
              <Badge tone="warn">Warn</Badge>
              <Badge tone="fail">Fail</Badge>
              <Badge tone="accent">Discovery release</Badge>
              <Badge tone="neutral">Unavailable</Badge>
            </div>
            <div className="flex flex-wrap items-center gap-2 text-xs text-[var(--ink-secondary)]">
              <span>Tiers:</span>
              {(["GOLD", "VERIFIED", "PROVISIONAL", "REJECTED"] as const).map(
                (tier) => (
                  <Badge
                    key={tier}
                    tone={
                      tier === "GOLD"
                        ? "accent"
                        : tier === "VERIFIED"
                          ? "pass"
                          : tier === "REJECTED"
                            ? "fail"
                            : "neutral"
                    }
                  >
                    {formatTierLabel(tier)}
                  </Badge>
                )
              )}
              <span className="ml-2">Verdicts:</span>
              {(
                [
                  "PASS",
                  "WARN",
                  "FAIL",
                  "ERROR",
                  "UNAVAILABLE",
                  "NOT_APPLICABLE",
                  "READY",
                  "BLOCKED",
                ] as const
              ).map((status) => (
                <Badge key={status} tone={verificationTone(status)}>
                  {formatStatusLabel(status)}
                </Badge>
              ))}
            </div>
          </div>
        </div>

        {/* Inputs, SearchInput & Select */}
        <div className="space-y-4 border-t border-[var(--border-default)] pt-6">
          <div className="flex flex-col gap-1 sm:flex-row sm:items-baseline sm:justify-between">
            <h3 className="text-sm font-semibold text-[var(--ink-primary)]">
              Inputs, search field, and select
            </h3>
            <span className="type-meta">
              Height-matched to Button (32 px / 36 px) with intact cobalt :focus-visible ring
            </span>
          </div>

          <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
            <SearchInput
              label="Catalog search"
              value={searchDemo}
              onValueChange={setSearchDemo}
              placeholder="Designation, SIMBAD, or source ID..."
              shortcutHint="/"
              hint={
                searchDemo
                  ? `Active query: "${searchDemo}"`
                  : "Type to see the clear button replace the shortcut hint."
              }
            />

            <Select
              label="Screening tier"
              value={tierFilter}
              onChange={(event) => setTierFilter(event.target.value)}
              options={[
                { value: "all", label: "All tiers" },
                { value: "GOLD", label: "Gold" },
                { value: "VERIFIED", label: "Verified" },
                { value: "PROVISIONAL", label: "Provisional" },
                { value: "REJECTED", label: "Rejected" },
              ]}
              hint={`Selected filter: ${tierFilter === "all" ? "All tiers" : formatTierLabel(tierFilter)}`}
            />

            <Input
              label="Gaia DR4 source_id"
              code
              value={sourceInput}
              onChange={(event) => setSourceInput(event.target.value)}
              error={
                sourceInput.length > 0 && !/^\d+$/.test(sourceInput)
                  ? "Gaia source_id must contain only ASCII digits."
                  : undefined
              }
              hint="Uses .font-code because Gaia source IDs are machine-read keys."
            />
          </div>
        </div>

        {/* Tabs */}
        <div className="space-y-4 border-t border-[var(--border-default)] pt-6">
          <div className="flex flex-col gap-1 sm:flex-row sm:items-baseline sm:justify-between">
            <h3 className="text-sm font-semibold text-[var(--ink-primary)]">
              Tabs (segmented and underline)
            </h3>
            <span className="type-meta">
              Supports ArrowLeft, ArrowRight, Home, and End keyboard navigation plus overflow scroll buttons
            </span>
          </div>

          <div className="space-y-4">
            <div className="flex flex-wrap items-center gap-3">
              <Tabs
                variant="segmented"
                ariaLabel="Orbit fit mode filter"
                items={segmentedItems}
                value={segmentedTab}
                onChange={setSegmentedTab}
              />
              <span className="type-meta">Active mode: {segmentedTab}</span>
            </div>

            <Tabs
              variant="underline"
              ariaLabel="Release categories"
              items={underlineItems}
              value={underlineTab}
              onChange={setUnderlineTab}
            />
          </div>
        </div>

        {/* CopyButton, Breadcrumbs & MetricStrip */}
        <div className="space-y-5 border-t border-[var(--border-default)] pt-6">
          <h3 className="text-sm font-semibold text-[var(--ink-primary)]">
            Breadcrumbs, CopyButton, and MetricStrip
          </h3>

          <div className="flex flex-wrap items-center justify-between gap-4 border-y border-[var(--border-default)] py-3">
            <Breadcrumbs
              items={[
                { label: "Catalog", href: "/catalog" },
                {
                  label: defaultDesignation,
                  href: `/star/${defaultSourceId}`,
                },
                { label: defaultSourceId, code: true },
              ]}
            />
            <div className="flex flex-wrap items-center gap-2">
              <CopyButton
                text={defaultSourceId}
                label="Copy source ID"
                copiedLabel="Source ID copied"
              />
              <CopyButton
                text={`Gaia DR4 ${defaultSourceId}`}
                label="Copy Gaia identifier"
                variant="ghost"
              />
            </div>
          </div>

          {featuredStar ? (
            <MetricStrip
              columns={4}
              bordered="bottom"
              items={[
                {
                  label: `${featuredStar.designation} period`,
                  value: featuredStar.periodValue,
                  unit: "d",
                  detail: featuredStar.cyclesDetail,
                },
                {
                  label: "Companion mass M₂",
                  value: featuredStar.massValue,
                  unit: "M☉",
                  detail: featuredStar.massFunctionDetail,
                },
                {
                  label: "Verification checks",
                  value: featuredStar.verdictValue,
                  tone: verdictMetricTone(featuredStar.verdictStatus),
                  detail: featuredStar.verdictDetail,
                },
                {
                  label: "Gaia source_id",
                  value: featuredStar.sourceId,
                  code: true,
                  detail: "Exact 64-bit string key",
                },
              ]}
            />
          ) : (
            <EmptyState
              compact
              tone="unavailable"
              title="MetricStrip sample unavailable"
              description="Live catalog metrics appear here when results/discoveries.json is present."
              codeDetail="results/discoveries.json"
            />
          )}
        </div>

        {/* GlossaryTerm inline disclosures */}
        <div className="space-y-4 border-t border-[var(--border-default)] pt-6">
          <div className="flex flex-col gap-1 sm:flex-row sm:items-baseline sm:justify-between">
            <h3 className="text-sm font-semibold text-[var(--ink-primary)]">
              GlossaryTerm inline disclosures
            </h3>
            <span className="type-meta">
              Click or press Enter on any dotted term; viewport-clamped and closes on Escape
            </span>
          </div>

          <p className="type-body">
            Primary astrometric screening requires{" "}
            <GlossaryTerm term="tuwe" /> ≤ 3.0,{" "}
            <GlossaryTerm term="dbic_j" /> ≥ 20, and photocentric semi-major
            axis <GlossaryTerm term="a0" /> significance ≥ 5σ for high-
            <GlossaryTerm term="ruwe" /> targets. Verification then checks{" "}
            <GlossaryTerm term="loto" /> stability, posterior{" "}
            <GlossaryTerm term="ess" />, astrometric mass function{" "}
            <GlossaryTerm term="f_m" />, <GlossaryTerm term="sb1_dilution" />{" "}
            for dark-companion screening, and chronological{" "}
            <GlossaryTerm term="vimo" /> holdouts while preserving the
            distinction between{" "}
            <GlossaryTerm term="unavailable_vs_fail" />.
          </p>
        </div>

        {/* Callouts */}
        <div className="space-y-4 border-t border-[var(--border-default)] pt-6">
          <div className="flex flex-col gap-1 sm:flex-row sm:items-baseline sm:justify-between">
            <h3 className="text-sm font-semibold text-[var(--ink-primary)]">
              Callouts
            </h3>
            <span className="type-meta">
              Full 1 px border outline across all five semantic tones
            </span>
          </div>

          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            <Callout tone="neutral" title="Candidate scope">
              Passing primary orbit cuts indicates a statistically favored
              Keplerian fit on Gaia DR4 epoch data.
            </Callout>
            <Callout tone="info" title="Global quick navigation">
              Press ⌘K, Ctrl+K, or / from any non-input element to jump directly
              to any catalog star, research release, or workbench tool.
            </Callout>
            <Callout tone="pass" title="Complete coverage">
              All ten verification checks and five Gaia DR4 non-single-star
              tables completed with zero threshold violations.
            </Callout>
            <Callout tone="warn" title="Unsubmitted draft">
              Author review, disclosures, and independent observational
              follow-up remain required before journal submission.
            </Callout>
            <Callout
              tone="fail"
              title="Verification threshold failed"
              className="md:col-span-2"
            >
              One or more quantitative checks exceeded the publication limit
              (for example LOTO shift above 3σ or 1-year parallax alias
              degeneracy).
            </Callout>
          </div>
        </div>

        {/* Live DataTable + FigureFrame */}
        <div className="space-y-4 border-t border-[var(--border-default)] pt-6">
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h3 className="text-sm font-semibold text-[var(--ink-primary)]">
                DataTable and FigureFrame
              </h3>
              <p className="type-meta">
                Live sample rows read directly from the vetted discovery catalog
              </p>
            </div>
            <Tabs
              variant="segmented"
              ariaLabel="Table row density"
              items={[
                { value: "default", label: "Default density" },
                { value: "compact", label: "Compact density" },
              ]}
              value={tableDensity}
              onChange={setTableDensity}
            />
          </div>

          {sampleStars.length > 0 ? (
            <FigureFrame
              figureNumber="S1"
              title="Live catalog specimen rows"
              subtitle="First passed entries from the active Gaia DR4 catalog snapshot"
              caption="Numeric columns align right in tabular Inter (.tnum); machine-readable Gaia DR4 source IDs use .font-code."
            >
              <DataTable
                framed={false}
                density={tableDensity}
                minWidthClassName="min-w-[640px]"
                caption="Sample catalog rows"
              >
                <DataTableHead>
                  <DataTableRow>
                    <DataTableHeaderCell>Designation</DataTableHeaderCell>
                    <DataTableHeaderCell>Gaia source_id</DataTableHeaderCell>
                    <DataTableHeaderCell>Tier</DataTableHeaderCell>
                    <DataTableHeaderCell numeric>Period (d)</DataTableHeaderCell>
                    <DataTableHeaderCell numeric>e</DataTableHeaderCell>
                    <DataTableHeaderCell numeric>M₂ (M☉)</DataTableHeaderCell>
                    <DataTableHeaderCell>Verdict</DataTableHeaderCell>
                  </DataTableRow>
                </DataTableHead>
                <DataTableBody>
                  {sampleStars.map((row) => (
                    <DataTableRow key={row.sourceId} interactive>
                      <DataTableCell nowrap>
                        <Link
                          href={`/star/${row.sourceId}`}
                          className="editorial-link font-medium"
                        >
                          {row.designation}
                        </Link>
                        {row.simbadId ? (
                          <div className="text-xs text-[var(--ink-muted)]">
                            {row.simbadId}
                          </div>
                        ) : null}
                      </DataTableCell>
                      <DataTableCodeCell>{row.sourceId}</DataTableCodeCell>
                      <DataTableCell nowrap>
                        <Badge
                          tone={
                            row.tier === "GOLD"
                              ? "accent"
                              : row.tier === "VERIFIED"
                                ? "pass"
                                : "neutral"
                          }
                        >
                          {formatTierLabel(row.tier)}
                        </Badge>
                      </DataTableCell>
                      <DataTableNumericCell>{row.periodDays}</DataTableNumericCell>
                      <DataTableNumericCell>
                        {row.eccentricity}
                      </DataTableNumericCell>
                      <DataTableNumericCell>{row.massLabel}</DataTableNumericCell>
                      <DataTableCell nowrap>
                        {row.verificationStatus ? (
                          <Badge tone={verificationTone(row.verificationStatus)}>
                            {formatStatusLabel(row.verificationStatus)}
                          </Badge>
                        ) : (
                          <Badge tone="neutral">Unavailable</Badge>
                        )}
                      </DataTableCell>
                    </DataTableRow>
                  ))}
                </DataTableBody>
              </DataTable>
            </FigureFrame>
          ) : (
            <EmptyState
              compact
              tone="unavailable"
              title="Live catalog unavailable"
              description="No vetted catalog rows were loaded from disk for this specimen table."
              codeDetail="results/discoveries.json"
            />
          )}
        </div>

        {/* EmptyState tones */}
        <div className="space-y-4 border-t border-[var(--border-default)] pt-6">
          <h3 className="text-sm font-semibold text-[var(--ink-primary)]">
            Empty, unavailable, and error states
          </h3>
          <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
            <EmptyState
              compact
              tone="empty"
              title="No matching orbits"
              description="Clear the active tier or search filter to restore all vetted candidates."
            />
            <EmptyState
              compact
              tone="unavailable"
              title="Coverage unavailable"
              description="External archive fields have not been fetched for this target."
              codeDetail="nss_status = UNAVAILABLE"
            />
            <EmptyState
              compact
              tone="error"
              title="Calibration file invalid"
              description="Schema validation rejected the calibration artifact."
              codeDetail="results/paper/calibration.json"
            />
          </div>
        </div>
      </section>

      {/* 6. Surface Adaptation Guide */}
      <section
        id="adaptation"
        aria-labelledby="adaptation-heading"
        className="space-y-5"
      >
        <SectionHeader
          id="adaptation-heading"
          as="h2"
          title="Public editorial vs observatory workbench adaptation"
          description="Starbuster adapts one shared token and component grammar across two surface modes without drifting into separate visual languages."
        />

        <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
          <div className="surface-editorial space-y-3 rounded-[var(--radius-md)] border border-[var(--border-editorial)] p-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-sm font-semibold text-[var(--ink-primary)]">
                Public editorial surface
              </span>
              <code className="font-code text-xs text-[var(--ink-muted)]">
                --bg-editorial (#fcfcfb)
              </code>
            </div>
            <p className="text-sm leading-6 text-[var(--ink-secondary)]">
              Used on <code className="font-code text-xs">/</code>,{" "}
              <code className="font-code text-xs">/research</code>, and{" "}
              <code className="font-code text-xs">/publications</code>. Generous
              vertical cadence, sticky top bar with quick search, balanced{" "}
              <code className="font-code text-xs">68ch</code> reading measure,
              and hairline editorial lists.
            </p>
            <div className="pt-1">
              <Link
                href="/research"
                className="editorial-link text-xs font-medium"
              >
                Inspect public research surface
              </Link>
            </div>
          </div>

          <div className="surface-workbench space-y-3 rounded-[var(--radius-md)] border border-[var(--border-default)] p-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-sm font-semibold text-[var(--ink-primary)]">
                Observatory workbench surface
              </span>
              <code className="font-code text-xs text-[var(--ink-muted)]">
                --bg-canvas (#ffffff)
              </code>
            </div>
            <p className="text-sm leading-6 text-[var(--ink-secondary)]">
              Used on <code className="font-code text-xs">/catalog</code>,{" "}
              <code className="font-code text-xs">/star/[source_id]</code>,{" "}
              <code className="font-code text-xs">/verification</code>,{" "}
              <code className="font-code text-xs">/scholarly</code>,{" "}
              <code className="font-code text-xs">/velocities</code>,{" "}
              <code className="font-code text-xs">/methods</code>, and{" "}
              <code className="font-code text-xs">/architecture</code>. Fixed
              left sidebar on{" "}
              <code className="font-code text-xs">--bg-sidebar</code>, higher
              information density, interactive filters, and full-width
              diagnostic tables.
            </p>
            <div className="pt-1">
              <Link
                href="/catalog"
                className="editorial-link text-xs font-medium"
              >
                Inspect workbench catalog surface
              </Link>
            </div>
          </div>
        </div>

        <DataTable
          caption="Surface adaptation contract"
          minWidthClassName="min-w-[560px]"
        >
          <DataTableHead>
            <DataTableRow>
              <DataTableHeaderCell>Dimension</DataTableHeaderCell>
              <DataTableHeaderCell>Public editorial</DataTableHeaderCell>
              <DataTableHeaderCell>Observatory workbench</DataTableHeaderCell>
            </DataTableRow>
          </DataTableHead>
          <DataTableBody>
            <DataTableRow>
              <DataTableCell className="font-medium">Canvas token</DataTableCell>
              <DataTableCell>
                <code className="font-code text-xs">--bg-editorial</code>{" "}
                (#fcfcfb warm paper)
              </DataTableCell>
              <DataTableCell>
                <code className="font-code text-xs">--bg-canvas</code> (#ffffff
                crisp white)
              </DataTableCell>
            </DataTableRow>
            <DataTableRow>
              <DataTableCell className="font-medium">
                Navigation chrome
              </DataTableCell>
              <DataTableCell>
                Sticky top <code className="font-code text-xs">SiteHeader</code>{" "}
                + footer + ⌘K search
              </DataTableCell>
              <DataTableCell>
                Fixed 240 px sidebar on{" "}
                <code className="font-code text-xs">--bg-sidebar</code> + ⌘K
                quick jump
              </DataTableCell>
            </DataTableRow>
            <DataTableRow>
              <DataTableCell className="font-medium">
                Heading scale
              </DataTableCell>
              <DataTableCell>
                <code className="font-code text-xs">.type-display</code> on
                hero, <code className="font-code text-xs">.type-page</code> on
                articles
              </DataTableCell>
              <DataTableCell>
                <code className="font-code text-xs">.type-page</code> for views,{" "}
                <code className="font-code text-xs">.type-section</code> for
                panels
              </DataTableCell>
            </DataTableRow>
            <DataTableRow>
              <DataTableCell className="font-medium">
                Primary density
              </DataTableCell>
              <DataTableCell>
                Spacious reading rhythm (64 px section breaks, 68ch prose)
              </DataTableCell>
              <DataTableCell>
                High-density analytical grids, compact tables, inline glossary
                popovers
              </DataTableCell>
            </DataTableRow>
            <DataTableRow>
              <DataTableCell className="font-medium">
                Shared invariants
              </DataTableCell>
              <DataTableCell colSpan={2}>
                Single cobalt accent, zero gradients or glass blur, 1 px
                hairline dividers, sentence case without letter-spacing, tabular
                Inter figures, Okabe-Ito plots, and 390 px mobile
                responsiveness.
              </DataTableCell>
            </DataTableRow>
          </DataTableBody>
        </DataTable>
      </section>
    </div>
  );
}
