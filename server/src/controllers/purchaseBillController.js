const slugify = require('slugify');
const { query, withTransaction } = require('../config/db');
const { sendSuccess, sendError } = require('../utils/response');
const { normalizeScanCode } = require('../utils/purchaseScan');
const { generateBarcodeSVG, generateProductBarcodes, assignVariantBarcode } = require('../utils/barcode');
const {
  isLegacyFullyAppliedBill,
  isBillFullyStockApplied,
  computeStockDelta,
  itemQuantity,
  itemAppliedQty
} = require('../utils/purchaseStock');
const {
  getMainBranchId,
  isProductVisibleInBranch,
  resolveRequestBranchId,
  assertBranchAccess,
  syncBranchVisibilityOnCreate,
  adjustRegionalBranchStock
} = require('../utils/branchStock');

function toMoney(value) {
  const num = Number(value);
  return Number.isFinite(num) ? Math.round(num * 100) / 100 : 0;
}

function parseRateValue(value) {
  if (value === null || value === undefined) return 0;
  if (typeof value === 'number') return Number.isFinite(value) ? value : 0;
  const cleaned = String(value).replace(/[^0-9.-]/g, '');
  const parsed = parseFloat(cleaned);
  return Number.isFinite(parsed) ? parsed : 0;
}

function paymentStatusFor(grandTotal, paid) {
  const total = toMoney(grandTotal);
  const amountPaid = toMoney(paid);
  if (amountPaid <= 0) return 'Unpaid';
  if (amountPaid >= total) return 'Paid';
  return 'Partially Paid';
}

function normalizePurchaseRate(value) {
  if (value === undefined || value === null) return null;
  const trimmed = String(value).trim();
  return trimmed === '' ? null : trimmed;
}

function normalizeGstType(value) {
  return String(value || '').toLowerCase() === 'inclusive' ? 'inclusive' : 'exclusive';
}

function normalizeDiscountType(value) {
  return String(value || '').toLowerCase() === 'percent' ? 'percent' : 'flat';
}

function normalizeDate(value) {
  if (value === undefined || value === null || value === '') return null;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  return date.toISOString().slice(0, 10);
}

function computeLineCosting({
  rateValue,
  quantity,
  mrp,
  gstType,
  gstRate,
  discountType,
  discountValue,
  sellingPrice
}) {
  const qty = Math.max(1, parseInt(quantity, 10) || 1);
  const rate = toMoney(rateValue);
  const gstPct = Math.max(0, Number.parseFloat(gstRate) || 0);
  const landingUnit = normalizeGstType(gstType) === 'exclusive' && gstPct > 0 && rate > 0
    ? toMoney(rate * (1 + gstPct / 100))
    : rate;

  const grossAmount = toMoney(landingUnit * qty);
  const type = normalizeDiscountType(discountType);
  const value = Math.max(0, toMoney(discountValue));
  const discountAmount = type === 'percent'
    ? toMoney((grossAmount * Math.min(100, value)) / 100)
    : Math.min(grossAmount, toMoney(value));
  const totalAmount = toMoney(grossAmount - discountAmount);

  const mrpValue = toMoney(mrp);
  const sellValue = toMoney(sellingPrice);
  const marginBase = mrpValue > 0 ? mrpValue : sellValue;
  const purchaseMargin = marginBase > 0 && landingUnit > 0
    ? Math.round(((marginBase - landingUnit) / marginBase) * 1000) / 10
    : 0;
  const landingMargin = sellValue > 0 && landingUnit > 0
    ? Math.round(((sellValue - landingUnit) / sellValue) * 1000) / 10
    : 0;

  return {
    discount_type: type,
    discount_value: type === 'percent' ? Math.min(100, value) : value,
    discount_amount: discountAmount,
    gross_amount: grossAmount,
    total_amount: totalAmount,
    landing_cost: landingUnit,
    purchase_margin: purchaseMargin,
    landing_margin: landingMargin
  };
}

async function recordPurchaseRateHistory(tx, productId, oldRate, newRate, userId = null) {
  const previous = normalizePurchaseRate(oldRate);
  const next = normalizePurchaseRate(newRate);
  if (previous === next) return;
  try {
    await tx.query(
      `INSERT INTO product_purchase_rate_history (product_id, old_rate, new_rate, changed_by)
       VALUES (?, ?, ?, ?)`,
      [productId, previous, next, userId || null]
    );
  } catch (error) {
    console.error('Could not record purchase rate history:', error.message);
  }
}

function httpError(message, statusCode = 400) {
  const error = new Error(message);
  error.statusCode = statusCode;
  return error;
}

function formatDate(value) {
  if (!value) return new Date().toISOString().slice(0, 10);
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return new Date().toISOString().slice(0, 10);
  return date.toISOString().slice(0, 10);
}

async function generateBillNumber(tx) {
  const datePart = new Date().toISOString().slice(0, 10).replace(/-/g, '');
  for (let attempt = 0; attempt < 10; attempt += 1) {
    const suffix = Math.floor(1000 + Math.random() * 9000);
    const candidate = `PB-${datePart}-${suffix}`;
    const existing = await tx.query('SELECT id FROM purchase_bills WHERE bill_number = ? LIMIT 1', [candidate]);
    if (existing.length === 0) return candidate;
  }
  return `PB-${Date.now()}`;
}

async function resolveProductForItem(tx, item, vendorId, userId, targetBranchId = null) {
  const mainBranchId = await getMainBranchId(tx);
  const branchId = Math.max(1, parseInt(targetBranchId || mainBranchId, 10) || mainBranchId);
  const isRegional = branchId !== mainBranchId;
  let productId = item.product_id || item.id || null;
  let product = null;
  const scannedBarcode = normalizeScanCode(item.scanned_barcode || item.barcode || '');

  if (productId) {
    const rows = await tx.query('SELECT * FROM products WHERE id = ? LIMIT 1', [productId]);
    if (rows.length > 0) {
      const visible = await isProductVisibleInBranch(tx, rows[0], branchId);
      if (!visible) {
        throw httpError(`Product "${rows[0].name}" belongs to another branch and cannot be updated here unless pushed to this branch.`, 403);
      }
      product = rows[0];
    }
  }

  if (!product && item.product_name) {
    // Only match a product owned by or explicitly active in the target branch
    const rows = await tx.query(
      `SELECT * FROM products
       WHERE LOWER(name) = LOWER(?) OR LOWER(slug) = LOWER(?)
       ORDER BY CASE WHEN branch_id = ? THEN 0 ELSE 1 END, id ASC`,
      [String(item.product_name).trim(), slugify(String(item.product_name), { lower: true, strict: true }), branchId]
    );
    for (const candidate of rows) {
      if (await isProductVisibleInBranch(tx, candidate, branchId)) {
        product = candidate;
        break;
      }
    }
  }

  if (!product && scannedBarcode) {
    const rows = await tx.query(
      `SELECT p.* FROM product_barcodes pb
       JOIN products p ON pb.product_id = p.id
       WHERE pb.barcode = ? AND pb.status = 'active'
       ORDER BY CASE WHEN p.branch_id = ? THEN 0 ELSE 1 END, p.id ASC`,
      [scannedBarcode, branchId]
    );
    for (const candidate of rows) {
      if (await isProductVisibleInBranch(tx, candidate, branchId)) {
        product = candidate;
        break;
      }
    }
  }

  if (!product && !item.product_name && scannedBarcode) {
    item.product_name = `Scanned Product ${scannedBarcode}`;
  }

  if (!product) {
    const name = String(item.product_name || item.name || '').trim();
    if (!name) throw httpError('Each purchase bill item needs a product or product name');

    const rateValue = parseRateValue(item.rate_value !== undefined ? item.rate_value : item.purchase_rate);
    const price = toMoney(item.price || item.mrp || (rateValue > 0 ? rateValue : 1));

    let baseSlug = slugify(name, { lower: true, strict: true }) || `purchase-product-${Date.now()}`;
    const slugTaken = await tx.query('SELECT id FROM products WHERE slug = ? LIMIT 1', [baseSlug]);
    if (slugTaken.length > 0) baseSlug = `${baseSlug}-${Math.floor(1000 + Math.random() * 9000)}`;

    const productIdToCreate = item.new_product_id || baseSlug;
    await tx.query(
      `INSERT INTO products (
        id, slug, name, category_id, price, sale_price, mrp, purchase_price, purchased_rate,
        vendor_id, branch_id, stock, is_active, is_online, is_offline, is_featured
      ) VALUES (?, ?, ?, ?, ?, 0, ?, ?, ?, ?, ?, 0, 1, ?, 1, 0)`,
      [
        productIdToCreate,
        baseSlug,
        name,
        item.category_id || null,
        price,
        item.mrp ? toMoney(item.mrp) : price,
        rateValue,
        item.purchase_rate !== undefined ? String(item.purchase_rate) : (item.rate_value !== undefined ? String(item.rate_value) : null),
        vendorId || null,
        branchId,
        isRegional ? 0 : 1
      ]
    );

    const rows = await tx.query('SELECT * FROM products WHERE id = ? LIMIT 1', [productIdToCreate]);
    product = rows[0];
    await syncBranchVisibilityOnCreate(tx, productIdToCreate, branchId, 0);

    if (scannedBarcode) {
      try {
        const existingBarcode = await tx.query('SELECT id FROM product_barcodes WHERE barcode = ? LIMIT 1', [scannedBarcode]);
        if (existingBarcode.length === 0) {
          const sequenceRows = await tx.query('SELECT COALESCE(MAX(barcode_sequence), 0) AS max_sequence FROM product_barcodes');
          const nextSequence = (parseInt(sequenceRows[0]?.max_sequence, 10) || 0) + 1;
          await tx.query(
            `INSERT INTO product_barcodes (product_id, barcode, barcode_sequence, is_primary, status, created_by)
             VALUES (?, ?, ?, 1, 'active', ?)`,
            [productIdToCreate, scannedBarcode, nextSequence, userId || null]
          );
        }
      } catch (barcodeError) {
        console.warn('[PurchaseBill] Could not link scanned barcode:', barcodeError.message);
      }
    }
  }

  const canMutateMasterMetadata = !isRegional || Number(product.branch_id || mainBranchId) === branchId;

  let variantId = item.variant_id ? parseInt(item.variant_id, 10) : null;
  let variantInfo = item.variant_info || null;
  const requestedNewVariant = item.new_variant || item.newVariant || null;

  // A purchase bill can introduce a brand-new variant for an existing product.
  // Create (or reuse) the variant row here so the bill line gets a real variant_id.
  if (!variantId && requestedNewVariant && (requestedNewVariant.color_name || requestedNewVariant.size_name || requestedNewVariant.sku || requestedNewVariant.model_name || requestedNewVariant.barcode)) {
    const colorName = String(requestedNewVariant.color_name || '').trim() || 'Standard';
    const sizeName = String(requestedNewVariant.size_name || '').trim() || 'Standard';
    const modelName = String(requestedNewVariant.model_name || '').trim() || null;
    const colorHex = String(requestedNewVariant.color_hex || '').trim() || '#000000';

    // Only reuse if a variant with the exact SAME model_name exists, or an empty-model variant with matching color+size.
    // NEVER overwrite an existing variant that has a different model_name!
    let existingMatch = null;
    if (modelName) {
      const matchByModel = await tx.query(
        'SELECT * FROM product_variants WHERE product_id = ? AND LOWER(model_name) = LOWER(?) LIMIT 1',
        [product.id, modelName]
      );
      if (matchByModel.length > 0) existingMatch = matchByModel[0];
    }
    if (!existingMatch) {
      const matchByColorSize = await tx.query(
        `SELECT * FROM product_variants
         WHERE product_id = ? AND LOWER(color_name) = LOWER(?) AND LOWER(size_name) = LOWER(?)
           AND (model_name IS NULL OR TRIM(model_name) = '')
         LIMIT 1`,
        [product.id, colorName, sizeName]
      );
      if (matchByColorSize.length > 0) existingMatch = matchByColorSize[0];
    }

    const parseNullableNum = (val) => {
      if (val === undefined || val === null || String(val).trim() === '') return null;
      const n = parseFloat(val);
      return Number.isFinite(n) ? n : null;
    };
    const vPurchaseRate = parseNullableNum(requestedNewVariant.purchase_rate) ?? parseNullableNum(item.purchase_rate);
    const vMrp = parseNullableNum(requestedNewVariant.mrp) ?? parseNullableNum(item.mrp);
    const vPrice = parseNullableNum(requestedNewVariant.price) ?? parseNullableNum(item.price);
    const vSalePrice = parseNullableNum(requestedNewVariant.sale_price) ?? vPrice ?? parseNullableNum(item.sale_price);
    const vPurchaseRateAlias = String(
      (requestedNewVariant && (requestedNewVariant.rate_alias || requestedNewVariant.purchase_rate_alias)) ||
      item.purchase_rate_alias || ''
    ).trim() || null;

    if (existingMatch) {
      variantId = existingMatch.id;
      if (canMutateMasterMetadata) {
        await tx.query(
          `UPDATE product_variants
           SET model_name = COALESCE(?, model_name),
               purchase_price = COALESCE(?, purchase_price),
               purchase_rate_alias = COALESCE(?, purchase_rate_alias),
               mrp = COALESCE(?, mrp),
               price = COALESCE(?, price),
               sale_price = COALESCE(?, sale_price)
           WHERE id = ?`,
          [
            modelName && (!existingMatch.model_name || !existingMatch.model_name.trim()) ? modelName : null,
            vPurchaseRate,
            vPurchaseRateAlias,
            vMrp,
            vPrice,
            vSalePrice,
            variantId
          ]
        );
      }
    } else {
      // DO NOT OVERRIDE! Create brand new entry in product_variants for this product
      const requestedSku = String(requestedNewVariant.sku || '').trim();
      const generatedSku = `NP-${product.id}-${slugify(`${modelName || colorName}-${sizeName}`, { lower: false, strict: true }) || Date.now()}`;
      const newSku = (requestedSku || generatedSku).slice(0, 64);
      const insertVariant = await tx.query(
        `INSERT INTO product_variants (product_id, model_name, color_name, color_hex, size_name, stock_quantity, purchase_price, purchase_rate_alias, sku, mrp, price, sale_price)
         VALUES (?, ?, ?, ?, ?, 0, ?, ?, ?, ?, ?, ?)`,
        [
          product.id,
          modelName,
          colorName,
          colorHex,
          sizeName,
          vPurchaseRate,
          vPurchaseRateAlias,
          newSku,
          vMrp,
          vPrice,
          vSalePrice
        ]
      );
      variantId = insertVariant.insertId;
    }
    variantInfo = variantInfo || [modelName, colorName, sizeName].filter(Boolean).join(' / ');
  }

  const requestedBarcode = String(
    (requestedNewVariant && (requestedNewVariant.barcode || requestedNewVariant.scanned_barcode)) || ''
  ).trim();
  if (variantId && requestedBarcode) {
    try {
      await assignVariantBarcode(tx, product.id, variantId, {
        size: (item.variant_size || item.size_name || (requestedNewVariant && requestedNewVariant.size_name) || '') || null,
        color: (item.variant_color || item.color_name || (requestedNewVariant && requestedNewVariant.color_name) || '') || null,
        barcode: requestedBarcode
      }, userId || null);
    } catch (barcodeError) {
      console.warn('[PurchaseBill] Could not assign variant barcode:', barcodeError.message);
    }
  }

  const itemModelName = String(item.model_name || (requestedNewVariant && requestedNewVariant.model_name) || '').trim() || null;
  const itemRateAlias = String(
    (requestedNewVariant && (requestedNewVariant.rate_alias || requestedNewVariant.purchase_rate_alias)) ||
    item.purchase_rate_alias ||
    ''
  ).trim() || null;

  const parseNullableField = (val) => {
    if (val === undefined || val === null || String(val).trim() === '') return null;
    const n = parseFloat(val);
    return Number.isFinite(n) ? n : null;
  };
  let resolvedVariantMrp = null;

  if (variantId) {
    const variants = await tx.query(
      'SELECT * FROM product_variants WHERE id = ? AND product_id = ? LIMIT 1',
      [variantId, product.id]
    );
    if (variants.length === 0) throw httpError(`Selected variant does not belong to ${product.name}`, 400);
    const variant = variants[0];

    const vPurchaseRate = parseNullableField(item.purchase_rate) ?? parseNullableField(requestedNewVariant?.purchase_rate);
    const vMrp = parseNullableField(item.mrp) ?? parseNullableField(requestedNewVariant?.mrp);
    const vPrice = parseNullableField(item.price) ?? parseNullableField(requestedNewVariant?.price);
    const vSalePrice = parseNullableField(item.sale_price) ?? vPrice ?? parseNullableField(requestedNewVariant?.sale_price);

    // If itemModelName is given and the existing variant already has a DIFFERENT model_name, DO NOT OVERRIDE!
    if (itemModelName && variant.model_name && variant.model_name.trim().toLowerCase() !== itemModelName.toLowerCase()) {
      // Check if another variant with this model_name already exists for this product
      const existingModelVar = await tx.query(
        'SELECT * FROM product_variants WHERE product_id = ? AND LOWER(model_name) = LOWER(?) LIMIT 1',
        [product.id, itemModelName]
      );
      if (existingModelVar.length > 0) {
        variantId = existingModelVar[0].id;
        if (canMutateMasterMetadata && (itemRateAlias !== null || vPurchaseRate !== null || vMrp !== null || vPrice !== null || vSalePrice !== null)) {
          await tx.query(
            `UPDATE product_variants
             SET purchase_rate_alias = COALESCE(?, purchase_rate_alias),
                 purchase_price = COALESCE(?, purchase_price),
                 mrp = COALESCE(?, mrp),
                 price = COALESCE(?, price),
                 sale_price = COALESCE(?, sale_price)
             WHERE id = ?`,
            [itemRateAlias, vPurchaseRate, vMrp, vPrice, vSalePrice, variantId]
          );
        }
        resolvedVariantMrp = vMrp ?? parseNullableField(existingModelVar[0].mrp);
      } else {
        // Create new variant entry in product_variants!
        const newSku = `NP-${product.id}-${slugify(itemModelName, { lower: false, strict: true }) || Date.now()}`.slice(0, 64);
        const ins = await tx.query(
          `INSERT INTO product_variants (product_id, model_name, color_name, color_hex, size_name, stock_quantity, purchase_price, purchase_rate_alias, sku, mrp, price, sale_price)
           VALUES (?, ?, ?, ?, ?, 0, ?, ?, ?, ?, ?, ?)`,
          [
            product.id,
            itemModelName,
            variant.color_name || 'Standard',
            variant.color_hex || '#000000',
            variant.size_name || 'Standard',
            vPurchaseRate,
            itemRateAlias,
            newSku,
            vMrp,
            vPrice,
            vSalePrice
          ]
        );
        variantId = ins.insertId;
        resolvedVariantMrp = vMrp;
      }
    } else {
      // Matches or was empty: update prices, model_name, and rate alias only when owning branch or Main
      if (canMutateMasterMetadata) {
        await tx.query(
          `UPDATE product_variants
           SET model_name = COALESCE(?, model_name),
               purchase_price = COALESCE(?, purchase_price),
               purchase_rate_alias = COALESCE(?, purchase_rate_alias),
               mrp = COALESCE(?, mrp),
               price = COALESCE(?, price),
               sale_price = COALESCE(?, sale_price)
           WHERE id = ?`,
          [itemModelName, vPurchaseRate, itemRateAlias, vMrp, vPrice, vSalePrice, variantId]
        );
      }
      resolvedVariantMrp = vMrp ?? parseNullableField(variant.mrp);
    }
    const finalModelName = itemModelName || variant.model_name || null;
    variantInfo = variantInfo || [finalModelName, variant.color_name, variant.size_name].filter(Boolean).join(' / ');
  } else if (itemModelName) {
    const vPurchaseRate = parseNullableField(item.purchase_rate) ?? parseNullableField(requestedNewVariant?.purchase_rate);
    const vMrp = parseNullableField(item.mrp) ?? parseNullableField(requestedNewVariant?.mrp);
    const vPrice = parseNullableField(item.price) ?? parseNullableField(requestedNewVariant?.price);
    const vSalePrice = parseNullableField(item.sale_price) ?? vPrice ?? parseNullableField(requestedNewVariant?.sale_price);

    // Check if any variant for this product already has this model_name
    const existingModelVars = await tx.query(
      'SELECT * FROM product_variants WHERE product_id = ? AND LOWER(model_name) = LOWER(?) LIMIT 1',
      [product.id, itemModelName]
    );
    if (existingModelVars.length > 0) {
      variantId = existingModelVars[0].id;
      if (canMutateMasterMetadata && (itemRateAlias !== null || vPurchaseRate !== null || vMrp !== null || vPrice !== null || vSalePrice !== null)) {
        await tx.query(
          `UPDATE product_variants
           SET purchase_rate_alias = COALESCE(?, purchase_rate_alias),
               purchase_price = COALESCE(?, purchase_price),
               mrp = COALESCE(?, mrp),
               price = COALESCE(?, price),
               sale_price = COALESCE(?, sale_price)
           WHERE id = ?`,
          [itemRateAlias, vPurchaseRate, vMrp, vPrice, vSalePrice, variantId]
        );
      }
      resolvedVariantMrp = vMrp ?? parseNullableField(existingModelVars[0].mrp);
    } else {
      // Check if product only has 1 variant and its model_name is blank
      const allVariants = await tx.query(
        'SELECT * FROM product_variants WHERE product_id = ? ORDER BY id ASC',
        [product.id]
      );
      if (allVariants.length === 1 && (!allVariants[0].model_name || !allVariants[0].model_name.trim())) {
        if (canMutateMasterMetadata) {
          await tx.query(
            `UPDATE product_variants
             SET model_name = ?,
                 purchase_rate_alias = COALESCE(?, purchase_rate_alias),
                 purchase_price = COALESCE(?, purchase_price),
                 mrp = COALESCE(?, mrp),
                 price = COALESCE(?, price),
                 sale_price = COALESCE(?, sale_price)
             WHERE id = ?`,
            [itemModelName, itemRateAlias, vPurchaseRate, vMrp, vPrice, vSalePrice, allVariants[0].id]
          );
        }
        variantId = allVariants[0].id;
        resolvedVariantMrp = vMrp ?? parseNullableField(allVariants[0].mrp);
      } else {
        // DO NOT OVERRIDE existing variants! Make a new entry in product_variants!
        const newPurchaseRate = vPurchaseRate ?? parseNullableField(product.purchase_price);
        const newMrp = vMrp ?? parseNullableField(product.mrp);
        const newPrice = vPrice ?? parseNullableField(product.price);
        const newSalePrice = vSalePrice ?? newPrice;
        const newSku = `NP-${product.id}-${slugify(itemModelName, { lower: false, strict: true }) || Date.now()}`.slice(0, 64);
        const ins = await tx.query(
          `INSERT INTO product_variants (product_id, model_name, color_name, color_hex, size_name, stock_quantity, purchase_price, purchase_rate_alias, sku, mrp, price, sale_price)
           VALUES (?, ?, 'Standard', '#000000', 'Standard', 0, ?, ?, ?, ?, ?, ?)`,
          [
            product.id,
            itemModelName,
            newPurchaseRate,
            itemRateAlias,
            newSku,
            newMrp,
            newPrice,
            newSalePrice
          ]
        );
        variantId = ins.insertId;
        resolvedVariantMrp = newMrp;
      }
    }
  }

  if (canMutateMasterMetadata && itemRateAlias) {
    try {
      await tx.query('UPDATE products SET purchase_rate_alias = COALESCE(?, purchase_rate_alias) WHERE id = ?', [itemRateAlias, product.id]);
    } catch (_) {}
  }

  if (canMutateMasterMetadata && itemModelName && (!product.barcode_short_name || product.barcode_short_name === product.name)) {
    try {
      await tx.query('UPDATE products SET barcode_short_name = ? WHERE id = ?', [itemModelName, product.id]);
    } catch (_) {}
  }

  return {
    product_id: product.id,
    product_branch_id: product.branch_id ? parseInt(product.branch_id, 10) : 1,
    variant_id: variantId,
    product_name: product.name,
    variant_info: variantInfo,
    model_name: itemModelName,
    variant_mrp: resolvedVariantMrp,
    product_mrp: product.mrp,
    product_price: product.price,
    product_sale_price: product.sale_price,
    product_gst_type: product.gst_type,
    product_gst_rate: product.gst_rate
  };
}

async function recordPurchaseInventoryTx(tx, {
  productId,
  variantSku,
  direction,
  signedQty,
  balanceAfter,
  billNumber,
  deltaQty,
  size = null,
  color = null,
  before = 0,
  userId = null,
  branchId = 1
}) {
  await tx.query(
    `INSERT INTO inventory_transactions (
      product_id, variant_sku, type, change_qty, balance_after, reference, notes,
      size, color, quantity_before, source, user_id, branch_id
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'purchase', ?, ?)`,
    [
      productId,
      variantSku,
      direction > 0 ? 'Purchase Bill' : 'Purchase Bill Reversal',
      signedQty,
      balanceAfter,
      billNumber,
      `${direction > 0 ? 'Received' : 'Reversed'} ${deltaQty} units against purchase bill ${billNumber}`,
      size,
      color,
      before,
      userId || null,
      branchId
    ]
  );
}

async function applyStockForBill(tx, bill, items, direction, userId) {
  const legacyFull = isLegacyFullyAppliedBill(bill, items);
  const mainBranchId = await getMainBranchId(tx);
  const targetBranchId = Math.max(1, parseInt(bill && bill.branch_id ? bill.branch_id : mainBranchId, 10) || mainBranchId);
  const isRegionalBranch = targetBranchId !== mainBranchId;

  for (const item of items) {
    if (!item.product_id) continue;

    const deltaQty = computeStockDelta(item, direction, { legacyFull });
    if (deltaQty <= 0) continue;
    const signedQty = direction > 0 ? deltaQty : -deltaQty;

    // Resolve target variant (explicit, primary variant, or lazy default variant creation)
    let variant = null;
    if (item.variant_id) {
      const variants = await tx.query(
        'SELECT * FROM product_variants WHERE id = ? AND product_id = ? FOR UPDATE',
        [item.variant_id, item.product_id]
      );
      if (variants.length > 0) variant = variants[0];
    }
    if (!variant) {
      const existingVariants = await tx.query(
        'SELECT * FROM product_variants WHERE product_id = ? ORDER BY id ASC FOR UPDATE',
        [item.product_id]
      );
      if (existingVariants.length > 0) {
        variant = existingVariants[0];
      }
    }

    if (!variant) {
      const products = await tx.query('SELECT * FROM products WHERE id = ? FOR UPDATE', [item.product_id]);
      if (products.length === 0) continue;
      const product = products[0];

      if (isRegionalBranch) {
        // Ensure a default variant row with 0 Main stock so Main Branch stock is untouched
        const insVar = await tx.query(
          `INSERT INTO product_variants (product_id, color_name, color_hex, size_name, stock_quantity, sku)
           VALUES (?, 'Standard', '#000000', 'Standard', 0, ?)`,
          [product.id, `NP-${product.id}-STD`]
        );
        const branchUpdate = await adjustRegionalBranchStock(tx, {
          targetBranchId,
          productId: product.id,
          variantId: insVar.insertId,
          signedQty
        });
        await recordPurchaseInventoryTx(tx, {
          productId: product.id,
          variantSku: `NP-${product.id}-STD`,
          direction,
          signedQty,
          balanceAfter: branchUpdate?.after ?? 0,
          billNumber: bill.bill_number,
          deltaQty,
          before: branchUpdate?.before ?? 0,
          userId,
          branchId: targetBranchId
        });
        continue;
      }

      const before = parseInt(product.stock, 10) || 0;
      const after = direction > 0 ? before + deltaQty : Math.max(0, before - deltaQty);
      await tx.query('UPDATE products SET stock = ? WHERE id = ?', [after, product.id]);
      await tx.query(
        `INSERT INTO product_variants (product_id, color_name, color_hex, size_name, stock_quantity, sku)
         VALUES (?, 'Standard', '#000000', 'Standard', ?, ?)`,
        [product.id, after, `NP-${product.id}-STD`]
      );
      await recordPurchaseInventoryTx(tx, {
        productId: product.id,
        variantSku: 'DEFAULT',
        direction,
        signedQty,
        balanceAfter: after,
        billNumber: bill.bill_number,
        deltaQty,
        before,
        userId,
        branchId: mainBranchId
      });
      continue;
    }

    const variantSku = variant.sku || `${variant.size_name || 'Standard'}-${variant.color_name || 'Standard'}`;
    if (isRegionalBranch) {
      // Regional branch: mutate ONLY branch_variant_stocks & branch_stocks, NEVER Main products.stock / product_variants.stock_quantity
      const branchUpdate = await adjustRegionalBranchStock(tx, {
        targetBranchId,
        productId: item.product_id,
        variantId: variant.id,
        signedQty
      });
      await recordPurchaseInventoryTx(tx, {
        productId: item.product_id,
        variantSku,
        direction,
        signedQty,
        balanceAfter: branchUpdate?.after ?? 0,
        billNumber: bill.bill_number,
        deltaQty,
        size: variant.size_name || null,
        color: variant.color_name || null,
        before: branchUpdate?.before ?? 0,
        userId,
        branchId: targetBranchId
      });
      continue;
    }

    // Main branch: mutate product_variants.stock_quantity & products.stock ONLY
    const before = parseInt(variant.stock_quantity, 10) || 0;
    const after = Math.max(0, before + signedQty);
    await tx.query('UPDATE product_variants SET stock_quantity = ? WHERE id = ?', [after, variant.id]);
    const sumRows = await tx.query(
      'SELECT COALESCE(SUM(stock_quantity), 0) AS total FROM product_variants WHERE product_id = ?',
      [item.product_id]
    );
    await tx.query('UPDATE products SET stock = ? WHERE id = ?', [parseInt(sumRows[0]?.total || 0, 10), item.product_id]);
    await recordPurchaseInventoryTx(tx, {
      productId: item.product_id,
      variantSku,
      direction,
      signedQty,
      balanceAfter: after,
      billNumber: bill.bill_number,
      deltaQty,
      size: variant.size_name || null,
      color: variant.color_name || null,
      before,
      userId,
      branchId: mainBranchId
    });
  }
}

async function applyStockChanges(tx, bill, changes, userId) {
  const positive = [];
  const negative = [];
  for (const change of changes) {
    if (!change || !change.item || !change.item.product_id) continue;
    const delta = Math.trunc(Number(change.delta) || 0);
    if (delta > 0) positive.push({ ...change.item, quantity: delta, stock_applied_qty: 0 });
    else if (delta < 0) negative.push({ ...change.item, quantity: Math.abs(delta), stock_applied_qty: 0 });
  }
  if (positive.length > 0) await applyStockForBill(tx, bill, positive, 1, userId);
  if (negative.length > 0) await applyStockForBill(tx, bill, negative, -1, userId);
}

function scanAppliedForItem(item, defaultFromApplied = false) {
  const raw = item.stock_scan_applied;
  if (defaultFromApplied && (raw === undefined || raw === null)) return itemAppliedQty(item);
  return Math.min(itemQuantity(item), Math.max(0, parseInt(raw, 10) || 0));
}

function stockChangesForItems(items, confirm, defaultScanFromApplied = false) {
  return items.map(item => {
    const desired = confirm ? itemQuantity(item) : itemAppliedQty(item);
    return { item, delta: desired - scanAppliedForItem(item, defaultScanFromApplied) };
  });
}

async function loadItems(tx, billId) {
  return tx.query(
    `SELECT pbi.*, p.slug AS product_slug,
            p.mrp AS product_mrp, p.purchase_price AS product_purchase_price, p.purchased_rate AS product_purchased_rate,
            pv.mrp AS variant_mrp, pv.price AS variant_price, pv.sale_price AS variant_sale_price, pv.purchase_price AS variant_purchase_price,
            COALESCE(NULLIF(pbi.mrp, 0), pv.mrp, p.mrp) AS mrp,
            COALESCE(pbi.price, pv.price, pv.sale_price, p.price) AS price,
            COALESCE(pbi.sale_price, pv.sale_price, pv.price, p.sale_price) AS sale_price,
            pv.color_name, pv.size_name, pv.sku
     FROM purchase_bill_items pbi
     LEFT JOIN products p ON pbi.product_id = p.id
     LEFT JOIN product_variants pv ON pbi.variant_id = pv.id
     WHERE pbi.purchase_bill_id = ?
     ORDER BY pbi.id ASC`,
    [billId]
  );
}

// Ensure every product on a purchase bill has its primary (and variant) barcodes
// so the labels can be printed and the same codes work in POS billing.
async function ensureBarcodesForBillItems(billId, userId = null, options = {}) {
  const productRows = await query(
    `SELECT DISTINCT product_id
     FROM purchase_bill_items
     WHERE purchase_bill_id = ? AND product_id IS NOT NULL`,
    [billId]
  );

  for (const row of productRows) {
    const productId = row.product_id;
    if (!productId) continue;
    try {
      const variants = await query('SELECT * FROM product_variants WHERE product_id = ?', [productId]);
      await generateProductBarcodes(productId, variants, userId, { query }, options);
    } catch (barcodeError) {
      console.warn(`[PurchaseBill] Could not generate barcodes for product ${productId}:`, barcodeError.message);
    }
  }
}

// GET /api/admin/purchase-bills/:id/barcodes
async function getPurchaseBillBarcodes(req, res, next) {
  try {
    const { id } = req.params;

    const bills = await query(
      `SELECT pb.id, pb.bill_number, pb.vendor_id, v.name AS vendor_name
       FROM purchase_bills pb
       JOIN vendors v ON pb.vendor_id = v.id
       WHERE pb.id = ?`,
      [id]
    );
    if (bills.length === 0) return sendError(res, 'Purchase bill not found', 404);
    const bill = bills[0];

    try {
      // Auto-link any unlinked bill items to product_variants by model_name or sku if variant_id was not set
      await query(
        `UPDATE purchase_bill_items pbi
         JOIN product_variants pv ON pbi.product_id = pv.product_id AND (
           (pv.model_name IS NOT NULL AND pv.model_name != '' AND LOWER(pbi.variant_info) = LOWER(pv.model_name))
           OR (pv.sku IS NOT NULL AND pv.sku != '' AND LOWER(pbi.variant_info) = LOWER(pv.sku))
         )
         SET pbi.variant_id = pv.id
         WHERE pbi.purchase_bill_id = ? AND pbi.variant_id IS NULL`,
        [id]
      );
      await ensureBarcodesForBillItems(id, req.user ? req.user.id : null);
    } catch (barcodeError) {
      console.warn('[PurchaseBill] Could not ensure barcodes for bill items:', barcodeError.message);
    }

    const items = await query(
      `SELECT pbi.id AS bill_item_id, pbi.product_id, pbi.variant_id, pbi.product_name,
              pbi.variant_info, COALESCE(pbi.model_name, pv.model_name) AS model_name,
              pbi.quantity, pbi.purchase_rate, pbi.rate_value,
              COALESCE(pbi.purchase_rate_alias, pv.purchase_rate_alias, p.purchase_rate_alias) AS purchase_rate_alias,
              pbi.mrp,
              pbi.price AS item_price, pbi.sale_price AS item_sale_price,
              p.name AS catalog_name, p.price, p.sale_price, p.mrp AS catalog_mrp,
              p.purchase_price, p.purchased_rate, p.category_id,
              c.name AS category_name, c.slug AS category_slug,
              pv.color_name, pv.size_name, pv.sku,
              pv.purchase_price AS variant_purchase_price,
              pv.mrp AS variant_mrp, pv.price AS variant_price, pv.sale_price AS variant_sale_price
       FROM purchase_bill_items pbi
       LEFT JOIN products p ON pbi.product_id = p.id
       LEFT JOIN categories c ON p.category_id = c.id
       LEFT JOIN product_variants pv ON pbi.variant_id = pv.id
       WHERE pbi.purchase_bill_id = ?
       ORDER BY pbi.id ASC`,
      [id]
    );

    const productIds = [...new Set(items.map(item => item.product_id).filter(Boolean))];
    let barcodes = [];
    if (productIds.length > 0) {
      const placeholders = productIds.map(() => '?').join(',');
      barcodes = await query(
        `SELECT pb.*, pv.sku, pv.color_name, pv.size_name
         FROM product_barcodes pb
         LEFT JOIN product_variants pv ON pb.variant_id = pv.id
         WHERE pb.product_id IN (${placeholders}) AND pb.status = 'active'
         ORDER BY pb.id DESC`,
        productIds
      );
    }

    const barcodesByProduct = new Map();
    for (const barcode of barcodes) {
      if (!barcodesByProduct.has(barcode.product_id)) barcodesByProduct.set(barcode.product_id, []);
      barcodesByProduct.get(barcode.product_id).push(barcode);
    }

    const labels = items.map(item => {
      const productBarcodes = barcodesByProduct.get(item.product_id) || [];
      let variantMatch = null;
      if (item.variant_id) {
        variantMatch = productBarcodes.find(barcode => String(barcode.variant_id) === String(item.variant_id));
      }
      if (!variantMatch && (item.size_name || item.color_name)) {
        variantMatch = productBarcodes.find(barcode =>
          (!item.size_name || barcode.size === item.size_name) &&
          (!item.color_name || barcode.color === item.color_name)
        );
      }
      const primaryMatch = productBarcodes.find(barcode => Number(barcode.is_primary) === 1);
      const chosen = variantMatch || primaryMatch || productBarcodes[0] || null;
      const purchaseRate = item.purchase_rate || item.rate_value || item.variant_purchase_price || item.purchased_rate || item.purchase_price || null;

      const effectiveMrp = item.mrp !== null && item.mrp !== undefined && item.mrp !== ''
        ? item.mrp
        : (item.variant_mrp || item.catalog_mrp);
      const effectivePrice = item.item_price !== null && item.item_price !== undefined && item.item_price !== ''
        ? item.item_price
        : (item.variant_price || item.price);
      const effectiveSalePrice = item.item_sale_price !== null && item.item_sale_price !== undefined && item.item_sale_price !== ''
        ? item.item_sale_price
        : (item.variant_sale_price || item.sale_price || effectivePrice);

      return {
        bill_item_id: item.bill_item_id,
        product_id: item.product_id,
        variant_id: item.variant_id,
        product_name: item.product_name || item.catalog_name || 'Item',
        variant_info: item.variant_info || [item.model_name, item.color_name, item.size_name].filter(Boolean).join(' / ') || '',
        model_name: item.model_name || null,
        sku: item.sku || null,
        barcode: chosen ? chosen.barcode : null,
        barcode_sequence: chosen ? chosen.barcode_sequence : null,
        is_primary: chosen ? chosen.is_primary : 0,
        svg: chosen ? generateBarcodeSVG(chosen.barcode, { height: 50, moduleWidth: 1, quietZone: 12 }) : '',
        quantity: parseInt(item.quantity, 10) || 1,
        category_name: item.category_name || null,
        category_slug: item.category_slug || null,
        size_name: item.size_name || chosen?.size_name || null,
        mrp: effectiveMrp,
        price: effectivePrice,
        sale_price: effectiveSalePrice,
        purchase_rate: purchaseRate,
        purchased_rate: purchaseRate,
        purchase_price: item.purchase_price,
        purchase_rate_alias: item.purchase_rate_alias || null,
        rate_alias: item.purchase_rate_alias || null
      };
    });

    return sendSuccess(res, {
      bill: {
        id: bill.id,
        bill_number: bill.bill_number,
        vendor_id: bill.vendor_id,
        vendor_name: bill.vendor_name
      },
      items: labels
    });
  } catch (error) {
    next(error);
  }
}

// POST /api/admin/purchase-bills/:id/barcodes/generate
async function regenerateBillBarcodes(req, res, next) {
  try {
    const { id } = req.params;
    const userId = req.user ? req.user.id : null;
    const regenerate = req.body?.regenerate !== undefined ? Boolean(req.body.regenerate) : true;
    const variantId = req.body?.variantId || null;
    const productId = req.body?.productId || null;

    if (productId) {
      const variants = await query('SELECT * FROM product_variants WHERE product_id = ?', [productId]);
      await generateProductBarcodes(productId, variants, userId, { query }, { regenerate, variantId });
    } else {
      await ensureBarcodesForBillItems(id, userId, { regenerate });
    }

    return getPurchaseBillBarcodes(req, res, next);
  } catch (error) {
    next(error);
  }
}

// GET /api/admin/purchase-bills
async function getAllPurchaseBills(req, res, next) {
  try {
    const {
      vendor_id,
      payment_status,
      bill_number,
      from_date,
      to_date,
      search,
      status,
      page = 1,
      limit = 50
    } = req.query;

    let where = ' WHERE 1=1';
    const params = [];

    // Branch scoping: Branch staff see only their branch bills; Super Admin can filter with ?branch_id=X or see all
    const effectiveBranchId = (req.user && req.user.role !== 'admin')
      ? req.user.branch_id
      : (req.query.branch_id && req.query.branch_id !== 'all' ? parseInt(req.query.branch_id, 10) : null);

    if (effectiveBranchId) {
      where += ' AND (pb.branch_id = ? OR (pb.branch_id IS NULL AND ? = 1))';
      params.push(effectiveBranchId, effectiveBranchId);
    }

    if (vendor_id && vendor_id !== 'all') {
      where += ' AND pb.vendor_id = ?';
      params.push(vendor_id);
    }
    if (payment_status && payment_status !== 'all') {
      where += ' AND pb.payment_status = ?';
      params.push(payment_status);
    }
    if (status && status !== 'all') {
      where += ' AND pb.status = ?';
      params.push(status);
    }
    if (bill_number && bill_number.trim()) {
      where += ' AND pb.bill_number LIKE ?';
      params.push(`%${bill_number.trim()}%`);
    }
    if (from_date) {
      where += ' AND pb.purchase_date >= ?';
      params.push(from_date);
    }
    if (to_date) {
      where += ' AND pb.purchase_date <= ?';
      params.push(to_date);
    }
    if (search && search.trim()) {
      where += ` AND (pb.bill_number LIKE ? OR v.name LIKE ? OR v.company_name LIKE ?
                  OR v.phone LIKE ? OR pb.notes LIKE ?
                  OR EXISTS (
                    SELECT 1 FROM purchase_bill_items pbi
                    WHERE pbi.purchase_bill_id = pb.id AND pbi.product_name LIKE ?
                  ))`;
      const term = `%${search.trim()}%`;
      params.push(term, term, term, term, term, term);
    }

    const pageNum = Math.max(1, parseInt(page, 10) || 1);
    const limitNum = Math.min(200, Math.max(1, parseInt(limit, 10) || 50));
    const offset = (pageNum - 1) * limitNum;

    const [bills, summaryRows] = await Promise.all([
      query(
        `SELECT pb.*, v.name AS vendor_name, v.company_name AS vendor_company,
                b.name AS branch_name, b.code AS branch_code
         FROM purchase_bills pb
         JOIN vendors v ON pb.vendor_id = v.id
         LEFT JOIN branches b ON pb.branch_id = b.id
         ${where}
         ORDER BY pb.purchase_date DESC, pb.id DESC
         LIMIT ? OFFSET ?`,
        [...params, limitNum, offset]
      ),
      query(
        `SELECT
           COUNT(*) AS total_bills,
           COALESCE(SUM(pb.grand_total), 0) AS total_purchase_value,
           COALESCE(SUM(pb.amount_paid), 0) AS total_paid,
           COALESCE(SUM(pb.outstanding_amount), 0) AS total_outstanding
         FROM purchase_bills pb JOIN vendors v ON pb.vendor_id = v.id ${where}`,
        params
      )
    ]);

    const summary = summaryRows[0] || {};
    const total = Number(summary.total_bills || 0);

    if (bills.length > 0) {
      const billIds = bills.map(b => b.id);
      const ph = billIds.map(() => '?').join(',');
      const aggRows = await query(
        `SELECT purchase_bill_id, COUNT(*) AS item_count, COALESCE(SUM(quantity), 0) AS total_quantity
         FROM purchase_bill_items
         WHERE purchase_bill_id IN (${ph})
         GROUP BY purchase_bill_id`,
        billIds
      );
      const aggMap = new Map(aggRows.map(r => [r.purchase_bill_id, r]));
      bills.forEach(bill => {
        const agg = aggMap.get(bill.id);
        bill.item_count = agg ? Number(agg.item_count) : 0;
        bill.total_quantity = agg ? Number(agg.total_quantity) : 0;
      });
    }

    return sendSuccess(res, {
      bills,
      pagination: {
        total,
        page: pageNum,
        limit: limitNum,
        pages: Math.ceil(total / limitNum)
      },
      summary
    });
  } catch (error) {
    next(error);
  }
}

// GET /api/admin/purchase-bills/outstanding
async function getOutstandingPurchaseBills(req, res, next) {
  try {
    const { vendor_id, from_date, to_date, payment_status, search } = req.query;

    let where = ` WHERE pb.status <> 'cancelled' AND pb.payment_status IN ('Unpaid', 'Partially Paid') AND pb.outstanding_amount > 0`;
    const params = [];

    const effectiveBranchId = (req.user && req.user.role !== 'admin')
      ? req.user.branch_id
      : (req.query.branch_id && req.query.branch_id !== 'all' ? parseInt(req.query.branch_id, 10) : null);

    if (effectiveBranchId) {
      where += ' AND (pb.branch_id = ? OR (pb.branch_id IS NULL AND ? = 1))';
      params.push(effectiveBranchId, effectiveBranchId);
    }

    if (vendor_id && vendor_id !== 'all') {
      where += ' AND pb.vendor_id = ?';
      params.push(vendor_id);
    }
    if (payment_status && payment_status !== 'all') {
      where += ' AND pb.payment_status = ?';
      params.push(payment_status);
    }
    if (from_date) {
      where += ' AND pb.purchase_date >= ?';
      params.push(from_date);
    }
    if (to_date) {
      where += ' AND pb.purchase_date <= ?';
      params.push(to_date);
    }
    if (search && search.trim()) {
      where += ` AND (pb.bill_number LIKE ? OR v.name LIKE ? OR v.company_name LIKE ?
                  OR EXISTS (
                    SELECT 1 FROM purchase_bill_items pbi
                    WHERE pbi.purchase_bill_id = pb.id AND pbi.product_name LIKE ?
                  ))`;
      const term = `%${search.trim()}%`;
      params.push(term, term, term, term);
    }

    const [bills, vendorTotals] = await Promise.all([
      query(
        `SELECT pb.*, v.name AS vendor_name, v.company_name AS vendor_company,
                b.name AS branch_name, b.code AS branch_code,
                (SELECT COUNT(*) FROM purchase_bill_items pbi WHERE pbi.purchase_bill_id = pb.id) AS item_count
         FROM purchase_bills pb
         JOIN vendors v ON pb.vendor_id = v.id
         LEFT JOIN branches b ON pb.branch_id = b.id
         ${where}
         ORDER BY pb.purchase_date ASC, pb.id ASC`,
        params
      ),
      query(
        `SELECT pb.vendor_id, v.name AS vendor_name, v.company_name AS vendor_company,
                COUNT(*) AS bill_count,
                COALESCE(SUM(pb.grand_total), 0) AS total_bill_amount,
                COALESCE(SUM(pb.amount_paid), 0) AS total_paid,
                COALESCE(SUM(pb.outstanding_amount), 0) AS total_outstanding
         FROM purchase_bills pb
         JOIN vendors v ON pb.vendor_id = v.id
         ${where}
         GROUP BY pb.vendor_id, v.name, v.company_name
         ORDER BY total_outstanding DESC`,
        params
      )
    ]);

    return sendSuccess(res, {
      bills,
      vendor_totals: vendorTotals,
      summary: {
        bill_count: bills.length,
        total_bill_amount: toMoney(bills.reduce((sum, b) => sum + Number(b.grand_total || 0), 0)),
        total_paid: toMoney(bills.reduce((sum, b) => sum + Number(b.amount_paid || 0), 0)),
        total_outstanding: toMoney(bills.reduce((sum, b) => sum + Number(b.outstanding_amount || 0), 0))
      }
    });
  } catch (error) {
    next(error);
  }
}

// GET /api/admin/purchase-bills/:id
async function getPurchaseBillById(req, res, next) {
  try {
    const { id } = req.params;
    const rows = await query(
      `SELECT pb.*, v.name AS vendor_name, v.company_name AS vendor_company, v.phone AS vendor_phone,
              v.email AS vendor_email, v.gstin AS vendor_gstin, v.address AS vendor_address
       FROM purchase_bills pb
       JOIN vendors v ON pb.vendor_id = v.id
       WHERE pb.id = ?`,
      [id]
    );
    if (rows.length === 0) return sendError(res, 'Purchase bill not found', 404);

    const bill = rows[0];
    assertBranchAccess(req, bill.branch_id);
    const mainBranchId = await getMainBranchId({ query });
    const billBranchId = Math.max(1, parseInt(bill.branch_id || mainBranchId, 10) || mainBranchId);
    const isRegionalBill = billBranchId !== mainBranchId;

    const [items, payments] = await Promise.all([
      query(
        `SELECT pbi.*, p.slug AS product_slug,
                p.mrp AS product_mrp, p.purchase_price AS product_purchase_price, p.purchased_rate AS product_purchased_rate,
                pv.mrp AS variant_mrp, pv.price AS variant_price, pv.sale_price AS variant_sale_price, pv.purchase_price AS variant_purchase_price,
                COALESCE(NULLIF(pbi.mrp, 0), pv.mrp, p.mrp) AS mrp,
                COALESCE(pbi.price, pv.price, pv.sale_price, p.price) AS price,
                COALESCE(pbi.sale_price, pv.sale_price, pv.price, p.sale_price) AS sale_price,
                COALESCE(pbi.purchase_rate_alias, pv.purchase_rate_alias, p.purchase_rate_alias) AS purchase_rate_alias,
                ${isRegionalBill ? 'COALESCE(bs.stock, 0)' : 'p.stock'} AS product_stock,
                ${isRegionalBill ? 'COALESCE(bvs.stock, bs.stock, 0)' : 'COALESCE(pv.stock_quantity, p.stock, 0)'} AS current_stock,
                COALESCE(pbi.model_name, pv.model_name) AS model_name,
                pv.model_name AS variant_model_name,
                pv.color_name, pv.size_name, pv.sku,
                ${isRegionalBill ? 'COALESCE(bvs.stock, 0)' : 'pv.stock_quantity'} AS variant_stock_quantity
         FROM purchase_bill_items pbi
         LEFT JOIN products p ON pbi.product_id = p.id
         LEFT JOIN product_variants pv ON pbi.variant_id = pv.id
         ${isRegionalBill
           ? 'LEFT JOIN branch_stocks bs ON bs.branch_id = ? AND bs.product_id = pbi.product_id LEFT JOIN branch_variant_stocks bvs ON bvs.branch_id = ? AND bvs.variant_id = pbi.variant_id'
           : ''}
         WHERE pbi.purchase_bill_id = ?
         ORDER BY pbi.id ASC`,
        isRegionalBill ? [billBranchId, billBranchId, id] : [id]
      ),
      query(
        `SELECT * FROM purchase_bill_payments WHERE purchase_bill_id = ? ORDER BY payment_date DESC, id DESC`,
        [id]
      )
    ]);

    return sendSuccess(res, { ...bill, items, payments });
  } catch (error) {
    next(error);
  }
}

// POST /api/admin/purchase-bills
async function createPurchaseBill(req, res, next) {
  try {
    const {
      vendor_id,
      bill_number,
      purchase_date,
      items = [],
      additional_charges = 0,
      amount_paid = 0,
      payment_method = 'Cash',
      notes = '',
      confirm = false
    } = req.body;

    if (!vendor_id) return sendError(res, 'Vendor is required.', 400);
    if (!Array.isArray(items) || items.length === 0) {
      return sendError(res, 'Add at least one product to the purchase bill.', 400);
    }

    const userId = req.user ? req.user.id : null;
    const mainBranchId = await getMainBranchId({ query });
    const assignedBranchId = resolveRequestBranchId(req, req.body.branch_id, mainBranchId);

    const result = await withTransaction(async (tx) => {
      const vendors = await tx.query('SELECT * FROM vendors WHERE id = ?', [vendor_id]);
      if (vendors.length === 0) throw httpError('Vendor not found', 404);

      const billNo = (bill_number || '').trim() || await generateBillNumber(tx);
      const duplicate = await tx.query('SELECT id FROM purchase_bills WHERE bill_number = ? LIMIT 1', [billNo]);
      if (duplicate.length > 0) throw httpError(`Purchase bill number "${billNo}" already exists.`, 409);

      const normalizedItems = [];
      for (const item of items) {
        const resolved = await resolveProductForItem(tx, item, vendor_id, userId, assignedBranchId);
        const quantity = Math.max(1, parseInt(item.quantity, 10) || 1);
        const rateValue = parseRateValue(item.rate_value !== undefined ? item.rate_value : item.purchase_rate);
        const purchaseRate = item.purchase_rate !== undefined && item.purchase_rate !== null
          ? String(item.purchase_rate)
          : String(rateValue);
        const mrpValue = item.mrp !== undefined && item.mrp !== null && item.mrp !== ''
          ? toMoney(item.mrp)
          : (item.new_variant?.mrp !== undefined && item.new_variant?.mrp !== null && item.new_variant?.mrp !== ''
            ? toMoney(item.new_variant.mrp)
            : toMoney(resolved.variant_mrp !== undefined && resolved.variant_mrp !== null ? resolved.variant_mrp : resolved.product_mrp));
        const gstType = normalizeGstType(item.gst_type || resolved.product_gst_type);
        const gstRate = item.gst_rate !== undefined && item.gst_rate !== null && item.gst_rate !== ''
          ? Math.max(0, Number.parseFloat(item.gst_rate) || 0)
          : Math.max(0, Number.parseFloat(resolved.product_gst_rate) || 0);
        const sellingPrice = toMoney(
          item.sale_price || item.price ||
          (resolved.product_sale_price !== null && resolved.product_sale_price !== undefined && Number(resolved.product_sale_price) > 0
            ? resolved.product_sale_price
            : resolved.product_price)
        );
        const lineCosting = computeLineCosting({
          rateValue,
          quantity,
          mrp: mrpValue,
          gstType,
          gstRate,
          discountType: item.discount_type,
          discountValue: item.discount_value,
          sellingPrice
        });
        const manufacturingDate = normalizeDate(item.manufacturing_date);
        const expiryDate = normalizeDate(item.expiry_date);
        const stockAppliedQty = Math.min(
          quantity,
          Math.max(0, parseInt(item.stock_applied_qty, 10) || 0)
        );
        normalizedItems.push({
          ...resolved,
          quantity,
          stock_applied_qty: stockAppliedQty,
          purchase_rate: purchaseRate,
          rate_value: rateValue,
          purchase_rate_alias: item.purchase_rate_alias ? String(item.purchase_rate_alias).trim() : null,
          mrp: mrpValue,
          price: item.price ? toMoney(item.price) : sellingPrice,
          sale_price: item.sale_price ? toMoney(item.sale_price) : sellingPrice,
          gst_type: gstType,
          gst_rate: gstRate,
          selling_price: sellingPrice,
          manufacturing_date: manufacturingDate,
          expiry_date: expiryDate,
          ...lineCosting
        });

        const canMutateProductRow = assignedBranchId === mainBranchId || Number(resolved.product_branch_id || mainBranchId) === assignedBranchId;
        if (canMutateProductRow && (purchaseRate || rateValue)) {
          const currentRateRows = await tx.query('SELECT purchased_rate FROM products WHERE id = ?', [resolved.product_id]);
          const oldRate = currentRateRows[0]?.purchased_rate ?? null;
          await tx.query(
            `UPDATE products
             SET purchased_rate = COALESCE(?, purchased_rate),
                 purchase_price = CASE WHEN ? > 0 THEN ? ELSE purchase_price END,
                 vendor_id = COALESCE(vendor_id, ?)
             WHERE id = ?`,
            [purchaseRate || null, rateValue, rateValue, vendor_id, resolved.product_id]
          );
          await recordPurchaseRateHistory(tx, resolved.product_id, oldRate, purchaseRate || rateValue, userId);
        }

        if (canMutateProductRow && (manufacturingDate || expiryDate)) {
          await tx.query(
            `UPDATE products
             SET manufacturing_date = COALESCE(?, manufacturing_date),
                 expiry_date = COALESCE(?, expiry_date)
             WHERE id = ?`,
            [manufacturingDate, expiryDate, resolved.product_id]
          );
        }
      }

      const subtotal = toMoney(normalizedItems.reduce((sum, item) => sum + item.total_amount, 0));
      const discountTotal = toMoney(normalizedItems.reduce((sum, item) => sum + item.discount_amount, 0));
      const charges = toMoney(additional_charges);
      const grandTotal = toMoney(subtotal + charges);
      const paid = Math.min(grandTotal, Math.max(0, toMoney(amount_paid)));
      const paymentStatus = paymentStatusFor(grandTotal, paid);
      const outstanding = toMoney(grandTotal - paid);
      const status = confirm ? 'confirmed' : 'draft';

      const insertResult = await tx.query(
        `INSERT INTO purchase_bills (
          branch_id, vendor_id, bill_number, purchase_date, subtotal, discount_total, additional_charges, grand_total,
          payment_status, amount_paid, outstanding_amount, notes, status, stock_applied, created_by
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?)`,
        [
          assignedBranchId,
          vendor_id,
          billNo,
          formatDate(purchase_date),
          subtotal,
          discountTotal,
          charges,
          grandTotal,
          paymentStatus,
          paid,
          outstanding,
          notes || null,
          status,
          userId
        ]
      );

      const billId = insertResult.insertId;
      const bill = {
        id: billId,
        bill_number: billNo,
        vendor_id,
        branch_id: assignedBranchId,
        grand_total: grandTotal
      };

      for (const item of normalizedItems) {
        await tx.query(
          `INSERT INTO purchase_bill_items (
            purchase_bill_id, product_id, variant_id, product_name, variant_info, model_name,
            quantity, purchase_rate, rate_value, purchase_rate_alias, mrp, price, sale_price, gst_type, gst_rate,
            discount_type, discount_value, discount_amount,
            landing_cost, purchase_margin, landing_margin, manufacturing_date, expiry_date,
            stock_applied_qty, total_amount
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            billId,
            item.product_id,
            item.variant_id || null,
            item.product_name,
            item.variant_info || null,
            item.model_name || null,
            item.quantity,
            item.purchase_rate || null,
            item.rate_value || 0,
            item.purchase_rate_alias || null,
            item.mrp || null,
            item.price || null,
            item.sale_price || item.price || null,
            item.gst_type || null,
            item.gst_rate !== undefined ? item.gst_rate : null,
            item.discount_type || 'flat',
            item.discount_value || 0,
            item.discount_amount || 0,
            item.landing_cost || 0,
            item.purchase_margin || 0,
            item.landing_margin || 0,
            item.manufacturing_date || null,
            item.expiry_date || null,
            item.stock_applied_qty || 0,
            item.total_amount
          ]
        );
      }

      if (paid > 0) {
        await tx.query(
          `INSERT INTO purchase_bill_payments (purchase_bill_id, amount, payment_date, payment_method, notes, created_by)
           VALUES (?, ?, ?, ?, ?, ?)`,
          [billId, paid, formatDate(purchase_date), payment_method || 'Cash', 'Initial payment recorded with purchase bill', userId]
        );
      }

      const anyPreapplied = normalizedItems.some(item => (parseInt(item.stock_applied_qty, 10) || 0) > 0);

      await applyStockChanges(tx, bill, stockChangesForItems(normalizedItems, Boolean(confirm), true), userId);

      if (confirm) {
        await tx.query('UPDATE purchase_bill_items SET stock_applied_qty = quantity WHERE purchase_bill_id = ?', [billId]);
      }
      await tx.query(
        'UPDATE purchase_bills SET stock_applied = ? WHERE id = ?',
        [confirm || anyPreapplied ? 1 : 0, billId]
      );

      return { id: billId, bill_number: billNo, grand_total: grandTotal };
    });

    try {
      await ensureBarcodesForBillItems(result.id, userId);
    } catch (barcodeError) {
      console.warn('[PurchaseBill] Could not generate barcodes after create:', barcodeError.message);
    }

    const created = await query('SELECT * FROM purchase_bills WHERE id = ?', [result.id]);
    return sendSuccess(res, created[0], 'Purchase bill created successfully', 201);
  } catch (error) {
    if (error.statusCode) return sendError(res, error.message, error.statusCode);
    next(error);
  }
}

// PUT /api/admin/purchase-bills/:id
async function updatePurchaseBill(req, res, next) {
  try {
    const { id } = req.params;
    const {
      bill_number,
      purchase_date,
      items = [],
      additional_charges = 0,
      amount_paid,
      payment_method = 'Cash',
      notes = '',
      branch_id,
      confirm
    } = req.body;

    if (!Array.isArray(items) || items.length === 0) {
      return sendError(res, 'Add at least one product to the purchase bill.', 400);
    }

    const userId = req.user ? req.user.id : null;

    const result = await withTransaction(async (tx) => {
      const bills = await tx.query('SELECT * FROM purchase_bills WHERE id = ? FOR UPDATE', [id]);
      if (bills.length === 0) throw httpError('Purchase bill not found', 404);
      const existing = bills[0];
      assertBranchAccess(req, existing.branch_id);
      if (existing.status === 'cancelled') throw httpError('Cancelled purchase bills cannot be edited.', 400);
      const mainBranchId = await getMainBranchId(tx);
      const targetBranchId = resolveRequestBranchId(req, branch_id || existing.branch_id, existing.branch_id || mainBranchId);

      const billNo = (bill_number || existing.bill_number).trim();
      const duplicate = await tx.query('SELECT id FROM purchase_bills WHERE bill_number = ? AND id <> ? LIMIT 1', [billNo, id]);
      if (duplicate.length > 0) throw httpError(`Purchase bill number "${billNo}" already exists.`, 409);

      const oldItems = await loadItems(tx, id);

      if (Number(existing.stock_applied) === 1) {
        await applyStockForBill(tx, existing, oldItems, -1, userId);
      }

      const normalizedItems = [];
      for (const item of items) {
        const resolved = await resolveProductForItem(tx, item, existing.vendor_id, userId, targetBranchId);
        const quantity = Math.max(1, parseInt(item.quantity, 10) || 1);
        const rateValue = parseRateValue(item.rate_value !== undefined ? item.rate_value : item.purchase_rate);
        const purchaseRate = item.purchase_rate !== undefined && item.purchase_rate !== null
          ? String(item.purchase_rate)
          : String(rateValue);
        const mrpValue = item.mrp !== undefined && item.mrp !== null && item.mrp !== ''
          ? toMoney(item.mrp)
          : (item.new_variant?.mrp !== undefined && item.new_variant?.mrp !== null && item.new_variant?.mrp !== ''
            ? toMoney(item.new_variant.mrp)
            : toMoney(resolved.variant_mrp !== undefined && resolved.variant_mrp !== null ? resolved.variant_mrp : resolved.product_mrp));
        const gstType = normalizeGstType(item.gst_type || resolved.product_gst_type);
        const gstRate = item.gst_rate !== undefined && item.gst_rate !== null && item.gst_rate !== ''
          ? Math.max(0, Number.parseFloat(item.gst_rate) || 0)
          : Math.max(0, Number.parseFloat(resolved.product_gst_rate) || 0);
        const sellingPrice = toMoney(
          item.sale_price || item.price ||
          (resolved.product_sale_price !== null && resolved.product_sale_price !== undefined && Number(resolved.product_sale_price) > 0
            ? resolved.product_sale_price
            : resolved.product_price)
        );
        const lineCosting = computeLineCosting({
          rateValue,
          quantity,
          mrp: mrpValue,
          gstType,
          gstRate,
          discountType: item.discount_type,
          discountValue: item.discount_value,
          sellingPrice
        });
        const manufacturingDate = normalizeDate(item.manufacturing_date);
        const expiryDate = normalizeDate(item.expiry_date);
        const stockAppliedQty = Math.min(
          quantity,
          Math.max(0, parseInt(item.stock_applied_qty, 10) || 0)
        );
        normalizedItems.push({
          ...resolved,
          quantity,
          stock_applied_qty: stockAppliedQty,
          purchase_rate: purchaseRate,
          rate_value: rateValue,
          purchase_rate_alias: item.purchase_rate_alias ? String(item.purchase_rate_alias).trim() : null,
          mrp: mrpValue,
          price: item.price ? toMoney(item.price) : sellingPrice,
          sale_price: item.sale_price ? toMoney(item.sale_price) : sellingPrice,
          gst_type: gstType,
          gst_rate: gstRate,
          selling_price: sellingPrice,
          manufacturing_date: manufacturingDate,
          expiry_date: expiryDate,
          ...lineCosting
        });

        const canMutateProductRow = targetBranchId === mainBranchId || Number(resolved.product_branch_id || mainBranchId) === targetBranchId;
        if (canMutateProductRow && (purchaseRate || rateValue || item.purchase_rate_alias)) {
          const currentRateRows = await tx.query('SELECT purchased_rate FROM products WHERE id = ?', [resolved.product_id]);
          const oldRate = currentRateRows[0]?.purchased_rate ?? null;
          await tx.query(
            `UPDATE products
             SET purchased_rate = COALESCE(?, purchased_rate),
                 purchase_rate_alias = COALESCE(?, purchase_rate_alias),
                 purchase_price = CASE WHEN ? > 0 THEN ? ELSE purchase_price END
             WHERE id = ?`,
            [purchaseRate || null, item.purchase_rate_alias || null, rateValue, rateValue, resolved.product_id]
          );
          if (purchaseRate || rateValue) {
            await recordPurchaseRateHistory(tx, resolved.product_id, oldRate, purchaseRate || rateValue, userId);
          }
        }

        if (canMutateProductRow && (manufacturingDate || expiryDate)) {
          await tx.query(
            `UPDATE products
             SET manufacturing_date = COALESCE(?, manufacturing_date),
                 expiry_date = COALESCE(?, expiry_date)
             WHERE id = ?`,
            [manufacturingDate, expiryDate, resolved.product_id]
          );
        }
      }

      const subtotal = toMoney(normalizedItems.reduce((sum, item) => sum + item.total_amount, 0));
      const discountTotal = toMoney(normalizedItems.reduce((sum, item) => sum + item.discount_amount, 0));
      const charges = toMoney(additional_charges);
      const grandTotal = toMoney(subtotal + charges);
      const shouldConfirm = confirm === undefined ? existing.status === 'confirmed' : Boolean(confirm);
      const targetPaid = amount_paid !== undefined
        ? Math.min(grandTotal, Math.max(0, toMoney(amount_paid)))
        : Math.min(grandTotal, Math.max(0, toMoney(existing.amount_paid)));
      const paymentStatus = paymentStatusFor(grandTotal, targetPaid);
      const outstanding = toMoney(grandTotal - targetPaid);
      const status = shouldConfirm ? 'confirmed' : 'draft';

      await tx.query(
        `UPDATE purchase_bills SET
           branch_id = ?, bill_number = ?, purchase_date = ?, subtotal = ?, discount_total = ?, additional_charges = ?, grand_total = ?,
           payment_status = ?, amount_paid = ?, outstanding_amount = ?, notes = ?, status = ?, stock_applied = 0
         WHERE id = ?`,
        [
          targetBranchId,
          billNo,
          formatDate(purchase_date || existing.purchase_date),
          subtotal,
          discountTotal,
          charges,
          grandTotal,
          paymentStatus,
          targetPaid,
          outstanding,
          notes || null,
          status,
          id
        ]
      );

      await tx.query('DELETE FROM purchase_bill_items WHERE purchase_bill_id = ?', [id]);
      const bill = {
        id: Number(id),
        bill_number: billNo,
        vendor_id: existing.vendor_id,
        branch_id: targetBranchId,
        grand_total: grandTotal
      };
      for (const item of normalizedItems) {
        await tx.query(
          `INSERT INTO purchase_bill_items (
            purchase_bill_id, product_id, variant_id, product_name, variant_info, model_name,
            quantity, purchase_rate, rate_value, purchase_rate_alias, mrp, price, sale_price, gst_type, gst_rate,
            discount_type, discount_value, discount_amount,
            landing_cost, purchase_margin, landing_margin, manufacturing_date, expiry_date,
            stock_applied_qty, total_amount
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            id,
            item.product_id,
            item.variant_id || null,
            item.product_name,
            item.variant_info || null,
            item.model_name || null,
            item.quantity,
            item.purchase_rate || null,
            item.rate_value || 0,
            item.purchase_rate_alias || null,
            item.mrp || null,
            item.price || null,
            item.sale_price || item.price || null,
            item.gst_type || null,
            item.gst_rate !== undefined ? item.gst_rate : null,
            item.discount_type || 'flat',
            item.discount_value || 0,
            item.discount_amount || 0,
            item.landing_cost || 0,
            item.purchase_margin || 0,
            item.landing_margin || 0,
            item.manufacturing_date || null,
            item.expiry_date || null,
            item.stock_applied_qty || 0,
            item.total_amount
          ]
        );
      }

      const paidDiff = toMoney(targetPaid - Number(existing.amount_paid || 0));
      if (Math.abs(paidDiff) >= 0.01) {
        await tx.query(
          `INSERT INTO purchase_bill_payments (purchase_bill_id, amount, payment_date, payment_method, notes, created_by)
           VALUES (?, ?, ?, ?, ?, ?)`,
          [id, paidDiff, formatDate(purchase_date), payment_method || 'Cash', 'Payment adjustment during bill edit', userId]
        );
      }

      const anyPreapplied = normalizedItems.some(item => (parseInt(item.stock_applied_qty, 10) || 0) > 0);

      await applyStockChanges(tx, bill, stockChangesForItems(normalizedItems, shouldConfirm), userId);

      if (shouldConfirm) {
        await tx.query('UPDATE purchase_bill_items SET stock_applied_qty = quantity WHERE purchase_bill_id = ?', [id]);
      }
      await tx.query(
        'UPDATE purchase_bills SET stock_applied = ? WHERE id = ?',
        [shouldConfirm || anyPreapplied ? 1 : 0, id]
      );

      return bill;
    });

    try {
      await ensureBarcodesForBillItems(result.id, userId);
    } catch (barcodeError) {
      console.warn('[PurchaseBill] Could not generate barcodes after update:', barcodeError.message);
    }

    const updated = await query('SELECT * FROM purchase_bills WHERE id = ?', [result.id]);
    return sendSuccess(res, updated[0], 'Purchase bill updated successfully');
  } catch (error) {
    if (error.statusCode) return sendError(res, error.message, error.statusCode);
    next(error);
  }
}

// POST /api/admin/purchase-bills/:id/confirm
async function confirmPurchaseBill(req, res, next) {
  try {
    const { id } = req.params;
    const userId = req.user ? req.user.id : null;

    await withTransaction(async (tx) => {
      const bills = await tx.query('SELECT * FROM purchase_bills WHERE id = ? FOR UPDATE', [id]);
      if (bills.length === 0) throw httpError('Purchase bill not found', 404);
      const bill = bills[0];
      assertBranchAccess(req, bill.branch_id);
      if (bill.status === 'cancelled') throw httpError('Cancelled purchase bills cannot be confirmed.', 400);

      const items = await loadItems(tx, id);
      if (!items.length) throw httpError('Purchase bill has no items.', 400);

      if (isBillFullyStockApplied(bill, items)) {
        await tx.query("UPDATE purchase_bills SET status = 'confirmed' WHERE id = ?", [id]);
        return;
      }

      await applyStockForBill(tx, bill, items, 1, userId);
      await tx.query('UPDATE purchase_bill_items SET stock_applied_qty = quantity WHERE purchase_bill_id = ?', [id]);
      await tx.query(
        `UPDATE purchase_bills SET status = 'confirmed', stock_applied = 1 WHERE id = ?`,
        [id]
      );
    });

    try {
      await ensureBarcodesForBillItems(id, userId);
    } catch (barcodeError) {
      console.warn('[PurchaseBill] Could not generate barcodes after confirm:', barcodeError.message);
    }

    const updated = await query('SELECT * FROM purchase_bills WHERE id = ?', [id]);
    return sendSuccess(res, updated[0], 'Purchase bill confirmed and stock updated');
  } catch (error) {
    if (error.statusCode) return sendError(res, error.message, error.statusCode);
    next(error);
  }
}

// POST /api/admin/purchase-bills/:id/payments
async function addPurchaseBillPayment(req, res, next) {
  try {
    const { id } = req.params;
    const { amount, payment_date, payment_method = 'Cash', notes = '' } = req.body;
    const paymentAmount = toMoney(amount);
    if (paymentAmount <= 0) return sendError(res, 'Payment amount must be greater than zero.', 400);

    const userId = req.user ? req.user.id : null;

    const result = await withTransaction(async (tx) => {
      const bills = await tx.query('SELECT * FROM purchase_bills WHERE id = ? FOR UPDATE', [id]);
      if (bills.length === 0) throw httpError('Purchase bill not found', 404);
      const bill = bills[0];
      assertBranchAccess(req, bill.branch_id);
      if (bill.status === 'cancelled') throw httpError('Cannot record a payment against a cancelled bill.', 400);

      const outstanding = toMoney(bill.outstanding_amount);
      if (paymentAmount > outstanding + 0.009) {
        throw httpError(`Payment exceeds outstanding amount of ₹${outstanding.toFixed(2)}.`, 400);
      }

      await tx.query(
        `INSERT INTO purchase_bill_payments (purchase_bill_id, amount, payment_date, payment_method, notes, created_by)
         VALUES (?, ?, ?, ?, ?, ?)`,
        [id, paymentAmount, formatDate(payment_date), payment_method, notes || null, userId]
      );

      const newPaid = toMoney(Number(bill.amount_paid || 0) + paymentAmount);
      const newOutstanding = toMoney(Number(bill.grand_total || 0) - newPaid);
      const newStatus = paymentStatusFor(bill.grand_total, newPaid);

      await tx.query(
        `UPDATE purchase_bills SET amount_paid = ?, outstanding_amount = ?, payment_status = ? WHERE id = ?`,
        [newPaid, Math.max(0, newOutstanding), newStatus, id]
      );

      return { amount_paid: newPaid, outstanding_amount: Math.max(0, newOutstanding), payment_status: newStatus };
    });

    return sendSuccess(res, result, 'Payment recorded successfully', 201);
  } catch (error) {
    if (error.statusCode) return sendError(res, error.message, error.statusCode);
    next(error);
  }
}

// POST /api/admin/vendors/:id/payments
// Records one amount and auto-tallies it across the vendor's unpaid bills
// oldest-first, auto-marking fully settled bills as Paid.
async function recordVendorPayment(req, res, next) {
  try {
    const vendorId = req.params.id;
    const { amount, payment_date, payment_method = 'Cash', notes = '', allocations } = req.body;
    const paymentAmount = toMoney(amount);
    if (paymentAmount <= 0) return sendError(res, 'Payment amount must be greater than zero.', 400);

    const userId = req.user ? req.user.id : null;

    const result = await withTransaction(async (tx) => {
      const vendors = await tx.query('SELECT id, name FROM vendors WHERE id = ? LIMIT 1', [vendorId]);
      if (vendors.length === 0) throw httpError('Vendor not found', 404);

      const bills = await tx.query(
        `SELECT id, bill_number, grand_total, amount_paid, outstanding_amount
         FROM purchase_bills
         WHERE vendor_id = ? AND status <> 'cancelled' AND outstanding_amount > 0.009
         ORDER BY purchase_date ASC, id ASC
         FOR UPDATE`,
        [vendorId]
      );

      if (bills.length === 0) throw httpError('This vendor has no outstanding bills.', 400);

      const totalOutstanding = toMoney(bills.reduce((sum, b) => sum + Number(b.outstanding_amount || 0), 0));
      if (paymentAmount > totalOutstanding + 0.009) {
        throw httpError(`Payment exceeds the total outstanding amount of ₹${totalOutstanding.toFixed(2)}.`, 400);
      }

      const billById = new Map(bills.map(b => [Number(b.id), b]));
      let plan = [];

      if (Array.isArray(allocations) && allocations.length > 0) {
        const perBill = new Map();
        for (const entry of allocations) {
          const billId = Number(entry.bill_id || entry.billId);
          const value = toMoney(entry.amount);
          if (!billById.has(billId)) {
            throw httpError(`Bill ${billId} is not an outstanding bill for this vendor.`, 400);
          }
          if (value <= 0) continue;
          const bill = billById.get(billId);
          const alreadyAllocated = perBill.get(billId) || 0;
          if (toMoney(alreadyAllocated + value) > toMoney(bill.outstanding_amount) + 0.009) {
            throw httpError(`Allocation for bill ${bill.bill_number || billId} exceeds its outstanding amount.`, 400);
          }
          perBill.set(billId, toMoney(alreadyAllocated + value));
          plan.push({ bill, amount: value });
        }
        if (plan.length === 0) throw httpError('Please allocate the payment to at least one bill.', 400);
        const allocated = toMoney(plan.reduce((sum, p) => sum + p.amount, 0));
        if (Math.abs(allocated - paymentAmount) > 0.009) {
          throw httpError(
            `Allocated amount ₹${allocated.toFixed(2)} must match the payment amount ₹${paymentAmount.toFixed(2)}.`,
            400
          );
        }
      } else {
        let remaining = paymentAmount;
        for (const bill of bills) {
          if (remaining <= 0.009) break;
          const take = Math.min(remaining, toMoney(bill.outstanding_amount));
          if (take <= 0) continue;
          plan.push({ bill, amount: take });
          remaining = toMoney(remaining - take);
        }
        if (remaining > 0 && plan.length > 0) {
          plan[plan.length - 1].amount = toMoney(plan[plan.length - 1].amount + remaining);
        }
      }

      const payDate = formatDate(payment_date);
      const applied = [];

      for (const { bill, amount: applyAmount } of plan) {
        await tx.query(
          `INSERT INTO purchase_bill_payments (purchase_bill_id, amount, payment_date, payment_method, notes, created_by)
           VALUES (?, ?, ?, ?, ?, ?)`,
          [bill.id, applyAmount, payDate, payment_method, notes || null, userId]
        );

        const newPaid = toMoney(Number(bill.amount_paid || 0) + applyAmount);
        const newOutstanding = Math.max(0, toMoney(Number(bill.grand_total || 0) - newPaid));
        const newStatus = paymentStatusFor(bill.grand_total, newPaid);

        await tx.query(
          `UPDATE purchase_bills SET amount_paid = ?, outstanding_amount = ?, payment_status = ? WHERE id = ?`,
          [newPaid, newOutstanding, newStatus, bill.id]
        );

        applied.push({
          bill_id: bill.id,
          bill_number: bill.bill_number,
          applied_amount: applyAmount,
          amount_paid: newPaid,
          outstanding_amount: newOutstanding,
          payment_status: newStatus
        });
      }

      return {
        vendor_id: Number(vendorId),
        vendor_name: vendors[0].name,
        amount: paymentAmount,
        payment_date: payDate,
        applied,
        total_applied: toMoney(applied.reduce((sum, a) => sum + a.applied_amount, 0))
      };
    });

    return sendSuccess(res, result, 'Vendor payment recorded and tallied successfully', 201);
  } catch (error) {
    if (error.statusCode) return sendError(res, error.message, error.statusCode);
    next(error);
  }
}

// PUT /api/admin/purchase-bill-payments/:id
async function updatePurchaseBillPayment(req, res, next) {
  try {
    const { id } = req.params;
    const { amount, payment_date, payment_method, notes } = req.body;

    const result = await withTransaction(async (tx) => {
      const rows = await tx.query('SELECT * FROM purchase_bill_payments WHERE id = ? FOR UPDATE', [id]);
      if (rows.length === 0) throw httpError('Payment not found', 404);
      const payment = rows[0];

      const bills = await tx.query('SELECT * FROM purchase_bills WHERE id = ? FOR UPDATE', [payment.purchase_bill_id]);
      if (bills.length === 0) throw httpError('Linked purchase bill not found', 404);
      const bill = bills[0];
      assertBranchAccess(req, bill.branch_id);

      const nextAmount = (amount === undefined || amount === null || amount === '')
        ? toMoney(payment.amount)
        : toMoney(amount);
      if (nextAmount <= 0) throw httpError('Payment amount must be greater than zero.', 400);

      const delta = toMoney(nextAmount - Number(payment.amount || 0));
      const newPaid = toMoney(Number(bill.amount_paid || 0) + delta);
      if (newPaid < -0.009) {
        throw httpError('Updated amount is lower than what has already been paid against this bill.', 400);
      }
      const safePaid = Math.max(0, newPaid);
      const billTotal = toMoney(bill.grand_total);
      if (safePaid > billTotal + 0.009) {
        throw httpError(`Payment exceeds the bill total of ₹${billTotal.toFixed(2)}.`, 400);
      }

      const newOutstanding = Math.max(0, toMoney(billTotal - safePaid));
      const newStatus = paymentStatusFor(bill.grand_total, safePaid);

      await tx.query(
        `UPDATE purchase_bill_payments
         SET amount = ?, payment_date = ?, payment_method = ?, notes = ?
         WHERE id = ?`,
        [
          nextAmount,
          payment_date ? formatDate(payment_date) : formatDate(payment.payment_date),
          (payment_method !== undefined && payment_method !== null && payment_method !== '')
            ? payment_method
            : payment.payment_method,
          notes !== undefined ? (notes || null) : payment.notes,
          id
        ]
      );

      await tx.query(
        'UPDATE purchase_bills SET amount_paid = ?, outstanding_amount = ?, payment_status = ? WHERE id = ?',
        [safePaid, newOutstanding, newStatus, bill.id]
      );

      return {
        id: Number(id),
        purchase_bill_id: bill.id,
        bill_number: bill.bill_number,
        amount: nextAmount,
        amount_paid: safePaid,
        outstanding_amount: newOutstanding,
        payment_status: newStatus
      };
    });

    return sendSuccess(res, result, 'Payment updated successfully');
  } catch (error) {
    if (error.statusCode) return sendError(res, error.message, error.statusCode);
    next(error);
  }
}

// DELETE /api/admin/purchase-bill-payments/:id
async function deletePurchaseBillPayment(req, res, next) {
  try {
    const { id } = req.params;

    const result = await withTransaction(async (tx) => {
      const rows = await tx.query('SELECT * FROM purchase_bill_payments WHERE id = ? FOR UPDATE', [id]);
      if (rows.length === 0) throw httpError('Payment not found', 404);
      const payment = rows[0];

      const bills = await tx.query('SELECT * FROM purchase_bills WHERE id = ? FOR UPDATE', [payment.purchase_bill_id]);
      let bill = null;
      let newPaid = 0;
      let newOutstanding = 0;
      let newStatus = 'Unpaid';

      if (bills.length > 0) {
        bill = bills[0];
        assertBranchAccess(req, bill.branch_id);
        newPaid = Math.max(0, toMoney(Number(bill.amount_paid || 0) - Number(payment.amount || 0)));
        newOutstanding = Math.max(0, toMoney(Number(bill.grand_total || 0) - newPaid));
        newStatus = paymentStatusFor(bill.grand_total, newPaid);

        await tx.query(
          'UPDATE purchase_bills SET amount_paid = ?, outstanding_amount = ?, payment_status = ? WHERE id = ?',
          [newPaid, newOutstanding, newStatus, bill.id]
        );
      }

      await tx.query('DELETE FROM purchase_bill_payments WHERE id = ?', [id]);

      return {
        id: Number(id),
        purchase_bill_id: payment.purchase_bill_id,
        bill_number: bill ? bill.bill_number : null,
        amount_paid: newPaid,
        outstanding_amount: newOutstanding,
        payment_status: newStatus
      };
    });

    return sendSuccess(res, result, 'Payment deleted successfully');
  } catch (error) {
    if (error.statusCode) return sendError(res, error.message, error.statusCode);
    next(error);
  }
}

// DELETE /api/admin/purchase-bills/:id
async function deletePurchaseBill(req, res, next) {
  try {
    const { id } = req.params;
    const userId = req.user ? req.user.id : null;

    await withTransaction(async (tx) => {
      const bills = await tx.query('SELECT * FROM purchase_bills WHERE id = ? FOR UPDATE', [id]);
      if (bills.length === 0) throw httpError('Purchase bill not found', 404);
      const bill = bills[0];
      assertBranchAccess(req, bill.branch_id);

      if (Number(bill.stock_applied) === 1) {
        const items = await loadItems(tx, id);
        await applyStockForBill(tx, bill, items, -1, userId);
      }

      await tx.query('DELETE FROM purchase_bills WHERE id = ?', [id]);
    });

    return sendSuccess(res, { id }, 'Purchase bill deleted and stock reversed');
  } catch (error) {
    if (error.statusCode) return sendError(res, error.message, error.statusCode);
    next(error);
  }
}

// GET /api/admin/vendors/:id/purchase-history
async function getVendorPurchaseHistory(req, res, next) {
  try {
    const { id } = req.params;

    const [summaryRows, bills, payments] = await Promise.all([
      query(
        `SELECT
           COUNT(*) AS total_bills,
           COUNT(CASE WHEN payment_status = 'Paid' THEN 1 END) AS paid_bills,
           COUNT(CASE WHEN payment_status = 'Partially Paid' THEN 1 END) AS partially_paid_bills,
           COUNT(CASE WHEN payment_status = 'Unpaid' THEN 1 END) AS unpaid_bills,
           COALESCE(SUM(grand_total), 0) AS total_purchase_value,
           COALESCE(SUM(amount_paid), 0) AS total_paid,
           COALESCE(SUM(outstanding_amount), 0) AS total_outstanding
         FROM purchase_bills
         WHERE vendor_id = ? AND status <> 'cancelled'`,
        [id]
      ),
      query(
        `SELECT pb.*,
                (SELECT COUNT(*) FROM purchase_bill_items pbi WHERE pbi.purchase_bill_id = pb.id) AS item_count,
                (SELECT COALESCE(SUM(quantity), 0) FROM purchase_bill_items pbi WHERE pbi.purchase_bill_id = pb.id) AS total_quantity
         FROM purchase_bills pb
         WHERE pb.vendor_id = ?
         ORDER BY pb.purchase_date DESC, pb.id DESC`,
        [id]
      ),
      query(
        `SELECT pbp.*, pb.bill_number, pb.vendor_id
         FROM purchase_bill_payments pbp
         JOIN purchase_bills pb ON pbp.purchase_bill_id = pb.id
         WHERE pb.vendor_id = ?
         ORDER BY pbp.payment_date DESC, pbp.id DESC
         LIMIT 100`,
        [id]
      )
    ]);

    return sendSuccess(res, {
      summary: summaryRows[0] || {},
      bills,
      payments
    });
  } catch (error) {
    next(error);
  }
}

// GET /api/admin/purchase-bills/next-number
async function getSuggestedBillNumber(req, res, next) {
  try {
    const number = await generateBillNumber({ query });
    return sendSuccess(res, { bill_number: number });
  } catch (error) {
    next(error);
  }
}

module.exports = {
  getAllPurchaseBills,
  getOutstandingPurchaseBills,
  getPurchaseBillById,
  getPurchaseBillBarcodes,
  regenerateBillBarcodes,
  createPurchaseBill,
  updatePurchaseBill,
  confirmPurchaseBill,
  addPurchaseBillPayment,
  recordVendorPayment,
  updatePurchaseBillPayment,
  deletePurchaseBillPayment,
  deletePurchaseBill,
  getVendorPurchaseHistory,
  getSuggestedBillNumber,
  applyStockForBill,
  stockChangesForItems
};
