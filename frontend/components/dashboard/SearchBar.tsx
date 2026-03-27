"use client";

import * as React from "react";

import { useI18n } from "@/lib/i18n/I18nProvider";

export type SearchBarProps = {
  value: string;
  onChange: (value: string) => void;
  onSearch: () => void;
  placeholder?: string;
  isLoading?: boolean;
};

type SuggestionKind = "popular" | "recent";

type Suggestion = {
  id: string;
  label: string;
  kind: SuggestionKind;
};

function cn(...parts: Array<string | undefined | false | null>) {
  return parts.filter(Boolean).join(" ");
}

function uniqByLabel(items: Suggestion[]) {
  const seen = new Set<string>();
  const out: Suggestion[] = [];
  for (const i of items) {
    const key = i.label.trim().toLowerCase();
    if (!key) continue;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(i);
  }
  return out;
}

function includesLoose(haystack: string, needle: string) {
  const h = haystack.trim().toLowerCase();
  const n = needle.trim().toLowerCase();
  if (!n) return true;
  return h.includes(n);
}

function SearchIcon(props: { className?: string; "aria-hidden"?: boolean }) {
  return (
    <svg
      viewBox="0 0 20 20"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      className={props.className}
      aria-hidden={props["aria-hidden"]}
    >
      <path
        strokeLinecap="round"
        strokeLinejoin="round"
        d="M8.5 15.5a7 7 0 1 1 0-14 7 7 0 0 1 0 14Zm5.2-1.8 3.3 3.3"
      />
    </svg>
  );
}

function XIcon(props: { className?: string; "aria-hidden"?: boolean }) {
  return (
    <svg
      viewBox="0 0 20 20"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      className={props.className}
      aria-hidden={props["aria-hidden"]}
    >
      <path strokeLinecap="round" strokeLinejoin="round" d="M6 6l8 8M14 6l-8 8" />
    </svg>
  );
}

function Spinner(props: { className?: string; "aria-hidden"?: boolean }) {
  return (
    <svg
      viewBox="0 0 24 24"
      className={props.className}
      aria-hidden={props["aria-hidden"]}
    >
      <circle
        className="opacity-25"
        cx="12"
        cy="12"
        r="10"
        stroke="currentColor"
        strokeWidth="4"
        fill="none"
      />
      <path
        className="opacity-75"
        fill="currentColor"
        d="M4 12a8 8 0 0 1 8-8v3.2A4.8 4.8 0 0 0 7.2 12H4Z"
      />
    </svg>
  );
}

const STORAGE_KEY = "arso.search.history.v1";
const MAX_HISTORY = 8;

const POPULAR_SEARCHES: string[] = [
  "ARS",
  "Product",
  "Codes",
  "Unit",
  "Specification",
  "Practical guidance",
  "Methods",
  "Tests",
  "Analysis",
  "Sampling",
  "Glossaries",
  "Units",
  "Codes",
  "Standards",
  "Standards",
];

function safeReadHistory(): string[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((s) => typeof s === "string").map((s) => s.trim()).filter(Boolean);
  } catch {
    return [];
  }
}

function safeWriteHistory(items: string[]) {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(items));
  } catch {
    // ignore
  }
}

function upsertHistory(nextValue: string, prev: string[]) {
  const v = nextValue.trim();
  if (!v) return prev;
  const normalized = v.toLowerCase();
  const without = prev.filter((x) => x.trim().toLowerCase() !== normalized);
  return [v, ...without].slice(0, MAX_HISTORY);
}

export function SearchBar({
  value,
  onChange,
  onSearch,
  placeholder = "Search standards, codes, or keywords…",
  isLoading = false,
}: SearchBarProps) {
  const i18n = useI18n();
  const inputId = React.useId();
  const listboxId = React.useId();
  const srStatusId = React.useId();

  const rootRef = React.useRef<HTMLDivElement | null>(null);
  const inputRef = React.useRef<HTMLInputElement | null>(null);
  const [isOpen, setIsOpen] = React.useState(false);
  const [activeIndex, setActiveIndex] = React.useState<number>(-1);
  const [recent, setRecent] = React.useState<string[]>([]);

  // Load recent searches once on mount.
  React.useEffect(() => {
    setRecent(safeReadHistory());
  }, []);

  // Close dropdown on outside click.
  React.useEffect(() => {
    function onDocMouseDown(e: MouseEvent) {
      const root = rootRef.current;
      if (!root) return;
      if (e.target instanceof Node && root.contains(e.target)) return;
      setIsOpen(false);
      setActiveIndex(-1);
    }
    document.addEventListener("mousedown", onDocMouseDown);
    return () => document.removeEventListener("mousedown", onDocMouseDown);
  }, []);

  const suggestions: Suggestion[] = React.useMemo(() => {
    const items: Suggestion[] = [
      ...recent.map((s, idx) => ({ id: `recent-${idx}`, label: s, kind: "recent" as const })),
      ...POPULAR_SEARCHES.map((s, idx) => ({ id: `popular-${idx}`, label: s, kind: "popular" as const })),
    ];
    const filtered = uniqByLabel(items).filter((s) => includesLoose(s.label, value));
    return filtered.slice(0, 10);
  }, [recent, value]);

  const commitSearch = React.useCallback(
    (nextValue?: string) => {
      const finalValue = (nextValue ?? value).trim();
      if (nextValue != null && nextValue !== value) onChange(nextValue);
      if (!finalValue) return;

      setRecent((prev) => {
        const next = upsertHistory(finalValue, prev);
        safeWriteHistory(next);
        return next;
      });

      onSearch();
      setIsOpen(false);
      setActiveIndex(-1);
    },
    [onChange, onSearch, value],
  );

  // Debounced search (fires on value changes after 300ms).
  React.useEffect(() => {
    const v = value.trim();
    if (!v) return;
    const t = window.setTimeout(() => {
      commitSearch();
    }, 300);
    return () => window.clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value]);

  const onClear = React.useCallback(() => {
    onChange("");
    setActiveIndex(-1);
    setIsOpen(true);
    inputRef.current?.focus();
  }, [onChange]);

  const onKeyDown = React.useCallback(
    (e: React.KeyboardEvent<HTMLInputElement>) => {
      if (e.key === "Enter") {
        e.preventDefault();
        const active = suggestions[activeIndex];
        commitSearch(active?.label);
        return;
      }

      if (e.key === "Escape") {
        setIsOpen(false);
        setActiveIndex(-1);
        return;
      }

      if (e.key === "ArrowDown") {
        e.preventDefault();
        if (!isOpen) setIsOpen(true);
        setActiveIndex((i) => Math.min(suggestions.length - 1, i + 1));
        return;
      }

      if (e.key === "ArrowUp") {
        e.preventDefault();
        setActiveIndex((i) => Math.max(-1, i - 1));
        return;
      }
    },
    [activeIndex, commitSearch, isOpen, suggestions],
  );

  const activeDescId =
    activeIndex >= 0 && activeIndex < suggestions.length ? `${listboxId}-${suggestions[activeIndex]!.id}` : undefined;

  return (
    <div ref={rootRef} className="w-full">
      <div className="relative w-full">
        <div
          className={cn(
            "flex w-full items-center gap-2 rounded-2xl border border-gray-200 bg-gray-50 px-3 py-2",
            "transition-colors duration-150",
            "focus-within:border-gray-300 focus-within:ring-2 focus-within:ring-slate-400",
          )}
        >
          <button
            type="button"
            onClick={() => commitSearch()}
            className={cn(
              "inline-flex h-9 w-9 items-center justify-center rounded-xl",
              "text-gray-600 hover:text-gray-900 hover:bg-gray-100",
              "focus:outline-none focus-visible:ring-2 focus-visible:ring-slate-400",
            )}
            aria-label={i18n.t("search.search")}
          >
            <SearchIcon className="h-5 w-5" aria-hidden />
          </button>

          <div className="relative flex-1">
            <input
              ref={inputRef}
              id={inputId}
              value={value}
              onChange={(e) => {
                onChange(e.target.value);
                setIsOpen(true);
                setActiveIndex(-1);
              }}
              onFocus={() => setIsOpen(true)}
              onKeyDown={onKeyDown}
              placeholder={placeholder}
              className={cn(
                "w-full bg-transparent text-sm text-gray-900 placeholder:text-gray-400",
                "outline-none",
              )}
              role="combobox"
              aria-autocomplete="list"
              aria-expanded={isOpen}
              aria-controls={listboxId}
              aria-activedescendant={activeDescId}
              aria-label={i18n.t("search.search")}
              aria-describedby={srStatusId}
              autoComplete="off"
              spellCheck={false}
            />
          </div>

          {isLoading ? (
            <div
              className="inline-flex h-9 w-9 items-center justify-center text-slate-500"
              aria-label={i18n.t("search.loading")}
            >
              <Spinner className="h-5 w-5 animate-spin" aria-hidden />
            </div>
          ) : value.trim().length > 0 ? (
            <button
              type="button"
              onClick={onClear}
              className={cn(
                "inline-flex h-9 w-9 items-center justify-center rounded-xl",
                "text-gray-500 hover:text-gray-900 hover:bg-gray-100",
                "focus:outline-none focus-visible:ring-2 focus-visible:ring-slate-400",
              )}
              aria-label={i18n.t("search.clear")}
            >
              <XIcon className="h-5 w-5" aria-hidden />
            </button>
          ) : null}
        </div>

        <div id={srStatusId} className="sr-only" aria-live="polite">
          {isLoading ? i18n.t("search.loading") : ""}
        </div>

        {isOpen && (suggestions.length > 0 || recent.length > 0) ? (
          <div
            className={cn(
              "absolute z-20 mt-2 w-full overflow-hidden rounded-2xl border border-gray-200 bg-white shadow-xl",
            )}
          >
            <div className="px-3 py-2 text-[11px] font-semibold tracking-wide text-gray-500">
              {i18n.t("search.suggestions")}
              <span className="ml-2 font-normal text-gray-400">{i18n.t("search.enterToSearch")}</span>
            </div>

            <ul
              id={listboxId}
              role="listbox"
              aria-label={i18n.t("search.suggestions")}
              className="max-h-72 overflow-auto py-1"
            >
              {suggestions.length === 0 ? (
                <li className="px-3 py-2 text-xs text-gray-500" aria-disabled="true">
                  {i18n.t("search.noSuggestions")}
                </li>
              ) : (
                suggestions.map((s, idx) => {
                  const active = idx === activeIndex;
                  return (
                    <li
                      key={s.id}
                      id={`${listboxId}-${s.id}`}
                      role="option"
                      aria-selected={active}
                      className={cn(
                        "flex cursor-pointer items-center justify-between gap-3 px-3 py-2 text-sm",
                        active ? "bg-gray-100 text-gray-900" : "text-gray-700 hover:bg-gray-100 hover:text-gray-900",
                      )}
                      onMouseEnter={() => setActiveIndex(idx)}
                      onMouseDown={(e) => {
                        // Prevent input blur before click processing.
                        e.preventDefault();
                        commitSearch(s.label);
                      }}
                    >
                      <span className="min-w-0 truncate">{s.label}</span>
                      <span className="shrink-0 rounded-full border border-gray-200 bg-gray-50 px-2 py-0.5 text-[10px] font-semibold text-gray-500">
                        {s.kind === "recent" ? i18n.t("search.recent") : i18n.t("search.popular")}
                      </span>
                    </li>
                  );
                })
              )}
            </ul>

            {recent.length > 0 ? (
              <div className="border-t border-gray-200 px-3 py-2">
                <button
                  type="button"
                  className={cn(
                    "text-xs font-semibold text-gray-500 hover:text-gray-700",
                    "focus:outline-none focus-visible:ring-2 focus-visible:ring-slate-400 rounded-md px-1 py-1",
                  )}
                  onMouseDown={(e) => {
                    e.preventDefault();
                    setRecent([]);
                    safeWriteHistory([]);
                    setActiveIndex(-1);
                  }}
                  aria-label={i18n.t("search.clearRecent")}
                >
                  {i18n.t("search.clearRecent")}
                </button>
              </div>
            ) : null}
          </div>
        ) : null}
      </div>
    </div>
  );
}

