"use client";

import { useState, type ReactNode } from "react";
import { ChevronDown, ChevronUp, Download } from "lucide-react";
import {
  Button,
  ButtonLink,
  CopyButton,
  Tabs,
  type TabItem,
} from "@/components/ui";

export interface PublicationDownloadLink {
  label: string;
  href: string;
  format?: string;
}

export interface PublicationCitationBarProps {
  bibtex: string;
  aastex?: string | null;
  aastexLabel?: string;
  downloads?: PublicationDownloadLink[];
  defaultShowBibtex?: boolean;
  compact?: boolean;
  className?: string;
}

export function PublicationCitationBar({
  bibtex,
  aastex,
  aastexLabel = "Copy AASTeX",
  downloads = [],
  defaultShowBibtex = false,
  compact = false,
  className = "",
}: PublicationCitationBarProps) {
  const [showBibtex, setShowBibtex] = useState(defaultShowBibtex);

  return (
    <div
      className={["no-print space-y-3", className].filter(Boolean).join(" ")}
    >
      <div className="flex flex-wrap items-center gap-2">
        <CopyButton
          text={bibtex}
          label="Copy BibTeX"
          copiedLabel="Copied BibTeX"
          variant="secondary"
          size="sm"
        />

        {aastex ? (
          <CopyButton
            text={aastex}
            label={aastexLabel}
            copiedLabel="Copied AASTeX"
            variant="secondary"
            size="sm"
          />
        ) : null}

        <Button
          variant="ghost"
          size="sm"
          onClick={() => setShowBibtex((open) => !open)}
          aria-expanded={showBibtex}
        >
          <span>{showBibtex ? "Hide BibTeX" : "Show BibTeX"}</span>
          {showBibtex ? (
            <ChevronUp
              strokeWidth={1.6}
              aria-hidden="true"
              className="h-3.5 w-3.5 text-[var(--ink-muted)]"
            />
          ) : (
            <ChevronDown
              strokeWidth={1.6}
              aria-hidden="true"
              className="h-3.5 w-3.5 text-[var(--ink-muted)]"
            />
          )}
        </Button>

        {!compact && downloads.length > 0 ? (
          <>
            <span
              aria-hidden="true"
              className="hidden h-4 w-px bg-[var(--border-default)] sm:inline-block"
            />
            {downloads.map((item) => (
              <ButtonLink
                key={item.href}
                href={item.href}
                download
                variant="secondary"
                size="sm"
                title={item.format}
              >
                <Download
                  strokeWidth={1.6}
                  aria-hidden="true"
                  className="h-3.5 w-3.5 text-[var(--ink-muted)]"
                />
                <span>{item.label}</span>
              </ButtonLink>
            ))}
          </>
        ) : null}
      </div>

      {compact && downloads.length > 0 ? (
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs">
          {downloads.map((item) => (
            <a
              key={item.href}
              href={item.href}
              download
              className="editorial-link inline-flex items-center gap-1 text-[var(--ink-secondary)]"
            >
              <Download
                strokeWidth={1.6}
                aria-hidden="true"
                className="h-3 w-3 text-[var(--ink-muted)]"
              />
              <span>{item.label}</span>
            </a>
          ))}
        </div>
      ) : null}

      {showBibtex ? (
        <pre className="font-code overflow-x-auto rounded-[var(--radius-md)] border border-[var(--border-default)] bg-[var(--bg-subtle)] px-4 py-3 text-xs leading-5 text-[var(--ink-primary)]">
          <code>{bibtex}</code>
        </pre>
      ) : null}
    </div>
  );
}

export interface PublicationSourceTabsProps {
  primaryLabel: string;
  sourceLabel: string;
  primaryContent: ReactNode;
  sourceContent: string;
  sourceFilename: string;
  sourceFormatLabel?: string;
}

type ViewerMode = "rendered" | "latex";

export function PublicationSourceTabs({
  primaryLabel,
  sourceLabel,
  primaryContent,
  sourceContent,
  sourceFilename,
  sourceFormatLabel,
}: PublicationSourceTabsProps) {
  const [mode, setMode] = useState<ViewerMode>("rendered");

  const lineCount = sourceContent.split(/\r?\n/).length;

  const tabs: TabItem<ViewerMode>[] = [
    { value: "rendered", label: primaryLabel },
    { value: "latex", label: sourceLabel },
  ];

  return (
    <div className="space-y-6">
      <Tabs<ViewerMode>
        items={tabs}
        value={mode}
        onChange={setMode}
        variant="underline"
        ariaLabel="Manuscript view mode"
        className="no-print"
      />

      {mode === "rendered" ? (
        <div>{primaryContent}</div>
      ) : (
        <section aria-label={sourceLabel} className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--ink-secondary)] tnum">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
              <code className="font-code text-[var(--ink-primary)]">
                {sourceFilename}
              </code>
              {sourceFormatLabel ? <span>{sourceFormatLabel}</span> : null}
              <span>{lineCount.toLocaleString()} lines</span>
            </div>
            <CopyButton
              text={sourceContent}
              label="Copy LaTeX"
              copiedLabel="Copied LaTeX"
              variant="secondary"
              size="sm"
              className="no-print"
            />
          </div>
          <pre className="font-code max-h-[70vh] overflow-auto rounded-[var(--radius-md)] border border-[var(--border-default)] bg-[var(--bg-subtle)] p-4 text-xs leading-5 text-[var(--ink-primary)]">
            <code>{sourceContent}</code>
          </pre>
        </section>
      )}
    </div>
  );
}
