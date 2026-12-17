// Canonical ISO/IEC 15417 Code 128 Symbol Widths (Indices 0 to 106)
const CODE128_WIDTHS = [
  '212222', '222122', '222221', '121223', '121322', '131222', '122213', '122312', '132212', '221213',
  '221312', '231212', '112232', '122132', '122231', '113222', '123122', '123221', '223211', '221132',
  '221231', '213212', '223112', '312131', '311222', '321122', '321221', '312212', '322112', '322211',
  '212123', '212321', '232121', '111323', '131123', '131321', '112313', '132113', '132311', '211313',
  '231113', '231311', '112133', '112331', '132131', '113123', '113321', '133121', '313121', '211331',
  '231131', '213113', '213311', '213131', '311123', '311321', '331121', '312113', '312311', '332111',
  '314111', '221411', '431111', '111224', '111422', '121124', '121421', '141122', '141221', '112214',
  '112412', '122114', '122411', '142112', '142211', '241211', '221114', '413111', '241112', '134111',
  '111242', '121142', '121241', '114212', '124112', '124211', '411212', '421112', '421211', '212141',
  '214121', '412121', '111143', '111341', '131141', '114113', '114311', '411113', '411311', '113141',
  '114131', '311141', '411131', '211412', '211214', '211232', '2331112'
];

const CODE128_PATTERNS = CODE128_WIDTHS.map((w) => {
  let res = '';
  let isBar = true;
  for (const digit of w) {
    res += (isBar ? '1' : '0').repeat(parseInt(digit, 10));
    isBar = !isBar;
  }
  return res;
});

const PATTERN_TO_CODE128_INDEX = new Map(CODE128_PATTERNS.map((p, idx) => [p, idx]));

/**
 * Normalizes barcode/SKU/model strings cleanly for Unicode dashes, spaces, quotes,
 * full-width glyphs, and invisible zero-width characters.
 */
export function normalizeBarcodeText(text) {
  if (text === null || text === undefined) return '';
  return String(text)
    .normalize('NFKC')
    .replace(/[\u200B-\u200D\u2060\uFEFF]/g, '')
    .replace(/[\u00A0\u2000-\u200A\u202F\u205F\u3000]/g, ' ')
    .replace(/[\u2010-\u2015\u2212\uFE58\uFE63\uFF0D]/g, '-')
    .replace(/[\u2018\u2019\u201A\u201B]/g, "'")
    .replace(/[\u201C\u201D\u201E\u201F]/g, '"')
    .trim();
}

/**
 * Converts a barcode/model string into canonical printable ASCII (Code 128B 32..126)
 * so encoded bars always match the printed human-readable string.
 */
export function toCode128Text(text) {
  const normalized = normalizeBarcodeText(text);
  if (!normalized) return '';
  return normalized
    .replace(/\u20B9/g, 'Rs.')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^\x20-\x7E]/g, '');
}

/**
 * Encodes text to Code 128 Auto tokens and binary bar pattern.
 * Uses printable ASCII 32..126 (token values 0..94, avoiding DEL/FNC3 control symbol 95).
 */
export function encodeCode128(text) {
  const clean = toCode128Text(text);
  if (!clean) return { text: '', tokens: [], encoding: '' };

  const tokens = [];
  const startsWith4Digits = /^\d{4,}/.test(clean);
  let mode = startsWith4Digits ? 'C' : 'B';
  tokens.push(mode === 'C' ? 105 : 104);

  let i = 0;
  while (i < clean.length) {
    if (mode === 'B') {
      const remainingDigitsMatch = clean.slice(i).match(/^\d{4,}/);
      if (remainingDigitsMatch) {
        mode = 'C';
        tokens.push(99); // Switch to Code C
        continue;
      }
      const charCode = clean.charCodeAt(i);
      const val = charCode - 32;
      if (val >= 0 && val <= 94) {
        tokens.push(val);
      }
      i++;
    } else {
      if (i + 1 < clean.length && /^\d{2}$/.test(clean.slice(i, i + 2))) {
        const val = parseInt(clean.slice(i, i + 2), 10);
        tokens.push(val);
        i += 2;
      } else {
        mode = 'B';
        tokens.push(100); // Switch to Code B
      }
    }
  }

  let check = tokens[0];
  for (let idx = 1; idx < tokens.length; idx++) {
    check = (check + idx * tokens[idx]) % 103;
  }
  tokens.push(check);
  tokens.push(106); // STOP

  let encoding = '';
  for (const token of tokens) {
    encoding += CODE128_PATTERNS[token];
  }
  return { text: clean, tokens, encoding };
}

export function estimateCode128AutoModules(text) {
  const { encoding } = encodeCode128(text);
  return encoding.length;
}

/**
 * Decodes a binary Code 128 module string (with or without quiet-zone '0's)
 * and verifies the modulo-103 check digit. Returns null if invalid.
 */
export function decodeCode128Bars(binaryPattern) {
  if (!binaryPattern) return null;
  const firstBar = binaryPattern.indexOf('1');
  const lastBar = binaryPattern.lastIndexOf('1');
  if (firstBar === -1 || lastBar <= firstBar) return null;
  const trimmed = binaryPattern.slice(firstBar, lastBar + 1);
  if (trimmed.length < 35) return null;

  const stopBits = CODE128_PATTERNS[106];
  if (!trimmed.endsWith(stopBits)) return null;
  const body = trimmed.slice(0, trimmed.length - stopBits.length);
  if (body.length % 11 !== 0 || body.length < 22) return null;

  const symbols = [];
  for (let pos = 0; pos < body.length; pos += 11) {
    const idx = PATTERN_TO_CODE128_INDEX.get(body.slice(pos, pos + 11));
    if (idx === undefined) return null;
    symbols.push(idx);
  }

  const checkExpected = symbols[symbols.length - 1];
  const dataSymbols = symbols.slice(0, -1);
  let check = dataSymbols[0];
  for (let idx = 1; idx < dataSymbols.length; idx++) {
    check = (check + idx * dataSymbols[idx]) % 103;
  }
  if (check !== checkExpected) return null;

  let mode = dataSymbols[0] === 105 ? 'C' : (dataSymbols[0] === 104 ? 'B' : (dataSymbols[0] === 103 ? 'A' : null));
  if (!mode) return null;

  let out = '';
  for (let idx = 1; idx < dataSymbols.length; idx++) {
    const sym = dataSymbols[idx];
    if (sym === 99) { mode = 'C'; continue; }
    if (sym === 100 && mode !== 'B') { mode = 'B'; continue; }
    if (sym === 101 && mode !== 'A') { mode = 'A'; continue; }
    if (mode === 'C') {
      if (sym < 0 || sym > 99) return null;
      out += String(sym).padStart(2, '0');
    } else if (mode === 'B') {
      if (sym >= 0 && sym <= 94) {
        out += String.fromCharCode(sym + 32);
      } else {
        return null;
      }
    } else if (mode === 'A') {
      if (sym >= 0 && sym <= 63) {
        out += String.fromCharCode(sym + 32);
      } else if (sym >= 64 && sym <= 95) {
        out += String.fromCharCode(sym - 64);
      } else {
        return null;
      }
    }
  }
  return out;
}

/**
 * Generates an ISO/IEC 15417 compliant Code 128 Auto SVG barcode.
 * Uses Code Set C for digits to compress bar density by up to 40% for laser/CCD scanners.
 * Includes a pure white quiet-zone background and crispEdges styling for instant hardware scanner recognition.
 */
export function generateCode128SVG(text, options = {}) {
  const { encoding } = encodeCode128(text);
  if (!encoding) return '';

  const height = options.height || 50;
  const quietZone = options.quietZone !== undefined ? options.quietZone : 12;
  const bwr = Math.max(0, Math.min(0.45, Number(options.barWidthReduction) || 0));
  const totalModules = encoding.length + (quietZone * 2);

  let rects = `<rect width="${totalModules}" height="${height}" fill="#ffffff" />`;
  let currentX = quietZone;
  let inBar = false;
  let barStart = 0;

  const pushBarRect = (start, rawWidth) => {
    const padX = bwr > 0 ? Number((bwr / 2).toFixed(3)) : 0;
    const adjustedW = bwr > 0 ? Number(Math.max(0.55, rawWidth - bwr).toFixed(3)) : rawWidth;
    const adjustedX = bwr > 0 ? Number((start + padX).toFixed(3)) : start;
    rects += `<rect x="${adjustedX}" y="0" width="${adjustedW}" height="${height}" fill="#000000" stroke="none" shape-rendering="crispEdges" />`;
  };

  for (let i = 0; i < encoding.length; i++) {
    if (encoding[i] === '1') {
      if (!inBar) {
        inBar = true;
        barStart = currentX;
      }
    } else {
      if (inBar) {
        pushBarRect(barStart, currentX - barStart);
        inBar = false;
      }
    }
    currentX += 1;
  }
  if (inBar) {
    pushBarRect(barStart, currentX - barStart);
  }

  const preserveAspectRatio = options.preserveAspectRatio || 'xMidYMid meet';
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${totalModules} ${height}" width="100%" height="100%" preserveAspectRatio="${preserveAspectRatio}" shape-rendering="crispEdges">${rects}</svg>`;
}

export default generateCode128SVG;
