import { ARROW_PATH, ARROW_WIDTH, WORD_PATH } from '../scripts/brand-mark.mjs';

// The word and arrow of the mark as outlines (scripts/brand-mark.mjs: Manrope 800 and ↗, as in the header and the app
// icon), drawn once and shown three times. Outlines, not text: at 0.25–0.34 Mpx a text watermark was the page's
// "largest contentful paint" on wide screens (Lighthouse could not even name it), so the desktop LCP waited for a 3.5 %
// decoration instead of the headline (field p75 3.4 s against FCP 1.7 s, 10.12.2026). An inline SVG is not a candidate.
const markBox = '0 -80 573 240.5';

/**
 * Site-wide decoration behind the pages (owner, 7.10.2026: "effects where there is room, quiet on phones",
 * "a few diagonal watermarks"): soft glows of the brand green, mint and warm gold, and a few large tilted Atlas
 * wordmarks. Under everything (z-index -1 in the root stacking context, app/ambient.css), so it shows only
 * in empty space between cards. Purely decorative: aria-hidden, no pointer events, still with reduced motion.
 * Since 1.11.2026 (direction A) it shows only behind the first screen of the home page; working pages are flat.
 */
export function AmbientBackdrop() {
  return <div className="ambient" aria-hidden="true">
    <span className="ambient-glow ambient-glow-1" />
    <span className="ambient-glow ambient-glow-2" />
    <span className="ambient-glow ambient-glow-3" />
    <svg className="ambient-defs"><symbol id="ambient-word"><path d={WORD_PATH} fill="currentColor" /><path d={ARROW_PATH} fill="none" stroke="currentColor" strokeWidth={ARROW_WIDTH} strokeLinecap="round" strokeLinejoin="round" /></symbol></svg>
    {[1, 2, 3].map(n => <svg key={n} className={`ambient-mark ambient-mark-${n}`} viewBox={markBox}><use href="#ambient-word" /></svg>)}
  </div>;
}
