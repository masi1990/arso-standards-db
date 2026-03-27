"use client";

import * as React from "react";

import { SUPPORTED_LOCALES, type SupportedLocale } from "@/lib/i18n/locales";
import { useI18n } from "@/lib/i18n/I18nProvider";

function cn(...parts: Array<string | undefined | false | null>) {
  return parts.filter(Boolean).join(" ");
}

const LABELS: Record<SupportedLocale, string> = {
  en: "English",
  fr: "Français",
  ar: "العربية",
  pt: "Português",
};

export function LanguageSwitcher({ className }: { className?: string }) {
  const { locale, setLocale } = useI18n();

  return (
    <label className={cn("inline-flex items-center gap-2", className)}>
      <span className="sr-only">Language</span>
      <select
        value={locale}
        onChange={(e) => setLocale(e.target.value as SupportedLocale)}
        className={cn(
          "rounded-xl border border-gray-200 bg-gray-50 px-2 py-2 text-xs font-semibold text-gray-800",
          "outline-none focus:ring-2 focus:ring-slate-400",
        )}
        aria-label="Language"
      >
        {SUPPORTED_LOCALES.map((l) => (
          <option key={l} value={l}>
            {LABELS[l]}
          </option>
        ))}
      </select>
    </label>
  );
}

