"use client";

import * as React from "react";

import { DEFAULT_LOCALE, type SupportedLocale, isSupportedLocale } from "./locales";
import { type Messages, getMessages, normalizeLocale, t as tImpl } from "./index";

type I18nContextValue = {
  locale: SupportedLocale;
  messages: Messages;
  t: (key: string) => string;
  setLocale: (locale: SupportedLocale) => void;
  format: {
    number: (n: number, opts?: Intl.NumberFormatOptions) => string;
    dateTime: (d: Date, opts?: Intl.DateTimeFormatOptions) => string;
    currency: (n: number, currency: string) => string;
  };
};

const I18nContext = React.createContext<I18nContextValue | null>(null);

function getCookie(name: string): string | null {
  if (typeof document === "undefined") return null;
  const m = document.cookie.match(new RegExp(`(?:^|; )${name.replace(/[-[\]{}()*+?.,\\^$|#\s]/g, "\\$&")}=([^;]*)`));
  return m ? decodeURIComponent(m[1] ?? "") : null;
}

function setCookie(name: string, value: string, days = 365) {
  if (typeof document === "undefined") return;
  const expires = new Date(Date.now() + days * 24 * 60 * 60 * 1000).toUTCString();
  document.cookie = `${encodeURIComponent(name)}=${encodeURIComponent(value)}; Expires=${expires}; Path=/; SameSite=Lax`;
}

export function I18nProvider({ initialLocale, children }: { initialLocale?: string; children: React.ReactNode }) {
  const [locale, setLocaleState] = React.useState<SupportedLocale>(() => normalizeLocale(initialLocale ?? getCookie("NEXT_LOCALE") ?? DEFAULT_LOCALE));

  const messages = React.useMemo(() => getMessages(locale), [locale]);

  const setLocale = React.useCallback((next: SupportedLocale) => {
    if (!isSupportedLocale(next)) return;
    setCookie("NEXT_LOCALE", next);
    setLocaleState(next);
    // Reload so server-rendered metadata/html lang/dir reflect the change.
    window.location.reload();
  }, []);

  const value: I18nContextValue = React.useMemo(
    () => ({
      locale,
      messages,
      t: (key: string) => tImpl(locale, key),
      setLocale,
      format: {
        number: (n, opts) => new Intl.NumberFormat(locale, opts).format(n),
        dateTime: (d, opts) => new Intl.DateTimeFormat(locale, opts).format(d),
        currency: (n, currency) =>
          new Intl.NumberFormat(locale, { style: "currency", currency, maximumFractionDigits: 2 }).format(n),
      },
    }),
    [locale, messages, setLocale],
  );

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

export function useI18n() {
  const ctx = React.useContext(I18nContext);
  if (!ctx) throw new Error("useI18n must be used within <I18nProvider>");
  return ctx;
}

