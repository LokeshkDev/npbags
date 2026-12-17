// Canonical ISO/IEC 15417 Code 128 Symbol Widths (Indices 0 to 106)
import { getLabelSettings } from './labelSettings.js';
import { generateCode128SVG } from './code128.js';
import {
  buildJewelleryPrintHtml,
  buildJewelleryTspl,
  buildJewelleryCalibrationHtml,
  buildJewellerySensorCalibrateTspl
} from './jewelleryLabel.js';

export { generateCode128SVG };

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

function mergeJewelleryOptions(options = {}, settings = getLabelSettings()) {
  const offsetX = options.jewelOffsetX !== undefined
    ? Number(options.jewelOffsetX)
    : (options.offsetX !== undefined ? Number(options.offsetX) : settings.offsetX);
  const offsetY = options.jewelOffsetY !== undefined
    ? Number(options.jewelOffsetY)
    : (options.offsetY !== undefined ? Number(options.offsetY) : settings.offsetY);
  const topMarginMm = options.jewelTopMarginMm !== undefined
    ? Number(options.jewelTopMarginMm)
    : (options.topMarginMm !== undefined ? Number(options.topMarginMm) : settings.topMarginMm);
  const gapMm = options.jewelGapMm !== undefined
    ? Number(options.jewelGapMm)
    : (options.gapMm !== undefined ? Number(options.gapMm) : settings.gapMm);
  const driverOffsetX = options.jewelDriverOffsetX !== undefined
    ? Number(options.jewelDriverOffsetX)
    : (options.driverOffsetX !== undefined ? Number(options.driverOffsetX) : settings.driverOffsetX);
  const rollFeedMode = options.jewelRollFeedMode || options.rollFeedMode || settings.rollFeedMode || 'per_label';
  const tsplPitchMode = options.jewelTsplPitchMode || options.tsplPitchMode || settings.tsplPitchMode || 'gap';

  return {
    ...options,
    offsetX: Number.isFinite(offsetX) ? offsetX : settings.offsetX,
    offsetY: Number.isFinite(offsetY) ? offsetY : settings.offsetY,
    topMarginMm: Number.isFinite(topMarginMm) ? topMarginMm : settings.topMarginMm,
    gapMm: Number.isFinite(gapMm) ? gapMm : settings.gapMm,
    driverOffsetX: Number.isFinite(driverOffsetX) ? driverOffsetX : (settings.driverOffsetX || 0),
    rollFeedMode: rollFeedMode === 'strip' ? 'strip' : 'per_label',
    tsplPitchMode: tsplPitchMode === 'continuous' ? 'continuous' : 'gap'
  };
}

function toBrowserJewelleryOptions(jewelOptions) {
  return {
    ...jewelOptions,
    offsetX: Number((Number(jewelOptions.offsetX || 0) + Number(jewelOptions.driverOffsetX || 0)).toFixed(2))
  };
}

function showFloatingPrintStatus(text, isError = false, autoHideMs = 4500) {
  if (typeof document === 'undefined' || typeof document.createElement !== 'function' || !document.body) {
    return () => {};
  }
  try {
    const existing = document.getElementById('npgrand-print-status-toast');
    if (existing) existing.remove();
    const toast = document.createElement('div');
    toast.id = 'npgrand-print-status-toast';
    toast.textContent = text;
    toast.style.position = 'fixed';
    toast.style.right = '20px';
    toast.style.bottom = '20px';
    toast.style.zIndex = '2147483646';
    toast.style.background = isError ? '#991b1b' : '#065935';
    toast.style.color = '#ffffff';
    toast.style.font = '700 12.5px system-ui, sans-serif';
    toast.style.padding = '10px 14px';
    toast.style.borderRadius = '8px';
    toast.style.boxShadow = '0 10px 25px rgba(15, 23, 42, 0.28)';
    document.body.appendChild(toast);
    let timer = null;
    if (autoHideMs > 0) {
      timer = setTimeout(() => {
        try { toast.remove(); } catch {}
      }, autoHideMs);
    }
    return () => {
      if (timer) clearTimeout(timer);
      try { toast.remove(); } catch {}
    };
  } catch {
    return () => {};
  }
}

export function buildNormalStickerCss({ offsetY = 7.0, offsetX = 0, scope = '' } = {}) {
  const s = scope ? `${scope.trim()} ` : '';
  const safeY = Number.isFinite(Number(offsetY)) ? Number(offsetY) : 7.0;
  const safeX = Number.isFinite(Number(offsetX)) ? Number(offsetX) : 0;
  return `
  ${s}.barcode-sticker {
    width: 34.5mm;
    height: 25mm;
    max-height: 25mm;
    border: none !important;
    padding-top: ${safeY.toFixed(2)}mm;
    padding-bottom: 0.6mm;
    padding-left: 1mm;
    padding-right: 1mm;
    display: flex;
    flex-direction: column;
    justify-content: flex-start;
    align-items: center;
    text-align: center;
    page-break-inside: avoid;
    break-inside: avoid;
    overflow: hidden;
    background: #ffffff !important;
    box-sizing: border-box;
    font-family: Arial, sans-serif;
    font-weight: 600;
  }
  ${s}.barcode-sticker > * {
    transform: ${safeX !== 0 ? `translateX(${safeX.toFixed(2)}mm)` : 'none'};
  }
  ${s}.product-name {
    width: 100%;
    font-family: Arial, sans-serif;
    font-size: 6.5pt;
    font-weight: 600;
    line-height: 1.1;
    text-align: center;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
    color: #000000 !important;
    padding: 0 0.5mm;
    margin-top: 0.9mm;
    margin-bottom: 0.35mm;
  }
  ${s}.barcode-bars-block {
    width: 29mm;
    margin: 0 auto;
    padding: 0;
    display: flex;
    flex-direction: column;
    align-items: center;
    box-sizing: border-box;
  }
  ${s}.barcode-svg-container {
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
  ${s}.barcode-svg-container svg {
    width: 100% !important;
    height: 100% !important;
    display: block;
    background: #ffffff !important;
  }
  ${s}.barcode-svg-container svg rect {
    stroke: none !important;
    stroke-width: 0 !important;
    shape-rendering: crispEdges !important;
  }
  ${s}.info-row {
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
  ${s}.code-text {
    font-size: 5.8pt;
    font-weight: 600;
    font-family: Arial, sans-serif;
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
  ${s}.variant-text {
    font-size: 5.6pt;
    font-weight: 600;
    font-family: Arial, sans-serif;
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
  ${s}.mrp-text {
    width: 100%;
    font-family: Arial, sans-serif;
    font-size: 9.5pt;
    font-weight: 600;
    line-height: 1;
    letter-spacing: -0.2px;
    white-space: nowrap;
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 1.5mm;
    margin-top: 0.45mm;
    position: relative;
    top: -1px;
  }
  ${s}.mrp-text .mrp-label {
    font-family: Arial, sans-serif;
    font-size: 6.8pt;
    font-weight: 600;
    letter-spacing: 0;
  }
  ${s}.size-badge {
    font-family: Arial, sans-serif;
    font-size: 7.5pt;
    font-weight: 600;
    border: 0.8px solid #000000;
    padding: 0.2mm 1.2mm;
    border-radius: 0.5mm;
    letter-spacing: 0.2px;
    line-height: 1;
    display: inline-block;
  }`;
}

export async function buildStickerPrintHtml(items, copiesPerItem = 1, options = {}) {
  const list = Array.isArray(items) ? items.filter(Boolean) : (items ? [items] : []);
  const stickerType = options.stickerType || options.type || 'normal_35x25';
  const isJewellery = stickerType === 'jewellery_80x12' || stickerType === 'jewellery_50x12' || stickerType === 'jewellery';
  const isToy = stickerType === 'toy';

  if (isJewellery) {
    return buildJewelleryPrintHtml(list, copiesPerItem, toBrowserJewelleryOptions(mergeJewelleryOptions(options)));
  }

  const settings = getLabelSettings();
  const normalOffsetY = options.normalOffsetY !== undefined
    ? Number(options.normalOffsetY)
    : (settings.normalOffsetY !== undefined ? Number(settings.normalOffsetY) : 7.0);
  const normalOffsetX = options.normalOffsetX !== undefined
    ? Number(options.normalOffsetX)
    : (settings.normalOffsetX !== undefined ? Number(settings.normalOffsetX) : 0);

  const stickerCards = [];

  list.forEach(item => {
    const requested = parseInt(item?.copies ?? copiesPerItem, 10);
    const copies = Math.max(1, Number.isFinite(requested) ? requested : 1);
    const renderFn = isToy ? renderToySticker : renderNormalSticker;
    for (let c = 0; c < copies; c++) {
      stickerCards.push(renderFn(item, { ...options }));
    }
  });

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
    font-family: Arial, sans-serif;
    background: #ffffff;
    -webkit-print-color-adjust: exact !important;
    print-color-adjust: exact !important;
    font-weight: 600;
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
  ${buildNormalStickerCss({ offsetY: normalOffsetY, offsetX: normalOffsetX })}
</style>
</head>
<body>
  <div class="sticker-grid">${normalRowsHtml}</div>
</body>
</html>
`;
}

function openAndPrintHtml(html, { width = 750, height = 600 } = {}) {
  if (typeof window === 'undefined' || typeof document === 'undefined') return false;

  // 1) Popup window. It must be opened synchronously from the click handler so
  //    the browser treats it as user-initiated and does not block it. We keep it
  //    open until printing really finishes (closing it too early cancels the job).
  let printWin = null;
  try {
    printWin = window.open('', '_blank', `width=${width},height=${height}`);
  } catch (err) {
    console.error('[print] window.open failed', err);
  }

  if (printWin && !printWin.closed) {
    let popupReady = false;
    try {
      printWin.document.open();
      printWin.document.write(html);
      printWin.document.close();
      popupReady = true;
    } catch (err) {
      console.error('[print] writing popup document failed', err);
      try { printWin.close(); } catch {}
    }

    if (popupReady) {
      let printed = false;
      const closeLater = () => {
        try {
          if (printWin && !printWin.closed) printWin.close();
        } catch {}
      };
      const doPrint = () => {
        if (printed) return;
        printed = true;
        try {
          printWin.addEventListener('afterprint', () => setTimeout(closeLater, 400), { once: true });
        } catch {}
        try {
          printWin.focus();
          printWin.print();
        } catch (err) {
          console.error('[print] popup print failed', err);
        }
      };

      if (printWin.document.readyState === 'complete') {
        setTimeout(doPrint, 300);
      } else {
        printWin.addEventListener('load', () => setTimeout(doPrint, 300), { once: true });
        setTimeout(doPrint, 1000);
      }
      // Safety net: never leave an orphan print window open forever.
      const orphanTimer = setTimeout(closeLater, 120000);
      orphanTimer?.unref?.();
      return true;
    }
  }

  // 2) Popup blocked or unavailable → on-screen print overlay with direct Print & Close actions.
  try {
    const existing = document.getElementById('npgrand-print-frame');
    if (existing) existing.remove();
    const existingNote = document.getElementById('npgrand-print-note');
    if (existingNote) existingNote.remove();

    const note = document.createElement('div');
    note.id = 'npgrand-print-note';
    note.style.position = 'fixed';
    note.style.left = '0';
    note.style.right = '0';
    note.style.top = '0';
    note.style.zIndex = '2147483648';
    note.style.background = '#0f172a';
    note.style.color = '#ffffff';
    note.style.font = '600 13px system-ui, sans-serif';
    note.style.padding = '9px 14px';
    note.style.display = 'flex';
    note.style.alignItems = 'center';
    note.style.justifyContent = 'center';
    note.style.gap = '12px';

    const labelSpan = document.createElement('span');
    labelSpan.textContent = 'Label print preview ready — opening print dialog…';
    note.appendChild(labelSpan);

    const frame = document.createElement('iframe');
    frame.id = 'npgrand-print-frame';
    frame.setAttribute('title', 'NPGrand label print');
    frame.style.position = 'fixed';
    frame.style.left = '0';
    frame.style.top = '42px';
    frame.style.width = '100vw';
    frame.style.height = 'calc(100vh - 42px)';
    frame.style.border = '0';
    frame.style.background = '#ffffff';
    frame.style.zIndex = '2147483647';

    let cleanupTimer = null;
    const cleanup = () => {
      if (cleanupTimer) clearTimeout(cleanupTimer);
      try { frame.remove(); } catch {}
      try { note.remove(); } catch {}
    };

    const printBtn = document.createElement('button');
    printBtn.type = 'button';
    printBtn.textContent = 'Print Now';
    printBtn.style.background = '#16a34a';
    printBtn.style.color = '#ffffff';
    printBtn.style.border = 'none';
    printBtn.style.borderRadius = '5px';
    printBtn.style.padding = '4px 12px';
    printBtn.style.fontWeight = '700';
    printBtn.style.cursor = 'pointer';

    const closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.textContent = 'Close';
    closeBtn.style.background = '#334155';
    closeBtn.style.color = '#ffffff';
    closeBtn.style.border = 'none';
    closeBtn.style.borderRadius = '5px';
    closeBtn.style.padding = '4px 10px';
    closeBtn.style.fontWeight = '700';
    closeBtn.style.cursor = 'pointer';
    closeBtn.onclick = cleanup;

    note.appendChild(printBtn);
    note.appendChild(closeBtn);

    document.body.appendChild(note);
    document.body.appendChild(frame);

    const frameDoc = frame.contentWindow.document;
    frameDoc.open();
    frameDoc.write(html);
    frameDoc.close();

    const invokeIframePrint = () => {
      try {
        const win = frame.contentWindow;
        if (!win) return;
        try {
          win.addEventListener('afterprint', () => setTimeout(cleanup, 400), { once: true });
        } catch {}
        win.focus();
        win.print();
      } catch (err) {
        console.error('[print] iframe print failed', err);
      }
    };

    printBtn.onclick = invokeIframePrint;

    let printed = false;
    const triggerPrint = () => {
      if (printed) return;
      printed = true;
      invokeIframePrint();
      cleanupTimer = setTimeout(cleanup, 90000);
      cleanupTimer?.unref?.();
    };

    if (frame.contentWindow.document.readyState === 'complete') {
      setTimeout(triggerPrint, 250);
    } else {
      frame.addEventListener('load', () => setTimeout(triggerPrint, 250), { once: true });
      setTimeout(triggerPrint, 1000);
    }
    return true;
  } catch (err) {
    console.error('[print] iframe print unavailable', err);
  }

  window.alert('Could not open the print dialog. Please allow pop-ups for this site and try again.');
  return false;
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

  const agentOnline = Boolean(queued?.agent?.online);
  // Poll briefly so if the shop PC print-agent is running, the user sees live print confirmation.
  // When the shop agent is already known to be offline, do a quick single check instead of hanging 6.5s.
  const deadline = Date.now() + (agentOnline ? 6500 : 900);
  let lastStatus = 'pending';
  while (Date.now() < deadline) {
    await new Promise((r) => setTimeout(r, agentOnline ? 750 : 600));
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
    agentOnline
  };
}

async function printBarcodeLabelsInner(items, copiesPerItem = 1, options = {}) {
  const list = Array.isArray(items) ? items.filter(Boolean) : (items ? [items] : []);
  if (list.length === 0) {
    if (typeof window !== 'undefined') window.alert('No barcodes to print.');
    return false;
  }
  if (typeof window === 'undefined') return false;

  const isJewellery = options.stickerType === 'jewellery_80x12' || options.stickerType === 'jewellery_50x12' || options.stickerType === 'jewellery';
  const settings = getLabelSettings();
  const printMethod = options.printMethod || settings.printMethod || 'browser';
  const jewelOptions = mergeJewelleryOptions(options, settings);
  const browserJewelOptions = toBrowserJewelleryOptions(jewelOptions);

  // Browser print for the jewellery tag: build the HTML synchronously and open
  // the print window inside the click handler. If we await first, the browser
  // no longer treats window.open() as user-initiated and blocks it.
  if (isJewellery && printMethod === 'browser') {
    const html = buildJewelleryPrintHtml(list, copiesPerItem, browserJewelOptions);
    return openAndPrintHtml(html, { width: 700, height: 500 });
  }

  if (isJewellery && (printMethod === 'te244_usb' || printMethod === 'cloud_queue')) {
    const payload = buildJewelleryTspl(list, copiesPerItem, jewelOptions);

    if (payload.totalLabels === 0) {
      window.alert('No valid barcode values found to send to TSC TE244.');
      return false;
    }

    if (printMethod === 'cloud_queue') {
      const dismissPending = showFloatingPrintStatus(`Sending ${payload.totalLabels} jewellery tag(s) to Shop PC…`, false, 0);
      try {
        const result = await sendTsplToCloudQueue(payload, options);
        dismissPending();
        if (result.status !== 'printed' && result.agentOnline === false) {
          if (typeof window.dispatchEvent === 'function' && typeof CustomEvent === 'function') {
            window.dispatchEvent(new CustomEvent('npgrand:tspl-printed', {
              detail: { ok: false, error: `Shop PC offline — opened Browser Print`, mode: 'cloud_queue' }
            }));
          }
          showFloatingPrintStatus('Shop PC offline — opened Browser Print');
        } else {
          if (typeof window.dispatchEvent === 'function' && typeof CustomEvent === 'function') {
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
          }
          showFloatingPrintStatus(
            result.status === 'printed'
              ? `✓ Shop PC printed ${payload.totalLabels} tag(s)`
              : `✓ Queued ${payload.totalLabels} tag(s) for Shop PC (Job #${result.jobId})`
          );
          return true;
        }
      } catch (err) {
        dismissPending();
        const msg = err?.message || 'Unable to reach Shop PC.';
        if (typeof window.dispatchEvent === 'function' && typeof CustomEvent === 'function') {
          window.dispatchEvent(new CustomEvent('npgrand:tspl-printed', {
            detail: { ok: false, error: msg, mode: 'cloud_queue' }
          }));
        }
        showFloatingPrintStatus('Cloud print unavailable — opened Browser Print');
      }
    } else {
      const dismissPending = showFloatingPrintStatus(`Sending ${payload.totalLabels} jewellery tag(s) to TE244 USB…`, false, 0);
      try {
        const targetUrl = options.tscAgentUrl || settings.tscAgentUrl || 'http://127.0.0.1:9876/print-tag';
        await sendTsplToLocalAgent(payload, targetUrl);
        dismissPending();
        if (typeof window.dispatchEvent === 'function' && typeof CustomEvent === 'function') {
          window.dispatchEvent(new CustomEvent('npgrand:tspl-printed', {
            detail: { totalLabels: payload.totalLabels, ok: true, mode: 'te244_usb' }
          }));
        }
        showFloatingPrintStatus(`✓ Sent ${payload.totalLabels} jewellery tag(s) to TE244 USB`);
        return true;
      } catch (err) {
        dismissPending();
        const msg = err?.message || 'Local USB Print Agent offline.';
        if (typeof window.dispatchEvent === 'function' && typeof CustomEvent === 'function') {
          window.dispatchEvent(new CustomEvent('npgrand:tspl-printed', {
            detail: { ok: false, error: msg, mode: 'te244_usb' }
          }));
        }
        showFloatingPrintStatus('USB print agent offline — opened Browser Print');
      }
    }
  }

  const html = isJewellery
    ? buildJewelleryPrintHtml(list, copiesPerItem, browserJewelOptions)
    : await buildStickerPrintHtml(list, copiesPerItem, options);
  return openAndPrintHtml(html, {
    width: isJewellery ? 700 : 750,
    height: isJewellery ? 500 : 600
  });
}

export async function calibrateJewellerySensor(options = {}) {
  if (typeof window === 'undefined') return false;
  const settings = getLabelSettings();
  const printMethod = options.printMethod || settings.printMethod || 'browser';
  const payload = buildJewellerySensorCalibrateTspl();
  try {
    if (printMethod === 'cloud_queue') {
      await sendTsplToCloudQueue(payload, { ...options, sourcePage: 'calibrate' });
      showFloatingPrintStatus('✓ Sent TE244 sensor calibration (GAPDETECT) to Shop PC');
      return true;
    }
    const targetUrl = options.tscAgentUrl || settings.tscAgentUrl || 'http://127.0.0.1:9876/print-tag';
    await sendTsplToLocalAgent(payload, targetUrl);
    showFloatingPrintStatus('✓ Sent TE244 sensor calibration (GAPDETECT)');
    return true;
  } catch (err) {
    showFloatingPrintStatus(err?.message || 'Sensor calibration requires USB or Shop PC print agent.', true);
    return false;
  }
}

export async function printBarcodeLabels(items, copiesPerItem = 1, options = {}) {
  try {
    return await printBarcodeLabelsInner(items, copiesPerItem, options);
  } catch (err) {
    if (typeof console !== 'undefined') console.error('[printBarcodeLabels] failed', err);
    if (typeof window !== 'undefined' && typeof window.alert === 'function') {
      window.alert(`Print failed: ${err?.message || err}`);
    }
    return false;
  }
}



