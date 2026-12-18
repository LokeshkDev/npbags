/**
 * Lightweight bounded in-memory response cache for authenticated Admin GET endpoints.
 * Keyed per user id / role / branch_id / request URL so branch isolation is strictly preserved.
 * Invalidated synchronously on any mutating admin/order/storefront write.
 */
const MAX_ADMIN_CACHE_ENTRIES = 300;
const adminCacheStore = new Map();

function buildAdminCacheKey(req) {
  const userId = req.user?.id || 'anon';
  const role = req.user?.role || '';
  const branchId = req.user?.branch_id || '';
  return `${userId}:${role}:${branchId}:${req.originalUrl || req.url}`;
}

function getAdminCachedEntry(key) {
  const entry = adminCacheStore.get(key);
  if (!entry) return null;
  if (Date.now() > entry.expiresAt) {
    adminCacheStore.delete(key);
    return null;
  }
  return entry;
}

function setAdminCachedEntry(key, payload, ttlMs) {
  if (adminCacheStore.size >= MAX_ADMIN_CACHE_ENTRIES) {
    const oldestKey = adminCacheStore.keys().next().value;
    if (oldestKey !== undefined) adminCacheStore.delete(oldestKey);
  }
  adminCacheStore.set(key, {
    payload,
    expiresAt: Date.now() + ttlMs
  });
}

function invalidateAdminCache(prefix = '') {
  if (!prefix) {
    adminCacheStore.clear();
    return;
  }
  for (const key of adminCacheStore.keys()) {
    if (key.includes(prefix)) {
      adminCacheStore.delete(key);
    }
  }
}

function adminCacheMiddleware(ttlSeconds = 20, options = {}) {
  const skipPaths = Array.isArray(options.skipPaths) ? options.skipPaths : [];
  const ttlMs = Math.max(1000, ttlSeconds * 1000);

  return (req, res, next) => {
    if (req.method !== 'GET') return next();
    const pathUrl = req.path || req.originalUrl || '';
    if (skipPaths.some(p => pathUrl.startsWith(p))) {
      return next();
    }

    const cacheKey = buildAdminCacheKey(req);
    const hit = getAdminCachedEntry(cacheKey);
    if (hit) {
      res.set('X-Admin-Cache', 'HIT');
      return res.status(200).json(hit.payload);
    }

    const originalJson = res.json.bind(res);
    res.json = (body) => {
      if (res.statusCode >= 200 && res.statusCode < 300 && (!body || body.success !== false)) {
        setAdminCachedEntry(cacheKey, body, ttlMs);
      }
      return originalJson(body);
    };

    next();
  };
}

module.exports = {
  adminCacheMiddleware,
  invalidateAdminCache
};
