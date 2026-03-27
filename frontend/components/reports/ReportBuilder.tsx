"use client";

import * as React from "react";

export type ReportBuilderProps = {
  standardIds: string[];
  onClose: () => void;
  onComplete: () => void;
};

type ReportFormat = "pdf" | "csv";

type WizardStep = 1 | 2 | 3 | 4;

type GenerateRequest = {
  standardIds: string[];
  format: ReportFormat;
  includeGraphs: boolean;
  title?: string;
};

type GenerateResponseImmediate = {
  report?: { id?: string; name?: string };
  signedUrl?: string;
  downloadUrl?: string;
  filename?: string;
};

type GenerateResponseAsync = {
  jobId: string;
  statusUrl?: string;
  pollAfterMs?: number;
};

type GenerateResponse = GenerateResponseImmediate | GenerateResponseAsync;

type JobStatus =
  | { state: "queued" | "running"; progress?: number; message?: string }
  | { state: "completed"; signedUrl?: string; downloadUrl?: string; filename?: string }
  | { state: "failed"; error: string; code?: string };

type HistoryItem = {
  id: string;
  createdAt: string;
  standardIds: string[];
  format: ReportFormat;
  includeGraphs: boolean;
  title?: string;
  filename?: string;
};

function cn(...parts: Array<string | undefined | false | null>) {
  return parts.filter(Boolean).join(" ");
}

function clamp(n: number, min: number, max: number) {
  return Math.max(min, Math.min(max, n));
}

function uid() {
  // short, non-crypto ID for local history entries
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 9)}`;
}

function downloadUrl(url: string, filename?: string) {
  const a = document.createElement("a");
  a.href = url;
  if (filename) a.download = filename;
  a.rel = "noopener";
  document.body.appendChild(a);
  a.click();
  a.remove();
}

const HISTORY_KEY = "arso.report.history.v1";
const HISTORY_MAX = 25;

function readHistory(): HistoryItem[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(HISTORY_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed as HistoryItem[];
  } catch {
    return [];
  }
}

function writeHistory(items: HistoryItem[]) {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(HISTORY_KEY, JSON.stringify(items.slice(0, HISTORY_MAX)));
  } catch {
    // ignore
  }
}

function ProgressDots({ step }: { step: WizardStep }) {
  const steps: Array<{ n: WizardStep; label: string }> = [
    { n: 1, label: "Confirm" },
    { n: 2, label: "Options" },
    { n: 3, label: "Preview" },
    { n: 4, label: "Generate" },
  ];
  return (
    <div className="flex flex-wrap items-center gap-2" aria-label="Report builder steps">
      {steps.map((s, idx) => {
        const done = s.n < step;
        const active = s.n === step;
        return (
          <div key={s.n} className="flex items-center gap-2">
            <div
              className={cn(
                "inline-flex h-7 items-center gap-2 rounded-full border px-3 text-xs font-semibold",
                done
                  ? "border-slate-300 bg-slate-100 text-slate-800"
                  : active
                    ? "border-slate-300 bg-slate-100 text-slate-800"
                    : "border-gray-200 bg-gray-50 text-gray-500",
              )}
              aria-current={active ? "step" : undefined}
            >
              <span
                className={cn(
                  "inline-flex h-4 w-4 items-center justify-center rounded-full text-[10px]",
                  done ? "bg-slate-200 text-slate-800" : active ? "bg-slate-200 text-slate-800" : "bg-gray-200 text-gray-500",
                )}
                aria-hidden
              >
                {idx + 1}
              </span>
              <span>{s.label}</span>
            </div>
            {idx < steps.length - 1 ? <span className="text-gray-300" aria-hidden>—</span> : null}
          </div>
        );
      })}
    </div>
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
    <svg viewBox="0 0 24 24" className={props.className} aria-hidden={props["aria-hidden"]}>
      <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" fill="none" />
      <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 0 1 8-8v3.2A4.8 4.8 0 0 0 7.2 12H4Z" />
    </svg>
  );
}

function Thumbnail({ title, count, includeGraphs }: { title: string; count: number; includeGraphs: boolean }) {
  return (
    <div className="w-full rounded-2xl border border-gray-200 bg-gray-50 p-3">
      <div className="rounded-xl border border-gray-200 bg-gray-50 p-3">
        <div className="text-[11px] font-semibold text-gray-500">Preview</div>
        <div className="mt-2 rounded-lg border border-gray-200 bg-gray-50 p-3">
          <div className="h-2 w-1/3 rounded bg-gray-200" />
          <div className="mt-2 h-3 w-3/4 rounded bg-gray-200" />
          <div className="mt-4 flex gap-2">
            <div className="h-16 flex-1 rounded bg-gray-200" />
            <div className="h-16 flex-1 rounded bg-gray-200" />
          </div>
          <div className="mt-3 flex flex-wrap items-center gap-2 text-[11px] text-gray-500">
            <span className="rounded-full border border-gray-200 bg-gray-50 px-2 py-0.5">Title: {title || "ARSO Report"}</span>
            <span className="rounded-full border border-gray-200 bg-gray-50 px-2 py-0.5">Standards: {count}</span>
            <span className="rounded-full border border-gray-200 bg-gray-50 px-2 py-0.5">
              Graphs: {includeGraphs ? "Included" : "Excluded"}
            </span>
          </div>
        </div>
        <div className="mt-2 text-[11px] text-gray-500">
          This is a thumbnail preview (not a rendered PDF).
        </div>
      </div>
    </div>
  );
}

async function postJson<T>(url: string, body: unknown, signal?: AbortSignal): Promise<T> {
  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
    signal,
  });

  const isJson = (res.headers.get("content-type") ?? "").includes("application/json");
  const payload = isJson ? await res.json().catch(() => null) : await res.text().catch(() => null);

  if (!res.ok) {
    const msg =
      payload && typeof payload === "object" && "error" in (payload as any)
        ? String((payload as any).error)
        : typeof payload === "string" && payload
          ? payload
          : `Request failed (${res.status})`;
    const err = new Error(msg);
    (err as any).status = res.status;
    (err as any).payload = payload;
    throw err;
  }

  return payload as T;
}

async function pollStatus(
  statusUrl: string,
  opts: { maxMs: number; intervalMs: number; signal?: AbortSignal; onTick?: (s: JobStatus) => void },
): Promise<JobStatus> {
  const started = Date.now();
  while (Date.now() - started < opts.maxMs) {
    if (opts.signal?.aborted) throw new Error("Cancelled");
    const res = await fetch(statusUrl, { signal: opts.signal });
    const isJson = (res.headers.get("content-type") ?? "").includes("application/json");
    const payload = isJson ? await res.json().catch(() => null) : null;
    if (!res.ok) {
      const msg =
        payload && typeof payload === "object" && "error" in (payload as any)
          ? String((payload as any).error)
          : `Status check failed (${res.status})`;
      throw new Error(msg);
    }

    const status = (payload ?? {}) as JobStatus;
    opts.onTick?.(status);

    if (status && (status as any).state === "completed") return status;
    if (status && (status as any).state === "failed") return status;

    await new Promise((r) => setTimeout(r, opts.intervalMs));
  }
  throw new Error("Timed out waiting for report generation");
}

export function ReportBuilder({ standardIds, onClose, onComplete }: ReportBuilderProps) {
  const modalId = React.useId();
  const closeBtnRef = React.useRef<HTMLButtonElement | null>(null);
  const dialogRef = React.useRef<HTMLDivElement | null>(null);
  const lastActiveRef = React.useRef<HTMLElement | null>(null);

  const [step, setStep] = React.useState<WizardStep>(1);
  const [format, setFormat] = React.useState<ReportFormat>("pdf");
  const [includeGraphs, setIncludeGraphs] = React.useState(true);
  const [title, setTitle] = React.useState("ARSO Standards Report");

  const [isWorking, setIsWorking] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [success, setSuccess] = React.useState<string | null>(null);
  const [progressMsg, setProgressMsg] = React.useState<string | null>(null);
  const [progressPct, setProgressPct] = React.useState<number | null>(null);

  const [history, setHistory] = React.useState<HistoryItem[]>([]);

  React.useEffect(() => {
    setHistory(readHistory());
  }, []);

  // Focus close button on open.
  React.useEffect(() => {
    lastActiveRef.current = (document.activeElement as HTMLElement | null) ?? null;
    closeBtnRef.current?.focus();
  }, []);

  // Close on Escape.
  React.useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") onClose();
    }
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [onClose]);

  // Basic focus trap.
  React.useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if (e.key !== "Tab") return;
      const root = dialogRef.current;
      if (!root) return;
      const focusable = Array.from(
        root.querySelectorAll<HTMLElement>(
          'a[href],button:not([disabled]),textarea:not([disabled]),input:not([disabled]),select:not([disabled]),[tabindex]:not([tabindex="-1"])',
        ),
      ).filter((el) => !el.hasAttribute("disabled") && el.tabIndex !== -1 && el.offsetParent !== null);
      if (focusable.length === 0) return;
      const first = focusable[0]!;
      const last = focusable[focusable.length - 1]!;
      const active = document.activeElement as HTMLElement | null;
      if (e.shiftKey) {
        if (!active || active === first) {
          e.preventDefault();
          last.focus();
        }
      } else {
        if (active === last) {
          e.preventDefault();
          first.focus();
        }
      }
    }
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, []);

  // Restore focus on close/unmount.
  React.useEffect(() => {
    return () => {
      lastActiveRef.current?.focus?.();
    };
  }, []);

  const validation = React.useMemo(() => {
    const issues: string[] = [];
    if (!standardIds || standardIds.length === 0) issues.push("Select at least one standard.");
    if (!title.trim()) issues.push("Title is required.");
    if (format === "csv") {
      // backend service currently supports PDF only; keep UI aligned.
      issues.push("CSV export is not supported by the report API yet.");
    }
    return { ok: issues.length === 0, issues };
  }, [format, standardIds, title]);

  const canNext = React.useMemo(() => {
    if (step === 1) return standardIds.length > 0;
    if (step === 2) return validation.ok;
    if (step === 3) return true;
    return false;
  }, [standardIds.length, step, validation.ok]);

  const request: GenerateRequest = React.useMemo(
    () => ({
      standardIds,
      format,
      includeGraphs,
      title: title.trim(),
    }),
    [format, includeGraphs, standardIds, title],
  );

  const addToHistory = React.useCallback(
    (partial: Omit<HistoryItem, "id" | "createdAt">) => {
      const item: HistoryItem = {
        id: uid(),
        createdAt: new Date().toISOString(),
        ...partial,
      };
      setHistory((prev) => {
        const next = [item, ...prev].slice(0, HISTORY_MAX);
        writeHistory(next);
        return next;
      });
    },
    [],
  );

  const onGenerate = React.useCallback(async () => {
    setError(null);
    setSuccess(null);
    setProgressMsg(null);
    setProgressPct(null);

    if (!validation.ok) {
      setError(validation.issues[0] ?? "Please fix validation errors.");
      return;
    }

    const controller = new AbortController();
    setIsWorking(true);
    setProgressMsg("Submitting report request…");
    setStep(4);

    try {
      const resp = await postJson<GenerateResponse>("/api/report/generate", request, controller.signal);

      // Async job shape
      if (resp && typeof resp === "object" && "jobId" in resp && typeof (resp as any).jobId === "string") {
        const statusUrl = (resp as GenerateResponseAsync).statusUrl ?? `/api/report/status/${(resp as GenerateResponseAsync).jobId}`;
        const pollAfterMs = (resp as GenerateResponseAsync).pollAfterMs ?? 750;

        setProgressMsg("Report queued…");
        const status = await pollStatus(statusUrl, {
          maxMs: 120_000,
          intervalMs: clamp(pollAfterMs, 500, 3000),
          signal: controller.signal,
          onTick: (s) => {
            if (s.state === "queued") setProgressMsg(s.message ?? "Queued…");
            if (s.state === "running") setProgressMsg(s.message ?? "Generating…");
            if (typeof (s as any).progress === "number") setProgressPct(clamp(Number((s as any).progress), 0, 100));
          },
        });

        if (status.state === "failed") {
          throw new Error(status.error || "Report generation failed");
        }

        if (status.state !== "completed") {
          throw new Error("Unexpected report status response");
        }

        const url = status.signedUrl ?? status.downloadUrl;
        if (!url) throw new Error("Report completed but no download URL was returned");

        addToHistory({
          standardIds,
          format,
          includeGraphs,
          title: title.trim(),
          filename: status.filename,
        });

        setSuccess("Report generated. Download should start automatically.");
        setProgressMsg("Downloading…");
        downloadUrl(url, status.filename);
        onComplete();
        return;
      }

      // Immediate shape
      const immediate = resp as GenerateResponseImmediate;
      const url = immediate.signedUrl ?? immediate.downloadUrl;
      if (!url) {
        // The backend in this repo currently returns 501, but keep this robust.
        throw new Error("Report API did not return a download URL");
      }

      addToHistory({
        standardIds,
        format,
        includeGraphs,
        title: title.trim(),
        filename: immediate.filename ?? immediate.report?.name,
      });

      setSuccess("Report generated. Download should start automatically.");
      setProgressMsg("Downloading…");
      downloadUrl(url, immediate.filename ?? immediate.report?.name);
      onComplete();
    } catch (e) {
      const msg = e instanceof Error ? e.message : "Failed to generate report";
      setError(msg);
      setProgressMsg(null);
      setProgressPct(null);
    } finally {
      setIsWorking(false);
    }
  }, [addToHistory, format, includeGraphs, onComplete, request, standardIds, title, validation]);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby={`${modalId}-title`}
      aria-describedby={`${modalId}-desc`}
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        ref={dialogRef}
        className="w-full max-w-4xl overflow-hidden rounded-2xl border border-gray-200 bg-white shadow-2xl"
      >
        <div className="flex items-start justify-between gap-3 border-b border-gray-200 p-4">
          <div className="min-w-0">
            <h2 id={`${modalId}-title`} className="text-sm font-semibold text-gray-900">
              Report Builder
            </h2>
            <p id={`${modalId}-desc`} className="mt-1 text-xs text-gray-600">
              Build and download a report for the selected standards.
            </p>
            <div className="mt-3">
              <ProgressDots step={step} />
            </div>
          </div>

          <button
            ref={closeBtnRef}
            type="button"
            onClick={onClose}
            className={cn(
              "inline-flex h-9 w-9 items-center justify-center rounded-xl border border-gray-200 bg-gray-50 text-gray-600",
              "hover:bg-gray-200 hover:border-gray-300",
              "focus:outline-none focus-visible:ring-2 focus-visible:ring-slate-400",
            )}
            aria-label="Close report builder"
          >
            <XIcon className="h-5 w-5" aria-hidden />
          </button>
        </div>

        <div className="grid grid-cols-1 gap-4 p-4 lg:grid-cols-[1fr_320px]">
          <div className="min-w-0">
            {error ? (
              <div
                className="mb-3 rounded-2xl border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800"
                role="alert"
                aria-live="assertive"
              >
                <div className="text-xs font-semibold uppercase tracking-wide text-red-800/80">Error</div>
                <div className="mt-1">{error}</div>
              </div>
            ) : null}

            {success ? (
              <div className="mb-3 rounded-2xl border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800" role="status" aria-live="polite">
                <div className="text-xs font-semibold uppercase tracking-wide text-red-800/80">Success</div>
                <div className="mt-1">{success}</div>
              </div>
            ) : null}

            {step === 1 ? (
              <div className="rounded-2xl border border-gray-200 bg-gray-50 p-3">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <div className="text-xs font-semibold text-gray-700">Step 1 — Confirm selections</div>
                    <div className="mt-1 text-xs text-gray-500">{standardIds.length} selected</div>
                  </div>
                </div>

                {standardIds.length === 0 ? (
                  <div className="mt-3 text-sm text-gray-600">No standards selected.</div>
                ) : (
                  <ul className="mt-3 max-h-64 overflow-auto rounded-xl border border-gray-200 bg-gray-50 p-2">
                    {standardIds.map((id) => (
                      <li key={id} className="flex items-center justify-between gap-2 rounded-lg px-2 py-2 hover:bg-gray-100">
                        <span className="truncate text-sm text-gray-800">{id}</span>
                        <span className="shrink-0 rounded-full border border-gray-200 bg-gray-50 px-2 py-0.5 text-[10px] font-semibold text-gray-500">
                          Standard ID
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            ) : null}

            {step === 2 ? (
              <div className="rounded-2xl border border-gray-200 bg-gray-50 p-3">
                <div className="text-xs font-semibold text-gray-700">Step 2 — Report options</div>

                <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div>
                    <label className="text-xs font-semibold text-gray-600" htmlFor={`${modalId}-title-input`}>
                      Title
                    </label>
                    <input
                      id={`${modalId}-title-input`}
                      value={title}
                      onChange={(e) => setTitle(e.target.value)}
                      className={cn(
                        "mt-1 w-full rounded-xl border border-gray-200 bg-gray-50 px-3 py-2 text-sm text-gray-800",
                        "outline-none focus:ring-2 focus:ring-slate-400 focus:border-gray-300",
                      )}
                      placeholder="ARSO Standards Report"
                      aria-invalid={!title.trim()}
                    />
                    {!title.trim() ? <div className="mt-1 text-xs text-red-600">Title is required.</div> : null}
                  </div>

                  <div>
                    <div className="text-xs font-semibold text-gray-600">Format</div>
                    <div className="mt-2 flex flex-wrap gap-2">
                      <label className="inline-flex cursor-pointer items-center gap-2 rounded-xl border border-gray-200 bg-gray-50 px-3 py-2 text-sm text-gray-800 hover:bg-gray-200">
                        <input
                          type="radio"
                          name="reportFormat"
                          value="pdf"
                          checked={format === "pdf"}
                          onChange={() => setFormat("pdf")}
                          className="h-4 w-4 accent-slate-600"
                        />
                        PDF
                      </label>
                      <label className="inline-flex cursor-not-allowed items-center gap-2 rounded-xl border border-gray-200 bg-gray-50 px-3 py-2 text-sm text-gray-500 opacity-70">
                        <input
                          type="radio"
                          name="reportFormat"
                          value="csv"
                          checked={format === "csv"}
                          onChange={() => setFormat("csv")}
                          className="h-4 w-4 accent-slate-600"
                          disabled
                        />
                        CSV
                      </label>
                    </div>
                    <div className="mt-1 text-xs text-gray-500">
                      Note: the current backend service supports PDF only.
                    </div>
                  </div>
                </div>

                <label className="mt-3 flex cursor-pointer items-center justify-between gap-3 rounded-2xl border border-gray-200 bg-gray-50 px-3 py-3">
                  <div className="min-w-0">
                    <div className="text-sm font-semibold text-gray-800">Include graphs</div>
                    <div className="mt-1 text-xs text-gray-500">Adds a tariff phase-out graph when data is available.</div>
                  </div>
                  <input
                    type="checkbox"
                    checked={includeGraphs}
                    onChange={(e) => setIncludeGraphs(e.target.checked)}
                    className="h-5 w-5 accent-slate-600"
                    aria-label="Include graphs in report"
                  />
                </label>
              </div>
            ) : null}

            {step === 3 ? (
              <div className="rounded-2xl border border-gray-200 bg-gray-50 p-3">
                <div className="text-xs font-semibold text-gray-700">Step 3 — Preview</div>
                <div className="mt-3">
                  <Thumbnail title={title.trim()} count={standardIds.length} includeGraphs={includeGraphs} />
                </div>
              </div>
            ) : null}

            {step === 4 ? (
              <div className="rounded-2xl border border-gray-200 bg-gray-50 p-3">
                <div className="text-xs font-semibold text-gray-700">Step 4 — Generate and download</div>
                <div className="mt-3 rounded-2xl border border-gray-200 bg-gray-50 p-3">
                  <div className="flex items-center gap-2 text-sm text-gray-700">
                    {isWorking ? <Spinner className="h-5 w-5 animate-spin text-slate-500" aria-hidden /> : null}
                    <span>{progressMsg ?? (success ? "Completed." : error ? "Failed." : "Ready.")}</span>
                  </div>
                  {progressPct != null ? (
                    <div className="mt-3">
                      <div className="h-2 w-full overflow-hidden rounded-full bg-gray-200" aria-label="Progress">
                        <div className="h-full bg-slate-400" style={{ width: `${clamp(progressPct, 0, 100)}%` }} />
                      </div>
                      <div className="mt-1 text-[11px] text-gray-500">{clamp(progressPct, 0, 100)}%</div>
                    </div>
                  ) : null}
                </div>
              </div>
            ) : null}
          </div>

          <aside className="space-y-3">
            <div className="rounded-2xl border border-gray-200 bg-gray-50 p-3">
              <div className="text-xs font-semibold text-gray-700">Summary</div>
              <div className="mt-2 grid grid-cols-2 gap-2 text-xs text-gray-600">
                <div className="rounded-xl border border-gray-200 bg-gray-50 p-2">
                  <div className="text-[11px] font-semibold text-gray-500">Selected</div>
                  <div className="mt-1 text-sm font-semibold text-gray-800">{standardIds.length}</div>
                </div>
                <div className="rounded-xl border border-gray-200 bg-gray-50 p-2">
                  <div className="text-[11px] font-semibold text-gray-500">Format</div>
                  <div className="mt-1 text-sm font-semibold text-gray-800">{format.toUpperCase()}</div>
                </div>
              </div>

              {!validation.ok ? (
                <div className="mt-3 rounded-xl border border-red-200 bg-red-50 p-2 text-xs text-red-800">
                  <div className="text-[11px] font-semibold uppercase tracking-wide text-red-800/80">Fix</div>
                  <ul className="mt-1 list-disc pl-4">
                    {validation.issues.slice(0, 3).map((x) => (
                      <li key={x}>{x}</li>
                    ))}
                  </ul>
                </div>
              ) : null}
            </div>

            <div className="rounded-2xl border border-gray-200 bg-gray-50 p-3">
              <div className="flex items-center justify-between gap-2">
                <div className="text-xs font-semibold text-gray-700">History</div>
                <button
                  type="button"
                  onClick={() => {
                    setHistory([]);
                    writeHistory([]);
                  }}
                  className="rounded-lg px-2 py-1 text-[11px] font-semibold text-gray-500 hover:bg-gray-100 hover:text-gray-600 focus:outline-none focus-visible:ring-2 focus-visible:ring-slate-400"
                  aria-label="Clear report history"
                >
                  Clear
                </button>
              </div>

              {history.length === 0 ? (
                <div className="mt-2 text-xs text-gray-500">No reports yet.</div>
              ) : (
                <ul className="mt-2 max-h-64 overflow-auto space-y-2">
                  {history.slice(0, 8).map((h) => (
                    <li key={h.id} className="rounded-xl border border-gray-200 bg-gray-50 p-2">
                      <div className="text-xs font-semibold text-gray-800 line-clamp-1">{h.title || "ARSO Report"}</div>
                      <div className="mt-1 flex flex-wrap gap-2 text-[11px] text-gray-500">
                        <span>{new Date(h.createdAt).toLocaleString()}</span>
                        <span>•</span>
                        <span>{h.standardIds.length} standards</span>
                        <span>•</span>
                        <span>{h.format.toUpperCase()}</span>
                        <span>•</span>
                        <span>{h.includeGraphs ? "Graphs" : "No graphs"}</span>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </aside>
        </div>

        <div className="flex flex-col gap-2 border-t border-gray-200 p-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="text-xs text-gray-500">
            {step < 4 ? "Enter to continue, Esc to close." : "Generating… you can keep this open until download starts."}
          </div>

          <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-end">
            {step > 1 && step < 4 ? (
              <button
                type="button"
                onClick={() => {
                  setError(null);
                  setSuccess(null);
                  setStep((s) => (s > 1 ? ((s - 1) as WizardStep) : s));
                }}
                disabled={isWorking}
                className={cn(
                  "rounded-xl px-3 py-2 text-xs font-semibold",
                  "border border-gray-200 bg-gray-50 text-gray-800",
                  "hover:bg-gray-200 hover:border-gray-300",
                  "focus:outline-none focus-visible:ring-2 focus-visible:ring-slate-400",
                  "disabled:opacity-50 disabled:cursor-not-allowed",
                )}
                aria-label="Back"
              >
                Back
              </button>
            ) : null}

            {step < 3 ? (
              <button
                type="button"
                onClick={() => {
                  setError(null);
                  setSuccess(null);
                  setStep((s) => (canNext ? ((s + 1) as WizardStep) : s));
                }}
                disabled={!canNext || isWorking}
                className={cn(
                  "rounded-xl px-3 py-2 text-xs font-semibold",
                  canNext ? "bg-slate-700 border border-slate-600 text-white" : "border border-gray-200 bg-gray-50 text-gray-500",
                  "hover:bg-slate-600 hover:border-slate-500",
                  "focus:outline-none focus-visible:ring-2 focus-visible:ring-slate-400",
                  "disabled:opacity-50 disabled:cursor-not-allowed",
                )}
                aria-label="Continue"
              >
                Continue
              </button>
            ) : null}

            {step === 3 ? (
              <button
                type="button"
                onClick={onGenerate}
                disabled={isWorking || !validation.ok}
                className={cn(
                  "rounded-xl px-3 py-2 text-xs font-semibold",
                  "bg-slate-700 border border-slate-600 text-white",
                  "hover:bg-slate-600 hover:border-slate-500",
                  "focus:outline-none focus-visible:ring-2 focus-visible:ring-slate-400",
                  "disabled:opacity-50 disabled:cursor-not-allowed",
                )}
                aria-label="Generate and download report"
              >
                Generate & Download
              </button>
            ) : null}

            {step === 1 ? (
              <button
                type="button"
                onClick={() => setStep(2)}
                disabled={standardIds.length === 0}
                className={cn(
                  "rounded-xl px-3 py-2 text-xs font-semibold",
                  standardIds.length > 0 ? "bg-slate-700 border border-slate-600 text-white" : "border border-gray-200 bg-gray-50 text-gray-500",
                  "hover:bg-slate-600 hover:border-slate-500",
                  "focus:outline-none focus-visible:ring-2 focus-visible:ring-slate-400",
                  "disabled:opacity-50 disabled:cursor-not-allowed",
                )}
                aria-label="Continue to report options"
              >
                Continue
              </button>
            ) : null}

            {step === 4 ? (
              <button
                type="button"
                onClick={onClose}
                className={cn(
                  "rounded-xl px-3 py-2 text-xs font-semibold",
                  "border border-gray-200 bg-gray-50 text-gray-800",
                  "hover:bg-gray-200 hover:border-gray-300",
                  "focus:outline-none focus-visible:ring-2 focus-visible:ring-slate-400",
                )}
                aria-label="Close"
              >
                Close
              </button>
            ) : null}
          </div>
        </div>
      </div>
    </div>
  );
}

