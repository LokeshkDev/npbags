import { generateCode128SVG } from './code128.js';

export function getCleanBarcodeSVG(item, options = {}) {
  if (item?.barcode) {
    return generateCode128SVG(item.barcode, options);
  }
  return item?.svg || '';
}

export function firstNonEmpty(...values) {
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
