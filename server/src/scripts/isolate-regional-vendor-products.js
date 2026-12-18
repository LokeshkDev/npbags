/**
 * Idempotent Regional Vendor-Bill Product, Variant Stock & Audit Isolation Script
 * Usage:
 *   node server/src/scripts/isolate-regional-vendor-products.js
 *
 * 1. Finds every product billed ONLY on a single regional branch (main_bill_cnt = 0,
 *    regional_bill_cnt > 0, e.g. yesterday's Manali products: lk-eyeconic-kajal,
 *    mars-lip-liner, muffler, mosquito-net, baby-cycle, gift-8903) and:
 *      - Assigns products.branch_id = that regional branch, is_online = 0, stock = 0
 *      - Zeroes Main Store product_variants.stock_quantity = 0
 *      - Preserves exact branch_variant_stocks & branch_stocks on the owning branch
 *        and hides (is_active = 0, stock = 0) on all other branches
 *      - Reassigns inventory_transactions for those branch purchase bills to branch_id
 * 2. Separates shared cross-billed products (e.g. watch-np: Main PB-20261217-6980
 *    vs. Manali PB-20261217-5189) so:
 *      - Main Store holds strictly Main's billed quantities less Main sales
 *      - Regional branch holds strictly its billed quantities less regional sales
 *      - Regional bill transactions in inventory_transactions carry branch_id
 */

const { withTransaction, pool } = require('../config/db');
const { getMainBranchId } = require('../utils/branchStock');

async function isolateRegionalVendorProducts() {
  return withTransaction(async (tx) => {
    const mainBranchId = await getMainBranchId(tx);
    const branches = await tx.query('SELECT id, code, name FROM branches ORDER BY id ASC');
    const regionalBranches = branches.filter(b => Number(b.id) !== mainBranchId);

    const report = {
      mainBranchId,
      exclusiveProductsIsolated: [],
      sharedCrossBilledAdjusted: [],
      txBranchReassigned: 0
    };

    // 1. Identify all products with confirmed bills on ONE regional branch and ZERO bills on Main Store
    const exclusiveCandidates = await tx.query(
      `SELECT
         p.id,
         p.name,
         p.branch_id AS current_owner_branch_id,
         p.stock AS current_main_stock,
         p.is_online,
         MIN(pb.branch_id) AS single_branch_id,
         COUNT(DISTINCT pb.branch_id) AS distinct_bill_branches
       FROM products p
       JOIN purchase_bill_items pbi ON pbi.product_id = p.id
       JOIN purchase_bills pb ON pb.id = pbi.purchase_bill_id
       WHERE pb.status = 'confirmed'
       GROUP BY p.id, p.name, p.branch_id, p.stock, p.is_online
       HAVING distinct_bill_branches = 1 AND single_branch_id <> ?`,
      [mainBranchId]
    );

    for (const prod of exclusiveCandidates) {
      const targetBranchId = Number(prod.single_branch_id);
      const needsOwnerFix = Number(prod.current_owner_branch_id) !== targetBranchId
        || Number(prod.current_main_stock) > 0
        || Number(prod.is_online) !== 0;

      // Ensure branch_variant_stocks holds positive variant stock before zeroing Main product_variants
      const varRows = await tx.query(
        'SELECT id, stock_quantity FROM product_variants WHERE product_id = ? ORDER BY id ASC',
        [prod.id]
      );
      let branchTotalFromBvs = 0;

      for (const v of varRows) {
        const existingBvs = await tx.query(
          'SELECT stock FROM branch_variant_stocks WHERE branch_id = ? AND product_id = ? AND variant_id = ? FOR UPDATE',
          [targetBranchId, prod.id, v.id]
        );
        const curBvs = existingBvs.length > 0 ? (parseInt(existingBvs[0].stock, 10) || 0) : 0;
        const curMainVar = parseInt(v.stock_quantity, 10) || 0;
        // Carry over Main's leaked count only when BVS had not been populated yet
        const finalVarStock = curBvs > 0 ? curBvs : (varRows.length === 1 ? curMainVar : 0);

        if (existingBvs.length === 0 || (curBvs === 0 && finalVarStock > 0)) {
          await tx.query(
            `INSERT INTO branch_variant_stocks (branch_id, product_id, variant_id, stock, is_active)
             VALUES (?, ?, ?, ?, 1)
             ON DUPLICATE KEY UPDATE stock = ?, is_active = 1, updated_at = CURRENT_TIMESTAMP`,
            [targetBranchId, prod.id, v.id, finalVarStock, finalVarStock]
          );
        }
        branchTotalFromBvs += finalVarStock;
      }

      // Compute authoritative branch stock: preserve existing regional branch_stocks if higher (and > 0), or billed minus sales
      const existingBs = await tx.query(
        'SELECT stock, is_active FROM branch_stocks WHERE branch_id = ? AND product_id = ? FOR UPDATE',
        [targetBranchId, prod.id]
      );
      const curBsStock = existingBs.length > 0 ? (parseInt(existingBs[0].stock, 10) || 0) : 0;
      const targetBsStock = branchTotalFromBvs > 0 && varRows.length > 1
        ? branchTotalFromBvs
        : (curBsStock > 0 ? curBsStock : Math.max(0, parseInt(prod.current_main_stock, 10) || 0));

      if (existingBs.length === 0 || Number(existingBs[0].stock) !== targetBsStock || Number(existingBs[0].is_active) !== 1) {
        await tx.query(
          `INSERT INTO branch_stocks (branch_id, product_id, stock, low_stock_threshold, is_active)
           VALUES (?, ?, ?, 5, 1)
           ON DUPLICATE KEY UPDATE stock = ?, is_active = 1, updated_at = CURRENT_TIMESTAMP`,
          [targetBranchId, prod.id, targetBsStock, targetBsStock]
        );
      }

      // Hide from all other branches (including removing any Main branch_stocks entry if present)
      for (const b of branches) {
        if (Number(b.id) === targetBranchId) continue;
        if (Number(b.id) === mainBranchId) {
          await tx.query('DELETE FROM branch_stocks WHERE branch_id = ? AND product_id = ?', [mainBranchId, prod.id]);
          await tx.query('DELETE FROM branch_variant_stocks WHERE branch_id = ? AND product_id = ?', [mainBranchId, prod.id]);
        } else {
          await tx.query(
            `INSERT INTO branch_stocks (branch_id, product_id, stock, low_stock_threshold, is_active)
             VALUES (?, ?, 0, 5, 0)
             ON DUPLICATE KEY UPDATE stock = 0, is_active = 0, updated_at = CURRENT_TIMESTAMP`,
            [b.id, prod.id]
          );
          await tx.query('DELETE FROM branch_variant_stocks WHERE branch_id = ? AND product_id = ?', [b.id, prod.id]);
        }
      }

      // Strip Main Store ownership & leaked Main stock
      let mainVarsZeroed = 0;
      for (const v of varRows) {
        if ((parseInt(v.stock_quantity, 10) || 0) !== 0) {
          await tx.query('UPDATE product_variants SET stock_quantity = 0 WHERE id = ?', [v.id]);
          mainVarsZeroed += 1;
        }
      }
      if (needsOwnerFix || mainVarsZeroed > 0) {
        await tx.query(
          'UPDATE products SET branch_id = ?, is_online = 0, stock = 0 WHERE id = ?',
          [targetBranchId, prod.id]
        );
        report.exclusiveProductsIsolated.push({
          product_id: prod.id,
          name: prod.name,
          assigned_branch_id: targetBranchId,
          removed_main_stock: parseInt(prod.current_main_stock, 10) || 0,
          branch_stock: targetBsStock
        });
      }
    }

    // 2. Separate cross-billed products (e.g. watch-np: billed in both Main & regional branch)
    const crossProducts = await tx.query(
      `SELECT p.id, p.name, p.stock AS current_main_stock
       FROM products p
       JOIN purchase_bill_items pbi ON pbi.product_id = p.id
       JOIN purchase_bills pb ON pb.id = pbi.purchase_bill_id
       WHERE pb.status = 'confirmed'
       GROUP BY p.id, p.name, p.stock
       HAVING COUNT(DISTINCT pb.branch_id) > 1`
    );

    for (const prod of crossProducts) {
      // Variants billed per branch
      const varBills = await tx.query(
        `SELECT pbi.variant_id, pb.branch_id, SUM(pbi.quantity) AS billed_qty
         FROM purchase_bill_items pbi
         JOIN purchase_bills pb ON pb.id = pbi.purchase_bill_id
         WHERE pbi.product_id = ? AND pb.status = 'confirmed' AND pbi.variant_id IS NOT NULL
         GROUP BY pbi.variant_id, pb.branch_id`,
        [prod.id]
      );

      const mainVars = new Set(varBills.filter(r => Number(r.branch_id) === mainBranchId).map(r => Number(r.variant_id)));
      const regByBranch = new Map();
      for (const r of varBills) {
        const bId = Number(r.branch_id);
        if (bId === mainBranchId) continue;
        if (!regByBranch.has(bId)) regByBranch.set(bId, new Map());
        regByBranch.get(bId).set(Number(r.variant_id), parseInt(r.billed_qty, 10) || 0);
      }

      // Remove leaked regional-only variant stock from Main Store when variant has 0 Main bills
      let adjustedCross = false;
      const allProdVars = await tx.query('SELECT id, stock_quantity FROM product_variants WHERE product_id = ?', [prod.id]);
      for (const v of allProdVars) {
        const isOnMain = mainVars.has(Number(v.id));
        const isOnReg = Array.from(regByBranch.values()).some(m => m.has(Number(v.id)));
        if (!isOnMain && isOnReg && (parseInt(v.stock_quantity, 10) || 0) > 0) {
          await tx.query('UPDATE product_variants SET stock_quantity = 0 WHERE id = ?', [v.id]);
          adjustedCross = true;
        }
      }

      // Ensure each regional branch's BVS & BS holds its billed variant totals (only seeding if regional total is below expected minus sales)
      for (const [bId, vMap] of regByBranch.entries()) {
        // Count confirmed POS sales for this branch + product
        const salesRows = await tx.query(
          `SELECT COALESCE(SUM(oi.quantity - COALESCE(oi.returned_quantity, 0)), 0) AS sold_qty
           FROM order_items oi
           JOIN orders o ON o.id = oi.order_id
           WHERE o.branch_id = ? AND oi.product_id = ? AND o.order_status <> 'cancelled'`,
          [bId, prod.id]
        );
        const soldQty = Math.max(0, parseInt(salesRows[0]?.sold_qty || 0, 10));
        const billedSum = Array.from(vMap.values()).reduce((s, q) => s + q, 0);
        const expectedMin = Math.max(0, billedSum - soldQty);

        const curBs = await tx.query(
          'SELECT stock FROM branch_stocks WHERE branch_id = ? AND product_id = ? FOR UPDATE',
          [bId, prod.id]
        );
        const curBvsSumRows = await tx.query(
          'SELECT COALESCE(SUM(stock), 0) AS total FROM branch_variant_stocks WHERE branch_id = ? AND product_id = ?',
          [bId, prod.id]
        );
        const curBsVal = curBs.length > 0 ? (parseInt(curBs[0].stock, 10) || 0) : 0;
        const curBvsVal = parseInt(curBvsSumRows[0]?.total || 0, 10);

        if (billedSum > 0 && curBvsVal < expectedMin && curBsVal < expectedMin) {
          for (const [vId, qty] of vMap.entries()) {
            await tx.query(
              `INSERT INTO branch_variant_stocks (branch_id, product_id, variant_id, stock, is_active)
               VALUES (?, ?, ?, ?, 1)
               ON DUPLICATE KEY UPDATE stock = ?, is_active = 1, updated_at = CURRENT_TIMESTAMP`,
              [bId, prod.id, vId, qty, qty]
            );
          }
          await tx.query(
            `INSERT INTO branch_stocks (branch_id, product_id, stock, low_stock_threshold, is_active)
             VALUES (?, ?, ?, 5, 1)
             ON DUPLICATE KEY UPDATE stock = ?, is_active = 1, updated_at = CURRENT_TIMESTAMP`,
            [bId, prod.id, expectedMin, expectedMin]
          );
          adjustedCross = true;
        }
      }

      if (adjustedCross) {
        const mainSum = await tx.query(
          'SELECT COALESCE(SUM(stock_quantity), 0) AS total FROM product_variants WHERE product_id = ?',
          [prod.id]
        );
        const newMainTotal = Math.max(0, parseInt(mainSum[0]?.total || 0, 10));
        await tx.query('UPDATE products SET stock = ? WHERE id = ?', [newMainTotal, prod.id]);
        report.sharedCrossBilledAdjusted.push({
          product_id: prod.id,
          name: prod.name,
          old_main_stock: parseInt(prod.current_main_stock, 10) || 0,
          new_main_stock: newMainTotal
        });
      }
    }

    // 3. Reassign inventory_transactions for all regional purchase bills (PB-*) still stamped with mainBranchId
    const txFixRes = await tx.query(
      `UPDATE inventory_transactions it
       JOIN purchase_bills pb ON it.reference = pb.bill_number
       SET it.branch_id = pb.branch_id
       WHERE pb.branch_id <> ?
         AND (it.branch_id IS NULL OR it.branch_id = ?)
         AND it.source = 'purchase'`,
      [mainBranchId, mainBranchId]
    );
    report.txBranchReassigned = txFixRes.affectedRows || 0;

    return report;
  });
}

if (require.main === module) {
  isolateRegionalVendorProducts()
    .then(async (report) => {
      console.log('[IsolateRegionalVendorProducts] Completed:', JSON.stringify(report, null, 2));
      await pool.end();
    })
    .catch(async (err) => {
      console.error('[IsolateRegionalVendorProducts] Failed:', err);
      await pool.end().catch(() => {});
      process.exit(1);
    });
}

module.exports = { isolateRegionalVendorProducts };
