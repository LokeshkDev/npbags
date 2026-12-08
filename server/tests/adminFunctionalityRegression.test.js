const test = require('node:test');
const assert = require('node:assert/strict');

const db = require('../src/config/db');
const originalQuery = db.query;

let mockHandler = null;
db.query = (sql, params = []) => {
  if (!mockHandler) return originalQuery(sql, params);
  return mockHandler(String(sql).replace(/\s+/g, ' ').trim(), params);
};

const { getAllOrdersAdmin } = require('../src/controllers/orderController');
const { getDashboardAnalytics, getTelemetryBucketBills } = require('../src/controllers/settingsController');
const { getAllProducts } = require('../src/controllers/productController');
const { getVariantStockSummary } = require('../src/controllers/inventoryController');
const { getBranchTransferCatalog } = require('../src/controllers/branchController');
const { getAllBarcodesAdmin } = require('../src/controllers/barcodeController');
const { getProductAgingAlerts } = require('../src/controllers/agingController');
const { getAllVendors } = require('../src/controllers/vendorController');
const { getAllPurchaseBills } = require('../src/controllers/purchaseBillController');

function createRes() {
  const res = { statusCode: 200, body: null };
  res.status = (code) => { res.statusCode = code; return res; };
  res.json = (payload) => { res.body = payload; return res; };
  return res;
}

const throwNext = (err) => { if (err) throw err; };

test.after(() => {
  db.query = originalQuery;
});

test('getAllOrdersAdmin batches order_items & fallback images and cleans POS emails', async () => {
  const sqlLog = [];
  mockHandler = async (sql, params) => {
    sqlLog.push({ sql, params });
    if (sql.startsWith('SELECT o.*, b.name AS branch_name')) {
      return [
        {
          id: 10,
          order_number: 'ORD-10',
          customer_email: 'walkin@pos.npgrand.com',
          shipping_address: JSON.stringify({ city: 'Chennai' }),
          branch_name: 'Main Store'
        },
        {
          id: 11,
          order_number: 'ORD-11',
          customer_email: 'buyer@example.com',
          shipping_address: '{"city":"Madurai"}',
          branch_name: 'Manali'
        }
      ];
    }
    if (sql.startsWith('SELECT oi.* FROM order_items oi WHERE oi.order_id IN')) {
      assert.deepEqual(params, [10, 11]);
      return [
        { id: 1, order_id: 10, product_id: 'p1', product_name: 'Bag 1', image_url: '/uploads/bag1.jpg' },
        { id: 2, order_id: 11, product_id: 'p2', product_name: 'Bag 2', image_url: '/assets/brand-logo.png' }
      ];
    }
    if (sql.startsWith('SELECT product_id, image_url FROM product_images WHERE product_id IN')) {
      assert.deepEqual(params, ['p2']);
      return [{ product_id: 'p2', image_url: '/uploads/p2-primary.jpg' }];
    }
    return [];
  };

  const res = createRes();
  await getAllOrdersAdmin({ query: { page: '1', limit: '20' }, user: { role: 'admin' } }, res, throwNext);

  assert.equal(res.statusCode, 200);
  const { orders, pagination } = res.body.data;
  assert.equal(orders.length, 2);
  assert.equal(pagination.total, 2);
  assert.equal(orders[0].customer_email, '');
  assert.deepEqual(orders[0].shipping_address, { city: 'Chennai' });
  assert.equal(orders[0].items[0].image_url, '/uploads/bag1.jpg');
  assert.equal(orders[1].customer_email, 'buyer@example.com');
  assert.equal(orders[1].items[0].image_url, '/uploads/p2-primary.jpg');
  // 3 batched queries total instead of N+1 + count
  assert.equal(sqlLog.length, 3);
});

test('getDashboardAnalytics runs in parallel, resolves variant/product images, and skips moved_products by default', async () => {
  const executedSql = [];
  mockHandler = async (sql) => {
    executedSql.push(sql);
    if (sql.includes('today_orders_total')) {
      return [{ today_orders_total: 4, today_sales_total: 2000, today_pos_orders: 3, today_pos_sales: 1500, today_online_orders: 1, today_online_sales: 500, today_pos_cash: 1000, today_pos_upi: 500 }];
    }
    if (sql.includes('pos_card_sales')) {
      return [{ total_orders: 10, total_sales: 8000, pos_orders: 6, pos_sales: 5000, online_orders: 4, online_sales: 3000, pos_cash_sales: 3000, pos_upi_sales: 1500, pos_card_sales: 500, total_taxable: 7000, total_tax: 1000 }];
    }
    if (sql.includes('AS online_sales')) {
      return [{ label: '29 Nov', online_sales: 3000, pos_sales: 5000, online_orders: 4, pos_orders: 6 }];
    }
    if (sql.includes('AS method')) {
      return [{ method: 'Cash', count: 5, total_amount: 4000 }];
    }
    if (sql.includes('LIMIT 5')) {
      return [{ product_name: 'NP Tote', product_id: 'p1', units_sold: 12, total_revenue: 4800 }];
    }
    if (sql.includes('FROM products WHERE is_active = TRUE')) {
      return [{ total_active: 50 }];
    }
    if (sql.includes('FROM product_variants') && sql.includes('low_stock')) {
      return [{ low_stock: 4, out_of_stock: 1 }];
    }
    if (sql.includes('LIMIT 8')) {
      return [{ id: 99, order_number: 'POS-99', total_amount: 500 }];
    }
    if (sql.includes('GROUP BY oi.product_id, oi.product_name, oi.variant_info')) {
      return [
        { product_id: 'p1', product_name: 'NP Clip', variant_info: 'C125', item_image_url: null, brand: 'NP', main_product_stock: 20, category_name: 'Clips', unit_price: 45, sold_qty: 5, total_revenue: 225, order_count: 2, last_sold_at: '2026-11-29', branch_id: 1, branch_name: 'Main Branch', branch_code: 'MAIN' }
      ];
    }
    if (sql.startsWith('SELECT product_id, model_name, color_name, image_url FROM product_variants')) {
      return [{ product_id: 'p1', model_name: 'C125', color_name: 'Red', image_url: '/uploads/c125.jpg' }];
    }
    if (sql.startsWith('SELECT product_id, color_name, image_url, is_primary FROM product_images')) {
      return [{ product_id: 'p1', color_name: 'Red', image_url: '/uploads/p1-main.jpg', is_primary: 1 }];
    }
    if (sql.startsWith('SELECT branch_id, product_id, stock FROM branch_stocks')) {
      return [{ branch_id: 1, product_id: 'p1', stock: 18 }];
    }
    return [];
  };

  const res = createRes();
  await getDashboardAnalytics({ query: { period: 'monthly' }, user: { role: 'admin' } }, res, throwNext);

  assert.equal(res.statusCode, 200);
  const d = res.body.data;
  assert.equal(d.today.total_sales, 2000);
  assert.equal(d.period_totals.total_sales, 8000);
  assert.equal(d.inventory_health.total_active_products, 50);
  assert.equal(d.inventory_health.low_stock_count, 4);
  assert.equal(d.timeframe_sold_products.length, 1);
  assert.equal(d.timeframe_sold_products[0].image, '/uploads/c125.jpg');
  assert.equal(d.timeframe_sold_products[0].remaining_stock, 18);
  assert.deepEqual(d.moved_products, []);
  assert.equal(executedSql.some(s => s.includes('DATE(bs.updated_at)')), false);
});

test('getAllProducts view=summary omits heavy text fields while preserving variants, barcodes, and images', async () => {
  mockHandler = async (sql, params) => {
    if (sql.includes('FROM products p') && sql.includes('LIMIT ? OFFSET ?')) {
      assert.equal(sql.includes('SELECT p.*'), false, 'summary view should not SELECT p.*');
      return [
        { id: 'p1', name: 'Handbag', slug: 'handbag', price: 999, stock: 0, is_active: 1, is_online: 1, features: '["Zipper"]' }
      ];
    }
    if (sql.startsWith('SELECT id, product_id, image_url')) {
      return [{ id: 1, product_id: 'p1', image_url: '/uploads/bag.jpg', color_name: 'Black', is_primary: 1, display_order: 0 }];
    }
    if (sql.startsWith('SELECT pv.id, pv.product_id, pv.color_name')) {
      return [{ id: 10, product_id: 'p1', color_name: 'Black', color_hex: '#000', model_name: 'M1', size_name: 'Standard', stock_quantity: 6, purchase_price: 400, purchase_rate_alias: 'A1', price: 899, sale_price: 799, mrp: 999, sku: 'SKU-1', image_url: null }];
    }
    if (sql.startsWith('SELECT product_id, variant_id, barcode, is_primary FROM product_barcodes')) {
      return [
        { product_id: 'p1', variant_id: null, barcode: 'NP-PRIM', is_primary: 1 },
        { product_id: 'p1', variant_id: 10, barcode: 'NP-VAR10', is_primary: 0 }
      ];
    }
    return [];
  };

  const res = createRes();
  await getAllProducts({ query: { status: 'all', view: 'summary', limit: '100' }, user: { role: 'admin' } }, res, throwNext);

  assert.equal(res.statusCode, 200);
  const { products, pagination } = res.body.data;
  assert.equal(products.length, 1);
  assert.equal(pagination.total, 1);
  assert.equal(products[0].barcode, 'NP-PRIM');
  assert.equal(products[0].primary_image, '/uploads/bag.jpg');
  assert.equal(products[0].images_detailed, undefined);
  assert.equal(products[0].variants[0].barcode, 'NP-VAR10');
  assert.equal(products[0].variants[0].image_url, '/uploads/bag.jpg');
  assert.equal(products[0].stock, 6);
});

test('getVariantStockSummary batches images and barcodes accurately', async () => {
  mockHandler = async (sql) => {
    if (sql.startsWith('SELECT pv.*, p.name AS product_name')) {
      return [
        { id: 21, product_id: 'p1', model_name: 'M21', color_name: 'Rose', image_url: '', stock_quantity: 4, product_name: 'Purse' }
      ];
    }
    if (sql.startsWith('SELECT product_id, image_url, color_name, is_primary FROM product_images')) {
      return [
        { product_id: 'p1', image_url: '/uploads/main.jpg', color_name: null, is_primary: 1 },
        { product_id: 'p1', image_url: '/uploads/m21.jpg', color_name: 'M21', is_primary: 0 }
      ];
    }
    if (sql.startsWith('SELECT variant_id, barcode FROM product_barcodes')) {
      return [{ variant_id: 21, barcode: 'BC-21' }];
    }
    return [];
  };

  const res = createRes();
  await getVariantStockSummary({ query: {} }, res, throwNext);

  assert.equal(res.statusCode, 200);
  assert.equal(res.body.data[0].product_image, '/uploads/main.jpg');
  assert.equal(res.body.data[0].effective_variant_image, '/uploads/m21.jpg');
  assert.equal(res.body.data[0].barcode, 'BC-21');
});

test('getBranchTransferCatalog resolves variant branch stock, barcodes, images, and stock filters', async () => {
  mockHandler = async (sql) => {
    if (sql.startsWith('SELECT p.id, p.name, p.slug')) {
      return [
        { id: 'p1', name: 'Wallet', main_stock: 10, branch_stock: 0 },
        { id: 'p2', name: 'Empty Bag', main_stock: 0, branch_stock: 0 }
      ];
    }
    if (sql.startsWith('SELECT pv.id, pv.product_id, pv.color_name')) {
      return [
        { id: 101, product_id: 'p1', model_name: 'W-1', color_name: 'Tan', main_stock: 10, branch_stock: 3, image_url: '' }
      ];
    }
    if (sql.startsWith('SELECT product_id, image_url, color_name, is_primary FROM product_images')) {
      return [{ product_id: 'p1', image_url: '/uploads/wallet.jpg', color_name: 'W-1', is_primary: 1 }];
    }
    if (sql.startsWith('SELECT product_id, variant_id, barcode, is_primary FROM product_barcodes')) {
      return [
        { product_id: 'p1', variant_id: null, barcode: 'P1-BC', is_primary: 1 },
        { product_id: 'p1', variant_id: 101, barcode: 'V101-BC', is_primary: 0 }
      ];
    }
    return [];
  };

  const res = createRes();
  await getBranchTransferCatalog({ query: { branch_id: '3', stock_filter: 'source_available' } }, res, throwNext);

  assert.equal(res.statusCode, 200);
  assert.equal(res.body.data.products.length, 1);
  const p = res.body.data.products[0];
  assert.equal(p.barcode, 'P1-BC');
  assert.equal(p.image, '/uploads/wallet.jpg');
  assert.equal(p.branch_stock, 3);
  assert.equal(p.variants[0].barcode, 'V101-BC');
  assert.equal(p.variants[0].effective_image, '/uploads/wallet.jpg');
});

test('getAllBarcodesAdmin skips SVG XML generation when include_svg=0 and keeps it when enabled', async () => {
  mockHandler = async () => [{ id: 1, barcode: 'NP0001', product_name: 'Test Tag', mrp: 50 }];

  const resNoSvg = createRes();
  await getAllBarcodesAdmin({ query: { include_svg: '0' } }, resNoSvg, throwNext);
  assert.equal(resNoSvg.statusCode, 200);
  assert.equal(resNoSvg.body.data[0].svg, undefined);

  const resWithSvg = createRes();
  await getAllBarcodesAdmin({ query: {} }, resWithSvg, throwNext);
  assert.equal(resWithSvg.statusCode, 200);
  assert.ok(resWithSvg.body.data[0].svg.startsWith('<svg'));
});

test('getProductAgingAlerts, getAllVendors, and getAllPurchaseBills preserve batched summary metrics', async () => {
  mockHandler = async (sql) => {
    if (sql.includes('DATEDIFF(NOW(), p.created_at) AS days_in_stock')) {
      return [{ id: 'p9', name: 'Old Tote', price: 1000, purchase_price: 500, stock: 4, days_in_stock: 95, units_sold: 1, last_sold_at: '2026-08-01' }];
    }
    if (sql.startsWith('SELECT product_id, image_url FROM product_images WHERE product_id IN')) {
      return [{ product_id: 'p9', image_url: '/uploads/old-tote.jpg' }];
    }
    if (sql.includes('FROM vendors v')) {
      return [{ id: 1, name: 'Supplier A', products_count: 5, total_purchase_value: 25000, total_outstanding: 5000, purchase_bills_count: 3 }];
    }
    if (sql.startsWith('SELECT pb.*, v.name AS vendor_name')) {
      return [{ id: 77, bill_number: 'PB-77', vendor_name: 'Supplier A', grand_total: 1200 }];
    }
    if (sql.includes('AS total_purchase_value')) {
      return [{ total_bills: 1, total_purchase_value: 1200, total_paid: 0, total_outstanding: 1200 }];
    }
    if (sql.includes('FROM purchase_bill_items')) {
      return [{ purchase_bill_id: 77, item_count: 4, total_quantity: 12 }];
    }
    return [];
  };

  const agingRes = createRes();
  await getProductAgingAlerts({ query: { minDays: '60' } }, agingRes);
  assert.equal(agingRes.body.summary.dead_stock_count, 1);
  assert.equal(agingRes.body.summary.total_tied_capital, 2000);
  assert.equal(agingRes.body.aging_products[0].primary_image, '/uploads/old-tote.jpg');

  const vendorRes = createRes();
  await getAllVendors({ query: {}, user: { role: 'admin' } }, vendorRes);
  assert.equal(vendorRes.body[0].total_purchase_value, 25000);

  const billsRes = createRes();
  await getAllPurchaseBills({ query: {}, user: { role: 'admin' } }, billsRes, throwNext);
  assert.equal(billsRes.body.data.bills[0].item_count, 4);
  assert.equal(billsRes.body.data.bills[0].total_quantity, 12);
});

test('getDashboardAnalytics uses IST (+05:30) day boundaries and hourly telemetry grouping even when DB is UTC', async () => {
  const queries = [];
  mockHandler = async (sql) => {
    queries.push(sql);
    if (sql.includes('today_orders_total')) {
      return [{ today_orders_total: 1, today_sales_total: 500, today_pos_orders: 1, today_pos_sales: 500, today_online_orders: 0, today_online_sales: 0, today_pos_cash: 500, today_pos_upi: 0 }];
    }
    if (sql.includes('pos_card_sales')) {
      return [{ total_orders: 1, total_sales: 500, pos_orders: 1, pos_sales: 500, online_orders: 0, online_sales: 0, pos_cash_sales: 500, pos_upi_sales: 0, pos_card_sales: 0, total_taxable: 500, total_tax: 0 }];
    }
    if (sql.includes('AS online_sales')) {
      return [{ label: '11 AM', online_sales: 0, pos_sales: 500, online_orders: 0, pos_orders: 1 }];
    }
    return [];
  };

  const todayRes = createRes();
  await getDashboardAnalytics({ query: { period: 'today' }, user: { role: 'admin' } }, todayRes, throwNext);
  assert.equal(todayRes.statusCode, 200);
  const seriesQuery = queries.find((q) => q.includes('AS label') && q.includes('AS sort_key'));
  const todaySummaryQuery = queries.find((q) => q.includes('today_orders_total'));
  assert.ok(seriesQuery.includes("DATE_FORMAT(DATE_ADD(o.created_at, INTERVAL (330 - TIMESTAMPDIFF(MINUTE, UTC_TIMESTAMP(), NOW())) MINUTE), '%h %p')"));
  assert.ok(seriesQuery.includes('HOUR(DATE_ADD(o.created_at, INTERVAL (330 - TIMESTAMPDIFF(MINUTE, UTC_TIMESTAMP(), NOW())) MINUTE))'));
  assert.ok(!todaySummaryQuery.includes('>= CURDATE()'));
  assert.ok(todaySummaryQuery.includes('DATE_ADD(UTC_TIMESTAMP(), INTERVAL 330 MINUTE)'));

  queries.length = 0;
  const customSingleRes = createRes();
  await getDashboardAnalytics({ query: { period: 'custom', startDate: '2026-12-07', endDate: '2026-12-07' }, user: { role: 'admin' } }, customSingleRes, throwNext);
  assert.equal(customSingleRes.statusCode, 200);
  const customSeriesQuery = queries.find((q) => q.includes('AS label') && q.includes('AS sort_key'));
  assert.ok(customSeriesQuery.includes("DATE_FORMAT(DATE_ADD(o.created_at, INTERVAL (330 - TIMESTAMPDIFF(MINUTE, UTC_TIMESTAMP(), NOW())) MINUTE), '%h %p')"));
});

test('getTelemetryBucketBills returns bills and item summaries filtered by IST bucket', async () => {
  const captured = [];
  mockHandler = async (sql, params) => {
    captured.push({ sql, params });
    if (sql.includes('FROM orders o LEFT JOIN branches b')) {
      return [
        {
          id: 501,
          order_number: 'NP-20261208-0001',
          customer_name: 'Walk-in',
          customer_phone: '9876543210',
          total_amount: 1299,
          payment_method: 'upi',
          order_type: 'pos',
          order_status: 'delivered',
          branch_name: 'Main Store',
          created_at: '2026-12-08T06:00:00.000Z'
        }
      ];
    }
    if (sql.includes('FROM order_items WHERE order_id IN')) {
      return [
        { order_id: 501, product_name: 'Office Tote', quantity: 2, total: 1299 }
      ];
    }
    return [];
  };

  const res = createRes();
  await getTelemetryBucketBills(
    { query: { period: 'today', granularity: 'hour', bucket: '11' }, user: { role: 'admin' } },
    res,
    throwNext
  );

  assert.equal(res.statusCode, 200);
  assert.equal(res.body.data.granularity, 'hour');
  assert.equal(res.body.data.bills.length, 1);
  assert.equal(res.body.data.bills[0].items_count, 2);
  assert.equal(res.body.data.bills[0].items_summary, '2x Office Tote');
  assert.ok(captured[0].sql.includes('HOUR(DATE_ADD(o.created_at, INTERVAL (330 - TIMESTAMPDIFF(MINUTE, UTC_TIMESTAMP(), NOW())) MINUTE)) = ?'));
  assert.deepEqual(captured[0].params, [11]);
});
