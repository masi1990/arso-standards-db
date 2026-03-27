import ar from "./messages/ar.json";
import en from "./messages/en.json";
import fr from "./messages/fr.json";
import pt from "./messages/pt.json";
import { DEFAULT_LOCALE, type SupportedLocale, isSupportedLocale } from "./locales";

export type Messages = typeof en;
export type MessageKey = string;

const DICTS: Record<SupportedLocale, Messages> = { en, fr, ar, pt };

function getByPath(obj: any, path: string): string | null {
  const parts = path.split(".");
  let cur: any = obj;
  for (const p of parts) {
    if (!cur || typeof cur !== "object" || !(p in cur)) return null;
    cur = cur[p];
  }
  return typeof cur === "string" ? cur : null;
}

export function getMessages(locale: SupportedLocale): Messages {
  return DICTS[locale] ?? DICTS[DEFAULT_LOCALE];
}

export function normalizeLocale(input: string | null | undefined): SupportedLocale {
  if (!input) return DEFAULT_LOCALE;
  const raw = input.toLowerCase().trim();
  const base = raw.split("-")[0] ?? raw;
  return isSupportedLocale(base) ? base : DEFAULT_LOCALE;
}

export function t(locale: SupportedLocale, key: MessageKey): string {
  const dict = getMessages(locale);
  return getByPath(dict, key) ?? getByPath(DICTS[DEFAULT_LOCALE], key) ?? key;
}

