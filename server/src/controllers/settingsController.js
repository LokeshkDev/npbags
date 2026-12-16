const { query } = require('../config/db');
const { sendSuccess, sendError } = require('../utils/response');
const { processUploadedFile } = require('../middleware/upload');
const { invalidatePublicCache } = require('../utils/publicCache');

let launchScreenColsEnsured = false;
let ensureLaunchColsPromise = null;
let labelSettingsColEnsured = false;
let ensureLabelSettingsColPromise = null;

function clampLabelSetting(value, min, max, fallback) {
  const n = Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, n));
}

function normalizeLabelSettingsPayload(raw = {}, base = {}) {
  const allowedMethods = ['browser', 'te244_usb', 'cloud_queue'];
  const merged = { ...base, ...(raw && typeof raw === 'object' ? raw : {}) };
  const method = allowedMethods.includes(merged.printMethod) ? merged.printMethod : (base.printMethod || 'browser');
  const isV2 = merged.rollFeedModeV2 === true || merged.rollFeedModeV2 === 'true' || merged.rollFeedModeV2 === 1;
  const rollFeedMode = isV2
    ? (merged.rollFeedMode === 'strip' ? 'strip' : 'per_label')
    : 'per_label';
  return {
    topMarginMm: clampLabelSetting(merged.topMarginMm, 0, 3, 1.5),
    gapMm: clampLabelSetting(merged.gapMm, -6, 6, 3),
    offsetX: clampLabelSetting(merged.offsetX, -20, 20, 0),
    offsetY: clampLabelSetting(merged.offsetY, -6, 13, 0),
    driverOffsetX: clampLabelSetting(merged.driverOffsetX, -20, 25, 0),
    rollFeedMode,
    rollFeedModeV2: true,
    tsplPitchMode: merged.tsplPitchMode === 'continuous' ? 'continuous' : 'gap',
    printMethod: method,
    normalOffsetY: clampLabelSetting(merged.normalOffsetY, 0, 15, 7.0),
    normalOffsetX: clampLabelSetting(merged.normalOffsetX, -5, 5, 0),
    normalGapMm: clampLabelSetting(merged.normalGapMm, 0, 8, 2),
    normalHeaderPreset: merged.normalHeaderPreset === 'plain' ? 'plain' : 'preprinted'
  };
}

async function ensureLabelSettingsColumn(queryFn = query) {
  if (labelSettingsColEnsured && queryFn === query) return;
  const runEnsure = async () => {
    const cols = await queryFn("SHOW COLUMNS FROM store_settings LIKE 'label_settings_json'");
    if (!Array.isArray(cols) || cols.length === 0) {
      try {
        await queryFn('ALTER TABLE store_settings ADD COLUMN label_settings_json TEXT NULL');
      } catch (err) {
        if (err?.code !== 'ER_DUP_FIELDNAME') throw err;
      }
    }
  };
  if (queryFn !== query) {
    await runEnsure();
    return;
  }
  if (!ensureLabelSettingsColPromise) {
    ensureLabelSettingsColPromise = runEnsure()
      .then(() => { labelSettingsColEnsured = true; })
      .finally(() => { ensureLabelSettingsColPromise = null; });
  }
  await ensureLabelSettingsColPromise;
}

async function ensureLaunchScreenColumns(queryFn = query) {
  if (launchScreenColsEnsured && queryFn === query) return;

  const runEnsure = async () => {
    const enabledCols = await queryFn("SHOW COLUMNS FROM store_settings LIKE 'launch_screen_enabled'");
    if (!Array.isArray(enabledCols) || enabledCols.length === 0) {
      try {
        await queryFn('ALTER TABLE store_settings ADD COLUMN launch_screen_enabled TINYINT(1) NOT NULL DEFAULT 0');
      } catch (err) {
        if (err?.code !== 'ER_DUP_FIELDNAME') throw err;
      }
    }

    const versionCols = await queryFn("SHOW COLUMNS FROM store_settings LIKE 'launch_screen_version'");
    if (!Array.isArray(versionCols) || versionCols.length === 0) {
      try {
        await queryFn('ALTER TABLE store_settings ADD COLUMN launch_screen_version BIGINT NOT NULL DEFAULT 1');
      } catch (err) {
        if (err?.code !== 'ER_DUP_FIELDNAME') throw err;
      }
    }
  };

  if (queryFn !== query) {
    await runEnsure();
    return;
  }

  if (!ensureLaunchColsPromise) {
    ensureLaunchColsPromise = runEnsure()
      .then(() => {
        launchScreenColsEnsured = true;
      })
      .finally(() => {
        ensureLaunchColsPromise = null;
      });
  }
  await ensureLaunchColsPromise;
}

async function getStoreSettings(req, res, next) {
  try {
    const rows = await query(`SELECT * FROM store_settings WHERE id = 1`);
    const settings = rows[0] || {
      store_name: 'Your Brand',
      logo_url: '/assets/brand-logo.png',
      email: 'support@npgrand.com',
      phone: '+91 94801 73737',
      currency: '₹',
      announcement_text: 'Complimentary delivery on qualifying orders over ₹499'
    };
    return sendSuccess(res, settings);
  } catch (error) {
    next(error);
  }
}

async function updateStoreSettings(req, res, next) {
  try {
    const { store_name, email, phone, address, currency, announcement_text } = req.body;
    let logo_url = req.body.logo_url;
    if (req.file) {
      logo_url = await processUploadedFile(req.file, 'cms');
    }

    await query(
      `INSERT INTO store_settings (id, store_name, logo_url, email, phone, address, currency, announcement_text)
       VALUES (1, ?, ?, ?, ?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE
         store_name = COALESCE(?, store_name),
         logo_url = COALESCE(?, logo_url),
         email = COALESCE(?, email),
         phone = COALESCE(?, phone),
         address = COALESCE(?, address),
         currency = COALESCE(?, currency),
         announcement_text = COALESCE(?, announcement_text)`,
      [
        store_name || 'Your Brand',
        logo_url || '/assets/brand-logo.png',
        email || 'support@npgrand.com',
        phone || '+91 94801 73737',
        address || '',
        currency || '₹',
        announcement_text || 'Complimentary delivery on qualifying orders over ₹499',
        store_name || null,
        logo_url || null,
        email || null,
        phone || null,
        address || null,
        currency || null,
        announcement_text || null
      ]
    );

    const updated = await query(`SELECT * FROM store_settings WHERE id = 1`);
    return sendSuccess(res, updated[0], 'Store settings updated successfully');
  } catch (error) {
    next(error);
  }
}

// Coupons Admin
async function getCoupons(req, res, next) {
  try {
    const coupons = await query(`SELECT * FROM coupons ORDER BY created_at DESC`);
    return sendSuccess(res, coupons);
  } catch (error) {
    next(error);
  }
}

function normalizeCouponPayload(body = {}) {
  const cleanCode = String(body.code || '').toUpperCase().trim();
  const discountType = String(body.discount_type || 'percentage').toLowerCase() === 'fixed' ? 'fixed' : 'percentage';
  const discountValue = parseFloat(body.discount_value);
  const minOrder =
    body.min_order_amount !== undefined && body.min_order_amount !== null && body.min_order_amount !== ''
      ? parseFloat(body.min_order_amount)
      : 0;
  const maxDisc =
    body.max_discount !== undefined && body.max_discount !== null && body.max_discount !== ''
      ? parseFloat(body.max_discount)
      : null;
  const expiryDate = body.expiry_date && String(body.expiry_date).trim()
    ? String(body.expiry_date).trim().slice(0, 10)
    : null;
  const isActive =
    body.is_active === undefined
      ? true
      : body.is_active === true ||
        body.is_active === 1 ||
        body.is_active === '1' ||
        String(body.is_active).toLowerCase() === 'true';

  return {
    cleanCode,
    discountType,
    discountValue,
    minOrder: Number.isFinite(minOrder) ? Math.max(0, minOrder) : 0,
    maxDisc: maxDisc !== null && Number.isFinite(maxDisc) ? Math.max(0, maxDisc) : null,
    expiryDate,
    isActive
  };
}

async function createCoupon(req, res, next) {
  try {
    const { cleanCode, discountType, discountValue, minOrder, maxDisc, expiryDate } = normalizeCouponPayload(req.body);
    if (!cleanCode || !Number.isFinite(discountValue) || discountValue <= 0) {
      return sendError(res, 'Code and a positive discount value are required.', 400);
    }

    const result = await query(
      `INSERT INTO coupons (code, discount_type, discount_value, min_order_amount, max_discount, expiry_date, is_active)
       VALUES (?, ?, ?, ?, ?, ?, TRUE)`,
      [cleanCode, discountType, discountValue, minOrder, maxDisc, expiryDate]
    );

    invalidatePublicCache();
    return sendSuccess(res, { id: result.insertId, code: cleanCode }, 'Coupon created successfully', 201);
  } catch (error) {
    if (error && error.code === 'ER_DUP_ENTRY') {
      return sendError(res, 'Coupon code already exists.', 409);
    }
    next(error);
  }
}

async function updateCoupon(req, res, next) {
  try {
    const { id } = req.params;
    const existingRows = await query(`SELECT * FROM coupons WHERE id = ? LIMIT 1`, [id]);
    if (existingRows.length === 0) {
      return sendError(res, 'Coupon not found.', 404);
    }

    const current = existingRows[0];
    const mergedBody = {
      code: req.body?.code !== undefined ? req.body.code : current.code,
      discount_type: req.body?.discount_type !== undefined ? req.body.discount_type : current.discount_type,
      discount_value: req.body?.discount_value !== undefined ? req.body.discount_value : current.discount_value,
      min_order_amount: req.body?.min_order_amount !== undefined ? req.body.min_order_amount : current.min_order_amount,
      max_discount: req.body?.max_discount !== undefined ? req.body.max_discount : current.max_discount,
      expiry_date: req.body?.expiry_date !== undefined ? req.body.expiry_date : current.expiry_date,
      is_active: req.body?.is_active !== undefined ? req.body.is_active : current.is_active
    };
    const { cleanCode, discountType, discountValue, minOrder, maxDisc, expiryDate, isActive } = normalizeCouponPayload(mergedBody);

    if (!cleanCode || !Number.isFinite(discountValue) || discountValue <= 0) {
      return sendError(res, 'Code and a positive discount value are required.', 400);
    }

    const dupRows = await query(
      `SELECT id FROM coupons WHERE UPPER(code) = ? AND id != ? LIMIT 1`,
      [cleanCode, id]
    );
    if (dupRows.length > 0) {
      return sendError(res, 'Coupon code already exists.', 409);
    }

    await query(
      `UPDATE coupons
       SET code = ?, discount_type = ?, discount_value = ?, min_order_amount = ?, max_discount = ?, expiry_date = ?, is_active = ?
       WHERE id = ?`,
      [cleanCode, discountType, discountValue, minOrder, maxDisc, expiryDate, isActive ? 1 : 0, id]
    );

    const updatedRows = await query(`SELECT * FROM coupons WHERE id = ? LIMIT 1`, [id]);
    invalidatePublicCache();
    return sendSuccess(res, updatedRows[0] || { id: Number(id), code: cleanCode }, 'Coupon updated successfully');
  } catch (error) {
    if (error && error.code === 'ER_DUP_ENTRY') {
      return sendError(res, 'Coupon code already exists.', 409);
    }
    next(error);
  }
}

async function deleteCoupon(req, res, next) {
  try {
    const { id } = req.params;
    await query(`DELETE FROM coupons WHERE id = ?`, [id]);
    return sendSuccess(res, null, 'Coupon deleted successfully');
  } catch (error) {
    next(error);
  }
}

// Admin Stats
async function getAdminStats(req, res, next) {
  try {
    const [
      revenueRows,
      productRows,
      lowStockRows,
      customerRows,
      recentOrders,
      lowStockItems
    ] = await Promise.all([
      query(
        `SELECT
           COUNT(id) AS total_orders,
           COALESCE(SUM(total_amount), 0) AS total_revenue,
           COALESCE(SUM(CASE WHEN order_status = 'pending' THEN 1 ELSE 0 END), 0) AS pending_orders
         FROM orders`
      ),
      query(`SELECT COUNT(id) AS total_products FROM products WHERE is_active = TRUE`),
      query(`SELECT COUNT(DISTINCT product_id) AS low_stock_count FROM product_variants WHERE stock_quantity < 20`),
      query(`SELECT COUNT(id) AS total_customers FROM users WHERE role = 'customer'`),
      query(
        `SELECT id, order_number, customer_name, total_amount, order_status, created_at
         FROM orders
         ORDER BY created_at DESC
         LIMIT 6`
      ),
      query(
        `SELECT p.id, p.name, v.color_name, v.size_name, v.stock_quantity
         FROM product_variants v
         JOIN products p ON v.product_id = p.id
         WHERE v.stock_quantity < 20
         LIMIT 5`
      )
    ]);

    return sendSuccess(res, {
      kpi: {
        total_revenue: parseFloat(revenueRows[0].total_revenue),
        total_orders: parseInt(revenueRows[0].total_orders, 10),
        pending_orders: parseInt(revenueRows[0].pending_orders, 10),
        total_products: parseInt(productRows[0].total_products, 10),
        low_stock_count: parseInt(lowStockRows[0].low_stock_count, 10),
        total_customers: parseInt(customerRows[0].total_customers, 10)
      },
      recent_orders: recentOrders,
      low_stock_items: lowStockItems
    });
  } catch (error) {
    next(error);
  }
}

const IST_FROM_SESSION_DIFF_MIN = '(330 - TIMESTAMPDIFF(MINUTE, UTC_TIMESTAMP(), NOW()))';
const IST_TODAY_DATE_SQL = 'DATE(DATE_ADD(UTC_TIMESTAMP(), INTERVAL 330 MINUTE))';

function toIstSql(columnExpr) {
  return `DATE_ADD(${columnExpr}, INTERVAL ${IST_FROM_SESSION_DIFF_MIN} MINUTE)`;
}

function istDayStartSql(dayOffset = 0) {
  const dayExpr = dayOffset === 0
    ? IST_TODAY_DATE_SQL
    : dayOffset > 0
      ? `(${IST_TODAY_DATE_SQL} + INTERVAL ${dayOffset} DAY)`
      : `(${IST_TODAY_DATE_SQL} - INTERVAL ${Math.abs(dayOffset)} DAY)`;
  return `DATE_SUB(${dayExpr}, INTERVAL ${IST_FROM_SESSION_DIFF_MIN} MINUTE)`;
}

function buildAnalyticsScope({ period = 'monthly', startDate, endDate, queryBranchId, user }) {
  const effectiveBranchId = (user && user.role !== 'admin')
    ? user.branch_id
    : (queryBranchId && queryBranchId !== 'all' ? parseInt(queryBranchId, 10) : null);

  let dateCondition = '';
  const dateParams = [];
  const istTodayStart = istDayStartSql(0);
  const istTomorrowStart = istDayStartSql(1);

  if (period === 'today') {
    dateCondition = `o.created_at >= ${istTodayStart} AND o.created_at < ${istTomorrowStart}`;
  } else if (period === 'yesterday') {
    dateCondition = `o.created_at >= ${istDayStartSql(-1)} AND o.created_at < ${istTodayStart}`;
  } else if (period === 'day_before' || period === 'daybefore') {
    dateCondition = `o.created_at >= ${istDayStartSql(-2)} AND o.created_at < ${istDayStartSql(-1)}`;
  } else if (period === 'daily') {
    dateCondition = `o.created_at >= ${istDayStartSql(-1)}`;
  } else if (period === 'weekly') {
    dateCondition = `o.created_at >= ${istDayStartSql(-7)}`;
  } else if (period === 'yearly') {
    dateCondition = `o.created_at >= DATE_SUB(MAKEDATE(YEAR(${IST_TODAY_DATE_SQL}), 1), INTERVAL ${IST_FROM_SESSION_DIFF_MIN} MINUTE)`;
  } else if (period === 'custom' && startDate && endDate) {
    dateCondition = `o.created_at >= DATE_SUB(?, INTERVAL ${IST_FROM_SESSION_DIFF_MIN} MINUTE) AND o.created_at <= DATE_SUB(?, INTERVAL ${IST_FROM_SESSION_DIFF_MIN} MINUTE)`;
    dateParams.push(`${startDate} 00:00:00`, `${endDate} 23:59:59`);
  } else {
    dateCondition = `o.created_at >= ${istDayStartSql(-30)}`;
  }

  let branchCondition = '';
  if (effectiveBranchId) {
    branchCondition = ` AND o.branch_id = ?`;
    dateParams.push(effectiveBranchId);
  }

  const whereClause = `WHERE o.order_status != 'cancelled' AND COALESCE(o.is_accountable, 1) = 1 AND ${dateCondition}${branchCondition}`;
  const isSingleDayCustom = period === 'custom' && startDate && endDate && String(startDate).trim() === String(endDate).trim();
  const seriesGranularity = (period === 'today' || period === 'daily' || period === 'yesterday' || period === 'day_before' || period === 'daybefore' || isSingleDayCustom)
    ? 'hour'
    : period === 'yearly'
      ? 'month'
      : 'day';

  return {
    effectiveBranchId,
    istTodayStart,
    istTomorrowStart,
    dateParams,
    whereClause,
    seriesGranularity,
    istCreatedExpr: toIstSql('o.created_at')
  };
}

// Comprehensive Executive Analytics with Filterable Timeframes & Online/POS Breakdown
async function getDashboardAnalytics(req, res, next) {
  try {
    const { period = 'monthly', startDate, endDate, branch_id: queryBranchId } = req.query;
    const {
      effectiveBranchId,
      istTodayStart,
      istTomorrowStart,
      dateParams,
      whereClause,
      seriesGranularity,
      istCreatedExpr
    } = buildAnalyticsScope({ period, startDate, endDate, queryBranchId, user: req.user });

    // 2. Determine dynamic series SQL in IST (+05:30) before running independent analytical queries in parallel
    let seriesSql = '';
    if (seriesGranularity === 'hour') {
      seriesSql = `
        SELECT
          DATE_FORMAT(${istCreatedExpr}, '%h %p') AS label,
          HOUR(${istCreatedExpr}) AS sort_key,
          COALESCE(SUM(CASE WHEN LOWER(COALESCE(o.order_type, '')) != 'pos' THEN o.total_amount ELSE 0 END), 0) AS online_sales,
          COALESCE(SUM(CASE WHEN LOWER(COALESCE(o.order_type, '')) = 'pos' THEN o.total_amount ELSE 0 END), 0) AS pos_sales,
          COUNT(CASE WHEN LOWER(COALESCE(o.order_type, '')) != 'pos' THEN 1 END) AS online_orders,
          COUNT(CASE WHEN LOWER(COALESCE(o.order_type, '')) = 'pos' THEN 1 END) AS pos_orders
        FROM orders o
        ${whereClause}
        GROUP BY HOUR(${istCreatedExpr}), DATE_FORMAT(${istCreatedExpr}, '%h %p')
        ORDER BY sort_key ASC
      `;
    } else if (seriesGranularity === 'month') {
      seriesSql = `
        SELECT
          DATE_FORMAT(${istCreatedExpr}, '%b') AS label,
          MONTH(${istCreatedExpr}) AS sort_key,
          COALESCE(SUM(CASE WHEN LOWER(COALESCE(o.order_type, '')) != 'pos' THEN o.total_amount ELSE 0 END), 0) AS online_sales,
          COALESCE(SUM(CASE WHEN LOWER(COALESCE(o.order_type, '')) = 'pos' THEN o.total_amount ELSE 0 END), 0) AS pos_sales,
          COUNT(CASE WHEN LOWER(COALESCE(o.order_type, '')) != 'pos' THEN 1 END) AS online_orders,
          COUNT(CASE WHEN LOWER(COALESCE(o.order_type, '')) = 'pos' THEN 1 END) AS pos_orders
        FROM orders o
        ${whereClause}
        GROUP BY MONTH(${istCreatedExpr}), DATE_FORMAT(${istCreatedExpr}, '%b')
        ORDER BY sort_key ASC
      `;
    } else {
      seriesSql = `
        SELECT
          DATE_FORMAT(${istCreatedExpr}, '%d %b') AS label,
          DATE(${istCreatedExpr}) AS sort_key,
          DATE_FORMAT(${istCreatedExpr}, '%Y-%m-%d') AS bucket_key,
          COALESCE(SUM(CASE WHEN LOWER(COALESCE(o.order_type, '')) != 'pos' THEN o.total_amount ELSE 0 END), 0) AS online_sales,
          COALESCE(SUM(CASE WHEN LOWER(COALESCE(o.order_type, '')) = 'pos' THEN o.total_amount ELSE 0 END), 0) AS pos_sales,
          COUNT(CASE WHEN LOWER(COALESCE(o.order_type, '')) != 'pos' THEN 1 END) AS online_orders,
          COUNT(CASE WHEN LOWER(COALESCE(o.order_type, '')) = 'pos' THEN 1 END) AS pos_orders
        FROM orders o
        ${whereClause}
        GROUP BY DATE(${istCreatedExpr}), DATE_FORMAT(${istCreatedExpr}, '%d %b'), DATE_FORMAT(${istCreatedExpr}, '%Y-%m-%d')
        ORDER BY sort_key ASC
      `;
    }

    const todayBranchSql = effectiveBranchId ? `AND branch_id = ?` : ``;
    const todayParams = effectiveBranchId ? [effectiveBranchId] : [];
    const recentBranchSql = effectiveBranchId ? `AND branch_id = ?` : ``;
    const recentParams = effectiveBranchId ? [effectiveBranchId] : [];

    const healthPromise = effectiveBranchId
      ? query(
          `SELECT
             COUNT(*) AS total_active,
             COALESCE(SUM(CASE WHEN stock <= low_stock_threshold AND stock > 0 THEN 1 ELSE 0 END), 0) AS low_stock,
             COALESCE(SUM(CASE WHEN stock <= 0 THEN 1 ELSE 0 END), 0) AS out_of_stock
           FROM branch_stocks
           WHERE branch_id = ? AND is_active = 1`,
          [effectiveBranchId]
        )
      : Promise.all([
          query(`SELECT COUNT(id) AS total_active FROM products WHERE is_active = TRUE`),
          query(`SELECT
                   COUNT(DISTINCT CASE WHEN stock_quantity <= 10 THEN product_id END) AS low_stock,
                   COUNT(DISTINCT CASE WHEN stock_quantity <= 0 THEN product_id END) AS out_of_stock
                 FROM product_variants`)
        ]).then(([aRes, vRes]) => [{
          total_active: aRes[0]?.total_active || 0,
          low_stock: vRes[0]?.low_stock || 0,
          out_of_stock: vRes[0]?.out_of_stock || 0
        }]);

    const timeframeSoldPromise = query(`
      SELECT
        oi.product_id,
        oi.product_name,
        oi.variant_info,
        MAX(oi.image_url) AS item_image_url,
        p.brand,
        p.stock AS main_product_stock,
        c.name AS category_name,
        oi.price AS unit_price,
        SUM(oi.quantity) AS sold_qty,
        SUM(oi.total) AS total_revenue,
        COUNT(DISTINCT o.id) AS order_count,
        DATE_FORMAT(${toIstSql('MAX(o.created_at)')}, '%Y-%m-%dT%H:%i:%s+05:30') AS last_sold_at,
        o.branch_id,
        COALESCE(b.name, 'Main Branch') AS branch_name,
        b.code AS branch_code
      FROM order_items oi
      JOIN orders o ON oi.order_id = o.id
      LEFT JOIN products p ON oi.product_id = p.id
      LEFT JOIN categories c ON p.category_id = c.id
      LEFT JOIN branches b ON o.branch_id = b.id
      ${whereClause}
      GROUP BY oi.product_id, oi.product_name, oi.variant_info, oi.price, p.brand, p.stock, c.name, b.name, b.code, o.branch_id
      ORDER BY sold_qty DESC, total_revenue DESC
    `, dateParams).catch(e => {
      console.warn('Could not fetch timeframe sold products:', e.message);
      return [];
    });

    const includeExtras = req.query.include_extras === '1';

    const [
      todayRows,
      periodTotalsRows,
      seriesRows,
      paymentRows,
      topProductsRows,
      healthRows,
      recentFeed,
      branchInfoRows,
      rawSoldProducts
    ] = await Promise.all([
      query(`
        SELECT
          COUNT(id) AS today_orders_total,
          COALESCE(SUM(total_amount), 0) AS today_sales_total,
          COUNT(CASE WHEN LOWER(COALESCE(order_type, '')) = 'pos' THEN 1 END) AS today_pos_orders,
          COALESCE(SUM(CASE WHEN LOWER(COALESCE(order_type, '')) = 'pos' THEN total_amount ELSE 0 END), 0) AS today_pos_sales,
          COUNT(CASE WHEN LOWER(COALESCE(order_type, '')) != 'pos' THEN 1 END) AS today_online_orders,
          COALESCE(SUM(CASE WHEN LOWER(COALESCE(order_type, '')) != 'pos' THEN total_amount ELSE 0 END), 0) AS today_online_sales,
          COALESCE(SUM(CASE WHEN LOWER(COALESCE(order_type, '')) = 'pos' AND LOWER(COALESCE(payment_method, '')) = 'cash' THEN total_amount ELSE 0 END), 0) AS today_pos_cash,
          COALESCE(SUM(CASE WHEN LOWER(COALESCE(order_type, '')) = 'pos' AND LOWER(COALESCE(payment_method, '')) = 'upi' THEN total_amount ELSE 0 END), 0) AS today_pos_upi
        FROM orders
        WHERE order_status != 'cancelled' AND COALESCE(is_accountable, 1) = 1 AND created_at >= ${istTodayStart} AND created_at < ${istTomorrowStart}
        ${todayBranchSql}
      `, todayParams),
      query(`
        SELECT
          COUNT(o.id) AS total_orders,
          COALESCE(SUM(o.total_amount), 0) AS total_sales,
          COUNT(CASE WHEN LOWER(COALESCE(o.order_type, '')) = 'pos' THEN 1 END) AS pos_orders,
          COALESCE(SUM(CASE WHEN LOWER(COALESCE(o.order_type, '')) = 'pos' THEN o.total_amount ELSE 0 END), 0) AS pos_sales,
          COUNT(CASE WHEN LOWER(COALESCE(o.order_type, '')) != 'pos' THEN 1 END) AS online_orders,
          COALESCE(SUM(CASE WHEN LOWER(COALESCE(o.order_type, '')) != 'pos' THEN o.total_amount ELSE 0 END), 0) AS online_sales,
          COALESCE(SUM(CASE WHEN LOWER(COALESCE(o.order_type, '')) = 'pos' AND LOWER(COALESCE(o.payment_method, '')) = 'cash' THEN o.total_amount ELSE 0 END), 0) AS pos_cash_sales,
          COALESCE(SUM(CASE WHEN LOWER(COALESCE(o.order_type, '')) = 'pos' AND LOWER(COALESCE(o.payment_method, '')) = 'upi' THEN o.total_amount ELSE 0 END), 0) AS pos_upi_sales,
          COALESCE(SUM(CASE WHEN LOWER(COALESCE(o.order_type, '')) = 'pos' AND LOWER(COALESCE(o.payment_method, '')) = 'card' THEN o.total_amount ELSE 0 END), 0) AS pos_card_sales,
          COALESCE(SUM(o.taxable_amount), 0) AS total_taxable,
          COALESCE(SUM(o.cgst_amount + o.sgst_amount + o.igst_amount), 0) AS total_tax
        FROM orders o
        ${whereClause}
      `, dateParams),
      query(seriesSql, dateParams),
      includeExtras
        ? query(`
            SELECT
              COALESCE(o.payment_method, 'Cash') AS method,
              COUNT(o.id) AS count,
              COALESCE(SUM(o.total_amount), 0) AS total_amount
            FROM orders o
            ${whereClause}
            GROUP BY COALESCE(o.payment_method, 'Cash')
            ORDER BY total_amount DESC
          `, dateParams)
        : Promise.resolve([]),
      includeExtras
        ? query(`
            SELECT
              oi.product_name,
              oi.product_id,
              COALESCE(SUM(oi.quantity), 0) AS units_sold,
              COALESCE(SUM(oi.total), 0) AS total_revenue
            FROM order_items oi
            JOIN orders o ON oi.order_id = o.id
            ${whereClause}
            GROUP BY oi.product_name, oi.product_id
            ORDER BY total_revenue DESC
            LIMIT 5
          `, dateParams)
        : Promise.resolve([]),
      healthPromise,
      includeExtras
        ? query(`
            SELECT id, order_number, customer_name, customer_phone, total_amount, payment_method, order_status, order_type, branch_id,
                   DATE_FORMAT(${toIstSql('created_at')}, '%Y-%m-%dT%H:%i:%s+05:30') AS created_at
            FROM orders
            WHERE COALESCE(is_accountable, 1) = 1 ${recentBranchSql}
            ORDER BY created_at DESC
            LIMIT 8
          `, recentParams)
        : Promise.resolve([]),
      effectiveBranchId ? query('SELECT id, name, code FROM branches WHERE id = ?', [effectiveBranchId]) : Promise.resolve([]),
      timeframeSoldPromise
    ]);

    const todayData = todayRows[0] || {};
    const periodTotals = periodTotalsRows[0] || {};
    const chartSeries = seriesRows.map(r => ({
      label: r.label,
      granularity: seriesGranularity,
      bucket_key: r.bucket_key !== undefined && r.bucket_key !== null ? String(r.bucket_key) : String(r.sort_key ?? r.label),
      online_sales: parseFloat(r.online_sales) || 0,
      pos_sales: parseFloat(r.pos_sales) || 0,
      total_sales: (parseFloat(r.online_sales) || 0) + (parseFloat(r.pos_sales) || 0),
      online_orders: parseInt(r.online_orders, 10) || 0,
      pos_orders: parseInt(r.pos_orders, 10) || 0,
      total_orders: (parseInt(r.online_orders, 10) || 0) + (parseInt(r.pos_orders, 10) || 0)
    }));
    const activeProductsCount = healthRows[0]?.total_active || 0;
    const lowStockCount = healthRows[0]?.low_stock || 0;
    const outOfStockCount = healthRows[0]?.out_of_stock || 0;
    const activeBranchInfo = branchInfoRows.length > 0 ? branchInfoRows[0] : null;

    // Resolve images and remaining stock for timeframeSoldProducts via batched IN(...) lookups (zero correlated subqueries)
    let timeframeSoldProducts = rawSoldProducts;
    if (rawSoldProducts.length > 0) {
      const soldProdIds = Array.from(new Set(rawSoldProducts.map(r => r.product_id).filter(Boolean)));
      if (soldProdIds.length > 0) {
        const spPh = soldProdIds.map(() => '?').join(',');
        const [pvRows, piRows, bsRows] = await Promise.all([
          query(
            `SELECT product_id, model_name, color_name, image_url FROM product_variants
             WHERE product_id IN (${spPh}) AND image_url IS NOT NULL AND image_url != ''`,
            soldProdIds
          ),
          query(
            `SELECT product_id, color_name, image_url, is_primary FROM product_images
             WHERE product_id IN (${spPh}) AND image_url IS NOT NULL AND image_url != ''
             ORDER BY is_primary DESC, id ASC`,
            soldProdIds
          ),
          query(
            `SELECT branch_id, product_id, stock FROM branch_stocks WHERE product_id IN (${spPh})`,
            soldProdIds
          )
        ]);

        const pvByProd = new Map();
        for (const pv of pvRows) {
          if (!pvByProd.has(pv.product_id)) pvByProd.set(pv.product_id, []);
          pvByProd.get(pv.product_id).push(pv);
        }
        const piByProd = new Map();
        const primaryPiByProd = new Map();
        for (const pi of piRows) {
          if (!primaryPiByProd.has(pi.product_id)) primaryPiByProd.set(pi.product_id, pi.image_url);
          if (pi.color_name) {
            if (!piByProd.has(pi.product_id)) piByProd.set(pi.product_id, []);
            piByProd.get(pi.product_id).push(pi);
          }
        }
        const bsMap = new Map();
        for (const bs of bsRows) {
          bsMap.set(`${bs.branch_id}:${bs.product_id}`, bs.stock);
        }

        timeframeSoldProducts = rawSoldProducts.map(row => {
          const vInfo = row.variant_info ? String(row.variant_info).trim() : '';
          const vInfoLower = vInfo.toLowerCase();
          const pvList = pvByProd.get(row.product_id) || [];
          const piList = piByProd.get(row.product_id) || [];

          const pvMatch = vInfo
            ? pvList.find(pv => {
                const m = pv.model_name ? String(pv.model_name).trim().toLowerCase() : '';
                const c = pv.color_name ? String(pv.color_name).trim().toLowerCase() : '';
                return (m && (m === vInfoLower || vInfoLower.includes(m))) || (c && (c === vInfoLower || vInfoLower.includes(c)));
              })
            : null;
          const piMatch = vInfo
            ? piList.find(pi => {
                const c = pi.color_name ? String(pi.color_name).trim().toLowerCase() : '';
                return c && (c === vInfoLower || vInfoLower.includes(c));
              })
            : null;

          const itemImg = row.item_image_url && String(row.item_image_url).trim() !== '' && !String(row.item_image_url).includes('brand-logo')
            ? row.item_image_url
            : null;

          const resolvedImage =
            (pvMatch && pvMatch.image_url) ||
            (piMatch && piMatch.image_url) ||
            itemImg ||
            primaryPiByProd.get(row.product_id) ||
            row.item_image_url ||
            null;

          const branchStockKey = `${row.branch_id}:${row.product_id}`;
          const remainingStock = bsMap.has(branchStockKey)
            ? bsMap.get(branchStockKey)
            : (row.main_product_stock ?? 0);

          const { item_image_url, main_product_stock, branch_id: _bid, ...cleanRow } = row;
          return {
            ...cleanRow,
            image: resolvedImage,
            remaining_stock: remainingStock
          };
        });
      }
    }

    // 10. Products Moved / Allocated to Branch (opt-in via ?include_moved=1 since Dashboard no longer renders it)
    let movedProducts = [];
    let todayMovedProducts = [];
    let branchSoldItems = [];
    if (req.query.include_moved === '1') {
      const stockSelect = `
        bs.id, bs.branch_id, bs.product_id, bs.stock AS remaining_qty, bs.stock, bs.low_stock_threshold, bs.updated_at, bs.is_active,
        b.name AS branch_name, b.code AS branch_code,
        p.name AS product_name, p.price, p.sale_price, p.mrp, p.barcode_short_name,
        COALESCE(p.stock, 0) AS main_branch_stock,
        (SELECT image_url FROM product_images WHERE product_id = p.id ORDER BY is_primary DESC, id ASC LIMIT 1) AS image,
        c.name AS category_name,
        COALESCE((
          SELECT SUM(oi.quantity)
          FROM order_items oi
          JOIN orders o ON oi.order_id = o.id
          WHERE o.branch_id = bs.branch_id
            AND o.order_status != 'cancelled'
            AND (oi.product_id = bs.product_id OR oi.product_name = p.name)
        ), 0) AS sold_qty,
        COALESCE((
          SELECT SUM(oi.total)
          FROM order_items oi
          JOIN orders o ON oi.order_id = o.id
          WHERE o.branch_id = bs.branch_id
            AND o.order_status != 'cancelled'
            AND (oi.product_id = bs.product_id OR oi.product_name = p.name)
        ), 0) AS sold_revenue
      `;

      if (effectiveBranchId) {
        [movedProducts, todayMovedProducts, branchSoldItems] = await Promise.all([
          query(`
            SELECT ${stockSelect}
            FROM branch_stocks bs
            JOIN branches b ON bs.branch_id = b.id
            JOIN products p ON bs.product_id = p.id
            LEFT JOIN categories c ON p.category_id = c.id
            WHERE bs.branch_id = ?
            ORDER BY bs.updated_at DESC
            LIMIT 50
          `, [effectiveBranchId]),
          query(`
            SELECT ${stockSelect}
            FROM branch_stocks bs
            JOIN branches b ON bs.branch_id = b.id
            JOIN products p ON bs.product_id = p.id
            LEFT JOIN categories c ON p.category_id = c.id
            WHERE bs.branch_id = ? AND bs.updated_at >= ${istTodayStart} AND bs.updated_at < ${istTomorrowStart}
            ORDER BY bs.updated_at DESC
          `, [effectiveBranchId]),
          query(`
            SELECT oi.product_id, oi.product_name,
                   SUM(oi.quantity) AS sold_qty,
                   SUM(oi.total) AS total_revenue,
                   MAX(o.created_at) AS last_sold_at,
                   COALESCE(bs.stock, 0) AS remaining_qty,
                   (SELECT image_url FROM product_images WHERE product_id = oi.product_id ORDER BY is_primary DESC, id ASC LIMIT 1) AS image,
                   p.price, p.mrp
            FROM order_items oi
            JOIN orders o ON oi.order_id = o.id
            LEFT JOIN products p ON oi.product_id = p.id
            LEFT JOIN branch_stocks bs ON bs.branch_id = o.branch_id AND bs.product_id = oi.product_id
            WHERE o.branch_id = ? AND o.order_status != 'cancelled'
            GROUP BY oi.product_id, oi.product_name, bs.stock, p.price, p.mrp
            ORDER BY sold_qty DESC
            LIMIT 50
          `, [effectiveBranchId])
        ]);
      } else {
        [movedProducts, todayMovedProducts, branchSoldItems] = await Promise.all([
          query(`
            SELECT ${stockSelect}
            FROM branch_stocks bs
            JOIN branches b ON bs.branch_id = b.id
            JOIN products p ON bs.product_id = p.id
            LEFT JOIN categories c ON p.category_id = c.id
            ORDER BY bs.updated_at DESC
            LIMIT 50
          `),
          query(`
            SELECT ${stockSelect}
            FROM branch_stocks bs
            JOIN branches b ON bs.branch_id = b.id
            JOIN products p ON bs.product_id = p.id
            LEFT JOIN categories c ON p.category_id = c.id
            WHERE bs.updated_at >= ${istTodayStart} AND bs.updated_at < ${istTomorrowStart}
            ORDER BY bs.updated_at DESC
          `),
          query(`
            SELECT oi.product_id, oi.product_name, o.branch_id,
                   b.name AS branch_name, b.code AS branch_code,
                   SUM(oi.quantity) AS sold_qty,
                   SUM(oi.total) AS total_revenue,
                   MAX(o.created_at) AS last_sold_at,
                   COALESCE(bs.stock, 0) AS remaining_qty,
                   (SELECT image_url FROM product_images WHERE product_id = oi.product_id ORDER BY is_primary DESC, id ASC LIMIT 1) AS image,
                   p.price, p.mrp
            FROM order_items oi
            JOIN orders o ON oi.order_id = o.id
            LEFT JOIN branches b ON o.branch_id = b.id
            LEFT JOIN products p ON oi.product_id = p.id
            LEFT JOIN branch_stocks bs ON bs.branch_id = o.branch_id AND bs.product_id = oi.product_id
            WHERE o.branch_id IS NOT NULL AND o.order_status != 'cancelled'
            GROUP BY oi.product_id, oi.product_name, o.branch_id, b.name, b.code, bs.stock, p.price, p.mrp
            ORDER BY sold_qty DESC
            LIMIT 50
          `)
        ]);
      }

      movedProducts = movedProducts.map(p => ({
        ...p,
        remaining_qty: parseInt(p.stock, 10) || 0,
        sold_qty: parseInt(p.sold_qty, 10) || 0,
        total_allocated: (parseInt(p.stock, 10) || 0) + (parseInt(p.sold_qty, 10) || 0)
      }));

      todayMovedProducts = todayMovedProducts.map(p => ({
        ...p,
        remaining_qty: parseInt(p.stock, 10) || 0,
        sold_qty: parseInt(p.sold_qty, 10) || 0,
        total_allocated: (parseInt(p.stock, 10) || 0) + (parseInt(p.sold_qty, 10) || 0)
      }));
    }

    const totalAllocatedUnits = movedProducts.reduce((sum, p) => sum + (p.total_allocated || 0), 0);
    const totalRemainingUnits = movedProducts.reduce((sum, p) => sum + (p.remaining_qty || 0), 0);
    const totalSoldUnits = movedProducts.reduce((sum, p) => sum + (p.sold_qty || 0), 0);

    return sendSuccess(res, {
      period,
      branch_id: effectiveBranchId,
      active_branch: activeBranchInfo,
      timeframe_sold_products: timeframeSoldProducts,
      moved_products: movedProducts,
      today_moved_products: todayMovedProducts,
      branch_sold_items: branchSoldItems,
      branch_inventory_summary: {
        total_allocated_units: totalAllocatedUnits,
        total_remaining_units: totalRemainingUnits,
        total_sold_units: totalSoldUnits
      },
      today: {
        total_sales: parseFloat(todayData.today_sales_total) || 0,
        total_orders: parseInt(todayData.today_orders_total, 10) || 0,
        online_sales: parseFloat(todayData.today_online_sales) || 0,
        online_orders: parseInt(todayData.today_online_orders, 10) || 0,
        pos_sales: parseFloat(todayData.today_pos_sales) || 0,
        pos_orders: parseInt(todayData.today_pos_orders, 10) || 0,
        pos_cash: parseFloat(todayData.today_pos_cash) || 0,
        pos_upi: parseFloat(todayData.today_pos_upi) || 0,
        aov: todayData.today_orders_total > 0
          ? Math.round(parseFloat(todayData.today_sales_total) / parseInt(todayData.today_orders_total, 10))
          : 0
      },
      period_totals: {
        total_sales: parseFloat(periodTotals.total_sales) || 0,
        total_orders: parseInt(periodTotals.total_orders, 10) || 0,
        online_sales: parseFloat(periodTotals.online_sales) || 0,
        online_orders: parseInt(periodTotals.online_orders, 10) || 0,
        pos_sales: parseFloat(periodTotals.pos_sales) || 0,
        pos_orders: parseInt(periodTotals.pos_orders, 10) || 0,
        pos_cash_sales: parseFloat(periodTotals.pos_cash_sales) || 0,
        pos_upi_sales: parseFloat(periodTotals.pos_upi_sales) || 0,
        pos_card_sales: parseFloat(periodTotals.pos_card_sales) || 0,
        total_tax: parseFloat(periodTotals.total_tax) || 0,
        total_taxable: parseFloat(periodTotals.total_taxable) || 0,
        aov: periodTotals.total_orders > 0
          ? Math.round(parseFloat(periodTotals.total_sales) / parseInt(periodTotals.total_orders, 10))
          : 0
      },
      chart_series: chartSeries,
      payment_methods: paymentRows.map(p => ({
        method: p.method,
        count: parseInt(p.count, 10),
        amount: parseFloat(p.total_amount)
      })),
      top_products: topProductsRows.map(p => ({
        name: p.product_name,
        units_sold: parseInt(p.units_sold, 10),
        revenue: parseFloat(p.total_revenue)
      })),
      inventory_health: {
        total_active_products: parseInt(activeProductsCount, 10),
        low_stock_count: parseInt(lowStockCount, 10),
        out_of_stock_count: parseInt(outOfStockCount, 10)
      },
      recent_feed: recentFeed
    });
  } catch (error) {
    next(error);
  }
}

async function getTelemetryBucketBills(req, res, next) {
  try {
    const {
      period = 'monthly',
      startDate,
      endDate,
      branch_id: queryBranchId,
      granularity,
      bucket
    } = req.query;

    if (bucket === undefined || bucket === null || String(bucket).trim() === '') {
      return sendError(res, 'Bucket key is required to load bills.', 400);
    }

    const { dateParams, whereClause, seriesGranularity, istCreatedExpr } = buildAnalyticsScope({
      period,
      startDate,
      endDate,
      queryBranchId,
      user: req.user
    });

    const activeGranularity = ['hour', 'day', 'month'].includes(granularity) ? granularity : seriesGranularity;
    let bucketCondition = '';
    const bucketParams = [];

    if (activeGranularity === 'hour') {
      const hourNum = parseInt(bucket, 10);
      if (!Number.isFinite(hourNum) || hourNum < 0 || hourNum > 23) {
        return sendError(res, 'Invalid hour bucket.', 400);
      }
      bucketCondition = ` AND HOUR(${istCreatedExpr}) = ?`;
      bucketParams.push(hourNum);
    } else if (activeGranularity === 'month') {
      const monthNum = parseInt(bucket, 10);
      if (!Number.isFinite(monthNum) || monthNum < 1 || monthNum > 12) {
        return sendError(res, 'Invalid month bucket.', 400);
      }
      bucketCondition = ` AND MONTH(${istCreatedExpr}) = ?`;
      bucketParams.push(monthNum);
    } else {
      bucketCondition = ` AND DATE_FORMAT(${istCreatedExpr}, '%Y-%m-%d') = ?`;
      bucketParams.push(String(bucket).trim().slice(0, 10));
    }

    const bills = await query(
      `SELECT o.id, o.order_number, o.customer_name, o.customer_phone,
              CASE
                WHEN LOWER(COALESCE(o.customer_email, '')) LIKE '%@pos.npgrand.com'
                  OR LOWER(COALESCE(o.customer_email, '')) LIKE 'walkin%'
                THEN ''
                ELSE o.customer_email
              END AS customer_email,
              o.subtotal, o.discount AS discount_amount, o.taxable_amount,
              o.cgst_amount, o.sgst_amount, o.igst_amount, o.shipping_fee AS shipping_charge,
              o.shipping_address, o.total_amount, o.payment_method, o.payment_status,
              o.order_type, o.order_status, o.notes,
              o.branch_id, COALESCE(b.name, 'Main Store') AS branch_name,
              DATE_FORMAT(${istCreatedExpr}, '%Y-%m-%dT%H:%i:%s+05:30') AS created_at
       FROM orders o
       LEFT JOIN branches b ON o.branch_id = b.id
       ${whereClause}${bucketCondition}
       ORDER BY o.created_at ASC, o.id ASC
       LIMIT 150`,
      [...dateParams, ...bucketParams]
    );

    const itemsByOrderId = new Map();
    if (bills.length > 0) {
      const orderIds = bills.map((b) => b.id);
      const ph = orderIds.map(() => '?').join(',');
      const itemRows = await query(
        `SELECT order_id, product_id, product_name, variant_info, sku, price, quantity, total, image_url
         FROM order_items WHERE order_id IN (${ph})
         ORDER BY id ASC`,
        orderIds
      );
      const missingImgProductIds = Array.from(
        new Set(
          itemRows
            .filter(
              (it) =>
                it.product_id &&
                (!it.image_url || String(it.image_url).trim() === '' || String(it.image_url).includes('/assets/brand-logo.png'))
            )
            .map((it) => it.product_id)
        )
      );
      if (missingImgProductIds.length > 0) {
        const imgPh = missingImgProductIds.map(() => '?').join(',');
        const fallbackImgRows = await query(
          `SELECT product_id, image_url FROM product_images WHERE product_id IN (${imgPh}) ORDER BY is_primary DESC, id ASC`,
          missingImgProductIds
        );
        const fallbackImgMap = new Map();
        for (const r of fallbackImgRows) {
          if (!fallbackImgMap.has(r.product_id) && r.image_url) {
            fallbackImgMap.set(r.product_id, r.image_url);
          }
        }
        for (const it of itemRows) {
          if (!it.image_url || String(it.image_url).trim() === '' || String(it.image_url).includes('/assets/brand-logo.png')) {
            const fb = fallbackImgMap.get(it.product_id);
            if (fb) it.image_url = fb;
          }
        }
      }
      for (const it of itemRows) {
        if (!itemsByOrderId.has(it.order_id)) itemsByOrderId.set(it.order_id, []);
        itemsByOrderId.get(it.order_id).push(it);
      }
    }

    const enriched = bills.map((b) => {
      const items = itemsByOrderId.get(b.id) || [];
      let parsedAddress = b.shipping_address;
      if (typeof parsedAddress === 'string' && parsedAddress.trim()) {
        try { parsedAddress = JSON.parse(parsedAddress); } catch (_) {}
      }
      return {
        ...b,
        shipping_address: parsedAddress || null,
        items,
        items_count: items.reduce((sum, i) => sum + (parseInt(i.quantity, 10) || 1), 0),
        items_summary: items.map((i) => `${i.quantity}x ${i.product_name}`).join(', ')
      };
    });

    return sendSuccess(res, {
      granularity: activeGranularity,
      bucket: String(bucket),
      bills: enriched
    });
  } catch (error) {
    next(error);
  }
}

async function getLaunchScreenStatus(req, res, next) {
  try {
    const db = require('../config/db');
    await ensureLaunchScreenColumns(db.query);
    const rows = await db.query(
      'SELECT launch_screen_enabled, launch_screen_version FROM store_settings WHERE id = 1 LIMIT 1'
    );
    const row = rows[0] || {};
    return sendSuccess(res, {
      enabled: Number(row.launch_screen_enabled || 0) === 1,
      version: String(row.launch_screen_version || '1')
    });
  } catch (error) {
    next(error);
  }
}

async function updateLaunchScreenStatus(req, res, next) {
  try {
    const db = require('../config/db');
    await ensureLaunchScreenColumns(db.query);

    const rawEnabled = req.body?.enabled;
    if (rawEnabled === undefined || rawEnabled === null) {
      return sendError(res, 'enabled boolean is required', 400);
    }

    const nextEnabled =
      rawEnabled === true ||
      rawEnabled === 1 ||
      rawEnabled === '1' ||
      String(rawEnabled).toLowerCase() === 'true';

    if (nextEnabled) {
      const nextVersion = Date.now();
      const result = await db.query(
        'UPDATE store_settings SET launch_screen_enabled = 1, launch_screen_version = ? WHERE id = 1',
        [nextVersion]
      );
      if (!result || Number(result.affectedRows || 0) === 0) {
        await db.query(
          "INSERT INTO store_settings (id, store_name, launch_screen_enabled, launch_screen_version) VALUES (1, 'NP Grand Artisans', 1, ?)",
          [nextVersion]
        );
      }
      invalidatePublicCache();
      return sendSuccess(
        res,
        { enabled: true, version: String(nextVersion) },
        'Storefront launch screen enabled'
      );
    }

    await db.query(
      'UPDATE store_settings SET launch_screen_enabled = 0 WHERE id = 1'
    );
    const rows = await db.query(
      'SELECT launch_screen_version FROM store_settings WHERE id = 1 LIMIT 1'
    );
    const version = String(rows[0]?.launch_screen_version || '1');
    invalidatePublicCache();
    return sendSuccess(
      res,
      { enabled: false, version },
      'Storefront launch screen disabled'
    );
  } catch (error) {
    next(error);
  }
}

async function completeLaunchScreen(req, res, next) {
  try {
    const db = require('../config/db');
    await ensureLaunchScreenColumns(db.query);

    const versionRaw = req.body?.version;
    const versionNum = versionRaw !== undefined && versionRaw !== null && String(versionRaw).trim() !== ''
      ? Number(versionRaw)
      : null;

    if (Number.isFinite(versionNum) && versionNum > 0) {
      await db.query(
        'UPDATE store_settings SET launch_screen_enabled = 0 WHERE id = 1 AND launch_screen_enabled = 1 AND launch_screen_version = ?',
        [versionNum]
      );
    } else {
      await db.query(
        'UPDATE store_settings SET launch_screen_enabled = 0 WHERE id = 1 AND launch_screen_enabled = 1'
      );
    }

    invalidatePublicCache();
    const rows = await db.query(
      'SELECT launch_screen_enabled, launch_screen_version FROM store_settings WHERE id = 1 LIMIT 1'
    );
    const row = rows[0] || {};
    return sendSuccess(res, {
      enabled: Number(row.launch_screen_enabled || 0) === 1,
      version: String(row.launch_screen_version || '1')
    });
  } catch (error) {
    next(error);
  }
}

async function getLabelSettingsAdmin(req, res, next) {
  try {
    const db = require('../config/db');
    await ensureLabelSettingsColumn(db.query);
    const rows = await db.query('SELECT label_settings_json FROM store_settings WHERE id = 1 LIMIT 1');
    let parsed = {};
    try {
      if (rows[0]?.label_settings_json) parsed = JSON.parse(rows[0].label_settings_json);
    } catch {}
    return sendSuccess(res, normalizeLabelSettingsPayload(parsed));
  } catch (error) {
    next(error);
  }
}

async function updateLabelSettingsAdmin(req, res, next) {
  try {
    const db = require('../config/db');
    await ensureLabelSettingsColumn(db.query);
    const rows = await db.query('SELECT label_settings_json FROM store_settings WHERE id = 1 LIMIT 1');
    let existing = {};
    try {
      if (rows[0]?.label_settings_json) existing = JSON.parse(rows[0].label_settings_json);
    } catch {}

    const nextSettings = normalizeLabelSettingsPayload(req.body || {}, existing);
    const jsonVal = JSON.stringify(nextSettings);
    const result = await db.query(
      'UPDATE store_settings SET label_settings_json = ? WHERE id = 1',
      [jsonVal]
    );
    if (!result || Number(result.affectedRows || 0) === 0) {
      await db.query(
        'INSERT INTO store_settings (id, label_settings_json) VALUES (1, ?) ON DUPLICATE KEY UPDATE label_settings_json = VALUES(label_settings_json)',
        [jsonVal]
      );
    }
    return sendSuccess(res, nextSettings, 'Label print & alignment settings saved.');
  } catch (error) {
    next(error);
  }
}

module.exports = {
  getStoreSettings,
  updateStoreSettings,
  getCoupons,
  createCoupon,
  updateCoupon,
  deleteCoupon,
  getAdminStats,
  getDashboardAnalytics,
  getTelemetryBucketBills,
  ensureLaunchScreenColumns,
  getLaunchScreenStatus,
  updateLaunchScreenStatus,
  completeLaunchScreen,
  ensureLabelSettingsColumn,
  getLabelSettingsAdmin,
  updateLabelSettingsAdmin
};

