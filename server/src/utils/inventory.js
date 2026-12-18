/**
 * Inventory Management & Omnichannel Branch-Scoped Stock Service
 * Routes Main Store stock through products / product_variants / godowns and
 * routes any regional branch stock strictly through branch_stocks / branch_variant_stocks,
 * logging every mutation with its exact branch_id to inventory_transactions.
 */

const { getMainBranchId, adjustRegionalBranchStock } = require('./branchStock');

function normalizeMatchText(val) {
  return String(val || '').trim().toLowerCase();
}

function resolveVariantForItem(variants = [], item = {}) {
  if (!Array.isArray(variants) || variants.length === 0) return null;

  const variantId = item.variant_id || item.variantId || item.variant?.id || null;
  const sku = normalizeMatchText(item.sku || item.variant?.sku);
  const modelName = normalizeMatchText(item.model_name || item.model || item.variant?.model_name);
  const size = normalizeMatchText(item.size || item.size_name || item.variant?.size_name || item.variant?.size);
  const color = normalizeMatchText(item.color || item.color_name || item.variant?.color_name || item.variant?.color);
  const variantInfo = normalizeMatchText(item.variant_info);

  if (variantId) {
    const byId = variants.find(v => String(v.id) === String(variantId));
    if (byId) return byId;
  }
  if (sku) {
    const bySku = variants.find(v => normalizeMatchText(v.sku) === sku);
    if (bySku) return bySku;
  }
  if (modelName) {
    const byModel = variants.find(v => normalizeMatchText(v.model_name) === modelName);
    if (byModel) return byModel;
  }
  if (size && color) {
    const bySizeColor = variants.find(
      v => normalizeMatchText(v.size_name) === size && normalizeMatchText(v.color_name) === color
    );
    if (bySizeColor) return bySizeColor;
  }
  if (color) {
    const byColor = variants.find(v => normalizeMatchText(v.color_name) === color);
    if (byColor) return byColor;
  }
  if (size) {
    const bySize = variants.find(v => normalizeMatchText(v.size_name) === size);
    if (bySize) return bySize;
  }
  if (variantInfo) {
    const infoTokens = variantInfo.split(/[/·|]/).map(s => s.trim()).filter(Boolean);
    for (const token of infoTokens) {
      const byInfo = variants.find(v =>
        normalizeMatchText(v.model_name) === token ||
        normalizeMatchText(v.sku) === token ||
        normalizeMatchText(v.color_name) === token
      );
      if (byInfo) return byInfo;
    }
  }
  return variants[0];
}

async function applyOrderInventoryDelta(items = [], reference = '', poolOrOptions = {}, direction = -1, extraOptions = {}) {
  if (!Array.isArray(items) || items.length === 0) return;

  const db = poolOrOptions && typeof poolOrOptions.query === 'function' ? poolOrOptions : extraOptions?.db;
  if (!db || typeof db.query !== 'function') return;

  const mainBranchId = await getMainBranchId(db);
  const rawBranchId = extraOptions?.branchId ?? poolOrOptions?.branchId ?? null;
  const parsedBranch = rawBranchId ? parseInt(rawBranchId, 10) : NaN;
  const targetBranchId = Number.isFinite(parsedBranch) && parsedBranch > 0 ? parsedBranch : mainBranchId;
  const isRegional = targetBranchId !== mainBranchId;
  const txType = direction < 0 ? 'Order Sale' : 'Order Restock';
  const actionVerb = direction < 0 ? 'Deducted' : 'Restocked';

  // Group items by product key so distinct products run concurrently while same-product variants stay serialized
  const productGroups = new Map();
  for (const item of items) {
    const productId = item.product_id || item.id || null;
    if (String(productId || '').startsWith('custom-')) continue;
    const productName = (item.product_name || item.name || '').trim();
    const key = productId ? `id:${productId}` : `name:${productName.toLowerCase()}`;
    if (!productGroups.has(key)) productGroups.set(key, []);
    productGroups.get(key).push(item);
  }

  await Promise.all(Array.from(productGroups.values()).map(async (groupItems) => {
    for (const item of groupItems) {
      const qty = Math.max(1, parseInt(item.quantity || item.qty, 10) || 1);
      const signedQty = direction < 0 ? -qty : qty;
      const productId = item.product_id || item.id || null;
      const sku = item.sku || item.variant?.sku || null;
      const productName = (item.product_name || item.name || '').trim();
      const size = item.size || item.size_name || item.variant?.size_name || item.variant?.size || null;
      const color = item.color || item.color_name || item.variant?.color_name || item.variant?.color || null;

      try {
        let targetProduct = null;
        if (productId) {
          const rows = await db.query('SELECT * FROM products WHERE id = ?', [productId]);
          if (rows && rows.length > 0) targetProduct = rows[0];
        }
        if (!targetProduct && productName) {
          const rows = await db.query(
            'SELECT * FROM products WHERE name = ? OR barcode_short_name = ?',
            [productName, productName]
          );
          if (rows && rows.length > 0) targetProduct = rows[0];
        }

        if (!targetProduct) continue;
        const pId = targetProduct.id;

        const variants = await db.query('SELECT * FROM product_variants WHERE product_id = ? ORDER BY id ASC', [pId]);
        const targetVariant = resolveVariantForItem(variants, item);
        const variantSku = targetVariant?.sku || sku || (size && color ? `${size}-${color}` : 'DEFAULT');

        let qtyBefore = 0;
        let balanceAfter = 0;

        if (isRegional) {
          // Regional branch: mutate ONLY branch_variant_stocks & branch_stocks (never Main Store)
          const branchUpdate = await adjustRegionalBranchStock(db, {
            targetBranchId,
            productId: pId,
            variantId: targetVariant ? targetVariant.id : null,
            signedQty
          });
          qtyBefore = branchUpdate?.before ?? 0;
          balanceAfter = branchUpdate?.after ?? 0;
        } else {
          // Main Store: update product_variants & products + godown
          if (targetVariant) {
            let currentVariantStock = parseInt(targetVariant.stock_quantity, 10) || 0;
            if (direction < 0 && variants.length === 1 && currentVariantStock === 0 && (parseInt(targetProduct.stock, 10) || 0) > 0) {
              currentVariantStock = parseInt(targetProduct.stock, 10) || 0;
            }
            qtyBefore = currentVariantStock;
            const updatedStock = Math.max(0, currentVariantStock + signedQty);
            await db.query('UPDATE product_variants SET stock_quantity = ? WHERE id = ?', [updatedStock, targetVariant.id]);
            const sumRow = await db.query('SELECT COALESCE(SUM(stock_quantity), 0) AS total FROM product_variants WHERE product_id = ?', [pId]);
            const newTotalStock = Math.max(0, parseInt(sumRow[0]?.total || 0, 10));
            await db.query('UPDATE products SET stock = ? WHERE id = ?', [newTotalStock, pId]);
            balanceAfter = updatedStock;
          } else {
            qtyBefore = parseInt(targetProduct.stock, 10) || 0;
            const newTotalStock = Math.max(0, qtyBefore + signedQty);
            await db.query('UPDATE products SET stock = ? WHERE id = ?', [newTotalStock, pId]);
            balanceAfter = newTotalStock;
          }

          try {
            if (direction < 0) {
              await db.query(
                'UPDATE product_godown_stock SET stock = GREATEST(0, stock - ?) WHERE product_id = ? ORDER BY stock DESC LIMIT 1',
                [qty, pId]
              );
            } else {
              await db.query(
                'UPDATE product_godown_stock SET stock = stock + ? WHERE product_id = ? ORDER BY godown_id ASC LIMIT 1',
                [qty, pId]
              );
            }
          } catch (_) {}
        }

        // Log branch-scoped inventory transaction
        try {
          await db.query(
            `INSERT INTO inventory_transactions (
              product_id, variant_sku, type, change_qty, balance_after, reference, notes,
              size, color, barcode, quantity_before, source, branch_id
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            [
              pId,
              variantSku,
              txType,
              signedQty,
              balanceAfter,
              reference || (direction < 0 ? 'ORDER-SALE' : 'RESTOCK'),
              `${actionVerb} ${qty} units for order ${reference}`,
              size,
              color,
              item.barcode || null,
              qtyBefore,
              'order',
              targetBranchId
            ]
          );
        } catch (_) {}
      } catch (err) {
        console.warn(`[Inventory] ${actionVerb} error:`, err.message);
      }
    }
  }));
}

/**
 * Deducts inventory for an order (POS or Online), isolated to the target branch.
 */
async function deductInventoryForOrder(items = [], reference = '', poolOrOptions = {}, extraOptions = {}) {
  return applyOrderInventoryDelta(items, reference, poolOrOptions, -1, extraOptions);
}

/**
 * Restores inventory for an order cancellation, edit, delete, or return, isolated to the target branch.
 */
async function restoreInventoryForOrder(items = [], reference = '', poolOrOptions = {}, extraOptions = {}) {
  return applyOrderInventoryDelta(items, reference, poolOrOptions, 1, extraOptions);
}

module.exports = {
  deductInventoryForOrder,
  restoreInventoryForOrder,
  resolveVariantForItem
};
