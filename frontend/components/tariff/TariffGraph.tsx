"use client";

import * as React from "react";
import {
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";

export type TariffGraphDatum = {
  year: number;
  rate: number;
  notes?: string;
};

export type TariffGraphProps = {
  data: TariffGraphDatum[];
  height?: number;
  showGrid?: boolean;
  showTooltip?: boolean;
  title?: string;
};

type ChartDatum = TariffGraphDatum & {
  /** Display-only label: 'YY */
  yearLabel: string;
  /** Whether this point is part of the projected phase-out tail */
  isProjection?: boolean;
  /** Normalized rate used for chart/axis formatting */
  ratePct: number;
};

const ARSO_COLORS = {
  primary: "#64748b", // slate-500
  primaryActive: "#475569", // slate-600
  grid: "rgba(0,0,0,0.06)",
  axis: "rgba(100,116,139,0.8)", // slate
  tooltipBg: "rgba(255,255,255,0.98)",
  tooltipBorder: "rgba(203,213,225,0.9)",
  cardBg: "#ffffff",
  cardBorder: "#e2e8f0",
};

function cn(...parts: Array<string | undefined | false | null>) {
  return parts.filter(Boolean).join(" ");
}

function pad2(n: number) {
  return String(n).padStart(2, "0");
}

function yearToYYLabel(year: number) {
  return `'${pad2(((year % 100) + 100) % 100)}`;
}

function formatPct(value: number) {
  const rounded =
    Math.abs(value) >= 10 ? value.toFixed(0) : Math.abs(value) >= 1 ? value.toFixed(1) : value.toFixed(2);
  return `${rounded}%`;
}

function normalizeRateToPct(data: TariffGraphDatum[]) {
  const maxAbs = data.reduce((acc, d) => Math.max(acc, Math.abs(d.rate)), 0);
  // Heuristic: if rates look like fractions (e.g., 0.05), scale to percent.
  const scale = maxAbs > 0 && maxAbs <= 1 ? 100 : 1;
  return { scale };
}

function buildPhaseOutSeries(data: TariffGraphDatum[]): TariffGraphDatum[] {
  const base = [...data].filter((d) => Number.isFinite(d.year) && Number.isFinite(d.rate));
  base.sort((a, b) => a.year - b.year);
  if (base.length === 0) return [];

  const last = base[base.length - 1]!;
  const lastRate = last.rate;
  const lastYear = last.year;

  // Always append a 10-year linear phase-out tail from the last known rate to 0.
  // If the last rate is already 0, this simply keeps it flat at 0.
  const tail: TariffGraphDatum[] = [];
  for (let i = 1; i <= 10; i++) {
    const year = lastYear + i;
    const rate = Math.max(0, lastRate * (1 - i / 10));
    tail.push({
      year,
      rate,
      notes: "10-year phase-out projection",
    });
  }

  return [...base, ...tail];
}

function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

async function exportChartAsPng(container: HTMLElement, filename: string) {
  const svg = container.querySelector("svg");
  if (!svg) throw new Error("Chart SVG not found");

  const cloned = svg.cloneNode(true) as SVGSVGElement;
  cloned.setAttribute("xmlns", "http://www.w3.org/2000/svg");
  cloned.setAttribute("xmlns:xlink", "http://www.w3.org/1999/xlink");

  const rect = container.getBoundingClientRect();
  const width = Math.max(1, Math.round(rect.width));
  const height = Math.max(1, Math.round(rect.height));
  const pixelRatio = typeof window !== "undefined" ? Math.min(3, window.devicePixelRatio || 1) : 1;

  const xml = new XMLSerializer().serializeToString(cloned);
  const svgBlob = new Blob([xml], { type: "image/svg+xml;charset=utf-8" });
  const svgUrl = URL.createObjectURL(svgBlob);

  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const image = new Image();
      image.onload = () => resolve(image);
      image.onerror = () => reject(new Error("Failed to render chart image"));
      image.src = svgUrl;
    });

    const canvas = document.createElement("canvas");
    canvas.width = Math.round(width * pixelRatio);
    canvas.height = Math.round(height * pixelRatio);

    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Canvas not supported");

    // Background to match app theme.
    ctx.fillStyle = "#fafafa";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);

    const pngBlob: Blob = await new Promise((resolve, reject) => {
      canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("Failed to create PNG"))), "image/png");
    });

    downloadBlob(pngBlob, filename);
  } finally {
    URL.revokeObjectURL(svgUrl);
  }
}

function TooltipContent(props: {
  active?: boolean;
  payload?: Array<{ payload: ChartDatum }>;
  label?: string;
}) {
  const { active, payload } = props;
  if (!active || !payload || payload.length === 0) return null;

  const d = payload[0]?.payload;
  if (!d) return null;

  return (
    <div
      className="rounded-xl px-3 py-2 shadow-lg"
      style={{
        background: ARSO_COLORS.tooltipBg,
        border: `1px solid ${ARSO_COLORS.tooltipBorder}`,
      }}
      role="dialog"
      aria-label="Tariff data point details"
    >
      <div className="text-xs font-semibold text-gray-900">
        {d.year} ({d.yearLabel})
      </div>
      <div className="mt-1 flex items-baseline gap-2">
        <div className="text-sm font-bold text-gray-900">{formatPct(d.ratePct)}</div>
        {d.isProjection ? (
          <span className="text-[11px] font-semibold text-gray-900/70">Projection</span>
        ) : null}
      </div>
      {d.notes ? (
        <div className="mt-1 max-w-[320px] text-xs leading-snug text-gray-900/75">{d.notes}</div>
      ) : null}
    </div>
  );
}

export function TariffGraph({
  data,
  height = 300,
  showGrid = true,
  showTooltip = true,
  title,
}: TariffGraphProps) {
  const containerRef = React.useRef<HTMLDivElement | null>(null);
  const [downloading, setDownloading] = React.useState(false);
  const chartId = React.useId();

  const series = React.useMemo(() => buildPhaseOutSeries(data), [data]);
  const { scale } = React.useMemo(() => normalizeRateToPct(series), [series]);

  const chartData: ChartDatum[] = React.useMemo(() => {
    const lastRealYear = [...data].sort((a, b) => a.year - b.year).at(-1)?.year;
    return series
      .slice()
      .sort((a, b) => a.year - b.year)
      .map((d) => ({
        ...d,
        ratePct: d.rate * scale,
        yearLabel: yearToYYLabel(d.year),
        isProjection: typeof lastRealYear === "number" ? d.year > lastRealYear : false,
      }));
  }, [data, scale, series]);

  const yDomain = React.useMemo(() => {
    const max = chartData.reduce((acc, d) => Math.max(acc, d.ratePct), 0);
    const top = max <= 0 ? 1 : Math.ceil(max * 1.1 * 10) / 10;
    return [0, top] as const;
  }, [chartData]);

  const ariaLabel = React.useMemo(() => {
    const years = chartData.map((d) => d.year);
    const minY = years.length ? Math.min(...years) : undefined;
    const maxY = years.length ? Math.max(...years) : undefined;
    const range = minY != null && maxY != null ? ` from ${minY} to ${maxY}` : "";
    return `${title ? `${title}. ` : ""}Tariff rate line chart${range}.`;
  }, [chartData, title]);

  const onDownload = React.useCallback(async () => {
    const el = containerRef.current;
    if (!el) return;
    try {
      setDownloading(true);
      const safeTitle = (title || "tariff-graph").trim().toLowerCase().replace(/[^a-z0-9]+/g, "-");
      const filename = `${safeTitle || "tariff-graph"}.png`;
      await exportChartAsPng(el, filename);
    } finally {
      setDownloading(false);
    }
  }, [title]);

  return (
    <section
      className="w-full rounded-2xl border p-4"
      style={{ background: ARSO_COLORS.cardBg, borderColor: ARSO_COLORS.cardBorder }}
      aria-label={ariaLabel}
    >
      <div className="mb-3 flex items-start justify-between gap-3">
        <div className="min-w-0">
          {title ? (
            <h2 id={`${chartId}-title`} className="text-sm font-semibold text-gray-900">
              {title}
            </h2>
          ) : null}
          <p id={`${chartId}-desc`} className="mt-1 text-xs text-gray-900/70">
            Includes a 10-year phase-out projection beyond the last provided year.
          </p>
        </div>

        <button
          type="button"
          onClick={onDownload}
          disabled={downloading || chartData.length === 0}
          className={cn(
            "shrink-0 rounded-xl px-3 py-2 text-xs font-semibold",
            "border border-gray-200 bg-gray-50 text-gray-800",
            "hover:bg-gray-100 hover:border-gray-300",
            "focus:outline-none focus-visible:ring-2 focus-visible:ring-slate-400",
            "disabled:opacity-50 disabled:cursor-not-allowed",
          )}
          aria-label="Download chart as PNG"
        >
          {downloading ? "Preparing…" : "Download PNG"}
        </button>
      </div>

      <div
        ref={containerRef}
        className="w-full"
        style={{ height }}
        role="img"
        aria-labelledby={title ? `${chartId}-title` : undefined}
        aria-describedby={`${chartId}-desc`}
      >
        <ResponsiveContainer width="100%" height="100%">
          <LineChart
            data={chartData}
            margin={{ top: 10, right: 18, bottom: 10, left: 8 }}
            accessibilityLayer
          >
            {showGrid ? (
              <CartesianGrid stroke={ARSO_COLORS.grid} strokeDasharray="4 4" />
            ) : null}

            <XAxis
              dataKey="year"
              tickFormatter={(y) => yearToYYLabel(Number(y))}
              tick={{ fill: ARSO_COLORS.axis, fontSize: 12 }}
              axisLine={{ stroke: ARSO_COLORS.grid }}
              tickLine={{ stroke: ARSO_COLORS.grid }}
              interval="preserveStartEnd"
              minTickGap={18}
            />

            <YAxis
              domain={yDomain as unknown as [number, number]}
              tickFormatter={(v) => formatPct(Number(v))}
              tick={{ fill: ARSO_COLORS.axis, fontSize: 12 }}
              axisLine={{ stroke: ARSO_COLORS.grid }}
              tickLine={{ stroke: ARSO_COLORS.grid }}
              width={52}
            />

            {showTooltip ? (
              <Tooltip
                content={<TooltipContent />}
                cursor={{ stroke: "rgba(197, 154, 159, 0.35)", strokeWidth: 1 }}
              />
            ) : null}

            <Legend
              wrapperStyle={{ color: "rgba(229,231,235,0.75)", fontSize: 12 }}
            />

            <Line
              type="monotone"
              dataKey="ratePct"
              name="Tariff rate"
              stroke={ARSO_COLORS.primary}
              strokeWidth={2.5}
              dot={(p: any) => {
                const isProj = Boolean(p?.payload?.isProjection);
                const fill = isProj ? "rgba(255,255,255,0.10)" : ARSO_COLORS.primary;
                const stroke = isProj ? "rgba(255,255,255,0.25)" : "rgba(255,255,255,0.15)";
                return (
                  <circle
                    cx={p.cx}
                    cy={p.cy}
                    r={3.5}
                    fill={fill}
                    stroke={stroke}
                    strokeWidth={1}
                  />
                );
              }}
              activeDot={{
                r: 6,
                fill: ARSO_COLORS.primaryActive,
                stroke: "rgba(255,255,255,0.35)",
                strokeWidth: 2,
              }}
              isAnimationActive
              animationDuration={650}
              animationEasing="ease-out"
            />
          </LineChart>
        </ResponsiveContainer>
      </div>
    </section>
  );
}

