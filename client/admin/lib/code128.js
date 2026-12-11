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

/**
 * Generates an ISO/IEC 15417 compliant Code 128 Auto SVG barcode.
 * Uses Code Set C for digits to compress bar density by up to 40% for laser/CCD scanners.
 * Includes a pure white quiet-zone background and crispEdges styling for instant hardware scanner recognition.
 */
export function generateCode128SVG(text, options = {}) {
  if (!text) return '';
  const clean = String(text).trim();
  const tokens = [];

  // Code 128 Auto: Start with Code C (105) if beginning with 4+ digits, else Code B (104)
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
      if (val >= 0 && val <= 95) {
        tokens.push(val);
      }
      i++;
    } else {
      // Mode C: encode pairs of digits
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

  // Check digit calculation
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

  const height = options.height || 50;
  const quietZone = options.quietZone !== undefined ? options.quietZone : 12;
  const totalModules = encoding.length + (quietZone * 2);

  let rects = `<rect width="${totalModules}" height="${height}" fill="#ffffff" />`;
  let currentX = quietZone;
  let inBar = false;
  let barStart = 0;

  for (let i = 0; i < encoding.length; i++) {
    if (encoding[i] === '1') {
      if (!inBar) {
        inBar = true;
        barStart = currentX;
      }
    } else {
      if (inBar) {
        const barW = currentX - barStart;
        rects += `<rect x="${barStart}" y="0" width="${barW}" height="${height}" fill="#000000" stroke="none" shape-rendering="crispEdges" />`;
        inBar = false;
      }
    }
    currentX += 1;
  }
  if (inBar) {
    const barW = currentX - barStart;
    rects += `<rect x="${barStart}" y="0" width="${barW}" height="${height}" fill="#000000" stroke="none" shape-rendering="crispEdges" />`;
  }

  const preserveAspectRatio = options.preserveAspectRatio || 'xMidYMid meet';
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${totalModules} ${height}" width="100%" height="100%" preserveAspectRatio="${preserveAspectRatio}" shape-rendering="crispEdges">${rects}</svg>`;
}

export default generateCode128SVG;
