/**
 * Shared branch-isolation and branch-level stock helpers.
 * Ensures Main Branch (id = 1) stock sits in products / product_variants,
 * while regional branches (id > 1, e.g. Manali) keep stock strictly inside
 * branch_stocks and branch_variant_stocks without mutating Main Branch.
 */

function createHttpError(message, statusCode = 400) {
  const err = new Error(message);
  err.statusCode = statusCode;
  return err;
}

/**
 * Resolves the effective branch_id for a request.
 * Non-super-admin users with an assigned branch are strictly locked to their branch.
 */
function resolveRequestBranchId(req, explicitBranchId = null, defaultBranch = 1) {
  const user = req && req.user ? req.user : null;
  if (user && user.role !== 'admin' && user.branch_id) {
    return parseInt(user.branch_id, 10) || defaultBranch;
  }
  if (explicitBranchId !== undefined && explicitBranchId !== null && explicitBranchId !== '' && explicitBranchId !== 'all') {
    const parsed = parseInt(explicitBranchId, 10);
    if (Number.isFinite(parsed) && parsed > 0) return parsed;
  }
  if (user && user.branch_id) {
    const parsed = parseInt(user.branch_id, 10);
    if (Number.isFinite(parsed) && parsed > 0) return parsed;
  }
  return defaultBranch;
}

/**
 * Rejects cross-branch access for non-super-admin branch accounts.
 */
function assertBranchAccess(req, recordBranchId) {
  const user = req && req.user ? req.user : null;
  if (!user || user.role === 'admin' || !user.branch_id) return;
  const userBranch = parseInt(user.branch_id, 10) || 1;
  const targetBranch = parseInt(recordBranchId || 1, 10) || 1;
  if (userBranch !== targetBranch) {
    throw createHttpError('You do not have permission to access records from another branch.', 403);
  }
}

/**
 * Ensures branch_stocks visibility rows exist across regional branches.
 * The owning branch gets is_active = 1; all other regional branches start hidden (is_active = 0).
 */
async function syncBranchVisibilityOnCreate(db, productId, ownerBranchId = 1, initialStock = 0) {
  if (!productId || !db || typeof db.query !== 'function') return;
  const ownerId = parseInt(ownerBranchId, 10) || 1;
  const safeInitial = Math.max(0, parseInt(initialStock, 10) || 0);

  if (ownerId > 1) {
    await db.query(
      `INSERT INTO branch_stocks (branch_id, product_id, stock, low_stock_threshold, is_active)
       VALUES (?, ?, ?, 5, 1)
       ON DUPLICATE KEY UPDATE
         stock = GREATEST(stock, VALUES(stock)),
         is_active = 1,
         updated_at = CURRENT_TIMESTAMP`,
      [ownerId, productId, safeInitial]
    );
  }

  try {
    const regionalBranches = await db.query(
      "SELECT id FROM branches WHERE UPPER(CODE) <> 'MAIN' ORDER BY id ASC"
    );
    for (const branch of regionalBranches) {
      if (Number(branch.id) === ownerId) continue;
      await db.query(
        `INSERT INTO branch_stocks (branch_id, product_id, stock, low_stock_threshold, is_active)
         VALUES (?, ?, 0, 5, 0)
         ON DUPLICATE KEY UPDATE updated_at = updated_at`,
        [branch.id, productId]
      );
    }
  } catch (err) {
    console.warn('[BranchStock] Could not initialize other regional branch rows:', err.message);
  }
}

/**
 * Adjusts variant and product stock strictly inside a regional branch (branch_id > 1)
 * via branch_variant_stocks and branch_stocks without altering Main Branch quantities.
 */
async function adjustRegionalBranchStock(tx, { targetBranchId, productId, variantId = null, signedQty = 0 }) {
  const bId = parseInt(targetBranchId, 10) || 1;
  if (!(bId > 1) || !productId) return null;

  let before = 0;
  let after = 0;

  if (variantId) {
    const existingBvs = await tx.query(
      'SELECT id, stock FROM branch_variant_stocks WHERE branch_id = ? AND product_id = ? AND variant_id = ? FOR UPDATE',
      [bId, productId, variantId]
    );
    before = existingBvs.length > 0 ? (parseInt(existingBvs[0].stock, 10) || 0) : 0;
    after = Math.max(0, before + signedQty);
    await tx.query(
      `INSERT INTO branch_variant_stocks (branch_id, product_id, variant_id, stock, is_active)
       VALUES (?, ?, ?, ?, 1)
       ON DUPLICATE KEY UPDATE stock = ?, is_active = 1, updated_at = CURRENT_TIMESTAMP`,
      [bId, productId, variantId, after, after]
    );

    const sumRows = await tx.query(
      'SELECT COALESCE(SUM(stock), 0) AS total FROM branch_variant_stocks WHERE branch_id = ? AND product_id = ?',
      [bId, productId]
    );
    const totalBranchStock = Math.max(0, parseInt(sumRows[0]?.total || 0, 10));
    await tx.query(
      `INSERT INTO branch_stocks (branch_id, product_id, stock, is_active)
       VALUES (?, ?, ?, 1)
       ON DUPLICATE KEY UPDATE stock = ?, is_active = 1, updated_at = CURRENT_TIMESTAMP`,
      [bId, productId, totalBranchStock, totalBranchStock]
    );
    return { before, after, productStockAfter: totalBranchStock };
  }

  const existingBs = await tx.query(
    'SELECT id, stock FROM branch_stocks WHERE branch_id = ? AND product_id = ? FOR UPDATE',
    [bId, productId]
  );
  before = existingBs.length > 0 ? (parseInt(existingBs[0].stock, 10) || 0) : 0;
  after = Math.max(0, before + signedQty);
  await tx.query(
    `INSERT INTO branch_stocks (branch_id, product_id, stock, is_active)
     VALUES (?, ?, ?, 1)
     ON DUPLICATE KEY UPDATE stock = ?, is_active = 1, updated_at = CURRENT_TIMESTAMP`,
    [bId, productId, after, after]
  );
  return { before, after, productStockAfter: after };
}

module.exports = {
  createHttpError,
  resolveRequestBranchId,
  assertBranchAccess,
  syncBranchVisibilityOnCreate,
  adjustRegionalBranchStock
};
