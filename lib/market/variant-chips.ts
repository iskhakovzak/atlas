/**
 * Option chips show their whole label (owner, 29.11.2026: "US 6.5" was cut to "US …"). The picker sizes its grid
 * columns by the longest label (`--vp-chip-ch` in app/styles/link-pages.css) and, when every size of a row carries the
 * same size system ("US 6", "US 6.5", "US 10.5"), names the system once in the heading and shows the numbers on the chips.
 */
const systemPrefix = /^(US|EU|UK)\s+(\S.*)$/;

/** The size system every label shares ("US"), or undefined when they differ, one has none, or there is only one label. */
export function commonSizePrefix(labels: readonly string[]): string | undefined {
  if (labels.length < 2) return undefined;
  const systems = labels.map((label) => systemPrefix.exec(label.trim())?.[1]);
  const first = systems[0];
  return first && systems.every((system) => system === first) ? first : undefined;
}

/** The label without the shared size system: "US 6.5" → "6.5". Labels without it stay as they are. */
export function withoutSizePrefix(label: string, prefix: string | undefined) {
  if (!prefix) return label;
  const match = systemPrefix.exec(label.trim());
  return match && match[1] === prefix ? match[2] : label;
}

/** The heading with the shared system once ("Размер · US"), unless the heading already names it. */
export function sizeHeading(heading: string, prefix: string | undefined) {
  if (!prefix || new RegExp(`(^|[^A-Za-z])${prefix}([^A-Za-z]|$)`).test(heading)) return heading;
  return `${heading} · ${prefix}`;
}

/** The longest chip label in characters, for the column width; at most 24 (a longer label wraps inside its chip). */
export function chipLength(labels: readonly string[]) {
  return Math.min(24, labels.reduce((longest, label) => Math.max(longest, [...label].length), 0));
}
