import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  // Override default ignores of eslint-config-next.
  globalIgnores([
    // Default ignores of eslint-config-next:
    ".next/**",
    "out/**",
    "build/**",
    "dist/**",
    "outputs/**",
    "output/**",
    ".playwright-cli/**",
    "work/**",
    // The in-browser OCR engine copied from node_modules (scripts/copy-ocr-assets.mjs).
    "public/ocr/**",
    "next-env.d.ts",
    // The Capacitor shell (mobile/) has its own package and generated native projects.
    "mobile/**",
  ]),
  {
    rules: {
      // New in eslint-config-next 16.4 (3 November 2026 upgrade). Atlas's window.location.assign() calls are deliberate
      // full-page loads (sign-out, after sign-in, cart merge, link order, native shell); switching them to router.push
      // changes behaviour, so the rule stays off until each call site is reviewed (TODO.md).
      "@next/next/no-location-assign-relative-destination": "off",
    },
  },
  {
    files: ["components/ui/**/*.{ts,tsx}"],
    rules: {
      // These files are vendored verbatim from shadcn@4.17.0. Keep the
      // registry source intact while applying the stricter rules to Site code.
      "@typescript-eslint/no-unused-vars": "off",
      "react-hooks/purity": "off",
      "react-hooks/set-state-in-effect": "off",
    },
  },
]);

export default eslintConfig;
