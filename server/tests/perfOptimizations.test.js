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
