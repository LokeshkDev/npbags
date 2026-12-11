// NPGrand jewellery barcode tag engine — 80mm x 12mm, W/O folding, 3mm tail, 1-up.
// Single source of truth for the browser (HTML) print, the raw TSPL (TSC TE244)
// print and the on-screen preview. Replaces the old folded-dumbbell engine.
import { generateCode128SVG } from './code128.js';

export const JEWELLERY = {
  widthMm: 80,
  heightMm: 12,
  bodyWidthMm: 50, // physical printable rectangular body before rat-tail neck
  tailMm: 30, // physical narrowed rat-tail clasp (80 - 50)
  gapMm: 3,
  barcodeZoneMm: 29.5, // barcode + human code stays safely inside left 30mm
  dividerMm: 0.3,
  detailsZoneMm: 20.2, // 29.5 + 0.3 + 20.2 = 50mm printable body
  contentWidthMm: 50,
  defaultTopMarginMm: 1.5
};

const DOTS_PER_MM = 8; // TSC TE244 = 203 DPI
const CONTENT_TOP_MAX_DOTS = Math.round(6 * DOTS_PER_MM);

function clamp(value, min, max, fallback) {
  const n = Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, n));
}

function firstNonEmpty(...values) {
  for (const value of values) {
    if (value !== null && value !== undefined && value !== '') return value;
  }
  return null;
}

function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function formatMoney(value, fallback = '') {
  if (value === null || value === undefined || value === '') return fallback;
  const num = Number(value);
  if (!Number.isFinite(num)) return String(value).replace(/₹/g, '').trim();
  return num.toLocaleString('en-IN');
}

/** Resolve the printable fields for one jewellery tag. */
export function getJewelleryFields(item, options = {}) {
  const barcode = String(firstNonEmpty(item?.barcode, item?.code, item?.sku, '') ?? '').trim();
  const mrpRaw = firstNonEmpty(
    item?.mrp,
    item?.variant_mrp,
    item?.catalog_mrp,
    item?.price,
    item?.sale_price,
    ''
  );
  const mrp = formatMoney(mrpRaw, '');
  const productName = String(
    firstNonEmpty(item?.product_name, item?.name, item?.title, item?.item_name, '') ?? ''
  ).trim();
  const arrivalCode = String(
    firstNonEmpty(
      item?.purchase_rate_alias,
      item?.rate_alias,
      item?.alias,
      options?.arrivalCode,
      ''
    ) ?? ''
  ).trim();
  return { barcode, mrp, productName, arrivalCode };
}

function buildMetaLine(fields, maxChars = 34) {
  const combined = [fields.productName, fields.arrivalCode].filter(Boolean).join(' ').trim();
  return combined.length > maxChars ? combined.slice(0, maxChars) : combined;
}

function estimateCode128AutoModules(text) {
  const clean = String(text || '').trim();
  if (!clean) return 0;
  let mode = /^\d{4,}/.test(clean) ? 'C' : 'B';
  let symbols = 1; // start
  let i = 0;
  while (i < clean.length) {
    if (mode === 'B') {
      if (/^\d{4,}/.test(clean.slice(i))) {
        mode = 'C';
        symbols += 1;
        continue;
      }
      symbols += 1;
      i += 1;
    } else if (i + 1 < clean.length && /^\d{2}$/.test(clean.slice(i, i + 2))) {
      symbols += 1;
      i += 2;
    } else {
      mode = 'B';
      symbols += 1;
    }
  }
  symbols += 2; // checksum + stop
  return symbols * 11 + 2;
}

/** Shared tag CSS. Used by both the print document and the live preview. */
export const JEWELLERY_TAG_CSS = `
.npg-jewel-tag {
  display: flex;
  flex-direction: row;
  align-items: stretch;
  width: ${JEWELLERY.widthMm}mm;
  height: ${JEWELLERY.heightMm}mm;
  overflow: hidden;
  background: transparent;
  color: #000000;
  font-family: Arial, Helvetica, sans-serif;
  font-weight: 700;
  box-sizing: border-box;
}
.npg-jewel-tag * { box-sizing: border-box; }
.npg-jewel-barcode-zone {
  flex: 0 0 ${JEWELLERY.barcodeZoneMm}mm;
  width: ${JEWELLERY.barcodeZoneMm}mm;
  height: 100%;
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  justify-content: flex-start;
  padding: 1.5mm 1.3mm 0.8mm 1.25mm;
  overflow: hidden;
}
.npg-jewel-bars {
  flex: 0 0 auto;
  width: 100%;
  height: 5.5mm;
  display: flex;
  align-items: center;
  justify-content: flex-start;
}
.npg-jewel-bars svg {
  width: 100% !important;
  height: 100% !important;
  display: block;
}
.npg-jewel-bars svg rect {
  stroke: none !important;
  shape-rendering: crispEdges !important;
}
.npg-jewel-info-row {
  flex: 0 0 auto;
  width: 100%;
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 0.8mm;
  margin-top: 0.45mm;
  overflow: hidden;
}
.npg-jewel-human {
  flex: 0 0 auto;
  font-family: 'Courier New', Courier, monospace;
  font-size: 4.6pt;
  font-weight: 800;
  letter-spacing: 0;
  line-height: 1;
  white-space: nowrap;
}
.npg-jewel-alias {
  flex: 1 1 auto;
  min-width: 0;
  font-family: Arial, Helvetica, sans-serif;
  font-size: 4.3pt;
  font-weight: 800;
  letter-spacing: -0.15px;
  line-height: 1;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  text-align: right;
}
.npg-jewel-divider {
  flex: 0 0 0.4mm;
  width: 0;
  border-left: 0.4mm solid #000000;
  background: transparent;
  align-self: stretch;
  margin: 1.5mm 0 3.0mm 0;
}
.npg-jewel-details {
  flex: 0 0 ${JEWELLERY.detailsZoneMm}mm;
  width: ${JEWELLERY.detailsZoneMm}mm;
  min-width: 0;
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  justify-content: flex-start;
  padding: 1.5mm 1mm 0.8mm 1mm;
  overflow: hidden;
}
.npg-jewel-mrp {
  font-size: 7.4pt;
  font-weight: 900;
  line-height: 1;
  letter-spacing: -0.2px;
  white-space: nowrap;
}
.npg-jewel-meta {
  font-size: 4.8pt;
  font-weight: 800;
  line-height: 1.15;
  white-space: normal;
  word-break: break-word;
  overflow: hidden;
  max-height: 3.6mm;
  max-width: 100%;
  margin-top: 0.6mm;
}
.npg-jewel-tail {
  flex: 0 0 ${JEWELLERY.tailMm}mm;
  width: ${JEWELLERY.tailMm}mm;
  height: 100%;
  background: transparent;
}
`;

/**
 * Render one tag's inner HTML. Safe to drop into the print document or a preview.
 */
export function renderJewelleryStickerHTML(item, options = {}) {
  const fields = getJewelleryFields(item, options);
  const svgHtml = generateCode128SVG(fields.barcode || 'NO BARCODE', {
    height: 24,
    quietZone: 2,
    preserveAspectRatio: 'xMinYMid meet'
  });
  const offsetX = Number.isFinite(Number(options.offsetX)) ? Number(options.offsetX) : 0;
  const offsetY = Number.isFinite(Number(options.offsetY)) ? Number(options.offsetY) : 0;
  const hasExplicitTop = options.topMarginMm !== undefined && options.topMarginMm !== null && Number.isFinite(Number(options.topMarginMm));
  const topMarginMm = hasExplicitTop
    ? clamp(options.topMarginMm, 0, 3, JEWELLERY.defaultTopMarginMm)
    : JEWELLERY.defaultTopMarginMm;
  const topPadAttr = hasExplicitTop ? ` style="padding-top:${topMarginMm}mm;"` : '';
  const divBottomMm = Math.max(0.5, Number((JEWELLERY.heightMm - topMarginMm - 7.5).toFixed(2)));
  const dividerStyleAttr = hasExplicitTop ? ` style="margin:${topMarginMm}mm 0 ${divBottomMm}mm 0;"` : '';
  const nudgeStyle = offsetX !== 0 || offsetY !== 0
    ? ` style="transform:translate(${offsetX}mm,${offsetY}mm);"`
    : '';

  const aliasText = fields.arrivalCode ? String(fields.arrivalCode).trim().slice(0, 18) : '';
  const aliasStyleAttr = aliasText.length >= 11 ? ' style="font-size:3.8pt;"' : '';
  const arrivalHtml = aliasText
    ? `<span class="npg-jewel-alias"${aliasStyleAttr}>${escapeHtml(aliasText)}</span>`
    : '';

  const productTitle = String(fields.productName || '').trim().slice(0, 34);
  const metaHtml = productTitle
    ? (productTitle.length <= 17
        ? `<div class="npg-jewel-meta">${escapeHtml(productTitle)}</div>`
        : `<div class="npg-jewel-meta">${escapeHtml(productTitle.slice(0, 17).trim())}<br>${escapeHtml(productTitle.slice(17, 34).trim())}</div>`)
    : '';

  return `
    <div class="npg-jewel-tag"${nudgeStyle}>
      <div class="npg-jewel-barcode-zone"${topPadAttr}>
        <div class="npg-jewel-bars">${svgHtml}</div>
        <div class="npg-jewel-info-row">
          <span class="npg-jewel-human">${escapeHtml(fields.barcode)}</span>
          ${arrivalHtml}
        </div>
      </div>
      <div class="npg-jewel-divider"${dividerStyleAttr}></div>
      <div class="npg-jewel-details"${topPadAttr}>
        <div class="npg-jewel-mrp">MRP:&#8377;${escapeHtml(fields.mrp)}</div>
        ${metaHtml}
      </div>
      <div class="npg-jewel-tail"></div>
    </div>
  `;
}

function expandCopies(list, copiesPerItem) {
  const out = [];
  list.forEach((item) => {
    const requested = parseInt(item?.copies ?? copiesPerItem, 10);
    const copies = Math.max(1, Number.isFinite(requested) ? requested : 1);
    for (let c = 0; c < copies; c += 1) out.push(item);
  });
  return out;
}

/**
 * Build the full browser-print HTML document (one @page 80mm x 12mm per tag).
 */
export function buildJewelleryPrintHtml(items, copiesPerItem = 1, options = {}) {
  const list = Array.isArray(items) ? items.filter(Boolean) : (items ? [items] : []);
  const unit = expandCopies(list, copiesPerItem);
  if (unit.length === 0) {
    return '<!DOCTYPE html><html><body>No barcodes to print.</body></html>';
  }

  const gapMm = clamp(options.gapMm, -6, 6, JEWELLERY.gapMm);
  const useContinuousStrip = unit.length > 1 && options.rollFeedMode === 'strip';

  if (useContinuousStrip) {
    // Render multi-tag batches on one continuous strip page so Windows print drivers
    // do not pad each label up to a 1-inch (~25.4mm) minimum per-page break.
    const pitchMm = Math.max(6, Number((JEWELLERY.heightMm + gapMm).toFixed(2)));
    const stripHeightMm = Number((JEWELLERY.heightMm + (unit.length - 1) * pitchMm).toFixed(2));
    const slots = unit
      .map((item, idx) => `<div class="npg-jewel-strip-slot" style="top:${(idx * pitchMm).toFixed(2)}mm;">${renderJewelleryStickerHTML(item, options)}</div>`)
      .join('');

    return `
<!DOCTYPE html>
<html>
<head>
<meta charset="utf-8">
<title>${escapeHtml(options.title || `Jewellery Tags (${JEWELLERY.widthMm}x${JEWELLERY.heightMm}mm Strip)`)}</title>
<style>
  @page { size: ${JEWELLERY.widthMm}mm ${stripHeightMm}mm; margin: 0mm; }
  @media print {
    @page { size: ${JEWELLERY.widthMm}mm ${stripHeightMm}mm; margin: 0mm; }
    html, body { width: ${JEWELLERY.widthMm}mm !important; margin: 0 !important; padding: 0 !important; }
  }
  * { margin: 0; padding: 0; box-sizing: border-box; color: #000000 !important; -webkit-text-fill-color: #000000 !important; }
  html, body {
    margin: 0 !important;
    padding: 0 !important;
    width: ${JEWELLERY.widthMm}mm;
    background: #ffffff;
    -webkit-print-color-adjust: exact !important;
    print-color-adjust: exact !important;
  }
  .npg-jewel-strip {
    position: relative;
    width: ${JEWELLERY.widthMm}mm;
    height: ${stripHeightMm}mm;
    overflow: hidden;
    background: #ffffff;
  }
  .npg-jewel-strip-slot {
    position: absolute;
    left: 0;
    width: ${JEWELLERY.widthMm}mm;
    height: ${JEWELLERY.heightMm}mm;
    overflow: hidden;
  }
  ${JEWELLERY_TAG_CSS}
</style>
</head>
<body>
<div class="npg-jewel-strip">${slots}</div>
</body>
</html>
`;
  }

  const pageHeightMm = gapMm < 0 ? Math.max(6, Number((JEWELLERY.heightMm + gapMm).toFixed(2))) : JEWELLERY.heightMm;
  const innerHeightMm = Math.max(5.4, Number((pageHeightMm - 0.6).toFixed(2)));

  const pages = unit
    .map((item) => `<div class="npg-jewel-page">${renderJewelleryStickerHTML(item, options)}</div>`)
    .join('');

  return `
<!DOCTYPE html>
<html>
<head>
<meta charset="utf-8">
<title>${escapeHtml(options.title || `Jewellery Tags (${JEWELLERY.widthMm}x${JEWELLERY.heightMm}mm)`)}</title>
<style>
  @page { size: ${JEWELLERY.widthMm}mm ${pageHeightMm}mm; margin: 0mm; }
  @media print {
    @page { size: ${JEWELLERY.widthMm}mm ${pageHeightMm}mm; margin: 0mm; }
    html, body { width: ${JEWELLERY.widthMm}mm !important; margin: 0 !important; padding: 0 !important; }
  }
  * { margin: 0; padding: 0; box-sizing: border-box; color: #000000 !important; -webkit-text-fill-color: #000000 !important; }
  html, body {
    margin: 0 !important;
    padding: 0 !important;
    width: ${JEWELLERY.widthMm}mm;
    background: #ffffff;
    -webkit-print-color-adjust: exact !important;
    print-color-adjust: exact !important;
  }
  .npg-jewel-page {
    width: ${JEWELLERY.widthMm}mm;
    height: ${innerHeightMm}mm;
    overflow: hidden;
    page-break-after: always;
    break-after: page;
  }
  .npg-jewel-page:last-child { page-break-after: auto; break-after: auto; }
  .npg-jewel-page .npg-jewel-tag { height: ${innerHeightMm}mm; background: #ffffff; }
  ${JEWELLERY_TAG_CSS}
</style>
</head>
<body>
${pages}
</body>
</html>
`;
}

/* ------------------------------------------------------------------ */
/* Raw TSPL for TSC TE244                                              */
/* ------------------------------------------------------------------ */

const RUPEE_GLYPH_PATTERN = [
  '................',
  '.##########.....',
  '.##########.....',
  '......###.......',
  '........##......',
  '.##########.....',
  '.##########.....',
  '........##......',
  '......###.......',
  '.######.........',
  '..###...........',
  '...###..........',
  '....###.........',
  '.....###........',
  '......###.......',
  '.......###......',
  '........##......',
  '................'
];

/** 16x18 monochrome bitmap for the rupee glyph (TSPL bit 0 = black). */
export function getRupeeBitmapBytes() {
  const bytes = new Uint8Array(2 * RUPEE_GLYPH_PATTERN.length);
  for (let row = 0; row < RUPEE_GLYPH_PATTERN.length; row += 1) {
    const line = RUPEE_GLYPH_PATTERN[row];
    let byte0 = 0xFF;
    let byte1 = 0xFF;
    for (let col = 0; col < 16; col += 1) {
      if (line[col] === '#') {
        if (col < 8) {
          byte0 &= ~(1 << (7 - col));
        } else {
          byte1 &= ~(1 << (7 - (col - 8)));
        }
      }
    }
    bytes[row * 2] = byte0;
    bytes[row * 2 + 1] = byte1;
  }
  return bytes;
}

function asciiBytes(str) {
  const arr = new Uint8Array(str.length);
  for (let i = 0; i < str.length; i += 1) {
    arr[i] = str.charCodeAt(i) & 0x7f;
  }
  return arr;
}

function concatUint8Arrays(chunks) {
  let total = 0;
  for (const c of chunks) total += c.length;
  const out = new Uint8Array(total);
  let offset = 0;
  for (const c of chunks) {
    out.set(c, offset);
    offset += c.length;
  }
  return out;
}

export function uint8ArrayToBase64(bytes) {
  if (typeof Buffer !== 'undefined') {
    return Buffer.from(bytes).toString('base64');
  }
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode.apply(null, bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

function cleanTsplText(val) {
  return String(val ?? '')
    .replace(/[\r\n]+/g, ' ')
    .replace(/"/g, "'")
    .trim();
}

/**
 * Build raw TSPL bytes for the 80mm x 12mm jewellery tag
 * (50mm printable body + 30mm blank rat-tail strap).
 * Layout (203 DPI, 8 dots/mm):
 *   barcode zone : X 10..238 dots (1.25..29.75mm)
 *   divider      : X 244 dots (30.5mm)
 *   details zone : X 250..392 dots (31.25..49mm)
 *   rat-tail     : X 400..640 dots (50..80mm, blank)
 */
export function buildJewelleryTspl(items, copiesPerItem = 1, options = {}) {
  const list = Array.isArray(items) ? items.filter(Boolean) : (items ? [items] : []);
  const offsetXDots = Math.round(clamp(options.offsetX, -20, 20, 0) * DOTS_PER_MM);
  const offsetYDots = Math.round(clamp(options.offsetY, -6, 13, 0) * DOTS_PER_MM);
  const topMarginDots = Math.round(clamp(options.topMarginMm, 0, 3, JEWELLERY.defaultTopMarginMm) * DOTS_PER_MM);
  const gapMm = clamp(options.gapMm, -6, 6, JEWELLERY.gapMm);
  const isContinuousPitch = options.tsplPitchMode === 'continuous';
  const tsplHeightMm = isContinuousPitch
    ? Math.max(6, Number((JEWELLERY.heightMm + gapMm).toFixed(2)))
    : JEWELLERY.heightMm;
  const tsplGapCmd = isContinuousPitch
    ? 'GAP 0 mm, 0 mm'
    : (gapMm < 0 ? `GAP 0 mm, ${gapMm} mm` : `GAP ${gapMm} mm, 0 mm`);
  const density = Math.round(clamp(options.density, 1, 15, 11));
  const speed = Math.round(clamp(options.speed, 1, 6, 2));

  const contentTop = Math.max(0, Math.min(CONTENT_TOP_MAX_DOTS, topMarginDots + offsetYDots));

  const barX = 10 + offsetXDots;
  const barHeight = 44; // 5.5mm — leaves safe bottom room for human code inside 12mm
  const humanY = contentTop + 48;
  const dividerX = 244 + offsetXDots; // 30.5mm
  const detailsX = 250 + offsetXDots; // 31.25mm
  const mrpY = contentTop;
  const rupeeX = detailsX + 48; // after "MRP:" (4 chars x 12 dots) -> 298 dots
  const priceX = rupeeX + 18; // 316 dots (39.5mm) — fits inside 50mm (400 dots)
  const metaY = contentTop + 26;
  const secondLineY = contentTop + 40;

  const rupeeBytes = getRupeeBitmapBytes();
  const chunks = [];
  const previewLines = [];
  let totalLabels = 0;

  const pushText = (line) => {
    chunks.push(asciiBytes(`${line}\r\n`));
    previewLines.push(line);
  };

  pushText(`SIZE ${JEWELLERY.widthMm} mm, ${tsplHeightMm} mm`);
  pushText(tsplGapCmd);
  pushText(`SPEED ${speed}`);
  pushText(`DENSITY ${density}`);
  pushText('DIRECTION 1');
  pushText('REFERENCE 0,0');
  pushText('OFFSET 0 mm');

  for (const item of list) {
    const fields = getJewelleryFields(item, options);
    if (!fields.barcode) continue;

    const requested = parseInt(item?.copies ?? copiesPerItem, 10);
    const copies = Math.max(1, Number.isFinite(requested) ? requested : 1);
    totalLabels += copies;

    const barcode = cleanTsplText(fields.barcode);
    // Use actual Code 128 module width so long alphanumeric barcodes never cross the divider at 244 dots
    const modules = estimateCode128AutoModules(barcode);
    const narrow = modules * 2 <= 222 ? 2 : 1;
    const wide = narrow * 2;
    const mrp = cleanTsplText(fields.mrp || '-');
    const mrpTruncated = mrp.length > 8 ? mrp.slice(0, 8) : mrp;
    const barcodeDisplay = barcode.slice(0, 16);
    const aliasRight = dividerX - 10; // 1.25mm clear gap before divider line
    const aliasLeftMin = barX + barcodeDisplay.length * 8 + 8;
    const maxAliasChars = Math.max(0, Math.min(18, Math.floor((aliasRight - aliasLeftMin) / 8)));
    const aliasText = maxAliasChars > 0 ? cleanTsplText(fields.arrivalCode).slice(0, maxAliasChars) : '';
    const productTitle = cleanTsplText(fields.productName).slice(0, 34);

    pushText('CLS');
    pushText(`BARCODE ${barX},${contentTop},"128",${barHeight},0,0,${narrow},${wide},"${barcode}"`);
    pushText(`TEXT ${barX},${humanY},"1",0,1,1,"${barcodeDisplay}"`);
    if (aliasText) {
      const aliasX = Math.max(aliasLeftMin, aliasRight - aliasText.length * 8);
      pushText(`TEXT ${aliasX},${humanY},"1",0,1,1,"${aliasText}"`);
    }
    pushText(`BAR ${dividerX},${contentTop},2,60`);
    pushText(`TEXT ${detailsX},${mrpY},"2",0,1,1,"MRP:"`);

    const bitmapPrefix = `BITMAP ${rupeeX},${mrpY},2,18,0,`;
    chunks.push(asciiBytes(bitmapPrefix));
    chunks.push(rupeeBytes);
    chunks.push(asciiBytes('\r\n'));
    previewLines.push(`${bitmapPrefix}<RUPEE_BITMAP>`);

    pushText(`TEXT ${priceX},${mrpY},"2",0,1,1,"${mrpTruncated}"`);

    if (productTitle.length <= 17) {
      if (productTitle) pushText(`TEXT ${detailsX},${metaY},"1",0,1,1,"${productTitle}"`);
    } else {
      const line1 = productTitle.slice(0, 17).trim();
      const line2 = productTitle.slice(17, 34).trim();
      if (line1) pushText(`TEXT ${detailsX},${metaY},"1",0,1,1,"${line1}"`);
      if (line2) pushText(`TEXT ${detailsX},${secondLineY},"1",0,1,1,"${line2}"`);
    }

    pushText(`PRINT ${copies},1`);
  }

  const bytes = concatUint8Arrays(chunks);
  return {
    bytes,
    bytesBase64: uint8ArrayToBase64(bytes),
    tsplPreview: previewLines.join('\r\n'),
    totalLabels
  };
}

/** Build TE244 optical gap sensor calibration command (GAPDETECT). */
export function buildJewellerySensorCalibrateTspl() {
  const bytes = asciiBytes('GAPDETECT\r\n');
  return {
    bytes,
    bytesBase64: uint8ArrayToBase64(bytes),
    tsplPreview: 'GAPDETECT',
    totalLabels: 1
  };
}

/* ------------------------------------------------------------------ */
/* Calibration (ruler) tags                                            */
/* ------------------------------------------------------------------ */

export function buildJewelleryCalibrationHtml(options = {}) {
  const count = Math.max(1, Math.min(30, parseInt(options.count ?? 10, 10) || 10));
  const pages = Array.from({ length: count })
    .map((_, index) => `
      <div class="npg-jewel-page">
        <div class="npg-calib">
          <div class="npg-calib-x">
            ${Array.from({ length: 8 }).map((__, i) => `<span style="left:${i * 10}mm;">${i * 10}</span>`).join('')}
          </div>
          <div class="npg-calib-y">
            ${Array.from({ length: 4 }).map((__, i) => `<span style="top:${i * 3}mm;">${i * 3}</span>`).join('')}
          </div>
          <div class="npg-calib-center">
            <strong>#${index + 1}</strong>
            <span>80×12mm · tail 3mm</span>
          </div>
          <div class="npg-calib-vline" style="left:45mm;"></div>
        </div>
      </div>
    `)
    .join('');

  return `
<!DOCTYPE html>
<html>
<head>
<meta charset="utf-8">
<title>Jewellery Tag Calibration (80x12mm)</title>
<style>
  @page { size: ${JEWELLERY.widthMm}mm ${JEWELLERY.heightMm}mm; margin: 0mm; }
  @media print { @page { size: ${JEWELLERY.widthMm}mm ${JEWELLERY.heightMm}mm; margin: 0mm; } }
  * { margin: 0; padding: 0; box-sizing: border-box; color: #000; }
  html, body { margin: 0 !important; padding: 0 !important; width: ${JEWELLERY.widthMm}mm; background: #fff; }
  .npg-jewel-page {
    width: ${JEWELLERY.widthMm}mm;
    height: ${JEWELLERY.heightMm - 0.3}mm;
    overflow: hidden;
    page-break-after: always;
    break-after: page;
  }
  .npg-jewel-page:last-child { page-break-after: auto; break-after: auto; }
  .npg-calib { position: relative; width: 77mm; height: 12mm; border: 0.25mm solid #000; }
  .npg-calib-x { position: absolute; left: 0; top: 0; height: 4mm; width: 77mm; border-bottom: 0.2mm solid #000; }
  .npg-calib-x span { position: absolute; top: 0; height: 4mm; border-left: 0.2mm solid #000; font-size: 4.5pt; font-weight: 900; padding-left: 0.3mm; }
  .npg-calib-y { position: absolute; left: 0; top: 0; width: 8mm; height: 12mm; border-right: 0.2mm solid #000; }
  .npg-calib-y span { position: absolute; left: 0.8mm; font-size: 4.5pt; font-weight: 900; }
  .npg-calib-center { position: absolute; left: 8mm; right: 0; top: 4mm; bottom: 0; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 0.4mm; }
  .npg-calib-center strong { font-size: 13pt; line-height: 1; }
  .npg-calib-center span { font-size: 5pt; font-weight: 800; }
  .npg-calib-vline { position: absolute; top: 4mm; bottom: 0; border-left: 0.25mm solid #000; }
</style>
</head>
<body>
${pages}
</body>
</html>
`;
}
