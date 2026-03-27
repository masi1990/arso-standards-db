import "./globals.css";

import type { Metadata } from "next";
import { cookies } from "next/headers";
import { Inter } from "next/font/google";
import type { ReactNode } from "react";

import { I18nProvider } from "@/lib/i18n/I18nProvider";
import { DEFAULT_LOCALE, dirForLocale, isSupportedLocale } from "@/lib/i18n/locales";
import { t } from "@/lib/i18n";

const inter = Inter({
  subsets: ["latin"],
  display: "swap",
});

export const metadata: Metadata = {
  title: {
    default: "ARSO Standards",
    template: "%s | ARSO Standards",
  },
  description: "Search and explore ARSO standards and tariff mappings.",
  applicationName: "ARSO Standards",
  robots: {
    index: false,
    follow: false,
  },
  alternates: {
    languages: {
      en: "/",
      fr: "/",
      ar: "/",
      pt: "/",
    },
  },
};

export default function RootLayout({ children }: { children: ReactNode }) {
  const cookieLocale = cookies().get("NEXT_LOCALE")?.value ?? null;
  const locale = (cookieLocale && isSupportedLocale(cookieLocale) ? cookieLocale : DEFAULT_LOCALE);
  const dir = dirForLocale(locale);

  return (
    <html lang={locale} dir={dir}>
      <body className={inter.className}>
        <a
          href="#main"
          className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-[9999] focus:rounded-xl focus:border focus:border-gray-300 focus:bg-white focus:px-3 focus:py-2 focus:text-sm focus:font-semibold focus:text-gray-900 focus:shadow-md"
        >
          {t(locale, "common.skipToContent")}
        </a>
        <I18nProvider initialLocale={locale}>{children}</I18nProvider>
      </body>
    </html>
  );
}

