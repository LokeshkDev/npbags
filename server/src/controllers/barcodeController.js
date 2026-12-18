/**
 * Barcode Controller for NP Grand Shopping
 * Handles barcode generation, product barcode listings, hardware scanner lookups, and SVG rendering.
 */

const { query } = require('../config/db');
const { sendSuccess, sendError } = require('../utils/response');
const {
  normalizeBarcodeText,
  generateBarcodeSVG,
  generateProductBarcodes
} = require('../utils/barcode');
const { DEFAULT_PRODUCT_IMAGE } = require('../utils/productDefaults');
const { extractScanCode, buildScanCandidates } = require('../utils/purchaseScan');
const { getMainBranchId, isProductVisibleInBranch, resolveRequestBranchId } = require('../utils/branchStock');

function buildVariantPayload(variantRow, stockOverride = null) {
  if (!variantRow) return null;
  const resolvedStock = (stockOverride !== null && stockOverride !== undefined)
    ? stockOverride
    : (variantRow.stock_quantity !== null && variantRow.stock_quantity !== undefined ? variantRow.stock_quantity : 0);
  return {
    id: variantRow.variant_id || variantRow.id,
    sku: variantRow.sku || null,
    model_name: variantRow.model_name || null,
    color: variantRow.color_name || null,
    color_hex: variantRow.color_hex || null,
    size: variantRow.size_name || null,
    stock: resolvedStock,
    stock_quantity: resolvedStock
  };
}

// Admin: Get all barcodes assigned to a product (primary + variants)
async function getProductBarcodes(req, res, next) {
  try {
    const { id: productId } = req.params;

    const barcodes = await query(
      `SELECT pb.*, pv.sku, pv.model_name, pv.color_name, pv.size_name, pv.stock_quantity,
              COALESCE(NULLIF(pv.purchase_rate_alias, ''), p.purchase_rate_alias) AS purchase_rate_alias,
              COALESCE(pv.price, p.price) AS price,
              COALESCE(pv.sale_price, p.sale_price) AS sale_price,
              COALESCE(pv.mrp, p.mrp, p.price) AS mrp,
              p.name AS product_name, p.purchase_price, p.purchased_rate,
              c.name AS category_name, c.slug AS category_slug
       FROM product_barcodes pb
       JOIN products p ON pb.product_id = p.id
       LEFT JOIN categories c ON p.category_id = c.id
       LEFT JOIN product_variants pv ON pb.variant_id = pv.id
       WHERE pb.product_id = ?
       ORDER BY pb.is_primary DESC, pb.id ASC`,
      [productId]
    );

    // Attach rendered SVG markup to each barcode
    const formatted = barcodes.map(b => ({
      ...b,
      svg: generateBarcodeSVG(b.barcode, { height: 45, moduleWidth: 2 })
    }));

    return sendSuccess(res, formatted);
  } catch (error) {
    next(error);
  }
}

// Admin: Generate/Ensure barcodes for a product and its variants
async function generateBarcodesForProduct(req, res, next) {
  try {
    const { id: productId } = req.params;

    const prods = await query(`SELECT * FROM products WHERE id = ?`, [productId]);
    if (prods.length === 0) {
      return sendError(res, 'Product not found', 404);
    }

    const variants = await query(`SELECT * FROM product_variants WHERE product_id = ?`, [productId]);
    const userId = req.user ? req.user.id : null;
    const regenerate = Boolean(req.body?.regenerate || req.query?.regenerate === 'true');
    const variantId = req.body?.variantId || req.query?.variantId || null;

    const generated = await generateProductBarcodes(productId, variants, userId, { query }, { regenerate, variantId });

    // Fetch the full active list after generation (newest first)
    const barcodes = await query(
      `SELECT pb.*, pv.sku, pv.model_name, pv.color_name, pv.size_name, pv.stock_quantity,
              COALESCE(NULLIF(pv.purchase_rate_alias, ''), p.purchase_rate_alias) AS purchase_rate_alias,
              COALESCE(pv.price, p.price) AS price,
              COALESCE(pv.sale_price, p.sale_price) AS sale_price,
              COALESCE(pv.mrp, p.mrp, p.price) AS mrp,
              p.name AS product_name, p.purchase_price, p.purchased_rate,
              c.name AS category_name, c.slug AS category_slug
       FROM product_barcodes pb
       JOIN products p ON pb.product_id = p.id
       LEFT JOIN categories c ON p.category_id = c.id
       LEFT JOIN product_variants pv ON pb.variant_id = pv.id
       WHERE pb.product_id = ? AND pb.status = 'active'
       ORDER BY pb.is_primary DESC, pb.id DESC`,
      [productId]
    );

    const formatted = barcodes.map(b => ({
      ...b,
      svg: generateBarcodeSVG(b.barcode, { height: 45, moduleWidth: 2 })
    }));

    return sendSuccess(res, { generated, barcodes: formatted }, 'Barcodes synchronized successfully');
  } catch (error) {
    next(error);
  }
}

// Scanner & POS: Fast Lookup by Barcode / QR Code String (e.g. 'NP-1048', QR URL, or variant SKU)
async function lookupBarcode(req, res, next) {
  try {
    const rawCode = req.query.code || req.params.code;
    if (!rawCode || !String(rawCode).trim()) {
      return sendError(res, 'Barcode is required', 400);
    }

    const { code } = extractScanCode(rawCode);
    if (!code) {
      return sendError(res, 'Valid barcode / QR code is required', 400);
    }
    const mainBranchId = await getMainBranchId({ query });
    const branch_id = req.query.branch_id || (req.user && req.user.role !== 'admin' ? req.user.branch_id : null);
    const parsedBranchId = branch_id && branch_id !== 'all' ? parseInt(branch_id, 10) : null;
    const isRegionalBranch = Boolean(parsedBranchId && parsedBranchId !== mainBranchId);

    const getBranchStock = async (productId, variantId = null) => {
      if (!isRegionalBranch || !productId) return null;
      try {
        const bsRows = await query(
          'SELECT stock, is_active FROM branch_stocks WHERE branch_id = ? AND product_id = ? LIMIT 1',
          [parsedBranchId, productId]
        );
        if (bsRows.length === 0 || Number(bsRows[0].is_active) !== 1) return null;
        const bsStock = parseInt(bsRows[0].stock, 10) || 0;

        if (variantId) {
          const allBvsRows = await query(
            'SELECT variant_id, stock FROM branch_variant_stocks WHERE branch_id = ? AND product_id = ?',
            [parsedBranchId, productId]
          );
          const matchedBvs = allBvsRows.find(r => String(r.variant_id) === String(variantId));
          const bvsTotal = allBvsRows.reduce((s, r) => s + (parseInt(r.stock, 10) || 0), 0);
          if (matchedBvs && Number(matchedBvs.stock) > 0) {
            return parseInt(matchedBvs.stock, 10) || 0;
          }
          // Fall back to branch_stocks.stock when variant rows have not been seeded yet
          if (bvsTotal === 0 && bsStock > 0) {
            return bsStock;
          }
          if (matchedBvs) {
            return parseInt(matchedBvs.stock, 10) || 0;
          }
        }
        return bsStock;
      } catch (err) {
        return null;
      }
    };

    const candidates = buildScanCandidates(code);
    const inPlaceholders = candidates.map(() => '?').join(', ');

    // 1. Direct barcode match in product_barcodes (scoped by branch visibility)
    const barcodeRows = await query(
      `SELECT pb.*, p.name AS product_name, p.slug, p.branch_id AS product_branch_id,
              COALESCE(pv.price, p.price) AS price,
              COALESCE(pv.sale_price, p.sale_price) AS sale_price,
              p.hsn_code, p.barcode_short_name,
              COALESCE(pv.mrp, p.mrp, p.price) AS mrp,
              COALESCE(pv.purchase_price, p.purchase_price) AS purchase_price,
              p.purchased_rate,
              COALESCE(NULLIF(pv.purchase_rate_alias, ''), p.purchase_rate_alias) AS purchase_rate_alias,
              p.stock AS product_stock,
              pv.id AS variant_id, pv.sku, pv.model_name, pv.color_name, pv.color_hex,
              pv.size_name, pv.stock_quantity, pv.image_url AS variant_image
       FROM product_barcodes pb
       JOIN products p ON pb.product_id = p.id
       LEFT JOIN product_variants pv ON pb.variant_id = pv.id
       WHERE pb.barcode IN (${inPlaceholders}) AND pb.status = 'active'
       ORDER BY pb.is_primary DESC, pb.id ASC
       LIMIT 10`,
      candidates
    );

    if (barcodeRows.length > 0) {
      const effectiveLookupBranch = parsedBranchId || mainBranchId;
      let visibleBarcodeRow = null;
      for (const cand of barcodeRows) {
        if (await isProductVisibleInBranch({ query }, cand, effectiveLookupBranch)) {
          visibleBarcodeRow = cand;
          break;
        }
      }
      if (!visibleBarcodeRow) {
        return sendError(res, 'This product belongs to another branch and is not active for this branch.', 404);
      }
      const row = visibleBarcodeRow;

      // Batch regional branch stock, fallback image, and variant rows concurrently
      const [branchPair, imgs, fallbackVariants] = await Promise.all([
        isRegionalBranch
          ? Promise.all([
              query('SELECT stock, is_active FROM branch_stocks WHERE branch_id = ? AND product_id = ? LIMIT 1', [parsedBranchId, row.product_id]).catch(() => []),
              row.variant_id
                ? query('SELECT variant_id, stock FROM branch_variant_stocks WHERE branch_id = ? AND product_id = ?', [parsedBranchId, row.product_id]).catch(() => [])
                : Promise.resolve([])
            ])
          : Promise.resolve([[], []]),
        !row.variant_image
          ? query(`SELECT image_url FROM product_images WHERE product_id = ? ORDER BY is_primary DESC, display_order ASC LIMIT 1`, [row.product_id]).catch(() => [])
          : Promise.resolve([]),
        !row.variant_id
          ? query('SELECT id, sku, model_name, color_name, color_hex, size_name, stock_quantity, price, sale_price, mrp, purchase_rate_alias, image_url FROM product_variants WHERE product_id = ?', [row.product_id]).catch(() => [])
          : Promise.resolve([])
      ]);

      let isBranchActive = true;
      let branchStockQuantity = null;
      let branchStockVal = null;
      if (isRegionalBranch) {
        const [branchCheck, allBvsRows] = branchPair;
        if (branchCheck.length === 0 || Number(branchCheck[0].is_active) !== 1) {
          isBranchActive = false;
          branchStockQuantity = 0;
        } else {
          branchStockQuantity = parseInt(branchCheck[0].stock, 10) || 0;
          if (row.variant_id) {
            const matchedBvs = allBvsRows.find(r => String(r.variant_id) === String(row.variant_id));
            const bvsTotal = allBvsRows.reduce((s, r) => s + (parseInt(r.stock, 10) || 0), 0);
            branchStockVal = (bvsTotal === 0 && branchStockQuantity > 0)
              ? branchStockQuantity
              : (matchedBvs ? (parseInt(matchedBvs.stock, 10) || 0) : branchStockQuantity);
          } else {
            branchStockVal = branchStockQuantity;
          }
        }
      }

      const displayImage = row.variant_image || imgs[0]?.image_url || DEFAULT_PRODUCT_IMAGE;
      const effectivePrice = row.sale_price > 0 ? parseFloat(row.sale_price) : parseFloat(row.price);
      let baseStock = row.variant_id ? row.stock_quantity : row.product_stock;

      let resolvedVariant = row.variant_id
        ? buildVariantPayload(
            row,
            (branchStockVal !== null)
              ? branchStockVal
              : ((row.stock_quantity !== null && row.stock_quantity !== undefined && (Number(row.stock_quantity) > 0 || Number(baseStock) <= 0))
                  ? row.stock_quantity
                  : baseStock)
          )
        : null;

      // Variant matching / stock fallback when pb.variant_id is null
      if (!row.variant_id && fallbackVariants.length > 0) {
        const vRows = fallbackVariants;
        try {
          if (vRows.length > 0) {
            const vTotal = vRows.reduce((sum, v) => sum + (parseInt(v.stock_quantity, 10) || 0), 0);
            if ((!baseStock || Number(baseStock) <= 0) && vTotal > 0) {
              baseStock = vTotal;
            }
            let matchedRow = vRows.length === 1 ? vRows[0] : null;
            if (!matchedRow && (row.color || row.size)) {
              const colorSizeMatches = vRows.filter(v =>
                (!row.color || normalizeBarcodeText(v.color_name).toLowerCase() === normalizeBarcodeText(row.color).toLowerCase()) &&
                (!row.size || normalizeBarcodeText(v.size_name).toLowerCase() === normalizeBarcodeText(row.size).toLowerCase())
              );
              if (colorSizeMatches.length === 1) {
                matchedRow = colorSizeMatches[0];
              }
            }
            if (matchedRow) {
              const vBranchStock = isRegionalBranch ? await getBranchStock(row.product_id, matchedRow.id) : null;
              const vStock = vBranchStock !== null
                ? vBranchStock
                : ((matchedRow.stock_quantity !== null && matchedRow.stock_quantity !== undefined && (Number(matchedRow.stock_quantity) > 0 || Number(baseStock) <= 0))
                    ? matchedRow.stock_quantity
                    : baseStock);
              resolvedVariant = buildVariantPayload(matchedRow, vStock);
              if (matchedRow.image_url) displayImage = matchedRow.image_url;
            }
          }
        } catch (_) {}
      }

      const effectiveStock = resolvedVariant
        ? resolvedVariant.stock_quantity
        : (branchStockVal !== null
          ? branchStockVal
          : (baseStock !== undefined && baseStock !== null ? baseStock : 0));

      return sendSuccess(res, {
        found_by: 'barcode',
        barcode: row.barcode,
        svg: generateBarcodeSVG(row.barcode, { height: 45, moduleWidth: 2 }),
        is_primary: Boolean(row.is_primary),
        product_id: row.product_id,
        product_name: row.product_name,
        slug: row.slug,
        barcode_short_name: row.barcode_short_name || row.product_name,
        barcode_sequence: row.barcode_sequence || null,
        purchase_rate_alias: row.purchase_rate_alias || null,
        mrp: row.mrp !== null && row.mrp !== undefined ? parseFloat(row.mrp) : null,
        purchase_price: row.purchase_price !== null && row.purchase_price !== undefined ? parseFloat(row.purchase_price) : null,
        purchased_rate: row.purchased_rate || (row.purchase_price !== null && row.purchase_price !== undefined ? String(parseFloat(row.purchase_price)) : null),
        price: effectivePrice,
        regular_price: parseFloat(row.price),
        sale_price: row.sale_price > 0 ? parseFloat(row.sale_price) : null,
        hsn_code: row.hsn_code || '4202',
        image: displayImage,
        branch_is_active: isBranchActive,
        branch_stock: branchStockQuantity,
        variant: resolvedVariant,
        stock_quantity: effectiveStock
      });
    }

    // 2. Fallback: Lookup by variant SKU or unique variant model_name (branch-scoped)
    const skuRows = await query(
      `SELECT pv.id, pv.product_id, pv.sku, pv.model_name, pv.color_name, pv.color_hex, pv.size_name,
              pv.stock_quantity, pv.image_url AS variant_image, p.branch_id AS product_branch_id,
              COALESCE(pv.price, p.price) AS price,
              COALESCE(pv.sale_price, p.sale_price) AS sale_price,
              COALESCE(pv.mrp, p.mrp, p.price) AS mrp,
              COALESCE(pv.purchase_price, p.purchase_price) AS purchase_price,
              COALESCE(NULLIF(pv.purchase_rate_alias, ''), p.purchase_rate_alias) AS purchase_rate_alias,
              p.name AS product_name, p.slug, p.hsn_code, p.barcode_short_name, p.purchased_rate,
              (SELECT barcode FROM product_barcodes WHERE variant_id = pv.id AND status = 'active' LIMIT 1) AS variant_barcode
       FROM product_variants pv
       JOIN products p ON pv.product_id = p.id
       WHERE p.is_active = TRUE AND (pv.sku IN (${inPlaceholders}) OR pv.model_name IN (${inPlaceholders}))
       ORDER BY CASE WHEN pv.sku IN (${inPlaceholders}) THEN 0 ELSE 1 END, pv.id ASC
       LIMIT 10`,
      [...candidates, ...candidates, ...candidates]
    );

    if (skuRows.length > 0) {
      const effectiveLookupBranch = parsedBranchId || mainBranchId;
      const visibleSkuRows = [];
      for (const cand of skuRows) {
        if (await isProductVisibleInBranch({ query }, cand, effectiveLookupBranch)) {
          visibleSkuRows.push(cand);
        }
      }
      if (visibleSkuRows.length === 0) {
        return sendError(res, 'This product belongs to another branch and is not active for this branch.', 404);
      }
      const row = visibleSkuRows[0];
      const matchedBySku = row.sku && candidates.some(c => c.toLowerCase() === normalizeBarcodeText(row.sku).toLowerCase());
      const sameProdModelRows = !matchedBySku
        ? visibleSkuRows.filter(r => String(r.product_id) === String(row.product_id))
        : [row];
      const singleOrExactVariant = (matchedBySku || sameProdModelRows.length === 1) ? row : null;

      // Regional branch check: verify product stock in this branch
      let isBranchActive = true;
      let branchStockQuantity = null;
      if (isRegionalBranch) {
        const branchCheck = await query(
          'SELECT stock, is_active FROM branch_stocks WHERE branch_id = ? AND product_id = ? LIMIT 1',
          [parsedBranchId, row.product_id]
        );
        if (branchCheck.length === 0 || Number(branchCheck[0].is_active) !== 1) {
          isBranchActive = false;
          branchStockQuantity = 0;
        } else {
          branchStockQuantity = parseInt(branchCheck[0].stock, 10) || 0;
        }
      }

      const imgs = await query(
        `SELECT image_url FROM product_images WHERE product_id = ? ORDER BY is_primary DESC, display_order ASC LIMIT 1`,
        [row.product_id]
      );
      const displayImage = (singleOrExactVariant?.variant_image) || imgs[0]?.image_url || DEFAULT_PRODUCT_IMAGE;
      const effectivePrice = row.sale_price > 0 ? parseFloat(row.sale_price) : parseFloat(row.price);
      const resolvedBarcode = singleOrExactVariant?.variant_barcode || row.sku || code;

      const branchStockVal = isRegionalBranch
        ? await getBranchStock(row.product_id, singleOrExactVariant ? singleOrExactVariant.id : null)
        : null;
      const effectiveStock = branchStockVal !== null
        ? branchStockVal
        : (singleOrExactVariant && singleOrExactVariant.stock_quantity !== undefined && singleOrExactVariant.stock_quantity !== null
          ? singleOrExactVariant.stock_quantity
          : sameProdModelRows.reduce((s, r) => s + (parseInt(r.stock_quantity, 10) || 0), 0));

      return sendSuccess(res, {
        found_by: matchedBySku ? 'sku' : 'model_name',
        barcode: resolvedBarcode,
        svg: generateBarcodeSVG(resolvedBarcode, { height: 45, moduleWidth: 2 }),
        is_primary: false,
        product_id: row.product_id,
        product_name: row.product_name,
        slug: row.slug,
        barcode_short_name: row.barcode_short_name || row.product_name,
        barcode_sequence: null,
        purchase_rate_alias: row.purchase_rate_alias || null,
        mrp: row.mrp !== null && row.mrp !== undefined ? parseFloat(row.mrp) : null,
        purchase_price: row.purchase_price !== null && row.purchase_price !== undefined ? parseFloat(row.purchase_price) : null,
        purchased_rate: row.purchased_rate || (row.purchase_price !== null && row.purchase_price !== undefined ? String(parseFloat(row.purchase_price)) : null),
        price: effectivePrice,
        regular_price: parseFloat(row.price),
        sale_price: row.sale_price > 0 ? parseFloat(row.sale_price) : null,
        hsn_code: row.hsn_code || '4202',
        image: displayImage,
        branch_is_active: isBranchActive,
        branch_stock: branchStockQuantity,
        variant: singleOrExactVariant ? buildVariantPayload(singleOrExactVariant, effectiveStock) : null,
        stock_quantity: effectiveStock
      });
    }

    // 3. Fallback: Lookup directly on products table by id or exact slug
    const prodRows = await query(
      `SELECT p.*,
              (SELECT barcode FROM product_barcodes WHERE product_id = p.id AND is_primary = 1 AND status = 'active' LIMIT 1) AS primary_barcode
       FROM products p
       WHERE (p.id IN (${inPlaceholders}) OR p.slug IN (${inPlaceholders})) AND p.is_active = TRUE
       LIMIT 1`,
      [...candidates, ...candidates]
    );

    if (prodRows.length > 0) {
      const p = prodRows[0];

      // Branch visibility check: Main Branch hides regional-only products; regional branches check branch_stocks
      if (isRegionalBranch) {
        const branchCheck = await query(
          'SELECT stock, is_active FROM branch_stocks WHERE branch_id = ? AND product_id = ? LIMIT 1',
          [parsedBranchId, p.id]
        );
        if (branchCheck.length === 0 || Number(branchCheck[0].is_active) !== 1) {
          return sendError(res, 'This product is not active or available for this branch.', 404);
        }
      } else if (Number(p.branch_id || mainBranchId) !== mainBranchId) {
        const mainCheck = await query(
          'SELECT is_active FROM branch_stocks WHERE branch_id = ? AND product_id = ? AND is_active = 1 LIMIT 1',
          [mainBranchId, p.id]
        );
        if (mainCheck.length === 0) {
          return sendError(res, 'This product belongs to another branch.', 404);
        }
      }

      const imgs = await query(
        `SELECT image_url FROM product_images WHERE product_id = ? ORDER BY is_primary DESC, display_order ASC LIMIT 1`,
        [p.id]
      );
      const displayImage = imgs[0]?.image_url || DEFAULT_PRODUCT_IMAGE;
      const effectivePrice = p.sale_price > 0 ? parseFloat(p.sale_price) : parseFloat(p.price);
      const effectiveBarcode = p.primary_barcode || `NP-${p.id}`;
      const branchStockVal = await getBranchStock(p.id);
      let baseStock = p.stock !== null && p.stock !== undefined ? p.stock : 0;
      let singleVariant = null;
      try {
        const vRows = await query('SELECT id, sku, model_name, color_name, color_hex, size_name, stock_quantity FROM product_variants WHERE product_id = ?', [p.id]);
        if (vRows.length > 0) {
          const vTotal = vRows.reduce((sum, v) => sum + (parseInt(v.stock_quantity, 10) || 0), 0);
          if ((!baseStock || Number(baseStock) <= 0) && vTotal > 0) {
            baseStock = vTotal;
          }
          if (vRows.length === 1) {
            const vStock = branchStockVal !== null ? branchStockVal : (vRows[0].stock_quantity !== null && vRows[0].stock_quantity !== undefined ? vRows[0].stock_quantity : baseStock);
            singleVariant = buildVariantPayload(vRows[0], vStock);
          }
        }
      } catch (_) {}
      const effectiveStock = branchStockVal !== null ? branchStockVal : (baseStock !== null && baseStock !== undefined ? baseStock : 0);

      return sendSuccess(res, {
        found_by: 'product',
        barcode: effectiveBarcode,
        svg: generateBarcodeSVG(effectiveBarcode, { height: 45, moduleWidth: 2 }),
        is_primary: true,
        product_id: p.id,
        product_name: p.name,
        slug: p.slug,
        barcode_short_name: p.barcode_short_name || p.name,
        barcode_sequence: null,
        mrp: p.mrp !== null && p.mrp !== undefined ? parseFloat(p.mrp) : null,
        purchase_price: p.purchase_price !== null && p.purchase_price !== undefined ? parseFloat(p.purchase_price) : null,
        purchased_rate: p.purchased_rate || (p.purchase_price !== null && p.purchase_price !== undefined ? String(parseFloat(p.purchase_price)) : null),
        price: effectivePrice,
        regular_price: parseFloat(p.price),
        hsn_code: p.hsn_code || '4202',
        image: displayImage,
        variant: singleVariant,
        stock_quantity: effectiveStock
      });
    }

    // 4. Fallback: Fuzzy match by product name if length >= 2 (branch-scoped)
    if (code.length >= 2) {
      const nameRows = await query(
        `SELECT p.*,
                (SELECT barcode FROM product_barcodes WHERE product_id = p.id AND is_primary = 1 AND status = 'active' LIMIT 1) AS primary_barcode
         FROM products p
         WHERE p.name LIKE ? AND p.is_active = TRUE
         ORDER BY p.is_featured DESC, p.created_at DESC
         LIMIT 10`,
        [`%${code}%`]
      );

      if (nameRows.length > 0) {
        const effectiveLookupBranch = parsedBranchId || mainBranchId;
        let visibleNameProd = null;
        for (const cand of nameRows) {
          if (await isProductVisibleInBranch({ query }, cand, effectiveLookupBranch)) {
            visibleNameProd = cand;
            break;
          }
        }
        if (!visibleNameProd) {
          return sendError(res, 'This product is not active or available for this branch.', 404);
        }
        const p = visibleNameProd;

        const imgs = await query(
          `SELECT image_url FROM product_images WHERE product_id = ? ORDER BY is_primary DESC, display_order ASC LIMIT 1`,
          [p.id]
        );
        const displayImage = imgs[0]?.image_url || DEFAULT_PRODUCT_IMAGE;
        const effectivePrice = p.sale_price > 0 ? parseFloat(p.sale_price) : parseFloat(p.price);
        const effectiveBarcode = p.primary_barcode || `NP-${p.id}`;
        const branchStockVal = await getBranchStock(p.id);
        let baseStock = p.stock !== null && p.stock !== undefined ? p.stock : 0;
        let singleVariant = null;
        try {
          const vRows = await query('SELECT id, sku, model_name, color_name, color_hex, size_name, stock_quantity FROM product_variants WHERE product_id = ?', [p.id]);
          if (vRows.length > 0) {
            const vTotal = vRows.reduce((sum, v) => sum + (parseInt(v.stock_quantity, 10) || 0), 0);
            if ((!baseStock || Number(baseStock) <= 0) && vTotal > 0) {
              baseStock = vTotal;
            }
            if (vRows.length === 1) {
              const vStock = branchStockVal !== null
                ? branchStockVal
                : ((vRows[0].stock_quantity !== null && vRows[0].stock_quantity !== undefined && (Number(vRows[0].stock_quantity) > 0 || Number(baseStock) <= 0))
                    ? vRows[0].stock_quantity
                    : baseStock);
              singleVariant = buildVariantPayload(vRows[0], vStock);
            }
          }
        } catch (_) {}
        const effectiveStock = branchStockVal !== null ? branchStockVal : (baseStock !== null && baseStock !== undefined ? baseStock : 0);

        return sendSuccess(res, {
          found_by: 'name_match',
          barcode: effectiveBarcode,
          svg: generateBarcodeSVG(effectiveBarcode, { height: 45, moduleWidth: 2 }),
          is_primary: true,
          product_id: p.id,
          product_name: p.name,
          slug: p.slug,
          barcode_short_name: p.barcode_short_name || p.name,
          barcode_sequence: null,
          mrp: p.mrp !== null && p.mrp !== undefined ? parseFloat(p.mrp) : null,
          purchase_price: p.purchase_price !== null && p.purchase_price !== undefined ? parseFloat(p.purchase_price) : null,
          purchased_rate: p.purchased_rate || (p.purchase_price !== null && p.purchase_price !== undefined ? String(parseFloat(p.purchase_price)) : null),
          price: effectivePrice,
          regular_price: parseFloat(p.price),
          hsn_code: p.hsn_code || '4202',
          image: displayImage,
          variant: singleVariant,
          stock_quantity: effectiveStock
        });
      }
    }

    return sendError(res, `No item found matching barcode or SKU '${code}'`, 404);
  } catch (error) {
    next(error);
  }
}

// Admin: Permanently delete a barcode
async function deleteBarcode(req, res, next) {
  try {
    const { id } = req.params;
    const existing = await query(`SELECT id FROM product_barcodes WHERE id = ?`, [id]);
    if (existing.length === 0) {
      return sendError(res, 'Barcode not found', 404);
    }
    await query(`DELETE FROM product_barcodes WHERE id = ?`, [id]);
    return sendSuccess(res, { id }, 'Barcode deleted');
  } catch (error) {
    next(error);
  }
}

// Admin: Deactivate a barcode
async function deactivateBarcode(req, res, next) {
  try {
    const { id } = req.params;
    await query(`UPDATE product_barcodes SET status = 'inactive' WHERE id = ?`, [id]);
    return sendSuccess(res, { id }, 'Barcode deactivated');
  } catch (error) {
    next(error);
  }
}

// Generate standalone SVG for print/label embedding
async function getBarcodeSvg(req, res, next) {
  try {
    const { code } = req.params;
    const height = parseInt(req.query.height, 10) || 50;
    const moduleWidth = parseFloat(req.query.width) || 2;
    const svg = generateBarcodeSVG(code, { height, moduleWidth });
    res.setHeader('Content-Type', 'image/svg+xml');
    return res.send(svg);
  } catch (error) {
    next(error);
  }
}

// Admin: Get all generated barcodes across all products (branch-scoped)
async function getAllBarcodesAdmin(req, res, next) {
  try {
    const { search, limit = 200, page = 1, include_svg } = req.query;
    const includeSvg = include_svg !== '0' && include_svg !== 'false';
    const mainBranchId = await getMainBranchId({ query });
    const hasBranchParam = (req.user && req.user.role !== 'admin' && req.user.branch_id) ||
      (req.query.branch_id && req.query.branch_id !== 'all');
    const branchId = hasBranchParam ? resolveRequestBranchId(req, req.query.branch_id, mainBranchId) : null;
    const isRegional = Boolean(branchId && branchId !== mainBranchId);

    let sql = `
      SELECT pb.*, p.name AS product_name, p.price, p.sale_price, p.hsn_code,
             p.barcode_short_name, p.mrp, p.purchase_price, p.purchased_rate,
             COALESCE(NULLIF(pv.purchase_rate_alias, ''), p.purchase_rate_alias) AS purchase_rate_alias,
             c.name AS category_name, c.slug AS category_slug,
             pv.sku, pv.model_name, pv.color_name, pv.size_name,
             ${isRegional
               ? `CASE
                    WHEN COALESCE(bvs.stock, 0) > 0 THEN bvs.stock
                    WHEN COALESCE(bs.stock, 0) > 0 AND (SELECT COUNT(*) FROM product_variants pv_c WHERE pv_c.product_id = p.id) <= 1 THEN bs.stock
                    ELSE COALESCE(bvs.stock, 0)
                  END`
               : 'pv.stock_quantity'} AS stock_quantity
      FROM product_barcodes pb
      JOIN products p ON pb.product_id = p.id
      LEFT JOIN categories c ON p.category_id = c.id
      LEFT JOIN product_variants pv ON pb.variant_id = pv.id
      ${isRegional
        ? 'INNER JOIN branch_stocks bs ON bs.product_id = p.id AND bs.branch_id = ? AND bs.is_active = 1 LEFT JOIN branch_variant_stocks bvs ON bvs.branch_id = ? AND bvs.variant_id = pv.id'
        : ''}
      WHERE pb.status = 'active'
    `;
    const params = [];
    if (isRegional) {
      params.push(branchId, branchId);
    } else if (branchId === mainBranchId) {
      sql += ` AND (p.branch_id IS NULL OR p.branch_id = ? OR EXISTS (SELECT 1 FROM branch_stocks bsm WHERE bsm.product_id = p.id AND bsm.branch_id = ? AND bsm.is_active = 1))`;
      params.push(mainBranchId, mainBranchId);
    }
    if (search && search.trim()) {
      const normalizedSearch = normalizeBarcodeText(search);
      sql += ` AND (pb.barcode LIKE ? OR p.name LIKE ? OR pv.sku LIKE ? OR pv.model_name LIKE ? OR p.barcode_short_name LIKE ?)`;
      const term = `%${normalizedSearch}%`;
      params.push(term, term, term, term, term);
    }
    sql += ` ORDER BY pb.is_primary DESC, pb.id DESC LIMIT ? OFFSET ?`;
    params.push(parseInt(limit, 10), (parseInt(page, 10) - 1) * parseInt(limit, 10));

    const barcodes = await query(sql, params);
    const formatted = includeSvg
      ? barcodes.map(b => ({
          ...b,
          svg: generateBarcodeSVG(b.barcode, { height: 40, moduleWidth: 2 })
        }))
      : barcodes;

    return sendSuccess(res, formatted);
  } catch (error) {
    next(error);
  }
}

module.exports = {
  getProductBarcodes,
  generateBarcodesForProduct,
  lookupBarcode,
  deleteBarcode,
  deactivateBarcode,
  getBarcodeSvg,
  getAllBarcodesAdmin
};

