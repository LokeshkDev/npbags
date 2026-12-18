/**
 * Idempotent Application-Wide Branch & Variant Stock Reconciliation Script
 * Usage:
 *   node server/src/scripts/reconcile-branch-variant-stock.js
 *
 * Ensures across every branch (Main Store + all regional branches):
 * 1. Single-variant Main Store products with products.stock > 0 and pv.stock_quantity = 0 sync cleanly.
 * 2. Regional branch single-variant products with branch_stocks.stock > 0 and BVS = 0 sync to BVS.
 * 3. Regional branch multi-variant products with branch_stocks.stock > 0 and SUM(BVS) = 0 seed BVS cleanly
 *    from confirmed regional purchase bill variant quantities (or main ratios / first variant fallback).
 */

const { withTransaction, pool } = require('../config/db');
const { getMainBranchId } = require('../utils/branchStock');

function allocateIntegerTotal(weights = [], total = 0) {
  const safeTotal = Math.max(0, parseInt(total, 10) || 0);
  if (weights.length === 0 || safeTotal === 0) return weights.map(() => 0);

  const positiveSum = weights.reduce((s, w) => s + Math.max(0, Number(w) || 0), 0);
  if (positiveSum <= 0) {
    return weights.map((_, idx) => (idx === 0 ? safeTotal : 0));
  }

  const rawShares = weights.map(w => (Math.max(0, Number(w) || 0) / positiveSum) * safeTotal);
  const floors = rawShares.map(x => Math.floor(x));
  let remainder = safeTotal - floors.reduce((s, v) => s + v, 0);

  const order = rawShares
    .map((x, idx) => ({ idx, frac: x - floors[idx] }))
    .sort((a, b) => b.frac - a.frac);

  for (let i = 0; i < order.length && remainder > 0; i++) {
    floors[order[i].idx] += 1;
    remainder -= 1;
  }
  return floors;
}

async function reconcileAllBranches() {
  return withTransaction(async (tx) => {
    const mainBranchId = await getMainBranchId(tx);
    const branches = await tx.query('SELECT id, name, code FROM branches ORDER BY id ASC');

    const report = {
      mainBranchId,
      mainSingleVariantSynced: 0,
      mainParentFromVariantsSynced: 0,
      regionalBranches: []
    };

    // 1a. Main Store single-variant products where products.stock > 0 and pv.stock_quantity = 0
    const mainSingleMismatches = await tx.query(
      `SELECT p.id AS product_id, p.name, p.stock AS parent_stock, MIN(pv.id) AS variant_id
       FROM products p
       JOIN product_variants pv ON pv.product_id = p.id
       GROUP BY p.id, p.name, p.stock
       HAVING COUNT(pv.id) = 1
          AND COALESCE(p.stock, 0) > 0
          AND MAX(COALESCE(pv.stock_quantity, 0)) = 0`
    );
    for (const row of mainSingleMismatches) {
      await tx.query('UPDATE product_variants SET stock_quantity = ? WHERE id = ?', [
        parseInt(row.parent_stock, 10) || 0,
        row.variant_id
      ]);
      report.mainSingleVariantSynced += 1;
    }

    // 1b. Main Store products where SUM(pv.stock_quantity) > 0 and products.stock = 0
    const mainSumMismatches = await tx.query(
      `SELECT p.id AS product_id, COALESCE(SUM(pv.stock_quantity), 0) AS var_sum
       FROM products p
       JOIN product_variants pv ON pv.product_id = p.id
       WHERE COALESCE(p.stock, 0) = 0
       GROUP BY p.id
       HAVING var_sum > 0`
    );
    for (const row of mainSumMismatches) {
      await tx.query('UPDATE products SET stock = ? WHERE id = ?', [
        parseInt(row.var_sum, 10) || 0,
        row.product_id
      ]);
      report.mainParentFromVariantsSynced += 1;
    }

    // 2. Every Regional Branch dynamically
    const regionalBranches = branches.filter(b => Number(b.id) !== mainBranchId);
    for (const branch of regionalBranches) {
      const bId = Number(branch.id);
      const branchStats = {
        branch_id: bId,
        code: branch.code,
        name: branch.name,
        singleVariantSynced: 0,
        multiVariantSeeded: 0
      };

      // 2a. Single-variant products in this branch with bs.stock > 0 and missing/0 bvs
      const singleRows = await tx.query(
        `SELECT bs.product_id, bs.stock AS bs_stock, MIN(pv.id) AS variant_id
         FROM branch_stocks bs
         JOIN product_variants pv ON pv.product_id = bs.product_id
         LEFT JOIN branch_variant_stocks bvs
           ON bvs.branch_id = bs.branch_id AND bvs.product_id = bs.product_id AND bvs.variant_id = pv.id
         WHERE bs.branch_id = ? AND bs.stock > 0
         GROUP BY bs.product_id, bs.stock
         HAVING COUNT(pv.id) = 1 AND COALESCE(SUM(bvs.stock), 0) = 0`,
        [bId]
      );
      for (const row of singleRows) {
        await tx.query(
          `INSERT INTO branch_variant_stocks (branch_id, product_id, variant_id, stock, is_active)
           VALUES (?, ?, ?, ?, 1)
           ON DUPLICATE KEY UPDATE stock = VALUES(stock), is_active = 1, updated_at = CURRENT_TIMESTAMP`,
          [bId, row.product_id, row.variant_id, parseInt(row.bs_stock, 10) || 0]
        );
        branchStats.singleVariantSynced += 1;
      }

      // 2b. Multi-variant products in this branch with bs.stock > 0 and COALESCE(SUM(bvs.stock), 0) = 0
      const multiRows = await tx.query(
        `SELECT bs.product_id, bs.stock AS bs_stock
         FROM branch_stocks bs
         JOIN product_variants pv ON pv.product_id = bs.product_id
         LEFT JOIN branch_variant_stocks bvs
           ON bvs.branch_id = bs.branch_id AND bvs.product_id = bs.product_id AND bvs.variant_id = pv.id
         WHERE bs.branch_id = ? AND bs.stock > 0
         GROUP BY bs.product_id, bs.stock
         HAVING COUNT(pv.id) > 1 AND COALESCE(SUM(bvs.stock), 0) = 0`,
        [bId]
      );

      for (const row of multiRows) {
        const variants = await tx.query(
          'SELECT id, stock_quantity FROM product_variants WHERE product_id = ? ORDER BY id ASC',
          [row.product_id]
        );
        if (variants.length === 0) continue;

        // Recover per-variant weights from confirmed purchase bills for this branch & product if present
        const billWeights = await tx.query(
          `SELECT pbi.variant_id, SUM(pbi.quantity) AS bill_qty
           FROM purchase_bill_items pbi
           JOIN purchase_bills pb ON pb.id = pbi.purchase_bill_id
           WHERE pb.branch_id = ? AND pb.status = 'confirmed'
             AND pbi.product_id = ? AND pbi.variant_id IS NOT NULL
           GROUP BY pbi.variant_id`,
          [bId, row.product_id]
        );
        const billMap = new Map(billWeights.map(w => [String(w.variant_id), parseInt(w.bill_qty, 10) || 0]));
        const hasBillWeights = billWeights.length > 0 && Array.from(billMap.values()).some(v => v > 0);

        const weights = hasBillWeights
          ? variants.map(v => billMap.get(String(v.id)) || 0)
          : variants.map(v => Math.max(0, parseInt(v.stock_quantity, 10) || 0));

        const allocations = allocateIntegerTotal(weights, row.bs_stock);
        for (let i = 0; i < variants.length; i++) {
          await tx.query(
            `INSERT INTO branch_variant_stocks (branch_id, product_id, variant_id, stock, is_active)
             VALUES (?, ?, ?, ?, 1)
             ON DUPLICATE KEY UPDATE stock = VALUES(stock), is_active = 1, updated_at = CURRENT_TIMESTAMP`,
            [bId, row.product_id, variants[i].id, allocations[i]]
          );
        }
        branchStats.multiVariantSeeded += 1;
      }

      report.regionalBranches.push(branchStats);
    }

    return report;
  });
}

if (require.main === module) {
  reconcileAllBranches()
    .then(async (report) => {
      console.log('[ReconcileBranchVariantStock] Completed:', JSON.stringify(report, null, 2));
      await pool.end();
    })
    .catch(async (err) => {
      console.error('[ReconcileBranchVariantStock] Failed:', err);
      await pool.end().catch(() => {});
      process.exit(1);
    });
}

module.exports = { reconcileAllBranches };
