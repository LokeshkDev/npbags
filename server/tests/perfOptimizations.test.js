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
