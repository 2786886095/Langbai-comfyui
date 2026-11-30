import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

function parseHex(hex) {
  const m = hex.trim().match(/^#([0-9a-f]{6})$/i);
  if (!m) throw new Error(`Expected 6-digit hex, got: ${hex}`);
  const raw = Number.parseInt(m[1], 16);
  return { r: (raw >> 16) & 255, g: (raw >> 8) & 255, b: raw & 255 };
}

function channel(v) {
  const n = v / 255;
  return n <= 0.03928 ? n / 12.92 : ((n + 0.055) / 1.055) ** 2.4;
}

function luminance(c) {
  return 0.2126 * channel(c.r) + 0.7152 * channel(c.g) + 0.0722 * channel(c.b);
}

function contrast(a, b) {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

function extractBlock(css, selectorRegex) {
  const m = css.match(selectorRegex);
  assert.ok(m, `Missing CSS block matching ${selectorRegex}`);
  const vars = {};
  for (const match of m[1].matchAll(/--([a-z0-9-]+)\s*:\s*([^;]+);/gi)) {
    vars[match[1]] = match[2].trim();
  }
  return vars;
}

const css = fs.readFileSync(path.resolve(import.meta.dirname, '../src/index.css'), 'utf-8');

test('Dark theme meets strict WCAG contrast and calm eye-comfort luminance standards', () => {
  const dark = extractBlock(css, /\.dark\s*\{([^{}]*)\}/);
  const panel = parseHex(dark['bg-panel']);
  const primary = parseHex(dark['text-primary']);
  const secondary = parseHex(dark['text-secondary']);
  const muted = parseHex(dark['text-muted']);

  // Keep primary text calm (never harsh #FFFFFF glare)
  assert.ok(primary.r < 245 && primary.g < 245 && primary.b < 250, 'Primary dark text should avoid #FFF glare');
  assert.ok(contrast(primary, panel) >= 10, `Primary contrast too low: ${contrast(primary, panel).toFixed(2)}`);
  assert.ok(contrast(secondary, panel) >= 6.5, `Secondary contrast too low: ${contrast(secondary, panel).toFixed(2)}`);
  assert.ok(contrast(muted, panel) >= 4.0, `Muted contrast too low: ${contrast(muted, panel).toFixed(2)}`);
});

test('Light theme meets strict WCAG contrast standards', () => {
  const light = extractBlock(css, /:root\s*\{([^{}]*)\}/);
  const panel = parseHex(light['bg-panel']);
  const primary = parseHex(light['text-primary']);
  const secondary = parseHex(light['text-secondary']);
  const muted = parseHex(light['text-muted']);

  assert.ok(contrast(primary, panel) >= 12, `Light primary contrast too low: ${contrast(primary, panel).toFixed(2)}`);
  assert.ok(contrast(secondary, panel) >= 7, `Light secondary contrast too low: ${contrast(secondary, panel).toFixed(2)}`);
  assert.ok(contrast(muted, panel) >= 4.5, `Light muted contrast too low: ${contrast(muted, panel).toFixed(2)}`);
});
