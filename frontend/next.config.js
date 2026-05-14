/**
 * Next.js 14 config
 *
 * Notes:
 * - `bundleAnalyzer` and `PWA` are optional and enabled only when env vars are set.
 * - API rewrites proxy /api/* requests to the backend during development and production.
 */

const backendBaseUrl = process.env.NEXT_PUBLIC_API_BASE_URL ?? "http://localhost:8000";

/** @type {import("next").NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  swcMinify: true,

  images: {
    // Add domains here if you load remote images (logos, icons, etc.)
    domains: ["localhost", "upload.wikimedia.org"],
  },

  async rewrites() {
    return [
      {
        source: "/api/:path*",
        destination: `${backendBaseUrl}/api/:path*`,
      },
    ];
  },

  async headers() {
    // next/font/google (Inter) may load stylesheet / font files from Google during optimization.
    // If CSP omits these hosts, the browser can block fonts and the page can look "unstyled".
    const securityHeaders = [
      { key: "X-Frame-Options", value: "DENY" },
      { key: "X-Content-Type-Options", value: "nosniff" },
      { key: "Referrer-Policy", value: "no-referrer" },
      { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
      {
        key: "Content-Security-Policy",
        value:
          "default-src 'self'; " +
          "base-uri 'self'; " +
          "frame-ancestors 'none'; " +
          "object-src 'none'; " +
          "img-src 'self' data: https:; " +
          "font-src 'self' data: https://fonts.gstatic.com; " +
          "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; " +
          "script-src 'self' 'unsafe-eval' 'unsafe-inline'; " +
          `connect-src 'self' ${backendBaseUrl};`,
      },
    ];

    // Do not attach the full CSP stack to Next internals or static assets (HTML documents still get it).
    // Excluding all of `/_next/` avoids breaking RSC/flight, chunk loading, or CSS when new subpaths appear.
    return [
      {
        source: "/((?!api|_next/|favicon.ico|robots.txt|sitemap.xml).*)",
        headers: securityHeaders,
      },
    ];
  },
};

// Optional: Bundle analyzer (enable with ANALYZE=true).
if (process.env.ANALYZE === "true") {
  // eslint-disable-next-line global-require
  const withBundleAnalyzer = require("@next/bundle-analyzer")({ enabled: true });
  module.exports = withBundleAnalyzer(nextConfig);
} else {
  module.exports = nextConfig;
}

