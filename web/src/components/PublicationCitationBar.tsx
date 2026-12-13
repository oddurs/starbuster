"use client";

import { useState, type ReactNode } from "react";
import { Check, ChevronDown, ChevronUp, Copy, Download } from "lucide-react";
import { Button, ButtonLink, Tabs, type TabItem } from "@/components/ui";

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

async function copyTextToClipboard(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard && typeof navigator.clipboard.writeText === "function") {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Fall through to execCommand fallback below.
  }

  try {
    const textarea = document.createElement("textarea");
    textarea.value = text;
    textarea.setAttribute("readonly", "");
    textarea.style.position = "fixed";
    textarea.style.opacity = "0";
    document.body.appendChild(textarea);
    textarea.select();
    const ok = document.execCommand("copy");
    document.body.removeChild(textarea);
    return ok;
  } catch {
    return false;
  }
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
  const [copiedTarget, setCopiedTarget] = useState<"bibtex" | "aastex" | null>(
    null
  );
  const [copyError, setCopyError] = useState<string | null>(null);
  const [showBibtex, setShowBibtex] = useState(defaultShowBibtex);

  const handleCopy = async (target: "bibtex" | "aastex", content: string) => {
    const ok = await copyTextToClipboard(content);
    if (ok) {
      setCopyError(null);
      setCopiedTarget(target);
      window.setTimeout(() => {
        setCopiedTarget((current) => (current === target ? null : current));
      }, 2200);
    } else {
      setCopyError("Clipboard copy failed. Expand BibTeX to copy manually.");
      if (target === "bibtex") {
        setShowBibtex(true);
      }
    }
  };

  return (
    <div className={["space-y-3", className].filter(Boolean).join(" ")}>
      <div className="flex flex-wrap items-center gap-2">
        <Button
          variant="secondary"
          size="sm"
          onClick={() => handleCopy("bibtex", bibtex)}
        >
          {copiedTarget === "bibtex" ? (
            <Check
              strokeWidth={1.75}
              aria-hidden="true"
              className="h-3.5 w-3.5 text-emerald-700"
            />
          ) : (
            <Copy
              strokeWidth={1.6}
              aria-hidden="true"
              className="h-3.5 w-3.5 text-zinc-500"
            />
          )}
          <span>
            {copiedTarget === "bibtex" ? "Copied BibTeX" : "Copy BibTeX"}
          </span>
        </Button>

        {aastex ? (
          <Button
            variant="secondary"
            size="sm"
            onClick={() => handleCopy("aastex", aastex)}
          >
            {copiedTarget === "aastex" ? (
              <Check
                strokeWidth={1.75}
                aria-hidden="true"
                className="h-3.5 w-3.5 text-emerald-700"
              />
            ) : (
              <Copy
                strokeWidth={1.6}
                aria-hidden="true"
                className="h-3.5 w-3.5 text-zinc-500"
              />
            )}
            <span>
              {copiedTarget === "aastex" ? "Copied AASTeX" : aastexLabel}
            </span>
          </Button>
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
              className="h-3.5 w-3.5 text-zinc-500"
            />
          ) : (
            <ChevronDown
              strokeWidth={1.6}
              aria-hidden="true"
              className="h-3.5 w-3.5 text-zinc-500"
            />
          )}
        </Button>

        {!compact && downloads.length > 0 ? (
          <>
            <span
              aria-hidden="true"
              className="hidden h-4 w-px bg-zinc-200 sm:inline-block"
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
                  className="h-3.5 w-3.5 text-zinc-500"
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
              className="editorial-link inline-flex items-center gap-1 text-zinc-700"
            >
              <Download
                strokeWidth={1.6}
                aria-hidden="true"
                className="h-3 w-3 text-zinc-500"
              />
              <span>{item.label}</span>
            </a>
          ))}
        </div>
      ) : null}

      {copyError ? (
        <p role="alert" className="text-xs text-red-700">
          {copyError}
        </p>
      ) : null}

      {showBibtex ? (
        <pre className="font-code overflow-x-auto rounded-md border border-zinc-200 bg-zinc-50 px-4 py-3 text-xs leading-5 text-zinc-800">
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
  const [copiedSource, setCopiedSource] = useState(false);

  const lineCount = sourceContent.split(/\r?\n/).length;

  const tabs: TabItem<ViewerMode>[] = [
    { value: "rendered", label: primaryLabel },
    { value: "latex", label: sourceLabel },
  ];

  const handleCopySource = async () => {
    const ok = await copyTextToClipboard(sourceContent);
    if (ok) {
      setCopiedSource(true);
      window.setTimeout(() => setCopiedSource(false), 2200);
    }
  };

  return (
    <div className="space-y-6">
      <Tabs<ViewerMode>
        items={tabs}
        value={mode}
        onChange={setMode}
        variant="underline"
        ariaLabel="Manuscript view mode"
      />

      {mode === "rendered" ? (
        <div>{primaryContent}</div>
      ) : (
        <section aria-label={sourceLabel} className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-zinc-600 tnum">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
              <code className="font-code text-zinc-800">{sourceFilename}</code>
              {sourceFormatLabel ? <span>{sourceFormatLabel}</span> : null}
              <span>{lineCount.toLocaleString()} lines</span>
            </div>
            <Button variant="secondary" size="sm" onClick={handleCopySource}>
              {copiedSource ? (
                <Check
                  strokeWidth={1.75}
                  aria-hidden="true"
                  className="h-3.5 w-3.5 text-emerald-700"
                />
              ) : (
                <Copy
                  strokeWidth={1.6}
                  aria-hidden="true"
                  className="h-3.5 w-3.5 text-zinc-500"
                />
              )}
              <span>{copiedSource ? "Copied LaTeX" : "Copy LaTeX"}</span>
            </Button>
          </div>
          <pre className="font-code max-h-[70vh] overflow-auto rounded-md border border-zinc-200 bg-zinc-50 p-4 text-xs leading-5 text-zinc-800">
            <code>{sourceContent}</code>
          </pre>
        </section>
      )}
    </div>
  );
}
