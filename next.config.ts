import type { NextConfig } from "next";

// Content Security Policy, report-only for now: violations reach /api/telemetry and show up in
// the operator's error log (Administration → System) before the policy is enforced. Inline
// scripts stay allowed for the streamed RSC payload and the theme script until nonces are wired in.
// Merchant photos come from many store CDNs, hence any HTTPS image source. Impact's partner tag
// (lib/market/impact-tracking.ts, after consent) loads from utt.impactcdn.com and, per Impact's docs, older tags
// and events use *.impactradius-event.com; its pixels are images (already any HTTPS).
const impact = "https://utt.impactcdn.com https://*.impactradius-event.com";
const contentSecurityPolicy = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline' https://telegram.org ${impact}`,
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob: https:",
  "font-src 'self' data:",
  `connect-src 'self' ${impact}`,
  "frame-src https://oauth.telegram.org",
  "frame-ancestors 'none'",
  "form-action 'self' https://accounts.google.com https://appleid.apple.com https://oauth.telegram.org",
  "base-uri 'self'",
  "object-src 'none'",
  "report-uri /api/telemetry",
].join("; ");

const securityHeaders = [
  { key: "X-Content-Type-Options", value: "nosniff" },
  // The CSP above only reports, so its frame-ancestors does not stop framing yet: this header does (clickjacking).
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), payment=(), usb=()" },
  // One year: the minimum browsers and Lighthouse treat as a strong HSTS policy. includeSubDomains and preload
  // wait for the owner (every subdomain must serve HTTPS first; preload is hard to undo).
  { key: "Strict-Transport-Security", value: "max-age=31536000" },
  // Isolates the window from pages it did not open; popups Atlas opens itself (the Telegram login) keep their
  // opener, so sign-in still works.
  { key: "Cross-Origin-Opener-Policy", value: "same-origin-allow-popups" },
  { key: "Content-Security-Policy-Report-Only", value: contentSecurityPolicy },
];

const publicAssetPaths = [
  "/ocr/:path*", "/store-logos/:path*", "/store-marks/:path*", "/images/:path*",
  "/robots.txt", "/llms.txt", "/manifest.webmanifest", "/favicon.ico", "/favicon.svg", "/apple-touch-icon.png",
  "/icon-192.png", "/icon-512.png", "/icon-maskable-512.png", "/og-image.png", "/og-image-en.png", "/og-image-uz.png",
];

const nextConfig: NextConfig = {
  // Metadata (title, canonical, hreflang, robots) goes into <head> for crawlers and link previews. Vinext streams it
  // into <body> for any user agent not on this list, and its default list leaves out Googlebot itself, so Google got
  // canonical and hreflang outside <head>, where it ignores them (SEO audit, 1 November 2026). People keep the
  // streamed metadata. Generating it only reads headers and ?lang, so the blocking render costs bots nothing.
  htmlLimitedBots: /bot|crawl|spider|slurp|Google|yandex|Bing|Lighthouse|facebookexternalhit|facebookcatalog|meta-external|WhatsApp|Telegram|Slack|Discord|Twitter|LinkedIn|vkShare|quora link preview|Yeti|ia_archiver|sogou|preview/i,
  // Vinext's "/:path*" does not match the bare "/" (and "/:path+" matches nothing), so the
  // home page gets its own rule; the two never apply to the same request.
  async headers() {
    return [
      { source: "/", headers: securityHeaders },
      { source: "/:path*", headers: securityHeaders },
      // Vinext 1.4 serves public/ files with Next.js's "public, max-age=0" (1.0 beta: max-age=3600), so the browser
      // asked again for every store logo, photo and the 15 MB OCR engine on each reuse. These files are not gated
      // by middleware and change only with a release, so they keep the hour (3 November 2026). push-sw.js and
      // anything else in public/ keep the revalidating default.
      ...publicAssetPaths.map((source) => ({ source, headers: [{ key: "Cache-Control", value: "public, max-age=3600" }] })),
    ];
  },
};

export default nextConfig;
