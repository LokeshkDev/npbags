/**
 * Inventory Controller for NP Grand Shopping
 * Provides audit logging, stock adjustments, and live inventory summaries.
 */

const { query, withTransaction } = require('../config/db');
const { sendSuccess, sendError } = require('../utils/response');
const { getMainBranchId, resolveRequestBranchId, adjustRegionalBranchStock } = require('../utils/branchStock');

// Admin: Get paginated inventory transactions audit log (branch-scoped)
async function getInventoryTransactions(req, res, next) {
  try {
    const { product_id, type, page = 1, limit = 50 } = req.query;
    const mainBranchId = await getMainBranchId({ query });
    const hasBranchScope = (req.user && req.user.role !== 'admin' && req.user.branch_id) ||
      (req.query.branch_id && req.query.branch_id !== 'all');
    const branchId = hasBranchScope ? resolveRequestBranchId(req, req.query.branch_id, mainBranchId) : null;

    const baseWhere = `
      FROM inventory_transactions it
      LEFT JOIN products p ON it.product_id = p.id
      WHERE 1=1
    `;
    let filterSql = '';
    const params = [];

    if (branchId) {
      if (branchId === mainBranchId) {
        filterSql += ` AND (it.branch_id IS NULL OR it.branch_id = ?)`;
        params.push(mainBranchId);
      } else {
        filterSql += ` AND it.branch_id = ?`;
        params.push(branchId);
      }
    }

    if (product_id) {
      filterSql += ` AND it.product_id = ?`;
      params.push(product_id);
    }

    if (type) {
      filterSql += ` AND it.type = ?`;
      params.push(type);
    }

    const parsedPage = Math.max(parseInt(page, 10) || 1, 1);
    const parsedLimit = Math.max(parseInt(limit, 10) || 50, 1);
    const offset = (parsedPage - 1) * parsedLimit;

    const countSql = `SELECT COUNT(*) AS total ${baseWhere} ${filterSql}`;
    const dataSql = `
      SELECT it.*, p.name AS product_name, p.slug AS product_slug
      ${baseWhere}
      ${filterSql}
      ORDER BY it.created_at DESC, it.id DESC LIMIT ? OFFSET ?
    `;

    const [totalResult, rows] = await Promise.all([
      query(countSql, params),
      query(dataSql, [...params, parsedLimit, offset])
    ]);
    const total = totalResult[0]?.total || 0;

    return sendSuccess(res, {
      transactions: rows,
      pagination: {
        total,
        page: parsedPage,
        limit: parsedLimit,
        pages: Math.ceil(total / parsedLimit)
      }
    });
  } catch (error) {
    next(error);
  }
}

// Admin: Get live variant stock summary across all products (branch-scoped)
async function getVariantStockSummary(req, res, next) {
  try {
    const { low_stock_only, search, barcode, category_id } = req.query;
    const mainBranchId = await getMainBranchId({ query });
    const branchId = resolveRequestBranchId(req, req.query.branch_id, mainBranchId);
    const isRegional = branchId !== mainBranchId;

    const regionalEffectiveStockExpr = `
      CASE
        WHEN COALESCE(bvs.stock, 0) > 0 THEN bvs.stock
        WHEN COALESCE(bs.stock, 0) > 0 AND (SELECT COUNT(*) FROM product_variants pv_c WHERE pv_c.product_id = p.id) = 1 THEN bs.stock
        ELSE COALESCE(bvs.stock, 0)
      END
    `;

    let sql = `
      SELECT pv.*,
             ${isRegional ? regionalEffectiveStockExpr : 'pv.stock_quantity'} AS stock_quantity,
             p.name AS product_name, p.slug AS product_slug, p.price, p.sale_price, p.category_id,
             p.brand, p.badge, p.is_active, p.is_online, p.is_featured, p.is_new_arrival, p.is_best_selling,
             p.created_at AS product_created_at,
             ${isRegional ? 'COALESCE(bs.stock, 0)' : 'COALESCE(p.stock, 0)'} AS main_product_stock,
             c.name AS category_name,
             COALESCE(p.low_stock_threshold, 5) AS threshold
      FROM product_variants pv
      JOIN products p ON pv.product_id = p.id
      LEFT JOIN categories c ON p.category_id = c.id
      ${isRegional
        ? 'INNER JOIN branch_stocks bs ON bs.product_id = p.id AND bs.branch_id = ? AND bs.is_active = 1 LEFT JOIN branch_variant_stocks bvs ON bvs.branch_id = ? AND bvs.variant_id = pv.id'
        : ''}
      WHERE 1=1
    `;
    const params = [];
    if (isRegional) {
      params.push(branchId, branchId);
    } else {
      sql += ` AND (p.branch_id IS NULL OR p.branch_id = ? OR EXISTS (SELECT 1 FROM branch_stocks bsm WHERE bsm.product_id = p.id AND bsm.branch_id = ? AND bsm.is_active = 1))`;
      params.push(mainBranchId, mainBranchId);
    }

    if (category_id && category_id !== 'all') {
      sql += ` AND p.category_id = ?`;
      params.push(category_id);
    }

    if (search && search.trim()) {
      sql += ` AND (
        p.name LIKE ? OR pv.sku LIKE ? OR pv.model_name LIKE ? OR pv.color_name LIKE ? OR pv.size_name LIKE ? OR pv.purchase_rate_alias LIKE ?
        OR EXISTS (
          SELECT 1 FROM product_barcodes pb
          WHERE pb.product_id = pv.product_id AND pb.status = 'active' AND pb.barcode LIKE ?
        )
      )`;
      const q = `%${search.trim()}%`;
      params.push(q, q, q, q, q, q, q);
    }

    if (barcode && barcode.trim()) {
      sql += ` AND EXISTS (
        SELECT 1 FROM product_barcodes pb
        WHERE pb.product_id = pv.product_id
          AND pb.status = 'active'
          AND pb.barcode = ?
          AND (pb.variant_id IS NULL OR pb.variant_id = pv.id)
      )`;
      params.push(barcode.trim());
    }

    if (low_stock_only === 'true' || low_stock_only === '1') {
      sql += isRegional
        ? ` AND COALESCE(bvs.stock, 0) <= COALESCE(bs.low_stock_threshold, p.low_stock_threshold, 5)`
        : ` AND pv.stock_quantity <= COALESCE(p.low_stock_threshold, 5)`;
    }

    sql += isRegional
      ? ` ORDER BY p.name ASC, COALESCE(bvs.stock, 0) ASC`
      : ` ORDER BY p.name ASC, pv.stock_quantity ASC`;

    const rows = await query(sql, params);
    if (rows.length > 0) {
      const prodIds = Array.from(new Set(rows.map(r => r.product_id).filter(Boolean)));
      const varIds = Array.from(new Set(rows.map(r => r.id).filter(Boolean)));
      const pPh = prodIds.map(() => '?').join(',');
      const vPh = varIds.map(() => '?').join(',');

      const [imgRows, barcodeRows] = await Promise.all([
        prodIds.length > 0
          ? query(
              `SELECT product_id, image_url, color_name, is_primary FROM product_images
               WHERE product_id IN (${pPh}) ORDER BY is_primary DESC, id ASC`,
              prodIds
            )
          : Promise.resolve([]),
        varIds.length > 0
          ? query(
              `SELECT variant_id, barcode FROM product_barcodes
               WHERE variant_id IN (${vPh}) AND status = 'active' ORDER BY id ASC`,
              varIds
            )
          : Promise.resolve([])
      ]);

      const imgsByProd = new Map();
      const primaryImgByProd = new Map();
      for (const img of imgRows) {
        if (!primaryImgByProd.has(img.product_id) && img.image_url) {
          primaryImgByProd.set(img.product_id, img.image_url);
        }
        if (img.image_url && img.color_name) {
          if (!imgsByProd.has(img.product_id)) imgsByProd.set(img.product_id, []);
          imgsByProd.get(img.product_id).push(img);
        }
      }

      const barcodeByVar = new Map();
      for (const b of barcodeRows) {
        if (!barcodeByVar.has(b.variant_id)) barcodeByVar.set(b.variant_id, b.barcode);
      }

      for (const r of rows) {
        r.product_image = primaryImgByProd.get(r.product_id) || null;
        r.barcode = barcodeByVar.get(r.id) || null;
        if (r.image_url && String(r.image_url).trim()) {
          r.effective_variant_image = r.image_url;
        } else {
          const pImgs = imgsByProd.get(r.product_id) || [];
          const match = pImgs.find(img =>
            (r.model_name && img.color_name === r.model_name) ||
            (r.color_name && img.color_name === r.color_name)
          );
          r.effective_variant_image = match ? match.image_url : null;
        }
      }
    }
    return sendSuccess(res, rows);
  } catch (error) {
    next(error);
  }
}

// Admin: Manually adjust variant or product stock with an audit trail entry (branch-scoped)
async function adjustVariantStock(req, res, next) {
  try {
    const { variant_id, product_id, new_stock, reason = 'Manual Adjustment' } = req.body;
    if ((!variant_id && !product_id) || new_stock === undefined || new_stock === null) {
      return sendError(res, 'variant_id (or product_id) and new_stock are required', 400);
    }

    const mainBranchId = await getMainBranchId({ query });
    const branchId = resolveRequestBranchId(req, req.body.branch_id, mainBranchId);
    const isRegional = branchId !== mainBranchId;
    const targetStock = Math.max(0, parseInt(new_stock, 10) || 0);

    const result = await withTransaction(async (tx) => {
      if (variant_id) {
        const variants = await tx.query(
          `SELECT pv.*, p.name AS product_name FROM product_variants pv JOIN products p ON pv.product_id = p.id WHERE pv.id = ? FOR UPDATE`,
          [variant_id]
        );
        if (variants.length === 0) {
          const err = new Error('Variant not found');
          err.statusCode = 404;
          throw err;
        }

        const v = variants[0];
        let oldStock = 0;
        let diff = 0;

        if (isRegional) {
          const existingBvs = await tx.query(
            'SELECT stock FROM branch_variant_stocks WHERE branch_id = ? AND product_id = ? AND variant_id = ? FOR UPDATE',
            [branchId, v.product_id, v.id]
          );
          oldStock = existingBvs.length > 0 ? (parseInt(existingBvs[0].stock, 10) || 0) : 0;
          diff = targetStock - oldStock;
          await adjustRegionalBranchStock(tx, {
            targetBranchId: branchId,
            productId: v.product_id,
            variantId: v.id,
            signedQty: diff
          });
        } else {
          oldStock = v.stock_quantity || 0;
          diff = targetStock - oldStock;
          await tx.query(`UPDATE product_variants SET stock_quantity = ? WHERE id = ?`, [targetStock, variant_id]);
          const sumRow = await tx.query(
            `SELECT COALESCE(SUM(stock_quantity), 0) AS total FROM product_variants WHERE product_id = ?`,
            [v.product_id]
          );
          const newTotal = parseInt(sumRow[0]?.total, 10) ?? targetStock;
          await tx.query(`UPDATE products SET stock = ? WHERE id = ?`, [newTotal, v.product_id]);
        }

        await tx.query(
          `INSERT INTO inventory_transactions (product_id, variant_sku, type, change_qty, balance_after, reference, notes, size, color, quantity_before, source, user_id, branch_id)
           VALUES (?, ?, 'Manual Adjustment', ?, ?, 'MANUAL-STOCK', ?, ?, ?, ?, 'admin', ?, ?)`,
          [
            v.product_id,
            v.sku || `${v.size_name || 'Standard'}-${v.color_name || 'Standard'}`,
            diff,
            targetStock,
            reason,
            v.size_name,
            v.color_name,
            oldStock,
            req.user ? req.user.id : null,
            branchId
          ]
        );

        return { variant_id, product_id: v.product_id, branch_id: branchId, oldStock, newStock: targetStock, diff };
      }

      // Product-level adjustment (for 0-variant products or direct product stock edits)
      const products = await tx.query('SELECT id, name, stock FROM products WHERE id = ? FOR UPDATE', [product_id]);
      if (products.length === 0) {
        const err = new Error('Product not found');
        err.statusCode = 404;
        throw err;
      }
      const prod = products[0];
      let oldStock = 0;
      let diff = 0;

      if (isRegional) {
        const existingBs = await tx.query(
          'SELECT stock FROM branch_stocks WHERE branch_id = ? AND product_id = ? FOR UPDATE',
          [branchId, prod.id]
        );
        oldStock = existingBs.length > 0 ? (parseInt(existingBs[0].stock, 10) || 0) : 0;
        diff = targetStock - oldStock;
        await adjustRegionalBranchStock(tx, {
          targetBranchId: branchId,
          productId: prod.id,
          variantId: null,
          signedQty: diff
        });
      } else {
        oldStock = parseInt(prod.stock, 10) || 0;
        diff = targetStock - oldStock;
        await tx.query('UPDATE products SET stock = ? WHERE id = ?', [targetStock, prod.id]);
      }

      await tx.query(
        `INSERT INTO inventory_transactions (product_id, variant_sku, type, change_qty, balance_after, reference, notes, quantity_before, source, user_id, branch_id)
         VALUES (?, 'DEFAULT', 'Manual Adjustment', ?, ?, 'MANUAL-STOCK', ?, ?, 'admin', ?, ?)`,
        [
          prod.id,
          diff,
          targetStock,
          reason,
          oldStock,
          req.user ? req.user.id : null,
          branchId
        ]
      );

      return { variant_id: null, product_id: prod.id, branch_id: branchId, oldStock, newStock: targetStock, diff };
    });

    return sendSuccess(res, result, 'Stock adjusted successfully');
  } catch (error) {
    if (error.statusCode) return sendError(res, error.message, error.statusCode);
    next(error);
  }
}

module.exports = {
  getInventoryTransactions,
  getVariantStockSummary,
  adjustVariantStock
};

