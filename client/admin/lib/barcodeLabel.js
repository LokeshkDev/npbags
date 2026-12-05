// Canonical ISO/IEC 15417 Code 128 Symbol Widths (Indices 0 to 106)
import { getLabelSettings } from './labelSettings.js';
import { buildTE244JewelleryTSPL } from './tsplLabel.js';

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

export function getCleanBarcodeSVG(item, options = {}) {
  if (item?.barcode) {
    return generateCode128SVG(item.barcode, options);
  }
  return item?.svg || '';
}

function firstNonEmpty(...values) {
  for (const value of values) {
    if (value !== null && value !== undefined && value !== '') return value;
  }
  return null;
}

export function formatLabelMoney(value, fallback = '') {
  if (value === null || value === undefined || value === '') return fallback;
  const num = Number(value);
  if (!Number.isFinite(num)) return String(value);
  return num.toLocaleString('en-IN');
}

export function getLabelDetails(item, options = {}) {
  const showPurchaseRate = options.showPurchaseRate !== false;
  const mrpValue = firstNonEmpty(item?.mrp, item?.variant_mrp, item?.catalog_mrp, item?.price, item?.sale_price);
  const sellingPriceValue = firstNonEmpty(item?.sale_price, item?.variant_sale_price, item?.price, item?.variant_price, item?.item_price);
  const aliasValue = firstNonEmpty(
    item?.purchase_rate_alias,
    item?.rate_alias,
    item?.alias
  );
  const rateValue = firstNonEmpty(
    aliasValue,
    item?.purchased_rate,
    item?.purchase_rate,
    item?.purchase_price,
    item?.rate_value
  );
  const sequence = item?.barcode_sequence !== null && item?.barcode_sequence !== undefined
    ? String(item.barcode_sequence).padStart(6, '0')
    : '';

  let rate = '';
  if (aliasValue) {
    rate = String(aliasValue).trim();
  } else if (rateValue !== null && rateValue !== undefined && rateValue !== '') {
    rate = Number.isFinite(Number(rateValue)) ? `&#8377;${formatLabelMoney(rateValue)}` : String(rateValue);
  }

  const productName = firstNonEmpty(
    item?.product_name,
    item?.name,
    item?.title,
    item?.item_name,
    ''
  );

  // Arrival code: strictly only if entered in the field
  const rawAlias = firstNonEmpty(
    item?.purchase_rate_alias,
    item?.rate_alias,
    item?.alias,
    options?.arrivalCode
  );
  const arrivalCode = rawAlias ? String(rawAlias).trim() : '';
  const hasArrivalCode = Boolean(arrivalCode);

  const categoryStr = [
    item?.category_name,
    item?.category_slug,
    item?.category,
    options?.category_name,
    options?.category_slug,
    options?.category
  ].filter(Boolean).join(' ');

  const isFootwear = /footwear|shoe|chappal|sandal|slipper|boot|croc|heel|flat|loafer|sneaker/i.test(categoryStr);

  const rawSize = firstNonEmpty(
    item?.size_name,
    item?.size,
    item?.variant_size,
    item?.chosen_size
  );

  let size = '';
  if (rawSize) {
    const sStr = String(rawSize).trim();
    if (!/^(standard|one\s*size|free\s*size|default|none|n\/?a)$/i.test(sStr)) {
      size = sStr;
    }
  }

  // Fallback: extract size from variant_info if footwear
  if (!size && item?.variant_info && isFootwear) {
    const parts = String(item.variant_info).split(/[\/,|]/);
    for (const p of parts) {
      const trimmed = p.trim();
      const m = trimmed.match(/(?:size[:\s]*|sz[:\s]*|^)([0-9]{1,2}(?:\.[0-9])?|[0-9]{1,2}\s*(?:uk|us|ind|eu)?|(?:uk|us|ind|eu)\s*[0-9]{1,2})/i);
      if (m && m[1]) {
        size = m[1].toUpperCase();
        break;
      }
    }
  }

  return {
    mrp: formatLabelMoney(mrpValue, '—'),
    sellingPrice: '',
    rate: showPurchaseRate ? rate : '',
    sequence: String(sequence || ''),
    productName: productName ? String(productName).trim() : '',
    arrivalCode: arrivalCode ? String(arrivalCode).trim() : '',
    hasArrivalCode,
    isFootwear,
    size
  };
}

export function renderToySticker(item, options = {}) {
  const label = getLabelDetails(item, options);
  const barcodeText = item.barcode || 'NO BARCODE';
  const svgHtml = getCleanBarcodeSVG(item, { height: 22, quietZone: 12 });

  // Arrival code line (if any)
  const arrivalHtml = label.hasArrivalCode
    ? `<span class="pname-text" title="${label.arrivalCode}">${label.arrivalCode.length > 24 ? label.arrivalCode.slice(0, 24) : label.arrivalCode}</span>`
    : '<span class="pname-text"></span>';

  const priceDisplayHtml = `<span class="mrp-label">MRP </span>&#8377;${label.mrp}`;

  return `
    <div class="barcode-sticker">
      ${svgHtml}
      <div class="info-row">
        <span class="code-text">${barcodeText}</span>${arrivalHtml}
      </div>
      <div class="product-name" style="font-size:6.5pt;opacity:0.85;">${label.productName}</div>
      <div class="mrp-text">${priceDisplayHtml}</div>
    </div>
  `;
}

export function renderNormalSticker(item, options = {}) {
  const label = getLabelDetails(item, options);

  // Arrival Code (Purchase rate alias / code) parallel to barcode number in right column
  const rawArrivalCode = firstNonEmpty(
    label.arrivalCode,
    item?.purchase_rate_alias,
    item?.rate_alias,
    item?.alias,
    options?.arrivalCode,
    ''
  );
  const arrivalCodeText = rawArrivalCode ? String(rawArrivalCode).trim() : '';

  const rightColHtml = arrivalCodeText
    ? `<span class="variant-text" title="${arrivalCodeText}">${arrivalCodeText.length > 20 ? arrivalCodeText.slice(0, 20) : arrivalCodeText}</span>`
    : '<span class="variant-text"></span>';

  const svgHtml = getCleanBarcodeSVG(item, { height: 20, quietZone: 0 });

  const sizeBadgeHtml = (label.isFootwear && label.size && !arrivalCodeText.includes(label.size))
    ? `<span class="size-badge">SZ: ${label.size}</span>`
    : '';
  const priceDisplayHtml = `<span class="mrp-label">MRP </span>&#8377;${label.mrp}${sizeBadgeHtml}`;

  const productNameHtml = label.productName
    ? `<div class="product-name">${label.productName}</div>`
    : '';

  return `
    <div class="barcode-sticker">
      ${productNameHtml}
      <div class="barcode-bars-block">
        <div class="barcode-svg-container">${svgHtml}</div>
        <div class="info-row">
          <span class="code-text">${item.barcode || 'NO BARCODE'}</span>
          ${rightColHtml}
        </div>
      </div>
      <div class="mrp-text">${priceDisplayHtml}</div>
    </div>
  `;
}

export function renderJewellerySticker(item, options = {}) {
  const label = getLabelDetails(item, options);

  // 1D Code-128 barcode SVG with compact valid quiet zone, left-aligned inside Flap 1
  const svgHtml = getCleanBarcodeSVG(item, { height: 26, quietZone: 5, preserveAspectRatio: 'xMinYMid meet' });

  // Arrival code — only if explicitly entered
  const arrivalHtml = label.hasArrivalCode
    ? `<span class="jewel-arrival">${label.arrivalCode}</span>`
    : '';

  // Product name (truncated to fit safely inside Flap 2 before the tail)
  const nameHtml = label.productName
    ? `<span class="jewel-name">${label.productName.length > 13 ? label.productName.slice(0, 13) : label.productName}</span>`
    : '';

  const offsetY = Number.isFinite(Number(options.offsetY)) ? Number(options.offsetY) : 0;
  const offsetX = Number.isFinite(Number(options.offsetX)) ? Number(options.offsetX) : 0;
  const nudgeStyle = offsetY !== 0 || offsetX !== 0
    ? ` style="transform:translate(${offsetX}mm, ${offsetY}mm);"`
    : '';

  return `
    <div class="jewel-sticker-wrapper">
      <div class="jewel-sticker"${nudgeStyle}>
        <!-- LEFT FLAP: left-aligned 1D barcode graphic up to center divider -->
        <div class="jewel-flap jewel-flap-1">
          <div class="jewel-barcode-box">${svgHtml}</div>
        </div>

        <!-- RIGHT FLAP: MRP + product name + arrival code -->
        <div class="jewel-flap jewel-flap-2">
          <div class="jewel-mrp-row">MRP:&#8377;${label.mrp}</div>
          <div class="jewel-info-row">
            ${nameHtml}${arrivalHtml ? `<span class="jewel-sep">&nbsp;</span>${arrivalHtml}` : ''}
          </div>
        </div>

        <!-- TAIL: blank folding stem (used in 80mm full-roll mode) -->
        <div class="jewel-tail-zone"></div>
      </div>
    </div>
  `;
}

export async function buildStickerPrintHtml(items, copiesPerItem = 1, options = {}) {
  const list = Array.isArray(items) ? items.filter(Boolean) : (items ? [items] : []);
  const stickerType = options.stickerType || options.type || 'normal_35x25';
  const isJewellery = stickerType === 'jewellery_80x12' || stickerType === 'jewellery_50x12' || stickerType === 'jewellery';
  const isToy = stickerType === 'toy';
  const settings = getLabelSettings();
  const rawOffsetY = options.jewelOffsetY !== undefined ? Number(options.jewelOffsetY) : settings.offsetY;
  const rawOffsetX = options.jewelOffsetX !== undefined ? Number(options.jewelOffsetX) : settings.offsetX;
  const offsetY = Number.isFinite(rawOffsetY) ? Math.max(-6, Math.min(6, rawOffsetY)) : 0;
  const offsetX = Number.isFinite(rawOffsetX) ? Math.max(-20, Math.min(20, rawOffsetX)) : 0;
  const rawWidth = options.jewelWidthMm !== undefined ? Number(options.jewelWidthMm) : Number(settings.tagWidthMm);
  const tagWidthMm = [48, 50, 52, 80].includes(rawWidth) ? rawWidth : 50;
  const activeBodyWidthMm = tagWidthMm === 80 ? 50 : tagWidthMm;
  const flapWidthMm = Number((activeBodyWidthMm / 2).toFixed(2));

  const normalOffsetY = options.normalOffsetY !== undefined
    ? Number(options.normalOffsetY)
    : (settings.normalOffsetY !== undefined ? Number(settings.normalOffsetY) : 7.0);
  const normalOffsetX = options.normalOffsetX !== undefined
    ? Number(options.normalOffsetX)
    : (settings.normalOffsetX !== undefined ? Number(settings.normalOffsetX) : 0);

  const rawPitch = options.jewelPitchMm !== undefined ? options.jewelPitchMm : settings.pitchMm;
  const parsedPitch = Number(rawPitch);
  const jewelleryPageHeightMm = Number.isFinite(parsedPitch) && parsedPitch >= 12 && parsedPitch <= 30
    ? parsedPitch
    : 12.4;
  const stickerCards = [];

  list.forEach(item => {
    const requested = parseInt(item?.copies ?? copiesPerItem, 10);
    const copies = Math.max(1, Number.isFinite(requested) ? requested : 1);
    const renderFn = (() => {
      if (isToy) return renderToySticker;
      if (isJewellery) return renderJewellerySticker;
      return renderNormalSticker;
    })();
    for (let c = 0; c < copies; c++) {
      const html = renderFn(item, {
        ...options,
        offsetY,
        offsetX
      });
      stickerCards.push(html);
    }
  });

  if (isJewellery) {
    const stickers = stickerCards.join('');
    // Always one @page per tag: a single tall page gets shrunk by the printer
    // driver so that several copies land on one physical label.
    const singlePageHeightMm = jewelleryPageHeightMm.toFixed(2);
    // Keep per-page wrapper slightly shorter than @page height so Chromium sub-pixel rounding never creates blank pages between tags.
    const wrapperHeightMm = Math.max(11.6, Number((jewelleryPageHeightMm - 0.4).toFixed(2))).toFixed(2);
    const jewelleryPageSize = `${tagWidthMm}mm ${singlePageHeightMm}mm`;

    return `
<!DOCTYPE html>
<html>
<head>
<meta charset="utf-8">
<title>${options.title || `Jewellery Barcode Tags (${tagWidthMm}x12mm)`}</title>
<style>
  @page {
    size: ${jewelleryPageSize};
    margin: 0mm;
  }
  @media print {
    @page { size: ${jewelleryPageSize}; margin: 0mm; }
    html, body { margin:0 !important; padding:0 !important; width:${tagWidthMm}mm !important; }
  }
  * { color:#000 !important; -webkit-text-fill-color:#000 !important; box-sizing:border-box; margin:0; padding:0; }
  html, body {
    margin:0 !important; padding:0 !important;
    width:${tagWidthMm}mm;
    font-family:Arial,Helvetica,sans-serif;
    background:#ffffff;
    -webkit-print-color-adjust:exact !important;
    print-color-adjust:exact !important;
    font-weight:700;
  }
  .jewel-sticker-list { display: block; width: ${tagWidthMm}mm; padding: 0; margin: 0; }
  .jewel-sticker-wrapper {
    display:block;
    width:${tagWidthMm}mm;
    height:${wrapperHeightMm}mm;
    max-height:${wrapperHeightMm}mm;
    overflow:hidden;
    background:#ffffff;
    margin:0; padding:0;
    page-break-before:auto; page-break-inside:avoid; break-inside:avoid;
  }
  .jewel-sticker-wrapper:not(:last-child) { page-break-after:always; break-after:page; }
  .jewel-sticker-wrapper:last-child {
    page-break-after:auto;
    break-after:auto;
  }
  .jewel-sticker {
    display:flex; flex-direction:row; align-items:stretch;
    width:${tagWidthMm}mm; height:${wrapperHeightMm}mm; overflow:hidden; margin:0; padding:0;
  }
  .jewel-flap-1 {
    flex:0 0 ${flapWidthMm}mm; width:${flapWidthMm}mm; height:100%;
    display:flex; align-items:center; justify-content:flex-start;
    padding:0.7mm 1.2mm 0.7mm 1mm;
    overflow:hidden; background:#ffffff; border-right:0.35mm solid #000000;
  }
  .jewel-barcode-box { width:100%; height:9mm; display:flex; align-items:center; justify-content:flex-start; }
  .jewel-barcode-box svg { width:100% !important; height:100% !important; display:block; }
  .jewel-barcode-box svg rect { stroke:none !important; shape-rendering:crispEdges !important; }
  .jewel-flap-2 {
    flex:0 0 ${flapWidthMm}mm; width:${flapWidthMm}mm; height:100%;
    display:flex; flex-direction:column; align-items:flex-start; justify-content:center;
    padding:0.4mm 1.4mm 0.4mm 1.6mm; overflow:hidden; background:#ffffff;
  }
  .jewel-mrp-row { font-size:7.4pt; font-weight:900; line-height:1.08; white-space:nowrap; letter-spacing:-0.25px; }
  .jewel-info-row {
    font-size:5pt; font-weight:800; line-height:1.18; white-space:nowrap;
    overflow:hidden; text-overflow:ellipsis; max-width:100%; margin-top:0.5mm;
    display:flex; align-items:center; gap:0.7mm;
  }
  .jewel-name   { font-size:5pt; font-weight:900; }
  .jewel-arrival{ font-size:5.1pt; font-weight:900; }
  .jewel-tail-zone { ${tagWidthMm === 80 ? 'flex:1 1 auto; height:100%; background:#ffffff;' : 'display:none;'} }
</style>
</head>
<body>
<div class="jewel-sticker-list">${stickers}</div>
</body>
</html>
`;
  }

  // Normal 35x25mm (3-in-a-row / 3-Up roll: 110mm width x 25mm height)
  const rows = [];
  for (let i = 0; i < stickerCards.length; i += 3) {
    rows.push(stickerCards.slice(i, i + 3));
  }

  const normalRowsHtml = rows.map((row, rowIdx) => {
    const isLast = rowIdx === rows.length - 1;
    const cards = row.join('');
    let placeholders = '';
    for (let p = row.length; p < 3; p++) {
      placeholders += '<div class="barcode-sticker barcode-sticker-placeholder" style="visibility:hidden;border:none;"></div>';
    }
    return `<div class="sticker-row${isLast ? ' last-row' : ''}">${cards}${placeholders}</div>`;
  }).join('');

  return `
<!DOCTYPE html>
<html>
<head>
<meta charset="utf-8">
<title>${options.title || 'Barcode Stickers (35x25mm)'}</title>
<style>
  @page {
    size: 110mm 25mm;
    margin: 0mm;
  }
  @media print {
    @page {
      size: 110mm 25mm;
      margin: 0mm;
    }
    html, body {
      margin: 0 !important;
      padding: 0 !important;
      width: 110mm !important;
    }
  }
  * {
    color: #000000 !important;
    -webkit-text-fill-color: #000000 !important;
    box-sizing: border-box;
    margin: 0;
    padding: 0;
  }
  html, body {
    margin: 0 !important;
    padding: 0 !important;
    width: 110mm;
    font-family: Arial, Helvetica, sans-serif;
    background: #ffffff;
    -webkit-print-color-adjust: exact !important;
    print-color-adjust: exact !important;
    font-weight: 700;
  }
  .sticker-grid {
    display: block;
    width: 110mm;
    margin: 0 auto;
    padding: 0;
  }
  .sticker-row {
    display: flex;
    flex-direction: row;
    justify-content: space-between;
    align-items: flex-start;
    width: 110mm;
    height: 25mm;
    max-height: 25mm;
    padding: 0 1mm;
    overflow: hidden;
    page-break-inside: avoid;
    break-inside: avoid;
    page-break-after: always;
    break-after: page;
  }
  .sticker-row.last-row,
  .sticker-row:last-child {
    page-break-after: avoid;
    break-after: avoid;
  }
  .barcode-sticker {
    width: 34.5mm;
    height: 25mm;
    max-height: 25mm;
    border: none !important;
    padding-top: ${normalOffsetY.toFixed(2)}mm;
    padding-bottom: 0.6mm;
    padding-left: ${(1 + normalOffsetX).toFixed(2)}mm;
    padding-right: ${(1 - normalOffsetX).toFixed(2)}mm;
    display: flex;
    flex-direction: column;
    justify-content: space-between;
    align-items: center;
    text-align: center;
    page-break-inside: avoid;
    break-inside: avoid;
    overflow: hidden;
    background: #ffffff !important;
    box-sizing: border-box;
  }
  .product-name {
    width: 100%;
    font-size: 6.5pt;
    font-weight: 800;
    line-height: 1.1;
    text-align: center;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
    color: #000000 !important;
    padding: 0 0.5mm;
    margin-bottom: 0.2mm;
  }
  .barcode-bars-block {
    width: 29mm;
    margin: 0 auto;
    padding: 0;
    display: flex;
    flex-direction: column;
    align-items: center;
    box-sizing: border-box;
  }
  .barcode-svg-container {
    width: 100%;
    height: 7.2mm;
    display: flex;
    align-items: center;
    justify-content: center;
    background: #ffffff !important;
    overflow: hidden;
    margin: 0;
    padding: 0;
  }
  .barcode-svg-container svg {
    width: 100% !important;
    height: 100% !important;
    display: block;
    background: #ffffff !important;
  }
  .barcode-svg-container svg rect {
    stroke: none !important;
    stroke-width: 0 !important;
    shape-rendering: crispEdges !important;
  }
  .info-row {
    width: 100%;
    display: flex;
    justify-content: space-between;
    align-items: center;
    gap: 1mm;
    padding: 0;
    line-height: 1;
    margin-top: 0.3mm;
    box-sizing: border-box;
  }
  .code-text {
    font-size: 5.8pt;
    font-weight: 700;
    font-family: monospace;
    letter-spacing: -0.1px;
    text-align: left;
    max-width: 50%;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    color: #000000 !important;
    padding: 0;
    margin: 0;
    line-height: 1;
  }
  .variant-text {
    font-size: 5.6pt;
    font-weight: 800;
    font-family: Arial, Helvetica, sans-serif;
    letter-spacing: 0;
    line-height: 1;
    max-width: 50%;
    text-align: right;
    overflow: hidden;
    text-overflow: clip;
    white-space: nowrap;
    color: #000000 !important;
    -webkit-text-fill-color: #000000 !important;
    padding: 0;
    margin: 0;
  }
  .mrp-text {
    width: 100%;
    font-size: 9.5pt;
    font-weight: 900;
    line-height: 1;
    letter-spacing: -0.2px;
    white-space: nowrap;
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 1.5mm;
    margin-top: 0.2mm;
    position: relative;
    top: -2px;
  }
  .mrp-text .mrp-label {
    font-size: 6.8pt;
    font-weight: 900;
    letter-spacing: 0;
  }
  .size-badge {
    font-size: 7.5pt;
    font-weight: 900;
    border: 0.8px solid #000000;
    padding: 0.2mm 1.2mm;
    border-radius: 0.5mm;
    letter-spacing: 0.2px;
    line-height: 1;
    display: inline-block;
  }
</style>
</head>
<body>
  <div class="sticker-grid">${normalRowsHtml}</div>
</body>
</html>
`;
}

function renderCalibrationSticker(index, options = {}) {
  const pitch = Number.isFinite(Number(options.pitchMm)) ? Number(options.pitchMm) : 12;
  const tagWidthMm = Number(options.tagWidthMm) || 50;
  const activeBodyWidthMm = tagWidthMm === 80 ? 50 : tagWidthMm;
  const num = index + 1;

  // Horizontal ruler every 10mm across active printable body width
  let xTicks = '';
  for (let mm = 0; mm <= activeBodyWidthMm - 10; mm += 10) {
    xTicks += `<div class="calib-xtick" style="left:${mm}mm;"><span>${mm}</span></div>`;
  }
  // Vertical ruler every 3mm down the 12mm height — verifies the feed/length.
  let yTicks = '';
  for (let mm = 0; mm <= 9; mm += 3) {
    yTicks += `<div class="calib-ytick" style="top:${mm}mm;"><span>${mm}</span></div>`;
  }

  return `
    <div class="jewel-sticker-wrapper">
      <div class="calib-sticker">
        <div class="calib-frame"></div>
        <div class="calib-xruler">${xTicks}</div>
        <div class="calib-yruler">${yTicks}</div>
        <div class="calib-vline"></div>
        <div class="calib-center">
          <div class="calib-num">${num}</div>
          <div class="calib-sub">${tagWidthMm}×12mm · PITCH ${pitch}mm</div>
        </div>
      </div>
    </div>
  `;
}

export function buildJewelleryCalibrationHtml(options = {}) {
  const settings = getLabelSettings();
  const count = Math.max(1, Math.min(30, parseInt(options.count ?? 10, 10) || 10));
  const rawPitch = options.pitchMm !== undefined ? options.pitchMm : settings.pitchMm;
  const parsedPitch = Number(rawPitch);
  const pitch = Number.isFinite(parsedPitch) && parsedPitch >= 12 && parsedPitch <= 30 ? parsedPitch : 12;
  const rawOffsetX = options.offsetX !== undefined ? options.offsetX : settings.offsetX;
  const rawOffsetY = options.offsetY !== undefined ? options.offsetY : settings.offsetY;
  const offsetX = Number.isFinite(Number(rawOffsetX)) ? Math.max(-20, Math.min(20, Number(rawOffsetX))) : 0;
  const offsetY = Number.isFinite(Number(rawOffsetY)) ? Math.max(-6, Math.min(6, Number(rawOffsetY))) : 0;
  const rawWidth = options.tagWidthMm !== undefined ? Number(options.tagWidthMm) : Number(settings.tagWidthMm);
  const tagWidthMm = [48, 50, 52, 80].includes(rawWidth) ? rawWidth : 50;
  const activeBodyWidthMm = tagWidthMm === 80 ? 50 : tagWidthMm;
  const centerMm = Number((activeBodyWidthMm / 2).toFixed(2));

  const stickers = Array.from({ length: count })
    .map((_, index) => renderCalibrationSticker(index, { pitchMm: pitch, tagWidthMm }))
    .join('');

  const singlePitchHeight = pitch.toFixed(2);
  const calibWrapperHeight = Math.max(11.6, Number((pitch - 0.4).toFixed(2))).toFixed(2);
  const pageSize = `${tagWidthMm}mm ${singlePitchHeight}mm`;

  return `
<!DOCTYPE html>
<html>
<head>
<meta charset="utf-8">
<title>Jewellery Tag Calibration (${tagWidthMm}x12mm)</title>
<style>
  @page { size: ${pageSize}; margin: 0mm; }
  @media print { @page { size: ${pageSize}; margin: 0mm; } }
  * {
    color: #000000 !important;
    -webkit-text-fill-color: #000000 !important;
    box-sizing: border-box;
    margin: 0;
    padding: 0;
  }
  html, body {
    margin: 0 !important;
    padding: 0 !important;
    width: ${tagWidthMm}mm;
    font-family: Arial, Helvetica, sans-serif;
    background: #ffffff;
  }
  .jewel-sticker-list { display: block; width: ${tagWidthMm}mm; padding: 0; margin: 0; }
  .jewel-sticker-wrapper {
    display: block;
    width: ${tagWidthMm}mm;
    height: ${calibWrapperHeight}mm;
    max-height: ${calibWrapperHeight}mm;
    page-break-inside: avoid;
    break-inside: avoid;
    overflow: hidden;
    background: #ffffff;
  }
  /* Hard break per tag so browser rounding can never accumulate into drift. */
  .jewel-sticker-wrapper:not(:last-child) {
    page-break-after: always;
    break-after: page;
  }
  .calib-sticker {
    position: relative;
    width: ${activeBodyWidthMm}mm;
    height: 12mm;
    transform: translate(${offsetX}mm, ${offsetY}mm);
    transform-origin: top left;
    overflow: hidden;
    background: #ffffff;
  }
  .calib-frame {
    position: absolute;
    left: 0; top: 0; right: 0; bottom: 0;
    border: 0.25mm solid #000000;
    pointer-events: none;
  }
  .calib-xruler {
    position: absolute;
    left: 0; top: 0;
    width: ${activeBodyWidthMm}mm; height: 4.4mm;
    border-bottom: 0.2mm solid #000000;
  }
  .calib-xtick {
    position: absolute;
    top: 0;
    height: 4.4mm;
    border-left: 0.2mm solid #000000;
  }
  .calib-xtick span {
    position: absolute;
    left: 0.4mm;
    bottom: 0.15mm;
    font-size: 4.6pt;
    font-weight: 900;
    line-height: 1;
    background: #ffffff;
    padding: 0 0.2mm;
  }
  .calib-yruler {
    position: absolute;
    left: 0; top: 0;
    width: 7mm; height: 12mm;
    border-right: 0.2mm solid #000000;
  }
  .calib-ytick {
    position: absolute;
    left: 0;
    width: 7mm;
    border-top: 0.2mm solid #000000;
  }
  .calib-ytick span {
    position: absolute;
    left: 1.1mm;
    top: 0.2mm;
    font-size: 4.6pt;
    font-weight: 900;
    line-height: 1;
    background: #ffffff;
    padding: 0 0.2mm;
  }
  .calib-center {
    position: absolute;
    left: 7mm; right: 0;
    top: 4.4mm; bottom: 0;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 0.3mm;
    text-align: center;
  }
  .calib-num { font-size: 14pt; font-weight: 900; line-height: 1; }
  .calib-sub { font-size: 4.8pt; font-weight: 800; line-height: 1; letter-spacing: 0.2px; }
  .calib-vline {
    position: absolute;
    left: ${centerMm}mm; top: 4.4mm; bottom: 0;
    border-left: 0.25mm solid #000000;
  }
</style>
</head>
<body>
  <div class="jewel-sticker-list">${stickers}</div>
</body>
</html>
  `;
}

function openAndPrintHtml(html, { width = 750, height = 600 } = {}) {
  if (typeof window === 'undefined') return false;
  const printWin = window.open('', '_blank', `width=${width},height=${height}`);
  if (!printWin) {
    window.alert('Please allow pop-ups to print labels.');
    return false;
  }
  printWin.document.open();
  printWin.document.write(html);
  printWin.document.close();
  setTimeout(() => {
    printWin.focus();
    printWin.print();
    printWin.close();
  }, 400);
  return true;
}

export function printJewelleryCalibration(options = {}) {
  if (typeof window === 'undefined') return false;
  return openAndPrintHtml(buildJewelleryCalibrationHtml(options), { width: 700, height: 500 });
}

export function downloadTsplPrnFile(bytes, filename = 'npgrand-jewellery-tags.prn') {
  if (typeof window === 'undefined' || !bytes) return false;
  const blob = new Blob([bytes], { type: 'application/octet-stream' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  return true;
}

export async function sendTsplToLocalAgent(payload, agentUrl = 'http://127.0.0.1:9876/print-tag') {
  const res = await fetch(agentUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ bytesBase64: payload.bytesBase64 }),
    signal: typeof AbortSignal !== 'undefined' && AbortSignal.timeout ? AbortSignal.timeout(8000) : undefined
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || data?.success === false) {
    throw new Error(data?.error || `TSC Print Agent responded with HTTP ${res.status}`);
  }
  return data;
}

export async function sendTsplToCloudQueue(payload, options = {}) {
  const { enqueueCloudPrintJob, getCloudPrintJob } = await import('./api.js');
  const queuedRes = await enqueueCloudPrintJob({
    bytesBase64: payload.bytesBase64,
    totalLabels: payload.totalLabels || 1,
    sourcePage: options.sourcePage || 'admin',
    agentCode: options.agentCode || 'shop-te244'
  });

  const queued = queuedRes?.job ? queuedRes : (queuedRes?.data || {});
  const jobId = queued?.job?.id;
  if (!jobId) {
    throw new Error(queuedRes?.message || 'Could not queue print job on backend.');
  }

  // Poll briefly so if the shop PC print-agent is running, the user sees live print confirmation
  const deadline = Date.now() + 6500;
  let lastStatus = 'pending';
  while (Date.now() < deadline) {
    await new Promise((r) => setTimeout(r, 750));
    try {
      const jobRes = await getCloudPrintJob(jobId);
      const job = jobRes?.status ? jobRes : jobRes?.data;
      if (job?.status === 'printed') {
        return { jobId, status: 'printed', agentOnline: true };
      }
      if (job?.status === 'failed') {
        const failErr = new Error(job.error_message || 'Shop PC failed to spool print job to TSC_TE244.');
        failErr.isJobFailure = true;
        throw failErr;
      }
      if (job?.status) lastStatus = job.status;
    } catch (pollErr) {
      if (pollErr?.isJobFailure) throw pollErr;
    }
  }

  return {
    jobId,
    status: lastStatus,
    agentOnline: Boolean(queued?.agent?.online)
  };
}

export async function printBarcodeLabels(items, copiesPerItem = 1, options = {}) {
  const list = Array.isArray(items) ? items.filter(Boolean) : (items ? [items] : []);
  if (list.length === 0) {
    if (typeof window !== 'undefined') window.alert('No barcodes to print.');
    return false;
  }
  if (typeof window === 'undefined') return false;

  const isJewellery = options.stickerType === 'jewellery_80x12' || options.stickerType === 'jewellery_50x12' || options.stickerType === 'jewellery';
  const settings = getLabelSettings();
  const printMethod = options.printMethod || settings.printMethod || 'browser';

  if (isJewellery && (printMethod === 'te244_usb' || printMethod === 'cloud_queue')) {
    const offsetX = options.jewelOffsetX !== undefined ? Number(options.jewelOffsetX) : settings.offsetX;
    const offsetY = options.jewelOffsetY !== undefined ? Number(options.jewelOffsetY) : settings.offsetY;
    const payload = buildTE244JewelleryTSPL(list, copiesPerItem, {
      ...options,
      offsetX,
      offsetY
    });

    if (payload.totalLabels === 0) {
      window.alert('No valid barcode values found to send to TSC TE244.');
      return false;
    }

    if (printMethod === 'cloud_queue') {
      try {
        const result = await sendTsplToCloudQueue(payload, options);
        window.dispatchEvent(new CustomEvent('npgrand:tspl-printed', {
          detail: {
            totalLabels: payload.totalLabels,
            ok: true,
            mode: 'cloud_queue',
            jobId: result.jobId,
            status: result.status,
            agentOnline: result.agentOnline
          }
        }));
        return true;
      } catch (err) {
        const msg = err?.message || 'Unable to queue print job on cloud server.';
        window.dispatchEvent(new CustomEvent('npgrand:tspl-printed', {
          detail: { ok: false, error: msg, mode: 'cloud_queue' }
        }));
        const useBrowser = window.confirm(
          `Cloud Shop Print failed (${msg}).\n\nClick OK to open the Browser Print dialog instead, or Cancel to download the raw .prn TSPL file.`
        );
        if (!useBrowser) {
          downloadTsplPrnFile(payload.bytes);
          return false;
        }
      }
    } else {
      try {
        const targetUrl = options.tscAgentUrl || settings.tscAgentUrl || 'http://127.0.0.1:9876/print-tag';
        await sendTsplToLocalAgent(payload, targetUrl);
        window.dispatchEvent(new CustomEvent('npgrand:tspl-printed', {
          detail: { totalLabels: payload.totalLabels, ok: true, mode: 'te244_usb' }
        }));
        return true;
      } catch (err) {
        const msg = err?.message || 'Unable to reach TSC TE244 Print Agent on 127.0.0.1:9876.';
        window.dispatchEvent(new CustomEvent('npgrand:tspl-printed', {
          detail: { ok: false, error: msg, mode: 'te244_usb' }
        }));
        const useBrowser = window.confirm(
          `Local USB Print failed (${msg}).\nTip: If you are on another computer, switch Print mode to "Cloud Shop PC"!\n\nClick OK to open the Browser Print dialog instead, or Cancel to download the raw .prn TSPL file.`
        );
        if (!useBrowser) {
          downloadTsplPrnFile(payload.bytes);
          return false;
        }
      }
    }
  }

  const html = await buildStickerPrintHtml(list, copiesPerItem, options);
  return openAndPrintHtml(html, {
    width: isJewellery ? 700 : 750,
    height: isJewellery ? 500 : 600
  });
}



