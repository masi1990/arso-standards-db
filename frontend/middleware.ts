import { NextResponse, type NextRequest } from "next/server";

import { DEFAULT_LOCALE, SUPPORTED_LOCALES, isSupportedLocale } from "./lib/i18n/locales";

function pickFromAcceptLanguage(header: string | null): string | null {
  if (!header) return null;
  const parts = header
    .split(",")
    .map((x) => x.trim())
    .filter(Boolean)
    .map((x) => x.split(";")[0]?.trim())
    .filter(Boolean);
  for (const p of parts) {
    const base = p?.toLowerCase().split("-")[0] ?? "";
    if (isSupportedLocale(base)) return base;
  }
  return null;
}

export function middleware(req: NextRequest) {
  const url = req.nextUrl.clone();

  // Skip Next.js internals/static.
  if (
    url.pathname.startsWith("/_next") ||
    url.pathname.startsWith("/favicon") ||
    url.pathname.startsWith("/robots") ||
    url.pathname.startsWith("/sitemap") ||
    url.pathname.startsWith("/api") // frontend proxies /api; no locale logic here
  ) {
    return NextResponse.next();
  }

  const cookieLocale = req.cookies.get("NEXT_LOCALE")?.value ?? null;
  const locale =
    (cookieLocale && isSupportedLocale(cookieLocale) ? cookieLocale : null) ??
    pickFromAcceptLanguage(req.headers.get("accept-language")) ??
    DEFAULT_LOCALE;

  // Ensure cookie exists (language detection).
  const requestHeaders = new Headers(req.headers);
  // Let server layouts (e.g. `app/admin/layout.tsx`) read the real path; `x-next-url` is often unset.
  requestHeaders.set("x-pathname", url.pathname);

  const res = NextResponse.next({
    request: { headers: requestHeaders },
  });
  res.cookies.set("NEXT_LOCALE", locale, { path: "/", sameSite: "lax" });

  // Add SEO-friendly hreflang hints in headers (static pages should also add tags; see layout metadata).
  res.headers.set("Content-Language", locale);
  res.headers.set("X-Supported-Languages", SUPPORTED_LOCALES.join(","));
  return res;
}

export const config = {
  // Skip all Next internals (RSC, static, image, etc.) so locale middleware never touches them.
  matcher: ["/((?!_next/).*)"],
};

