// Prints the @font-face descriptors that make a local fallback font occupy the
// same space as a web font, so text does not move when the web font loads.
//
// Usage: node scripts/font-fallback-metrics.mjs <web-font.ttf> <fallback.ttf|.ttc>...
//
// Inputs are TrueType files or collections (the first face of a collection is
// read). The web font is the static Regular TTF from the same upstream release
// as the WOFF2 in app/fonts. No dependencies.

import { readFileSync } from "node:fs";

// Relative frequency of each character in English text, space included.
// Both fonts are measured with the same weights, so only the ratio matters.
const FREQUENCY = {
  " ": 18.3,
  e: 10.38,
  t: 7.4,
  a: 6.67,
  o: 6.13,
  i: 5.69,
  n: 5.51,
  s: 5.17,
  h: 4.98,
  r: 4.89,
  d: 3.47,
  l: 3.29,
  c: 2.27,
  u: 2.25,
  m: 1.97,
  w: 1.93,
  f: 1.82,
  g: 1.65,
  y: 1.61,
  p: 1.58,
  b: 1.22,
  v: 0.8,
  k: 0.63,
  j: 0.13,
  x: 0.12,
  q: 0.08,
  z: 0.06,
};

function readTables(buffer) {
  // A collection starts with "ttcf"; its first face offset is at byte 12.
  const start = buffer.toString("latin1", 0, 4) === "ttcf" ? buffer.readUInt32BE(12) : 0;
  const count = buffer.readUInt16BE(start + 4);
  const tables = new Map();
  for (let i = 0; i < count; i++) {
    const record = start + 12 + i * 16;
    const tag = buffer.toString("latin1", record, record + 4);
    tables.set(tag, buffer.readUInt32BE(record + 8));
  }
  return tables;
}

// Returns a function from code point to glyph id, from a format 4 or 12 cmap.
function readCmap(buffer, cmap) {
  const subtables = [];
  for (let i = 0; i < buffer.readUInt16BE(cmap + 2); i++) {
    const offset = cmap + buffer.readUInt32BE(cmap + 4 + i * 8 + 4);
    subtables.push({ offset, format: buffer.readUInt16BE(offset) });
  }
  const table = subtables.find((s) => s.format === 12) ?? subtables.find((s) => s.format === 4);
  if (!table) throw new Error("no format 4 or 12 cmap subtable");
  const at = table.offset;

  if (table.format === 12) {
    const groups = buffer.readUInt32BE(at + 12);
    return (code) => {
      for (let g = 0; g < groups; g++) {
        const group = at + 16 + g * 12;
        const first = buffer.readUInt32BE(group);
        if (code >= first && code <= buffer.readUInt32BE(group + 4)) {
          return buffer.readUInt32BE(group + 8) + (code - first);
        }
      }
      return 0;
    };
  }

  const segments = buffer.readUInt16BE(at + 6) / 2;
  const ends = at + 14;
  const starts = ends + segments * 2 + 2;
  const deltas = starts + segments * 2;
  const rangeOffsets = deltas + segments * 2;
  return (code) => {
    for (let s = 0; s < segments; s++) {
      if (code > buffer.readUInt16BE(ends + s * 2)) continue;
      const first = buffer.readUInt16BE(starts + s * 2);
      if (code < first) return 0;
      const delta = buffer.readInt16BE(deltas + s * 2);
      const rangeOffset = buffer.readUInt16BE(rangeOffsets + s * 2);
      if (rangeOffset === 0) return (code + delta) & 0xffff;
      const glyph = buffer.readUInt16BE(rangeOffsets + s * 2 + rangeOffset + (code - first) * 2);
      return glyph === 0 ? 0 : (glyph + delta) & 0xffff;
    }
    return 0;
  };
}

function measure(path) {
  const buffer = readFileSync(path);
  const tables = readTables(buffer);
  const head = tables.get("head");
  const hhea = tables.get("hhea");
  const os2 = tables.get("OS/2");
  const hmtx = tables.get("hmtx");

  const unitsPerEm = buffer.readUInt16BE(head + 18);
  const longMetrics = buffer.readUInt16BE(hhea + 34);
  // Browsers use the OS/2 typographic values only when USE_TYPO_METRICS is set.
  const useTypo = (buffer.readUInt16BE(os2 + 62) & 0x80) !== 0;
  const ascent = useTypo ? buffer.readInt16BE(os2 + 68) : buffer.readInt16BE(hhea + 4);
  const descent = useTypo ? buffer.readInt16BE(os2 + 70) : buffer.readInt16BE(hhea + 6);
  const lineGap = useTypo ? buffer.readInt16BE(os2 + 72) : buffer.readInt16BE(hhea + 8);

  const glyphFor = readCmap(buffer, tables.get("cmap"));
  const advance = (glyph) => buffer.readUInt16BE(hmtx + Math.min(glyph, longMetrics - 1) * 4);

  let weighted = 0;
  let total = 0;
  for (const [character, weight] of Object.entries(FREQUENCY)) {
    weighted += advance(glyphFor(character.codePointAt(0))) * weight;
    total += weight;
  }
  return { unitsPerEm, ascent, descent, lineGap, averageWidth: weighted / total / unitsPerEm };
}

const percent = (value) => `${(value * 100).toFixed(2)}%`;

const [webPath, ...fallbackPaths] = process.argv.slice(2);
if (!webPath || fallbackPaths.length === 0) {
  console.error("usage: font-fallback-metrics.mjs <web-font.ttf> <fallback.ttf|.ttc>...");
  process.exit(1);
}

const web = measure(webPath);
console.log(`${webPath}`);
console.log(
  `  unitsPerEm ${web.unitsPerEm}, ascent ${web.ascent}, descent ${web.descent}, lineGap ${web.lineGap}, average width ${web.averageWidth.toFixed(4)} em`,
);
for (const fallbackPath of fallbackPaths) {
  const fallback = measure(fallbackPath);
  const sizeAdjust = web.averageWidth / fallback.averageWidth;
  console.log(`fallback ${fallbackPath} (average width ${fallback.averageWidth.toFixed(4)} em)`);
  console.log(`  size-adjust: ${percent(sizeAdjust)};`);
  console.log(`  ascent-override: ${percent(web.ascent / web.unitsPerEm / sizeAdjust)};`);
  console.log(
    `  descent-override: ${percent(Math.abs(web.descent) / web.unitsPerEm / sizeAdjust)};`,
  );
  console.log(`  line-gap-override: ${percent(web.lineGap / web.unitsPerEm / sizeAdjust)};`);
}
