/**
 * Pure color helpers for sampling variant colors & dominant palettes from product photos.
 */
export function rgbToHex(r, g, b) {
  const clamp = (n) => Math.max(0, Math.min(255, Math.round(Number(n) || 0)));
  return (
    '#' +
    [clamp(r), clamp(g), clamp(b)]
      .map((x) => x.toString(16).padStart(2, '0'))
      .join('')
      .toUpperCase()
  );
}

const REFERENCE_COLORS = [
  ['Black', [18, 18, 22]],
  ['Charcoal', [55, 65, 81]],
  ['Slate Grey', [100, 116, 139]],
  ['Silver', [188, 194, 204]],
  ['White', [248, 250, 252]],
  ['Cream', [244, 236, 218]],
  ['Warm Beige', [214, 191, 162]],
  ['Tan', [188, 138, 95]],
  ['Camel', [168, 114, 68]],
  ['Chocolate Brown', [92, 54, 34]],
  ['Maroon', [122, 31, 43]],
  ['Crimson Red', [190, 32, 46]],
  ['Coral', [236, 102, 82]],
  ['Rust', [176, 74, 42]],
  ['Mustard Yellow', [214, 162, 38]],
  ['Gold', [212, 175, 55]],
  ['Champagne', [228, 210, 175]],
  ['Olive Green', [96, 112, 56]],
  ['Emerald Green', [16, 120, 76]],
  ['Sage Green', [132, 158, 136]],
  ['Teal', [18, 124, 130]],
  ['Sky Blue', [106, 178, 224]],
  ['Royal Blue', [34, 86, 186]],
  ['Navy Blue', [24, 42, 86]],
  ['Lavender', [168, 148, 206]],
  ['Purple', [118, 56, 158]],
  ['Rose Pink', [216, 122, 146]],
  ['Blush Pink', [240, 194, 202]],
  ['Hot Pink', [218, 56, 132]]
];

export function suggestColorNameFromHex(hex) {
  const clean = String(hex || '').replace('#', '').trim();
  if (!/^[0-9a-fA-F]{6}$/.test(clean)) return '';
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);

  let bestName = '';
  let bestDist = Infinity;
  for (const [name, [rr, rg, rb]] of REFERENCE_COLORS) {
    const dist = (r - rr) ** 2 + (g - rg) ** 2 + (b - rb) ** 2;
    if (dist < bestDist) {
      bestDist = dist;
      bestName = name;
    }
  }
  return bestName;
}

/**
 * Extract up to `maxColors` well-separated representative hex colors from flat RGBA pixel data.
 */
export function extractDominantColorsFromRgba(data, maxColors = 8) {
  if (!data || data.length < 4) return [];
  const buckets = new Map();
  const totalPixels = Math.floor(data.length / 4);
  const step = Math.max(1, Math.floor(totalPixels / 2500));

  for (let p = 0; p < totalPixels; p += step) {
    const idx = p * 4;
    const r = data[idx];
    const g = data[idx + 1];
    const b = data[idx + 2];
    const a = data[idx + 3];
    if (a < 180) continue;
    // De-emphasize near-pure studio white background
    if (r > 246 && g > 246 && b > 246) continue;

    const qr = Math.min(255, Math.round(r / 24) * 24);
    const qg = Math.min(255, Math.round(g / 24) * 24);
    const qb = Math.min(255, Math.round(b / 24) * 24);
    const key = `${qr},${qg},${qb}`;
    const existing = buckets.get(key);
    if (existing) {
      existing.count++;
      existing.rSum += r;
      existing.gSum += g;
      existing.bSum += b;
    } else {
      buckets.set(key, { count: 1, rSum: r, gSum: g, bSum: b });
    }
  }

  const sorted = Array.from(buckets.values()).sort((a, b) => b.count - a.count);
  const picked = [];
  for (const entry of sorted) {
    const r = Math.round(entry.rSum / entry.count);
    const g = Math.round(entry.gSum / entry.count);
    const b = Math.round(entry.bSum / entry.count);
    const tooClose = picked.some((c) => ((c.r - r) ** 2 + (c.g - g) ** 2 + (c.b - b) ** 2) < 1600);
    if (tooClose) continue;
    picked.push({ r, g, b, hex: rgbToHex(r, g, b) });
    if (picked.length >= maxColors) break;
  }

  return picked.map((p) => p.hex);
}
