"use client";

import {
  useCallback,
  useDeferredValue,
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type MouseEvent as ReactMouseEvent,
} from "react";
import { useRouter } from "next/navigation";
import {
  BookOpen,
  Compass,
  CornerDownLeft,
  Newspaper,
  Orbit,
  Search,
  X,
} from "lucide-react";
import type { SearchIndexItem, SearchItemGroup } from "@/lib/search-index";
import { useFocusTrap } from "./useFocusTrap";

export type { SearchIndexItem, SearchItemGroup };

const OPEN_PALETTE_EVENT = "starbuster:open-command-palette";

let cachedSearchItems: SearchIndexItem[] | null = null;
let searchIndexPromise: Promise<SearchIndexItem[]> | null = null;

export function prefetchSearchIndex(): Promise<SearchIndexItem[]> {
  if (cachedSearchItems !== null) {
    return Promise.resolve(cachedSearchItems);
  }
  if (searchIndexPromise !== null) {
    return searchIndexPromise;
  }
  searchIndexPromise = fetch("/api/search-index")
    .then(async (res) => {
      if (!res.ok) {
        throw new Error(`HTTP ${res.status}`);
      }
      const data = (await res.json()) as { items?: SearchIndexItem[] };
      if (!Array.isArray(data.items)) {
        throw new Error("Invalid search index response");
      }
      cachedSearchItems = data.items;
      return data.items;
    })
    .catch((err) => {
      searchIndexPromise = null;
      throw err;
    });
  return searchIndexPromise;
}

function triggerPrefetch(): void {
  void prefetchSearchIndex().catch(() => {
    // Retry will surface any persistent error when the palette opens.
  });
}

export function openCommandPalette(): void {
  if (typeof window !== "undefined") {
    triggerPrefetch();
    window.dispatchEvent(new CustomEvent(OPEN_PALETTE_EVENT));
  }
}

const GROUP_ORDER: readonly SearchItemGroup[] = [
  "routes",
  "stars",
  "research",
  "publications",
];

const GROUP_LABELS: Record<SearchItemGroup, string> = {
  routes: "Pages",
  stars: "Catalog stars",
  research: "Research releases",
  publications: "Publications",
};

const GROUP_ICONS: Record<SearchItemGroup, typeof Orbit> = {
  routes: Compass,
  stars: Orbit,
  research: Newspaper,
  publications: BookOpen,
};

type GroupFilter = "all" | SearchItemGroup;

function isEditableElement(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return true;
  if (target.isContentEditable) return true;
  return Boolean(target.closest("[contenteditable='true']"));
}

function scoreItem(item: SearchIndexItem, tokens: string[], fullQuery: string): number {
  const titleLower = item.title.toLowerCase();
  const subtitleLower = item.subtitle.toLowerCase();
  const codeLower = (item.codeMeta ?? "").toLowerCase();
  const metaLower = (item.meta ?? "").toLowerCase();
  const haystack = `${titleLower} ${subtitleLower} ${codeLower} ${metaLower} ${item.keywords}`;

  for (const token of tokens) {
    if (!haystack.includes(token)) {
      return -1;
    }
  }

  let score = 10;
  if (codeLower && codeLower === fullQuery) score += 140;
  else if (codeLower && codeLower.startsWith(fullQuery)) score += 90;
  else if (codeLower && codeLower.includes(fullQuery)) score += 50;

  if (titleLower === fullQuery) score += 120;
  else if (titleLower.startsWith(fullQuery)) score += 70;
  else if (titleLower.includes(fullQuery)) score += 35;

  if (item.group === "stars" && /^bh-?\d+/i.test(fullQuery)) {
    score += 25;
  }
  return score;
}

export interface CommandPaletteTriggerProps {
  onClick: () => void;
  variant?: "header" | "sidebar" | "icon";
  label?: string;
  shortcut?: string;
  className?: string;
}

export function CommandPaletteTrigger({
  onClick,
  variant = "header",
  label = "Search",
  shortcut = "⌘K",
  className = "",
}: CommandPaletteTriggerProps) {
  if (variant === "icon") {
    return (
      <button
        type="button"
        onClick={onClick}
        onMouseEnter={triggerPrefetch}
        onFocus={triggerPrefetch}
        aria-label="Open quick navigation (⌘K or /)"
        title="Quick navigation (⌘K or /)"
        className={[
          "inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-[var(--radius-md)] border border-[var(--border-default)] bg-[var(--bg-canvas)] text-[var(--ink-secondary)] transition-colors hover:border-[var(--border-strong)] hover:bg-[var(--bg-subtle)] hover:text-[var(--ink-primary)]",
          className,
        ]
          .filter(Boolean)
          .join(" ")}
      >
        <Search strokeWidth={1.7} aria-hidden="true" className="h-4 w-4" />
      </button>
    );
  }

  if (variant === "sidebar") {
    return (
      <button
        type="button"
        onClick={onClick}
        onMouseEnter={triggerPrefetch}
        onFocus={triggerPrefetch}
        aria-label="Quick navigation (⌘K or /)"
        className={[
          "flex h-8 w-full cursor-pointer items-center justify-between gap-2 rounded-[var(--radius-md)] border border-[var(--border-default)] bg-[var(--bg-canvas)] px-2.5 text-xs text-[var(--ink-muted)] transition-colors hover:border-[var(--border-strong)] hover:text-[var(--ink-primary)]",
          className,
        ]
          .filter(Boolean)
          .join(" ")}
      >
        <span className="flex min-w-0 items-center gap-2">
          <Search
            strokeWidth={1.7}
            aria-hidden="true"
            className="h-3.5 w-3.5 shrink-0 text-[var(--ink-muted)]"
          />
          <span className="truncate">{label}</span>
        </span>
        <kbd className="shrink-0 rounded-[var(--radius-sm)] border border-[var(--border-default)] bg-[var(--bg-subtle)] px-1.5 py-0.5 text-[11px] font-medium leading-none text-[var(--ink-muted)] tnum">
          {shortcut}
        </kbd>
      </button>
    );
  }

  return (
    <button
      type="button"
      onClick={onClick}
      onMouseEnter={triggerPrefetch}
      onFocus={triggerPrefetch}
      aria-label="Quick navigation (⌘K or /)"
      className={[
        "inline-flex h-8 cursor-pointer items-center gap-2 rounded-[var(--radius-md)] border border-[var(--border-default)] bg-[var(--bg-canvas)] px-2.5 text-xs font-medium text-[var(--ink-secondary)] transition-colors hover:border-[var(--border-strong)] hover:bg-[var(--bg-subtle)] hover:text-[var(--ink-primary)]",
        className,
      ]
        .filter(Boolean)
        .join(" ")}
    >
      <Search
        strokeWidth={1.7}
        aria-hidden="true"
        className="h-3.5 w-3.5 text-[var(--ink-muted)]"
      />
      <span>{label}</span>
      <kbd className="rounded-[var(--radius-sm)] border border-[var(--border-default)] bg-[var(--bg-subtle)] px-1.5 py-0.5 text-[11px] font-medium leading-none text-[var(--ink-muted)] tnum">
        {shortcut}
      </kbd>
    </button>
  );
}

export interface CommandPaletteProps {
  items?: readonly SearchIndexItem[];
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
}

export function CommandPalette({
  items: providedItems,
  open: controlledOpen,
  onOpenChange,
}: CommandPaletteProps) {
  const router = useRouter();
  const [internalOpen, setInternalOpen] = useState(false);
  const isControlled = controlledOpen !== undefined;
  const open = isControlled ? controlledOpen : internalOpen;

  const setOpen = useCallback(
    (next: boolean) => {
      if (!isControlled) {
        setInternalOpen(next);
      }
      onOpenChange?.(next);
    },
    [isControlled, onOpenChange]
  );

  const [query, setQuery] = useState("");
  const deferredQuery = useDeferredValue(query);
  const [groupFilter, setGroupFilter] = useState<GroupFilter>("all");
  const [activeIndex, setActiveIndex] = useState(0);
  const [loadedItems, setLoadedItems] = useState<SearchIndexItem[]>(
    () => cachedSearchItems ?? []
  );
  const [loadingIndex, setLoadingIndex] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [retryCount, setRetryCount] = useState(0);

  const dialogPanelRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const shouldRestoreFocusRef = useRef<boolean>(true);
  const optionRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const lastPointerPosRef = useRef<{ x: number; y: number } | null>(null);
  const ignoreHoverRef = useRef(false);
  const navSourceRef = useRef<"keyboard" | "pointer">("keyboard");

  const hasProvidedItems = Boolean(providedItems && providedItems.length > 0);
  const items: readonly SearchIndexItem[] = hasProvidedItems
    ? (providedItems as readonly SearchIndexItem[])
    : loadedItems.length > 0
      ? loadedItems
      : (cachedSearchItems ?? []);
  const isIndexLoading =
    loadingIndex ||
    (!hasProvidedItems && cachedSearchItems === null && !loadError);

  useFocusTrap(dialogPanelRef, {
    active: open,
    initialFocusRef: inputRef,
    onEscape: () => setOpen(false),
    lockScroll: true,
    restoreFocus: true,
    shouldRestoreFocusRef,
  });

  // Global keyboard triggers (Cmd+K / Ctrl+K / "/") and custom open event.
  useEffect(() => {
    const handleGlobalKeyDown = (event: KeyboardEvent) => {
      const keyLower = event.key.toLowerCase();
      if ((event.metaKey || event.ctrlKey) && keyLower === "k") {
        event.preventDefault();
        setOpen(!open);
        return;
      }

      if (
        !open &&
        event.key === "/" &&
        !event.metaKey &&
        !event.ctrlKey &&
        !event.altKey &&
        !isEditableElement(event.target)
      ) {
        event.preventDefault();
        setOpen(true);
      }
    };

    const handleCustomOpen = () => setOpen(true);

    window.addEventListener("keydown", handleGlobalKeyDown);
    window.addEventListener(OPEN_PALETTE_EVENT, handleCustomOpen);
    return () => {
      window.removeEventListener("keydown", handleGlobalKeyDown);
      window.removeEventListener(OPEN_PALETTE_EVENT, handleCustomOpen);
    };
  }, [open, setOpen]);

  // Warm /api/search-index during idle time so Cmd+K opens instantaneously.
  useEffect(() => {
    if (hasProvidedItems || cachedSearchItems !== null) return;
    let cancelled = false;
    const runPrefetch = () => {
      void prefetchSearchIndex()
        .then((fetched) => {
          if (!cancelled) {
            setLoadedItems(fetched);
          }
        })
        .catch(() => {
          // Retry will surface any persistent error when the palette opens.
        });
    };

    if (
      typeof window !== "undefined" &&
      typeof window.requestIdleCallback === "function"
    ) {
      const idleId = window.requestIdleCallback(runPrefetch, { timeout: 1500 });
      return () => {
        cancelled = true;
        window.cancelIdleCallback?.(idleId);
      };
    }

    const timerId = window.setTimeout(runPrefetch, 1500);
    return () => {
      cancelled = true;
      window.clearTimeout(timerId);
    };
  }, [hasProvidedItems]);

  // Reset search input state when opened.
  useEffect(() => {
    if (!open) return;
    shouldRestoreFocusRef.current = true;
    ignoreHoverRef.current = false;
    lastPointerPosRef.current = null;
    navSourceRef.current = "keyboard";
    setQuery("");
    setGroupFilter("all");
    setActiveIndex(0);
  }, [open]);

  // Lazy-fetch /api/search-index when the palette opens without pre-supplied items.
  useEffect(() => {
    if (!open || hasProvidedItems) return;
    if (cachedSearchItems !== null) {
      setLoadedItems(cachedSearchItems);
      setLoadingIndex(false);
      setLoadError(null);
      return;
    }

    let cancelled = false;
    setLoadingIndex(true);
    setLoadError(null);

    prefetchSearchIndex()
      .then((fetched) => {
        if (cancelled) return;
        setLoadedItems(fetched);
        setLoadingIndex(false);
      })
      .catch((err) => {
        if (cancelled) return;
        setLoadError(
          err instanceof Error ? err.message : "Could not load search index."
        );
        setLoadingIndex(false);
      });

    return () => {
      cancelled = true;
    };
  }, [open, hasProvidedItems, retryCount]);

  const { matchedByGroup, totalMatches } = useMemo(() => {
    const trimmed = deferredQuery.trim().toLowerCase();
    const tokens = trimmed ? trimmed.split(/\s+/).filter(Boolean) : [];

    const buckets: Record<SearchItemGroup, SearchIndexItem[]> = {
      routes: [],
      stars: [],
      research: [],
      publications: [],
    };

    if (tokens.length === 0) {
      for (const item of items) {
        buckets[item.group].push(item);
      }
      return { matchedByGroup: buckets, totalMatches: items.length };
    }

    const scored: Array<{ item: SearchIndexItem; score: number }> = [];
    for (const item of items) {
      const score = scoreItem(item, tokens, trimmed);
      if (score >= 0) {
        scored.push({ item, score });
      }
    }
    scored.sort((a, b) => b.score - a.score);

    for (const entry of scored) {
      buckets[entry.item.group].push(entry.item);
    }

    return { matchedByGroup: buckets, totalMatches: scored.length };
  }, [items, deferredQuery]);

  const { visibleSections, flatVisible } = useMemo(() => {
    const hasQuery = deferredQuery.trim().length > 0;
    const sections: Array<{ group: SearchItemGroup; items: SearchIndexItem[] }> =
      [];
    const flat: SearchIndexItem[] = [];

    const groupsToShow =
      groupFilter === "all" ? GROUP_ORDER : ([groupFilter] as SearchItemGroup[]);

    for (const group of groupsToShow) {
      const list = matchedByGroup[group];
      if (list.length === 0) continue;
      let limit = list.length;
      if (!hasQuery && groupFilter === "all") {
        if (group === "routes") limit = 8;
        else if (group === "stars") limit = 6;
        else if (group === "research") limit = 4;
        else if (group === "publications") limit = 4;
      } else if (hasQuery && groupFilter === "all") {
        limit = 12;
      } else {
        limit = 40;
      }

      const slice = list.slice(0, limit);
      sections.push({ group, items: slice });
      for (const item of slice) {
        flat.push(item);
      }
    }

    return { visibleSections: sections, flatVisible: flat };
  }, [matchedByGroup, groupFilter, deferredQuery]);

  const safeActiveIndex =
    flatVisible.length > 0
      ? Math.min(activeIndex, flatVisible.length - 1)
      : 0;

  useEffect(() => {
    navSourceRef.current = "keyboard";
    setActiveIndex(0);
  }, [deferredQuery, groupFilter]);

  useEffect(() => {
    optionRefs.current.length = flatVisible.length;
  }, [flatVisible.length]);

  useEffect(() => {
    if (!open || navSourceRef.current !== "keyboard") return;
    const node = optionRefs.current[safeActiveIndex];
    if (node) {
      node.scrollIntoView({ block: "nearest" });
    }
  }, [safeActiveIndex, open]);

  const navigateToItem = useCallback(
    (item: SearchIndexItem) => {
      shouldRestoreFocusRef.current = false;
      setOpen(false);
      router.push(item.href);
    },
    [router, setOpen]
  );

  const handleOptionMouseMove = (
    event: ReactMouseEvent<HTMLButtonElement>,
    idx: number
  ) => {
    const x = event.clientX;
    const y = event.clientY;
    const prev = lastPointerPosRef.current;

    if (ignoreHoverRef.current) {
      if (!prev) {
        lastPointerPosRef.current = { x, y };
        return;
      }
      if (prev.x === x && prev.y === y) {
        return;
      }
      ignoreHoverRef.current = false;
    }

    lastPointerPosRef.current = { x, y };
    if (safeActiveIndex !== idx) {
      navSourceRef.current = "pointer";
      setActiveIndex(idx);
    }
  };

  const handleInputKeyDown = (event: ReactKeyboardEvent<HTMLInputElement>) => {
    if (event.key === "Escape") {
      event.preventDefault();
      setOpen(false);
      return;
    }

    if (flatVisible.length === 0) return;

    if (event.key === "ArrowDown") {
      event.preventDefault();
      ignoreHoverRef.current = true;
      navSourceRef.current = "keyboard";
      setActiveIndex((prev) => {
        const base = Math.min(prev, flatVisible.length - 1);
        return (base + 1) % flatVisible.length;
      });
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      ignoreHoverRef.current = true;
      navSourceRef.current = "keyboard";
      setActiveIndex((prev) => {
        const base = Math.min(prev, flatVisible.length - 1);
        return (base - 1 + flatVisible.length) % flatVisible.length;
      });
    } else if (event.key === "Enter") {
      event.preventDefault();
      const target = flatVisible[safeActiveIndex];
      if (target) {
        navigateToItem(target);
      }
    }
  };

  if (!open) return null;

  const activeItem = flatVisible[safeActiveIndex];
  const filterTabs: Array<{ key: GroupFilter; label: string; count: number }> = [
    { key: "all", label: "All", count: totalMatches },
    { key: "routes", label: "Pages", count: matchedByGroup.routes.length },
    { key: "stars", label: "Stars", count: matchedByGroup.stars.length },
    { key: "research", label: "Research", count: matchedByGroup.research.length },
    {
      key: "publications",
      label: "Publications",
      count: matchedByGroup.publications.length,
    },
  ];

  let runningIdx = 0;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Quick navigation"
      className="no-print fixed inset-0 z-50 flex items-start justify-center px-3 pt-[6vh] sm:px-4 sm:pt-[11vh]"
    >
      {/* Solid-tinted scrim (no backdrop blur) */}
      <button
        type="button"
        tabIndex={-1}
        aria-label="Close quick navigation"
        onClick={() => setOpen(false)}
        className="fixed inset-0 cursor-default bg-[var(--bg-scrim)]"
      />

      <div
        ref={dialogPanelRef}
        tabIndex={-1}
        className="popover-elevation relative z-10 flex max-h-[82vh] w-full max-w-xl flex-col overflow-hidden rounded-[var(--radius-lg)] border border-[var(--border-default)] bg-[var(--bg-canvas)] text-[var(--ink-primary)]"
      >
        {/* Search Input Row */}
        <div className="flex items-center gap-2.5 border-b border-[var(--border-default)] px-3.5 py-2.5">
          <Search
            strokeWidth={1.75}
            aria-hidden="true"
            className="h-4 w-4 shrink-0 text-[var(--ink-muted)]"
          />
          <input
            ref={inputRef}
            type="text"
            role="combobox"
            aria-expanded="true"
            aria-controls="command-palette-listbox"
            aria-activedescendant={
              activeItem ? `palette-opt-${activeItem.id}` : undefined
            }
            aria-autocomplete="list"
            aria-label="Search stars, source IDs, releases, publications, or pages"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            onKeyDown={handleInputKeyDown}
            placeholder="Search stars, Gaia source IDs, releases, or pages..."
            className="h-7 min-w-0 flex-1 rounded-[var(--radius-sm)] bg-transparent px-1 text-sm text-[var(--ink-primary)] placeholder:text-[var(--ink-muted)] tnum"
          />
          {query ? (
            <button
              type="button"
              onClick={() => {
                setQuery("");
                inputRef.current?.focus();
              }}
              aria-label="Clear query"
              className="inline-flex h-6 w-6 shrink-0 cursor-pointer items-center justify-center rounded-[var(--radius-sm)] text-[var(--ink-muted)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--ink-primary)]"
            >
              <X strokeWidth={1.75} aria-hidden="true" className="h-3.5 w-3.5" />
            </button>
          ) : null}
          <button
            type="button"
            onClick={() => setOpen(false)}
            aria-label="Close quick navigation"
            className="shrink-0 cursor-pointer rounded-[var(--radius-sm)] border border-[var(--border-default)] bg-[var(--bg-subtle)] px-1.5 py-0.5 text-[11px] font-medium text-[var(--ink-muted)] transition-colors hover:border-[var(--border-strong)] hover:text-[var(--ink-primary)]"
          >
            Esc
          </button>
        </div>

        {/* Category Filter Bar */}
        <div
          role="group"
          aria-label="Filter results by section"
          className="flex items-center gap-1 overflow-x-auto border-b border-[var(--border-default)] bg-[var(--bg-subtle)] px-3 py-1.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
        >
          {filterTabs.map((tab) => {
            const active = groupFilter === tab.key;
            return (
              <button
                key={tab.key}
                type="button"
                aria-pressed={active}
                onClick={() => {
                  setGroupFilter(tab.key);
                  inputRef.current?.focus();
                }}
                className={[
                  "inline-flex shrink-0 cursor-pointer items-center gap-1.5 rounded-[var(--radius-sm)] border px-2 py-0.5 text-xs font-medium whitespace-nowrap transition-colors",
                  active
                    ? "border-[var(--border-strong)] bg-[var(--bg-canvas)] text-[var(--ink-primary)]"
                    : "border-transparent text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]",
                ].join(" ")}
              >
                <span>{tab.label}</span>
                <span className="text-[11px] text-[var(--ink-muted)] tnum">
                  {tab.count}
                </span>
              </button>
            );
          })}
        </div>

        {/* Results List */}
        <div
          id="command-palette-listbox"
          role="listbox"
          aria-label="Navigation results"
          className="h-[min(26rem,56vh)] shrink overflow-y-auto overscroll-contain py-1.5"
        >
          {isIndexLoading && items.length === 0 ? (
            <div
              role="status"
              aria-live="polite"
              className="flex h-full items-center justify-center px-4 text-center text-xs text-[var(--ink-muted)]"
            >
              Loading quick navigation index...
            </div>
          ) : loadError && items.length === 0 ? (
            <div
              role="alert"
              className="flex h-full flex-col items-center justify-center px-4 text-center"
            >
              <p className="text-sm font-medium text-[var(--ink-primary)]">
                Quick navigation index unavailable
              </p>
              <p className="mt-1 text-xs leading-5 text-[var(--ink-muted)]">
                Could not load{" "}
                <code className="font-code">/api/search-index</code> ({loadError}
                ).
              </p>
              <button
                type="button"
                onClick={() => {
                  setLoadError(null);
                  setLoadingIndex(true);
                  setRetryCount((n) => n + 1);
                }}
                className="mt-3 inline-flex h-8 cursor-pointer items-center rounded-[var(--radius-md)] border border-[var(--border-default)] bg-[var(--bg-canvas)] px-3 text-xs font-medium text-[var(--ink-primary)] hover:border-[var(--border-strong)] hover:bg-[var(--bg-subtle)]"
              >
                Retry
              </button>
            </div>
          ) : visibleSections.length === 0 ? (
            <div className="flex h-full flex-col items-center justify-center px-4 text-center">
              <p className="text-sm font-medium text-[var(--ink-primary)]">
                No matches for &ldquo;{deferredQuery.trim()}&rdquo;
              </p>
              <p className="mt-1 text-xs leading-5 text-[var(--ink-muted)]">
                Try a designation such as BH-018, a Gaia DR4 source ID, a
                research release title, or a page name.
              </p>
            </div>
          ) : (
            visibleSections.map((section) => {
              const Icon = GROUP_ICONS[section.group];
              const totalInGroup = matchedByGroup[section.group].length;
              return (
                <div key={section.group} className="py-1">
                  <div className="flex items-center justify-between px-3.5 py-1 text-xs font-medium text-[var(--ink-muted)]">
                    <span>{GROUP_LABELS[section.group]}</span>
                    {totalInGroup > section.items.length ? (
                      <span className="tnum">
                        {section.items.length} of {totalInGroup}
                      </span>
                    ) : null}
                  </div>

                  <div>
                    {section.items.map((item) => {
                      const idx = runningIdx;
                      runningIdx += 1;
                      const isActive = idx === safeActiveIndex;

                      return (
                        <button
                          key={item.id}
                          ref={(el) => {
                            optionRefs.current[idx] = el;
                          }}
                          id={`palette-opt-${item.id}`}
                          type="button"
                          role="option"
                          tabIndex={-1}
                          aria-selected={isActive}
                          onMouseMove={(event) =>
                            handleOptionMouseMove(event, idx)
                          }
                          onClick={() => navigateToItem(item)}
                          className={[
                            "flex w-full cursor-pointer items-center justify-between gap-3 px-3.5 py-2 text-left",
                            isActive
                              ? "bg-[var(--accent-subtle)] text-[var(--ink-primary)]"
                              : "text-[var(--ink-primary)]",
                          ].join(" ")}
                        >
                          <div className="flex min-w-0 items-start gap-2.5">
                            <Icon
                              strokeWidth={1.65}
                              aria-hidden="true"
                              className={[
                                "mt-0.5 h-4 w-4 shrink-0",
                                isActive
                                  ? "text-[var(--accent)]"
                                  : "text-[var(--ink-muted)]",
                              ].join(" ")}
                            />
                            <div className="min-w-0">
                              <div className="truncate text-sm font-medium text-[var(--ink-primary)]">
                                {item.title}
                              </div>
                              <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-[var(--ink-secondary)]">
                                <span className="truncate">
                                  {item.subtitle}
                                </span>
                                {item.codeMeta ? (
                                  <code className="font-code text-[11px] text-[var(--ink-muted)]">
                                    {item.codeMeta}
                                  </code>
                                ) : null}
                              </div>
                            </div>
                          </div>

                          <div className="flex shrink-0 items-center gap-2">
                            {item.meta ? (
                              <span className="hidden text-xs text-[var(--ink-muted)] tnum sm:inline">
                                {item.meta}
                              </span>
                            ) : null}
                            <CornerDownLeft
                              strokeWidth={1.75}
                              aria-hidden="true"
                              className={[
                                "h-3.5 w-3.5 shrink-0 text-[var(--accent)]",
                                isActive ? "opacity-100" : "opacity-0",
                              ].join(" ")}
                            />
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>
              );
            })
          )}
        </div>

        {/* Footer Hints */}
        <div className="hidden items-center justify-between border-t border-[var(--border-default)] bg-[var(--bg-subtle)] px-3.5 py-2 text-[11px] text-[var(--ink-muted)] sm:flex">
          <div className="flex items-center gap-3">
            <span>↑↓ Move</span>
            <span>↵ Open</span>
            <span>Esc Close</span>
          </div>
          <span className="tnum">
            {totalMatches} {totalMatches === 1 ? "result" : "results"}
          </span>
        </div>
      </div>
    </div>
  );
}
