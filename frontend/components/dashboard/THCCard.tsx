"use client";

import * as React from "react";

export type THCCardProps = {
  /** Display code like "THC 02" (or "02") */
  code: string;
  /** Committee / THC name */
  name: string;
  /** Tailwind background class (e.g., "bg-rose-500") or CSS color (e.g., "#0EA5E9") */
  color: string;
  /** Number of standards in this THC */
  count: number;
  /** Whether the card is selected */
  selected?: boolean;
  /** Click handler (optional; when omitted, renders as non-interactive) */
  onClick?: () => void;
  /** Optional additional className */
  className?: string;
};

function cn(...parts: Array<string | undefined | false | null>) {
  return parts.filter(Boolean).join(" ");
}

function resolveColorStrip(color: string): { className?: string; style?: React.CSSProperties } {
  if (color.startsWith("bg-")) return { className: color };
  return { style: { backgroundColor: color } };
}

function CheckIcon(props: { className?: string; "aria-hidden"?: boolean }) {
  return (
    <svg
      viewBox="0 0 20 20"
      fill="currentColor"
      className={props.className}
      aria-hidden={props["aria-hidden"]}
    >
      <path
        fillRule="evenodd"
        d="M16.704 5.29a1 1 0 0 1 .006 1.414l-7.2 7.26a1 1 0 0 1-1.42-.002L3.29 9.16a1 1 0 1 1 1.42-1.4l3.09 3.13 6.49-6.54a1 1 0 0 1 1.414-.006Z"
        clipRule="evenodd"
      />
    </svg>
  );
}

/**
 * THC Card for the dashboard filter grid.
 *
 * Accessibility:
 * - Uses a <button> when clickable (onClick provided)
 * - Uses aria-pressed to convey selected state
 */
export function THCCard({
  code,
  name,
  color,
  count,
  selected = false,
  onClick,
  className,
}: THCCardProps) {
  const interactive = typeof onClick === "function";
  const strip = resolveColorStrip(color);

  const Comp: any = interactive ? "button" : "div";
  const labelSelected = selected ? "Selected" : null;
  const base = cn(
    "group relative w-full overflow-hidden rounded-2xl border border-gray-200",
    "text-left transition-all duration-200 ease-out",
    "focus:outline-none focus-visible:ring-2 focus-visible:ring-slate-400 focus-visible:ring-offset-0",
    interactive && "cursor-pointer hover:-translate-y-0.5 hover:border-gray-300 hover:shadow-lg hover:shadow-gray-200/80 active:translate-y-0",
    selected && "ring-2 ring-slate-400 border-gray-300 shadow-lg shadow-gray-200/80",
    className,
  );

  return (
    <Comp
      type={interactive ? "button" : undefined}
      onClick={interactive ? onClick : undefined}
      aria-pressed={interactive ? selected : undefined}
      aria-label={interactive ? `${selected ? "Deselect" : "Select"} ${code} ${name}` : undefined}
      className={base}
    >
      {/* Color accent strip (left) */}
      <div className={cn("absolute left-0 top-0 bottom-0 w-1 rounded-l-2xl", strip.className)} style={strip.style} />

      {/* Content on light background */}
      <div className="absolute inset-0 bg-white transition-opacity duration-200 group-hover:bg-gray-50/80" />

      <div className="relative flex items-start justify-between gap-3 p-4 sm:p-5">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <div className="text-xs font-semibold tracking-wide text-gray-900">
              {code}
            </div>
            {selected ? (
              <span className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-slate-700">
                <CheckIcon className="h-3.5 w-3.5" aria-hidden />
                {labelSelected}
              </span>
            ) : null}
          </div>

          <div className="mt-1 line-clamp-2 text-sm font-semibold text-gray-900">
            {name}
          </div>

          <div className="mt-3 flex items-baseline gap-2">
            <div className="text-2xl font-bold leading-none text-gray-900">
              {count}
            </div>
            <div className="text-xs font-medium text-gray-600">
              standards
            </div>
          </div>
        </div>

        <div className="shrink-0">
          <div
            className={cn(
              "flex h-9 w-9 items-center justify-center rounded-xl border border-gray-200 bg-gray-50",
              "transition-all duration-200 group-hover:bg-gray-100 group-hover:border-gray-300",
              selected && "bg-slate-100 border-slate-300",
            )}
            aria-hidden
          >
            <CheckIcon
              className={cn(
                "h-5 w-5 text-slate-600 transition-all duration-200",
                selected ? "opacity-100 scale-100" : "opacity-0 scale-90",
              )}
              aria-hidden
            />
          </div>
        </div>
      </div>
    </Comp>
  );
}

export function THCCardSkeleton({ className }: { className?: string }) {
  return (
    <div
      className={cn(
        "relative w-full overflow-hidden rounded-2xl border border-gray-200 bg-gray-50",
        "p-4 sm:p-5",
        className,
      )}
      aria-busy="true"
      aria-label="Loading THC card"
    >
      <div className="absolute inset-0 bg-gradient-to-br from-gray-50 via-white to-gray-100" />
      <div className="relative">
        <div className="h-3 w-20 rounded bg-gray-200 animate-pulse" />
        <div className="mt-2 h-4 w-3/4 rounded bg-gray-200 animate-pulse" />
        <div className="mt-4 flex items-baseline gap-2">
          <div className="h-7 w-12 rounded bg-gray-200 animate-pulse" />
          <div className="h-3 w-16 rounded bg-gray-200 animate-pulse" />
        </div>
      </div>
    </div>
  );
}

