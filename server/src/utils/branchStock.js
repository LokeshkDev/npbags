/**
 * Shared branch-isolation and branch-level stock helpers.
 * Dynamically resolves the Main Store (code = 'MAIN') so Main stock lives in
 * products / product_variants while every regional branch keeps stock strictly
 * inside branch_stocks and branch_variant_stocks without mutating Main Store.
 */

const MAIN_BRANCH_CACHE_TTL_MS = 60 * 1000;
let mainBranchCache = { id: null, expiresAt: 0 };

function invalidateMainBranchCache() {
  mainBranchCache = { id: null, expiresAt: 0 };
}

/**
 * Dynamically resolves the Main Store branch ID (UPPER(code) = 'MAIN').
 * Falls back safely to 1 when no branches row exists or during unit tests.
 */
async function getMainBranchId(db) {
  if (mainBranchCache.id && Date.now() < mainBranchCache.expiresAt) {
    return mainBranchCache.id;
  }
  if (!db || typeof db.query !== 'function') {
    return 1;
  }
  try {
    const rows = await db.query(
      "SELECT id FROM branches WHERE UPPER(code) = 'MAIN' ORDER BY id ASC LIMIT 1"
    );
    const resolved = rows && rows.length > 0 && Number(rows[0].id) > 0
      ? parseInt(rows[0].id, 10)
      : 1;
    mainBranchCache = { id: resolved, expiresAt: Date.now() + MAIN_BRANCH_CACHE_TTL_MS };
    return resolved;
  } catch (err) {
    return mainBranchCache.id || 1;
  }
}

/**
 * Returns true if the supplied branchId represents any regional (non-Main) branch.
 */
async function isRegionalBranchId(branchId, db) {
  if (branchId === undefined || branchId === null || branchId === '' || branchId === 'all') {
    return false;
  }
  const parsed = parseInt(branchId, 10);
  if (!Number.isFinite(parsed) || parsed <= 0) return false;
  const mainId = await getMainBranchId(db);
  return parsed !== mainId;
}

/**
 * Checks whether a product row is visible and permitted inside targetBranchId.
 * Regional-exclusive products are visible only in their owning branch (or where explicitly active in branch_stocks).
 */
async function isProductVisibleInBranch(db, productRow, branchId = null) {
  if (!productRow || !db || typeof db.query !== 'function') return false;
  const mainBranchId = await getMainBranchId(db);
  const parsed = branchId ? parseInt(branchId, 10) : NaN;
  const targetId = Number.isFinite(parsed) && parsed > 0 ? parsed : mainBranchId;
  const prodId = productRow.product_id || productRow.id;
  const ownerRaw = productRow.product_branch_id !== undefined ? productRow.product_branch_id : productRow.branch_id;
  const ownerId = ownerRaw ? parseInt(ownerRaw, 10) : mainBranchId;

  if (targetId === mainBranchId) {
    if (ownerId === mainBranchId) return true;
    const rows = await db.query(
      'SELECT is_active FROM branch_stocks WHERE branch_id = ? AND product_id = ? AND is_active = 1 LIMIT 1',
      [mainBranchId, prodId]
    );
    return rows.length > 0;
  }

  if (ownerId === targetId) return true;
  const rows = await db.query(
    'SELECT is_active FROM branch_stocks WHERE branch_id = ? AND product_id = ? AND is_active = 1 LIMIT 1',
    [targetId, prodId]
  );
  return rows.length > 0;
}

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
async function syncBranchVisibilityOnCreate(db, productId, ownerBranchId = null, initialStock = 0) {
  if (!productId || !db || typeof db.query !== 'function') return;
  const mainBranchId = await getMainBranchId(db);
  const ownerId = parseInt(ownerBranchId || mainBranchId, 10) || mainBranchId;
  const safeInitial = Math.max(0, parseInt(initialStock, 10) || 0);

  if (ownerId !== mainBranchId) {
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
      "SELECT id FROM branches WHERE id <> ? AND UPPER(code) <> 'MAIN' ORDER BY id ASC",
      [mainBranchId]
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
 * Adjusts variant and product stock strictly inside a regional branch (branch_id !== mainBranchId)
 * via branch_variant_stocks and branch_stocks without altering Main Branch quantities.
 */
async function adjustRegionalBranchStock(tx, { targetBranchId, productId, variantId = null, signedQty = 0 }) {
  const mainBranchId = await getMainBranchId(tx);
  const bId = parseInt(targetBranchId || mainBranchId, 10) || mainBranchId;
  if (bId === mainBranchId || !productId) return null;

  let before = 0;
  let after = 0;

  if (variantId) {
    const existingBvs = await tx.query(
      'SELECT id, stock FROM branch_variant_stocks WHERE branch_id = ? AND product_id = ? AND variant_id = ? FOR UPDATE',
      [bId, productId, variantId]
    );
    if (existingBvs.length > 0) {
      before = parseInt(existingBvs[0].stock, 10) || 0;
    } else {
      // Single-variant fallback: if stock exists in branch_stocks before any bvs row was seeded,
      // carry it forward so the first deduction does not zero out valid branch_stocks stock.
      const countRows = await tx.query(
        'SELECT COUNT(*) AS cnt FROM product_variants WHERE product_id = ?',
        [productId]
      );
      if (Number(countRows[0]?.cnt || 0) === 1) {
        const bsFallback = await tx.query(
          'SELECT stock FROM branch_stocks WHERE branch_id = ? AND product_id = ? FOR UPDATE',
          [bId, productId]
        );
        before = bsFallback.length > 0 ? Math.max(0, parseInt(bsFallback[0].stock, 10) || 0) : 0;
      }
    }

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
  getMainBranchId,
  invalidateMainBranchCache,
  isRegionalBranchId,
  isProductVisibleInBranch,
  createHttpError,
  resolveRequestBranchId,
  assertBranchAccess,
  syncBranchVisibilityOnCreate,
  adjustRegionalBranchStock
};
