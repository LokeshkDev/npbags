const { query } = require('../config/db');

async function ensureIndex(tableName, indexName, columnsSql) {
  try {
    const existing = await query(
      `SELECT 1 FROM information_schema.STATISTICS
       WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND INDEX_NAME = ?
       LIMIT 1`,
      [tableName, indexName]
    );
    if (existing.length > 0) return false;
    await query(`CREATE INDEX \`${indexName}\` ON \`${tableName}\` (${columnsSql})`);
    return true;
  } catch (err) {
    console.warn(`[PerfIndex] Skipped ${tableName}.${indexName}:`, err.message);
    return false;
  }
}

async function migratePerfIndexes() {
  const specs = [
    ['order_items', 'idx_oi_product_id', '`product_id`'],
    ['order_items', 'idx_oi_order_product', '`order_id`, `product_id`'],
    ['orders', 'idx_orders_acct_status_created', '`is_accountable`, `order_status`, `created_at`'],
    ['orders', 'idx_orders_branch_created', '`branch_id`, `created_at`'],
    ['orders', 'idx_orders_user_created', '`user_id`, `created_at`'],
    ['products', 'idx_products_active_online_created', '`is_active`, `is_online`, `created_at`'],
    ['products', 'idx_products_active_online_feat_created', '`is_active`, `is_online`, `is_featured`, `created_at`'],
    ['products', 'idx_products_cat_active_feat_created', '`category_id`, `is_active`, `is_featured`, `created_at`'],
    ['products', 'idx_products_active_stock', '`is_active`, `stock`'],
    ['products', 'idx_products_active_name', '`is_active`, `name`'],
    ['products', 'idx_products_vendor', '`vendor_id`, `is_active`'],
    ['products', 'idx_products_brand', '`brand`'],
    ['product_variants', 'idx_pv_sku', '`sku`'],
    ['product_variants', 'idx_pv_prod_model', '`product_id`, `model_name`'],
    ['product_variants', 'idx_pv_stock_qty', '`stock_quantity`'],
    ['categories', 'idx_cat_parent_active_order', '`parent_id`, `is_active`, `display_order`'],
    ['orders', 'idx_orders_created_at', '`created_at`'],
    ['orders', 'idx_orders_status_created', '`order_status`, `created_at`'],
    ['orders', 'idx_orders_cust_phone', '`customer_phone`'],
    ['orders', 'idx_orders_sales_person_created', '`sales_person_id`, `created_at`'],
    ['users', 'idx_users_role_branch', '`role`, `branch_id`'],
    ['users', 'idx_users_phone', '`phone`'],
    ['banners', 'idx_banners_active_sort', '`is_active`, `sort_order`, `id`'],
    ['blogs', 'idx_blogs_pub_created', '`is_published`, `created_at`'],
    ['brands', 'idx_brands_active_sort', '`is_active`, `sort_order`, `name`'],
    ['product_images', 'idx_pi_prod_primary_order', '`product_id`, `is_primary`, `display_order`, `id`'],
    ['product_barcodes', 'idx_pb_variant_status', '`variant_id`, `status`'],
    ['product_barcodes', 'idx_pb_status_primary_id', '`status`, `is_primary`, `id`'],
    ['product_barcodes', 'idx_pb_prod_status_primary', '`product_id`, `status`, `is_primary`, `id`'],
    ['inventory_transactions', 'idx_it_created', '`created_at`'],
    ['inventory_transactions', 'idx_it_prod_created', '`product_id`, `created_at`'],
    ['purchase_bills', 'idx_pb_branch_date', '`branch_id`, `purchase_date`'],
    ['vendors', 'idx_vendors_branch_name', '`branch_id`, `name`']
  ];

  let createdCount = 0;
  for (const [table, name, cols] of specs) {
    const added = await ensureIndex(table, name, cols);
    if (added) createdCount++;
  }
  if (createdCount > 0) {
    console.log(`[PerfIndex] Added ${createdCount} performance indexes.`);
  }
}

if (require.main === module) {
  require('dotenv').config({ path: require('path').resolve(__dirname, '../../.env') });
  const { pool } = require('../config/db');
  migratePerfIndexes()
    .then(() => pool.end())
    .then(() => process.exit(0))
    .catch((err) => {
      console.error(err);
      process.exit(1);
    });
}

module.exports = { migratePerfIndexes };
