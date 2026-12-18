const jwt = require('jsonwebtoken');
const env = require('../config/env');
const { query } = require('../config/db');
const { sendError } = require('../utils/response');

const USER_CACHE_TTL_MS = 60 * 1000;
const USER_CACHE_MAX_ENTRIES = 250;
const userAuthCache = new Map();
const ADMIN_ROLES = new Set(['admin', 'branch_admin', 'branch_staff']);

function invalidateUserAuthCache(userId) {
  if (userId === undefined || userId === null) {
    userAuthCache.clear();
    return;
  }
  userAuthCache.delete(String(userId));
}

function getCachedAuthUser(userId) {
  const key = String(userId);
  const cached = userAuthCache.get(key);
  if (!cached) return null;
  if (Date.now() > cached.expiresAt) {
    userAuthCache.delete(key);
    return null;
  }
  return cached.user;
}

function setCachedAuthUser(userId, user) {
  if (userAuthCache.size >= USER_CACHE_MAX_ENTRIES) {
    const oldestKey = userAuthCache.keys().next().value;
    if (oldestKey !== undefined) userAuthCache.delete(oldestKey);
  }
  userAuthCache.set(String(userId), {
    user,
    expiresAt: Date.now() + USER_CACHE_TTL_MS
  });
}

async function fetchAuthUserById(userId) {
  const cached = getCachedAuthUser(userId);
  if (cached) return { ...cached };

  const users = await query(
    `SELECT u.id, u.name, u.email, u.role, u.branch_id, u.allowed_menus, u.phone,
            b.name AS branch_name, b.code AS branch_code
     FROM users u
     LEFT JOIN branches b ON u.branch_id = b.id
     WHERE u.id = ?
     LIMIT 1`,
    [userId]
  );

  if (!users || users.length === 0) return null;

  const u = users[0];
  if (u.allowed_menus && typeof u.allowed_menus === 'string') {
    try {
      u.allowed_menus = JSON.parse(u.allowed_menus);
    } catch (e) {
      u.allowed_menus = null;
    }
  }
  setCachedAuthUser(userId, u);
  return { ...u };
}

function verifyTokenForRequest(token) {
  try {
    return jwt.verify(token, env.jwt.secret);
  } catch (err) {
    // Admin sessions never auto-logout due to expiration: keep cryptographic signature check strict
    if (err && err.name === 'TokenExpiredError') {
      const verified = jwt.verify(token, env.jwt.secret, { ignoreExpiration: true });
      if (verified && (verified.isAdminSession || ADMIN_ROLES.has(verified.role))) {
        return verified;
      }
    }
    throw err;
  }
}

async function authenticate(req, res, next) {
  let token = null;

  if (req.headers.authorization && req.headers.authorization.startsWith('Bearer ')) {
    token = req.headers.authorization.split(' ')[1];
  } else if (req.cookies && req.cookies.token) {
    token = req.cookies.token;
  }

  if (!token) {
    return sendError(res, 'Authentication required. Please log in.', 401);
  }

  try {
    const decoded = verifyTokenForRequest(token);
    const u = await fetchAuthUserById(decoded.id);

    if (!u) {
      return sendError(res, 'User no longer exists.', 401);
    }

    req.user = u;
    next();
  } catch (error) {
    return sendError(res, 'Invalid or expired token.', 401);
  }
}

// Optional authentication: sets req.user if present, but doesn't reject if not
async function optionalAuth(req, res, next) {
  let token = null;

  if (req.headers.authorization && req.headers.authorization.startsWith('Bearer ')) {
    token = req.headers.authorization.split(' ')[1];
  }

  if (token) {
    try {
      const decoded = verifyTokenForRequest(token);
      const u = await fetchAuthUserById(decoded.id);
      if (u) {
        req.user = u;
      }
    } catch (e) {
      // Ignore token decode failure on optional auth
    }
  }
  next();
}

module.exports = {
  authenticate,
  optionalAuth,
  invalidateUserAuthCache
};

