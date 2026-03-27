export const SUPPORTED_LOCALES = ["en", "fr", "ar", "pt"] as const;
export type SupportedLocale = (typeof SUPPORTED_LOCALES)[number];

export const DEFAULT_LOCALE: SupportedLocale = "en";

export function isSupportedLocale(v: string | null | undefined): v is SupportedLocale {
  return Boolean(v) && (SUPPORTED_LOCALES as readonly string[]).includes(String(v));
}

export function dirForLocale(locale: SupportedLocale): "ltr" | "rtl" {
  return locale === "ar" ? "rtl" : "ltr";
}

