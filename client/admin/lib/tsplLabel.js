/**
 * TSC TE244 (203 DPI = 8 dots/mm) raw TSPL generator for NPGrand 80mm x 12mm
 * jewellery barcode dumbbell tags (Left Flap 1 Barcode | Center Divider | Flap 2 MRP & Details | Blank Tail).
 */

const DOTS_PER_MM = 8; // 203 DPI
const TAG_WIDTH_MM = 80;
const TAG_HEIGHT_MM = 12;
const TAG_GAP_MM = 3;

/**
 * 16x18 monochrome pattern for the Indian Rupee sign (₹), sized to match TSPL font "2" (12x20 dots).
 * '#' = black printed dot (TSPL bit 0), '.' = white/unprinted dot (TSPL bit 1).
 */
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

/**
 * Builds the TSPL binary payload (2 bytes wide x 18 rows = 36 bytes) for the Rupee symbol.
 * TSPL BITMAP polarity: bit 0 = black dot, bit 1 = white space.
 */
export function getRupeeBitmapBytes() {
  const bytes = new Uint8Array(2 * RUPEE_GLYPH_PATTERN.length);
  for (let row = 0; row < RUPEE_GLYPH_PATTERN.length; row++) {
    const line = RUPEE_GLYPH_PATTERN[row];
    let byte0 = 0xFF;
    let byte1 = 0xFF;
    for (let col = 0; col < 16; col++) {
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

function cleanTsplText(val) {
  return String(val ?? '')
    .replace(/[\r\n]+/g, ' ')
    .replace(/"/g, "'")
    .trim();
}

function normalizePriceNumber(mrpValue) {
  if (mrpValue === null || mrpValue === undefined || mrpValue === '') return '-';
  const num = Number(mrpValue);
  if (!Number.isFinite(num)) {
    return cleanTsplText(mrpValue).replace(/₹/g, '').trim() || '-';
  }
  return num.toLocaleString('en-IN');
}

function concatUint8Arrays(chunks) {
  let totalLen = 0;
  for (const c of chunks) totalLen += c.length;
  const out = new Uint8Array(totalLen);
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

function asciiBytes(str) {
  const arr = new Uint8Array(str.length);
  for (let i = 0; i < str.length; i++) {
    arr[i] = str.charCodeAt(i) & 0x7F;
  }
  return arr;
}

function resolveJewelFields(item, options = {}) {
  const barcode = cleanTsplText(item?.barcode || item?.code || item?.sku || '');
  const mrpRaw = item?.mrp ?? item?.variant_mrp ?? item?.catalog_mrp ?? item?.price ?? item?.sale_price ?? '';
  const mrp = normalizePriceNumber(mrpRaw);
  const productName = cleanTsplText(
    item?.product_name ?? item?.name ?? item?.title ?? item?.item_name ?? ''
  );
  const arrivalCode = cleanTsplText(
    item?.purchase_rate_alias ?? item?.rate_alias ?? item?.alias ?? options?.arrivalCode ?? ''
  );
  return { barcode, mrp, productName, arrivalCode };
}

/**
 * Compiles one or more jewellery items into raw TSC TE244 TSPL bytes + readable command text.
 * Uses NPGrand physical roll coordinates (203 DPI):
 *   Flap 1 (X: 12..192 dots)  -> Code 128 barcode
 *   Divider (X: 200 dots)     -> 2-dot vertical separator
 *   Flap 2 (X: 208..376 dots) -> MRP: ₹<price> (with embedded monochrome BITMAP) + Product Name + Arrival Code
 *   Tail (X: 384..640 dots)   -> Strictly blank adhesive wrapping neck
 *
 * @param {Object|Array<Object>} items
 * @param {number} [copiesPerItem=1]
 * @param {Object} [options]
 * @returns {{ bytes: Uint8Array, bytesBase64: string, tsplPreview: string, totalLabels: number }}
 */
export function buildTE244JewelleryTSPL(items, copiesPerItem = 1, options = {}) {
  const list = Array.isArray(items) ? items.filter(Boolean) : (items ? [items] : []);
  const offsetXDots = Math.round((Number(options.offsetX) || 0) * DOTS_PER_MM);
  const offsetYDots = Math.round((Number(options.offsetY) || 0) * DOTS_PER_MM);
  const density = Math.max(1, Math.min(15, Number(options.density) || 11));
  const speed = Math.max(1, Math.min(6, Number(options.speed) || 2));
  const gapMm = Number.isFinite(Number(options.gapMm)) ? Number(options.gapMm) : TAG_GAP_MM;

  const rupeeBytes = getRupeeBitmapBytes();
  const chunks = [];
  const previewLines = [];
  let totalLabels = 0;

  const pushText = (line) => {
    const withEol = `${line}\r\n`;
    chunks.push(asciiBytes(withEol));
    previewLines.push(line);
  };

  // Printer header (configured once at start of batch)
  pushText(`SIZE ${TAG_WIDTH_MM} mm, ${TAG_HEIGHT_MM} mm`);
  pushText(`GAP ${gapMm} mm, 0 mm`);
  pushText(`SPEED ${speed}`);
  pushText(`DENSITY ${density}`);
  pushText('DIRECTION 1');
  pushText('REFERENCE 0,0');
  pushText('OFFSET 0 mm');

  for (const item of list) {
    const requested = parseInt(item?.copies ?? copiesPerItem, 10);
    const copies = Math.max(1, Number.isFinite(requested) ? requested : 1);
    const fields = resolveJewelFields(item, options);
    if (!fields.barcode) continue;

    totalLabels += copies;

    const ox = offsetXDots;
    const oy = offsetYDots;

    pushText('CLS');
    // Flap 1: Left-aligned Code 128 barcode inside 0-25mm (X=12..192 dots)
    pushText(`BARCODE ${12 + ox},${14 + oy},"128",52,0,0,1,2,"${fields.barcode}"`);

    // Center fold divider at 25mm (X=200 dots)
    pushText(`BAR ${200 + ox},${6 + oy},2,84`);

    // Flap 2: MRP row inside 25.5-47mm (stops before tapered tail at 48-80mm)
    // "MRP:" in font "2" (12x20 dots/char -> 48 dots wide -> ends at X=256)
    pushText(`TEXT ${208 + ox},${18 + oy},"2",0,1,1,"MRP:"`);

    // Monochrome ₹ BITMAP (16x18 dots = 2 bytes x 18 rows, mode 0 overwrite) at X=258..274
    const bitmapPrefix = `BITMAP ${258 + ox},${18 + oy},2,18,0,`;
    chunks.push(asciiBytes(bitmapPrefix));
    chunks.push(rupeeBytes);
    chunks.push(asciiBytes('\r\n'));
    previewLines.push(`${bitmapPrefix}<36_BYTE_RUPEE_BITMAP>`);

    // Price value in font "2" (up to 8 chars inside X=274..376)
    const mrpTruncated = fields.mrp.length > 8 ? fields.mrp.slice(0, 8) : fields.mrp;
    pushText(`TEXT ${274 + ox},${18 + oy},"2",0,1,1,"${mrpTruncated}"`);

    // Line 2 & 3: Product Name + Arrival Code in font "1" (8x12 dots/char, max 20 chars fits X=208..368)
    const safeName = fields.productName.length > 18 ? fields.productName.slice(0, 18) : fields.productName;
    const safeArrival = fields.arrivalCode.length > 18 ? fields.arrivalCode.slice(0, 18) : fields.arrivalCode;
    const combinedLine = [safeName, safeArrival].filter(Boolean).join(' ');

    if (combinedLine && combinedLine.length <= 20) {
      pushText(`TEXT ${208 + ox},${48 + oy},"1",0,1,1,"${combinedLine}"`);
    } else {
      if (safeName) {
        pushText(`TEXT ${208 + ox},${46 + oy},"1",0,1,1,"${safeName}"`);
      }
      if (safeArrival) {
        const arrivalY = safeName ? 64 + oy : 48 + oy;
        pushText(`TEXT ${208 + ox},${arrivalY},"1",0,1,1,"${safeArrival}"`);
      }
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
