const test = require('node:test');
const assert = require('node:assert/strict');
const { publicCacheMiddleware, invalidatePublicCache } = require('../src/utils/publicCache');

test('publicCacheMiddleware caches anonymous GET responses and invalidates on admin mutation', () => {
  invalidatePublicCache();

  let dbHitCount = 0;
  const middleware = publicCacheMiddleware(60, 300);

  function runGet(url, extraHeaders = {}) {
    return new Promise((resolve) => {
      const headers = {};
      const res = {
        statusCode: 200,
        set(k, v) { headers[k.toLowerCase()] = v; },
        status(code) { this.statusCode = code; return this; },
        json(body) { resolve({ statusCode: this.statusCode, headers, body }); }
      };
      const req = { method: 'GET', originalUrl: url, headers: extraHeaders, cookies: {} };
      middleware(req, res, () => {
        dbHitCount += 1;
        res.status(200).json({ success: true, data: { hits: dbHitCount } });
      });
    });
  }

  return (async () => {
    const first = await runGet('/api/products?limit=24');
    assert.equal(first.statusCode, 200);
    assert.equal(dbHitCount, 1);
    assert.match(first.headers['cache-control'], /public, max-age=60/);

    const second = await runGet('/api/products?limit=24');
    assert.equal(second.headers['x-cache'], 'HIT');
    assert.equal(dbHitCount, 1);
    assert.deepEqual(second.body, first.body);

    // Authenticated requests must bypass shared public cache
    const authed = await runGet('/api/products?limit=24', { authorization: 'Bearer secret' });
    assert.equal(dbHitCount, 2);
    assert.equal(authed.headers['x-cache'], undefined);

    invalidatePublicCache();
    const afterInvalidate = await runGet('/api/products?limit=24');
    assert.equal(dbHitCount, 3);
    assert.equal(afterInvalidate.body.data.hits, 3);
  })();
});

test('launch screen controllers enable with bumped version, complete once, and re-enable cleanly', async () => {
  const db = require('../src/config/db');
  const origQuery = db.query;

  const store = {
    launch_screen_enabled: 0,
    launch_screen_version: 1
  };

  db.query = async (sql, params = []) => {
    if (/^SHOW COLUMNS FROM store_settings LIKE/i.test(sql)) {
      return [{ Field: sql.includes('enabled') ? 'launch_screen_enabled' : 'launch_screen_version' }];
    }
    if (/SELECT launch_screen_enabled, launch_screen_version FROM store_settings/i.test(sql)) {
      return [{ ...store }];
    }
    if (/SELECT launch_screen_version FROM store_settings/i.test(sql)) {
      return [{ launch_screen_version: store.launch_screen_version }];
    }
    if (/UPDATE store_settings SET launch_screen_enabled = 1, launch_screen_version = \?/i.test(sql)) {
      store.launch_screen_enabled = 1;
      store.launch_screen_version = Number(params[0]);
      return { affectedRows: 1 };
    }
    if (/UPDATE store_settings SET launch_screen_enabled = 0 WHERE id = 1 AND launch_screen_enabled = 1 AND launch_screen_version = \?/i.test(sql)) {
      if (store.launch_screen_enabled === 1 && Number(store.launch_screen_version) === Number(params[0])) {
        store.launch_screen_enabled = 0;
        return { affectedRows: 1 };
      }
      return { affectedRows: 0 };
    }
    if (/UPDATE store_settings SET launch_screen_enabled = 0 WHERE id = 1/i.test(sql)) {
      store.launch_screen_enabled = 0;
      return { affectedRows: 1 };
    }
    throw new Error(`Unexpected SQL in test: ${sql}`);
  };

  const settingsController = require('../src/controllers/settingsController');
  const invoke = (handler, body = {}) =>
    new Promise((resolve, reject) => {
      const res = {
        statusCode: 200,
        status(code) { this.statusCode = code; return this; },
        json(payload) { resolve({ statusCode: this.statusCode, payload }); }
      };
      handler({ body }, res, reject);
    });

  try {
    const initial = await invoke(settingsController.getLaunchScreenStatus);
    assert.equal(initial.payload.data.enabled, false);
    assert.equal(initial.payload.data.version, '1');

    const enabledFirst = await invoke(settingsController.updateLaunchScreenStatus, { enabled: true });
    assert.equal(enabledFirst.payload.data.enabled, true);
    const v1 = enabledFirst.payload.data.version;
    assert.ok(Number(v1) > 1);

    // Completing with stale version must NOT turn off current version
    const staleComplete = await invoke(settingsController.completeLaunchScreen, { version: 999 });
    assert.equal(staleComplete.payload.data.enabled, true);

    // Completing with active version turns launch screen OFF
    const completed = await invoke(settingsController.completeLaunchScreen, { version: v1 });
    assert.equal(completed.payload.data.enabled, false);

    // Re-enabling in Admin assigns a fresh version so visitors see Launch Pad again
    await new Promise((r) => setTimeout(r, 5));
    const reEnabled = await invoke(settingsController.updateLaunchScreenStatus, { enabled: true });
    assert.equal(reEnabled.payload.data.enabled, true);
    assert.ok(Number(reEnabled.payload.data.version) > Number(v1));

    const manualDisabled = await invoke(settingsController.updateLaunchScreenStatus, { enabled: false });
    assert.equal(manualDisabled.payload.data.enabled, false);
  } finally {
    db.query = origQuery;
  }
});

test('delivery settings controller respects cod_enabled=0/false and legacy cod_available=0', async () => {
  const dbPath = require.resolve('../src/config/db');
  const origCacheEntry = require.cache[dbPath];
  const deliveryRow = {
    id: 1,
    free_delivery_threshold: 499,
    standard_shipping_fee: 49,
    estimated_delivery_days: '2-4 business days',
    cod_enabled: 1,
    return_window_days: 30
  };

  const mockQuery = async (sql, params = []) => {
    if (/INSERT INTO delivery_settings/i.test(sql)) {
      assert.doesNotMatch(sql, /express_shipping_fee/i);
      deliveryRow.free_delivery_threshold = params[0];
      deliveryRow.standard_shipping_fee = params[1];
      deliveryRow.estimated_delivery_days = params[2];
      deliveryRow.cod_enabled = params[3];
      deliveryRow.return_window_days = params[4];
      return { affectedRows: 1 };
    }
    if (/SELECT \* FROM delivery_settings/i.test(sql)) {
      return [{ ...deliveryRow }];
    }
    if (/SELECT id, name, price, sale_price FROM products/i.test(sql)) {
      return [{ id: 1, name: 'Test Bag', price: 200, sale_price: 0 }];
    }
    if (/SELECT id, color_name.*FROM product_variants/i.test(sql)) return [];
    if (/SELECT image_url FROM product_images/i.test(sql)) return [];
    throw new Error(`Unexpected SQL in delivery test: ${sql}`);
  };

  require.cache[dbPath] = { id: dbPath, filename: dbPath, loaded: true, exports: { query: mockQuery } };
  const cmsCtrlPath = require.resolve('../src/controllers/cmsController');
  const orderCtrlPath = require.resolve('../src/controllers/orderController');
  delete require.cache[cmsCtrlPath];
  delete require.cache[orderCtrlPath];

  try {
    const cmsController = require('../src/controllers/cmsController');
    const orderController = require('../src/controllers/orderController');
    const run = (handler, body = {}) =>
      new Promise((resolve, reject) => {
        const res = {
          statusCode: 200,
          status(code) { this.statusCode = code; return this; },
          json(payload) { resolve({ statusCode: this.statusCode, payload }); }
        };
        handler({ body }, res, reject);
      });

    await run(cmsController.updateDeliverySettings, {
      free_shipping_threshold: 999,
      standard_shipping_fee: 75,
      cod_enabled: 0
    });
    const afterDisable = await run(cmsController.getDeliverySettings);
    assert.equal(afterDisable.payload.data.free_delivery_threshold, 999);
    assert.equal(afterDisable.payload.data.standard_shipping_fee, 75);
    assert.equal('express_shipping_fee' in afterDisable.payload.data, false);
    assert.equal(afterDisable.payload.data.cod_enabled, false);
    assert.equal(afterDisable.payload.data.cod_available, false);

    // Order placement with payment_method='cod' must fail with 400 when COD is disabled
    let codRejected = null;
    await orderController.createOrder(
      {
        body: {
          customer_name: 'Test',
          customer_email: 'test@example.com',
          customer_phone: '9876543210',
          shipping_address: { line1: 'Street 1', city: 'Chennai', state: 'TN', postal_code: '600001' },
          items: [{ id: 1, qty: 1 }],
          payment_method: 'cod'
        }
      },
      { status() { return this; }, json() {} },
      (err) => { codRejected = err; }
    );
    assert.equal(codRejected?.statusCode, 400);
    assert.match(String(codRejected?.message || ''), /Cash on Delivery/i);

    // Legacy cod_available=1 & explicit 0 fee updates cleanly
    await run(cmsController.updateDeliverySettings, {
      free_delivery_threshold: 0,
      standard_shipping_fee: 0,
      cod_available: 1
    });
    const afterEnable = await run(cmsController.getDeliverySettings);
    assert.equal(afterEnable.payload.data.free_delivery_threshold, 0);
    assert.equal(afterEnable.payload.data.standard_shipping_fee, 0);
    assert.equal(afterEnable.payload.data.cod_enabled, true);
  } finally {
    delete require.cache[cmsCtrlPath];
    delete require.cache[orderCtrlPath];
    if (origCacheEntry) require.cache[dbPath] = origCacheEntry;
    else delete require.cache[dbPath];
  }
});

test('authController.register rejects duplicate phone number including +91 formatted variations', async () => {
  const dbPath = require.resolve('../src/config/db');
  const origCacheEntry = require.cache[dbPath];

  const mockQuery = async (sql, params = []) => {
    if (/SELECT id FROM users WHERE LOWER\(TRIM\(email\)\)/i.test(sql)) {
      return [];
    }
    if (/SELECT id FROM users WHERE phone IS NOT NULL/i.test(sql)) {
      // Simulate formatted or 10-digit match on 9876543210
      const hasMatch = params.some((p) => String(p).endsWith('9876543210'));
      return hasMatch ? [{ id: 42 }] : [];
    }
    throw new Error(`Unexpected SQL in register test: ${sql}`);
  };

  require.cache[dbPath] = { id: dbPath, filename: dbPath, loaded: true, exports: { query: mockQuery } };
  const authCtrlPath = require.resolve('../src/controllers/authController');
  delete require.cache[authCtrlPath];

  try {
    const authController = require('../src/controllers/authController');
    const result = await new Promise((resolve, reject) => {
      const res = {
        statusCode: 200,
        status(code) { this.statusCode = code; return this; },
        json(payload) { resolve({ statusCode: this.statusCode, payload }); }
      };
      authController.register(
        {
          body: {
            name: 'New User',
            email: 'newuser@example.com',
            password: 'Password123',
            phone: '+91 98765-43210'
          }
        },
        res,
        reject
      );
    });

    assert.equal(result.statusCode, 409);
    assert.equal(result.payload.success, false);
    assert.match(result.payload.message, /Phone number already exists/i);
  } finally {
    delete require.cache[authCtrlPath];
    if (origCacheEntry) require.cache[dbPath] = origCacheEntry;
    else delete require.cache[dbPath];
  }
});

test('validateCoupon rejects expired coupons and caps discounts at max_discount and subtotal', async () => {
  const dbPath = require.resolve('../src/config/db');
  const origCacheEntry = require.cache[dbPath];

  const couponsByCode = {
    EXPIRED10: { code: 'EXPIRED10', discount_type: 'percentage', discount_value: 20, min_order_amount: 0, max_discount: null, expiry_date: '2020-01-01', is_active: 1 },
    FLAT500: { code: 'FLAT500', discount_type: 'fixed', discount_value: 500, min_order_amount: 100, max_discount: null, expiry_date: '2099-12-31', is_active: 1 },
    PCT20CAP: { code: 'PCT20CAP', discount_type: 'percentage', discount_value: 20, min_order_amount: 500, max_discount: 150, expiry_date: null, is_active: 1 }
  };

  const mockQuery = async (sql, params = []) => {
    if (/FROM coupons WHERE UPPER\(code\) = UPPER\(\?\)/i.test(sql)) {
      const hit = couponsByCode[String(params[0] || '').toUpperCase()];
      return hit ? [hit] : [];
    }
    throw new Error(`Unexpected SQL in coupon test: ${sql}`);
  };

  require.cache[dbPath] = { id: dbPath, filename: dbPath, loaded: true, exports: { query: mockQuery } };
  const orderCtrlPath = require.resolve('../src/controllers/orderController');
  delete require.cache[orderCtrlPath];

  try {
    const orderController = require('../src/controllers/orderController');
    const runValidate = (body) =>
      new Promise((resolve, reject) => {
        const res = {
          statusCode: 200,
          status(code) { this.statusCode = code; return this; },
          json(payload) { resolve({ statusCode: this.statusCode, payload }); }
        };
        orderController.validateCoupon({ body }, res, reject);
      });

    const expiredRes = await runValidate({ code: 'EXPIRED10', subtotal: 1000 });
    assert.equal(expiredRes.statusCode, 400);
    assert.match(expiredRes.payload.message, /expired/i);

    const flatCapRes = await runValidate({ code: 'FLAT500', subtotal: 320 });
    assert.equal(flatCapRes.statusCode, 200);
    assert.equal(flatCapRes.payload.data.discount_amount, 320);

    const pctCapRes = await runValidate({ code: 'PCT20CAP', subtotal: 2000 });
    assert.equal(pctCapRes.statusCode, 200);
    assert.equal(pctCapRes.payload.data.discount_amount, 150);
  } finally {
    delete require.cache[orderCtrlPath];
    if (origCacheEntry) require.cache[dbPath] = origCacheEntry;
    else delete require.cache[dbPath];
  }
});

test('settingsController.updateCoupon updates existing promo codes and rejects duplicate code', async () => {
  const dbPath = require.resolve('../src/config/db');
  const origCacheEntry = require.cache[dbPath];

  const rows = [
    { id: 1, code: 'WELCOME10', discount_type: 'percentage', discount_value: 10, min_order_amount: 499, max_discount: 200, expiry_date: null, is_active: 1 },
    { id: 2, code: 'VIP20', discount_type: 'fixed', discount_value: 200, min_order_amount: 1000, max_discount: null, expiry_date: '2027-01-01', is_active: 1 }
  ];

  const mockQuery = async (sql, params = []) => {
    if (/SELECT \* FROM coupons WHERE id = \? LIMIT 1/i.test(sql)) {
      const hit = rows.find((r) => Number(r.id) === Number(params[0]));
      return hit ? [{ ...hit }] : [];
    }
    if (/SELECT id FROM coupons WHERE UPPER\(code\) = \? AND id != \? LIMIT 1/i.test(sql)) {
      const hit = rows.find((r) => r.code.toUpperCase() === String(params[0]).toUpperCase() && Number(r.id) !== Number(params[1]));
      return hit ? [{ id: hit.id }] : [];
    }
    if (/UPDATE coupons/i.test(sql)) {
      const target = rows.find((r) => Number(r.id) === Number(params[7]));
      target.code = params[0];
      target.discount_type = params[1];
      target.discount_value = params[2];
      target.min_order_amount = params[3];
      target.max_discount = params[4];
      target.expiry_date = params[5];
      target.is_active = params[6];
      return { affectedRows: 1 };
    }
    throw new Error(`Unexpected SQL in updateCoupon test: ${sql}`);
  };

  require.cache[dbPath] = { id: dbPath, filename: dbPath, loaded: true, exports: { query: mockQuery } };
  const ctrlPath = require.resolve('../src/controllers/settingsController');
  delete require.cache[ctrlPath];

  try {
    const settingsController = require('../src/controllers/settingsController');
    const run = (params, body) =>
      new Promise((resolve, reject) => {
        const res = {
          statusCode: 200,
          status(code) { this.statusCode = code; return this; },
          json(payload) { resolve({ statusCode: this.statusCode, payload }); }
        };
        settingsController.updateCoupon({ params, body }, res, reject);
      });

    const dup = await run({ id: 1 }, { code: 'vip20', discount_value: 15 });
    assert.equal(dup.statusCode, 409);

    const updated = await run(
      { id: 1 },
      { code: 'festive15', discount_type: 'percentage', discount_value: 15, min_order_amount: 0, max_discount: null, expiry_date: '2027-06-30', is_active: false }
    );
    assert.equal(updated.statusCode, 200);
    assert.equal(updated.payload.data.code, 'FESTIVE15');
    assert.equal(updated.payload.data.discount_value, 15);
    assert.equal(updated.payload.data.is_active, 0);
  } finally {
    delete require.cache[ctrlPath];
    if (origCacheEntry) require.cache[dbPath] = origCacheEntry;
    else delete require.cache[dbPath];
  }
});

test('getLabelSettingsAdmin and updateLabelSettingsAdmin persist and clamp saved preview settings', async () => {
  const dbPath = require.resolve('../src/config/db');
  const origCacheEntry = require.cache[dbPath];
  let storedJson = null;

  const mockQuery = async (sql, params = []) => {
    if (sql.includes("SHOW COLUMNS FROM store_settings LIKE 'label_settings_json'")) {
      return [{ Field: 'label_settings_json' }];
    }
    if (sql.includes('SELECT label_settings_json FROM store_settings')) {
      return [{ label_settings_json: storedJson }];
    }
    if (sql.includes('UPDATE store_settings SET label_settings_json = ?')) {
      storedJson = params[0];
      return { affectedRows: 1 };
    }
    throw new Error(`Unexpected SQL in labelSettings test: ${sql}`);
  };

  require.cache[dbPath] = { id: dbPath, filename: dbPath, loaded: true, exports: { query: mockQuery } };
  const ctrlPath = require.resolve('../src/controllers/settingsController');
  delete require.cache[ctrlPath];

  try {
    const settingsController = require('../src/controllers/settingsController');
    const callCtrl = (fn, body = {}) =>
      new Promise((resolve, reject) => {
        const res = {
          statusCode: 200,
          status(code) { this.statusCode = code; return this; },
          json(payload) { resolve({ statusCode: this.statusCode, payload }); }
        };
        fn({ body }, res, reject);
      });

    const putRes = await callCtrl(settingsController.updateLabelSettingsAdmin, {
      offsetX: -2.5,
      offsetY: 1,
      gapMm: 4,
      driverOffsetX: 13,
      rollFeedMode: 'strip',
      tsplPitchMode: 'continuous',
      printMethod: 'cloud_queue',
      normalOffsetX: 2,
      normalOffsetY: 7.5,
      normalGapMm: 3,
      normalHeaderPreset: 'preprinted'
    });
    assert.equal(putRes.statusCode, 200);
    assert.equal(putRes.payload.data.offsetX, -2.5);
    assert.equal(putRes.payload.data.driverOffsetX, 13);
    assert.equal(putRes.payload.data.rollFeedMode, 'strip');
    assert.equal(putRes.payload.data.tsplPitchMode, 'continuous');
    assert.equal(putRes.payload.data.normalGapMm, 3);

    const getRes = await callCtrl(settingsController.getLabelSettingsAdmin);
    assert.equal(getRes.statusCode, 200);
    assert.equal(getRes.payload.data.offsetX, -2.5);
    assert.equal(getRes.payload.data.driverOffsetX, 13);
    assert.equal(getRes.payload.data.rollFeedMode, 'strip');
    assert.equal(getRes.payload.data.tsplPitchMode, 'continuous');
    assert.equal(getRes.payload.data.printMethod, 'cloud_queue');
    assert.equal(getRes.payload.data.normalOffsetY, 7.5);
  } finally {
    delete require.cache[ctrlPath];
    if (origCacheEntry) require.cache[dbPath] = origCacheEntry;
    else delete require.cache[dbPath];
  }
});
