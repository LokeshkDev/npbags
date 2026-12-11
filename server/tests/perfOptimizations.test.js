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
