/**
 * Adds branch_id ownership columns and indexes to products and inventory_transactions
 * so regional branch vendor bills, newly created products, and stock updates remain
 * strictly isolated per branch.
 */
const { query } = require('../config/db');

async function columnExists(tableName, columnName) {
  const rows = await query(
    `SELECT COLUMN_NAME
     FROM INFORMATION_SCHEMA.COLUMNS
     WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND COLUMN_NAME = ?`,
    [tableName, columnName]
  );
  return rows.length > 0;
}

async function indexExists(tableName, indexName) {
  const rows = await query(
    `SELECT INDEX_NAME
     FROM INFORMATION_SCHEMA.STATISTICS
     WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND INDEX_NAME = ?`,
    [tableName, indexName]
  );
  return rows.length > 0;
}

async function ensureBranchIsolationColumns() {
  if (!(await columnExists('products', 'branch_id'))) {
    await query('ALTER TABLE products ADD COLUMN branch_id INT NULL DEFAULT 1 AFTER vendor_id');
    await query('UPDATE products SET branch_id = 1 WHERE branch_id IS NULL');
  }
  if (!(await indexExists('products', 'idx_products_branch'))) {
    await query('CREATE INDEX idx_products_branch ON products (branch_id)');
  }

  if (!(await columnExists('inventory_transactions', 'branch_id'))) {
    await query('ALTER TABLE inventory_transactions ADD COLUMN branch_id INT NULL DEFAULT 1 AFTER user_id');
    await query('UPDATE inventory_transactions SET branch_id = 1 WHERE branch_id IS NULL');
  }
  if (!(await indexExists('inventory_transactions', 'idx_inv_tx_branch'))) {
    await query('CREATE INDEX idx_inv_tx_branch ON inventory_transactions (branch_id)');
  }
}

module.exports = { ensureBranchIsolationColumns };
