/**
 * Lightweight bounded in-memory response cache for public read-only storefront GET endpoints.
 * Automatically invalidated whenever any Admin mutation succeeds.
 */
const MAX_CACHE_ENTRIES = 250;
const cacheStore = new Map();

function getCachedEntry(key) {
  const entry = cacheStore.get(key);
  if (!entry) return null;
  if (Date.now() > entry.expiresAt) {
    cacheStore.delete(key);
    return null;
  }
  return entry;
}

function setCachedEntry(key, payload, ttlMs) {
  if (cacheStore.size >= MAX_CACHE_ENTRIES) {
    const oldestKey = cacheStore.keys().next().value;
    if (oldestKey !== undefined) cacheStore.delete(oldestKey);
  }
  cacheStore.set(key, {
    payload,
    expiresAt: Date.now() + ttlMs
  });
}

function invalidatePublicCache(prefix = '') {
  if (!prefix) {
    cacheStore.clear();
    return;
  }
  for (const key of cacheStore.keys()) {
    if (key.includes(prefix)) {
      cacheStore.delete(key);
    }
  }
}

function publicCacheMiddleware(ttlSeconds = 60, swrSeconds = 300) {
  return (req, res, next) => {
    if (req.method !== 'GET') return next();
    // Never cache personalized or admin-authenticated requests
    if (req.headers.authorization || (req.cookies && req.cookies.token)) {
      return next();
    }

    const cacheKey = req.originalUrl || req.url;
    const hit = getCachedEntry(cacheKey);
    res.set('Cache-Control', `public, max-age=${ttlSeconds}, s-maxage=${ttlSeconds}, stale-while-revalidate=${swrSeconds}`);

    if (hit) {
      res.set('X-Cache', 'HIT');
      return res.status(200).json(hit.payload);
    }

    const originalJson = res.json.bind(res);
    res.json = (body) => {
      if (res.statusCode >= 200 && res.statusCode < 300 && body && body.success !== false) {
        setCachedEntry(cacheKey, body, ttlSeconds * 1000);
      }
      return originalJson(body);
    };

    next();
  };
}

module.exports = {
  publicCacheMiddleware,
  invalidatePublicCache,
  getCachedEntry,
  setCachedEntry
};
