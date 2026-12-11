// DESIGN.md (the design system for agents, format of VoltAgent/awesome-design-md) repeats app/tokens.css in words:
// these tests keep its numbers equal to the stylesheet, and keep new CSS on the tokens (11.12.2026).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const norm = (hex) => {
  const value = hex.toLowerCase();
  return value.length === 4 ? '#' + [...value.slice(1)].map((c) => c + c).join('') : value;
};

/** The front matter's flat groups: `group:` then two-space `key: value` lines (quotes dropped). */
function frontMatter(markdown) {
  const match = /^---\r?\n([\s\S]*?)\r?\n---\r?\n/.exec(markdown);
  assert.ok(match, 'DESIGN.md starts with a front matter block');
  const groups = {};
  let group = null;
  for (const line of match[1].split(/\r?\n/)) {
    const top = /^([a-z][a-z-]*):\s*$/.exec(line);
    if (top) { group = groups[top[1]] = {}; continue; }
    if (/^[a-z]/.test(line)) { group = null; continue; }
    const entry = /^ {2}"?([a-z0-9-]+)"?:\s*(.+)$/.exec(line);
    if (group && entry) group[entry[1]] = entry[2].replace(/^"(.*)"$/, '$1');
  }
  return groups;
}

/** Custom properties of the first block opening with `selector {` that defines `--bg` (the role blocks). */
function block(css, selector, marker) {
  let from = 0;
  for (;;) {
    const at = css.indexOf(selector + ' {', from);
    assert.notEqual(at, -1, `${selector} block with ${marker}`);
    const end = css.indexOf('\n}', at);
    const body = css.slice(at, end);
    if (body.includes(marker)) return Object.fromEntries([...body.matchAll(/(--[a-z0-9-]+):\s*([^;]+);/g)].map((m) => [m[1], m[2].trim()]));
    from = end;
  }
}

const tokens = read('app/tokens.css');
const palette = block(tokens, ':root', '--c-canvas');
const light = block(tokens, ':root', '--bg: var(--c-canvas)');
const dark = block(tokens, ':root[data-theme="dark"]', '--bg:');
const resolve = (value) => {
  const ref = /^var\((--c-[a-z0-9-]+)\)$/.exec(value);
  return norm(ref ? palette[ref[1]] : value);
};
const design = frontMatter(read('DESIGN.md'));

test('DESIGN.md colours are the light and dark roles of app/tokens.css', () => {
  assert.ok(Object.keys(design.colors).length >= 20);
  for (const [name, hex] of Object.entries(design.colors)) {
    assert.ok(light['--' + name], `--${name} is a light role`);
    assert.equal(norm(hex), resolve(light['--' + name]), `colors.${name}`);
  }
  for (const [name, hex] of Object.entries(design['colors-dark'])) {
    const value = dark['--' + name] ?? light['--' + name];
    assert.ok(value, `--${name} is a role`);
    assert.equal(norm(hex), resolve(value), `colors-dark.${name}`);
  }
});

test('DESIGN.md radii, spacing and control heights are the token values', () => {
  for (const [name, value] of Object.entries(design.rounded)) assert.equal(value, light['--r-' + name], `rounded.${name}`);
  for (const [name, value] of Object.entries(design.spacing)) if (/^\d+$/.test(name)) assert.equal(value, light['--space-' + name], `spacing.${name}`);
  const heights = Object.fromEntries([...tokens.matchAll(/--h-(sm|md|lg):\s*([^;]+);/g)].map((m) => [m[1], m[2].trim()]));
  for (const [name, value] of Object.entries(design.heights)) assert.equal(value, heights[name], `heights.${name}`);
  assert.match(tokens, /--fw-heavy: 750;/);
  assert.match(read('DESIGN.md'), /fontWeight: 750/);
});

// Colour literals outside app/tokens.css, comments aside, white and black allowed: older layers that predate the tokens.
// 681 on 11.12.2026; 668 after the notices moved onto roles. The number may only go down — lower it when a cleanup removes some.
const offTokenBaseline = 668;

test('new CSS takes its colours from the tokens (DESIGN.md), so the off-token literals never grow', () => {
  const known = new Set([...tokens.matchAll(/#[0-9a-fA-F]{3,8}\b/g)].map((m) => norm(m[0])));
  known.add('#ffffff'); known.add('#000000');
  const files = [
    ...readdirSync(new URL('../app', import.meta.url)).filter((f) => f.endsWith('.css')).map((f) => 'app/' + f),
    ...readdirSync(new URL('../app/styles', import.meta.url)).filter((f) => f.endsWith('.css')).map((f) => 'app/styles/' + f),
  ].filter((f) => f !== 'app/tokens.css');
  let count = 0;
  const offenders = new Map();
  for (const file of files) {
    const css = read(file).replace(/\/\*[\s\S]*?\*\//g, '');
    for (const m of css.matchAll(/#[0-9a-fA-F]{3,8}\b/g)) {
      if (known.has(norm(m[0]))) continue;
      count++;
      offenders.set(file, (offenders.get(file) ?? 0) + 1);
    }
  }
  assert.ok(count <= offTokenBaseline,
    `${count} colour literals outside app/tokens.css (was ${offTokenBaseline}). Use a role from DESIGN.md / app/tokens.css; a colour that is truly new goes into tokens.css and DESIGN.md. Per file: ${JSON.stringify(Object.fromEntries(offenders))}`);
});

test('agents are pointed at DESIGN.md before UI work', () => {
  assert.match(read('AGENTS.md'), /DESIGN\.md/);
});
