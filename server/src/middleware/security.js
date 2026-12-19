const rateLimit = require('express-rate-limit');
const { body, validationResult } = require('express-validator');
const env = require('../config/env');
const { sendError } = require('../utils/response');

const PASSWORD_KEYS = new Set(['password', 'currentPassword', 'newPassword', 'confirmPassword', 'recaptcha_token', 'g-recaptcha-response']);
const URL_KEYS = new Set(['image', 'image_url', 'url', 'redirect_url', 'link']);

function sanitizeString(raw, { preserveAngleBrackets = false } = {}) {
  let clean = String(raw).replace(/\0/g, '').trim();
  if (!preserveAngleBrackets) {
    // Strip inline script tags, event handlers, and dangerous javascript: protocols
    clean = clean
      .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, '')
      .replace(/on[a-z]+\s*=\s*(['"]).*?\1/gi, '')
      .replace(/javascript\s*:/gi, '')
      .replace(/[<>]/g, '');
  }
  return clean;
}

function sanitizeValue(value, key = '') {
  if (value === null || value === undefined) return value;
  if (typeof value === 'string') {
    if (PASSWORD_KEYS.has(key)) return value.replace(/\0/g, '');
    return sanitizeString(value, { preserveAngleBrackets: URL_KEYS.has(key) });
  }
  if (Array.isArray(value)) {
    return value.map(entry => sanitizeValue(entry, key));
  }
  if (typeof value === 'object') {
    const out = {};
    for (const [k, v] of Object.entries(value)) {
      out[k] = sanitizeValue(v, k);
    }
    return out;
  }
  return value;
}

/**
 * Recursively sanitizes string inputs on req.body while preserving password and URL fidelity.
 */
function sanitizeBodyStrings(req, _res, next) {
  if (req.body && typeof req.body === 'object' && !Buffer.isBuffer(req.body)) {
    req.body = sanitizeValue(req.body);
  }
  next();
}

function createRateLimiter({ windowMs, max, message }) {
  return rateLimit({
    windowMs,
    max,
    standardHeaders: true,
    legacyHeaders: false,
    skip: () => process.env.RATE_LIMIT_DISABLED === 'true' || env.nodeEnv === 'test',
    handler: (_req, res) => sendError(res, message, 429)
  });
}

const authLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  max: 30,
  message: 'Too many authentication attempts. Please wait 15 minutes and try again.'
});

const formLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  max: 25,
  message: 'Too many form submissions. Please wait a few minutes before retrying.'
});

const checkoutLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  max: 30,
  message: 'Too many checkout requests detected. Please wait a moment before trying again.'
});

function handleValidation(req, res, next) {
  const errors = validationResult(req);
  if (!errors.isEmpty()) {
    const first = errors.array()[0];
    return sendError(res, first.msg || 'Invalid input provided.', 400);
  }
  next();
}

function extractIndianPhoneDigits(raw) {
  const digits = String(raw || '').replace(/\D/g, '');
  if (digits.length === 12 && digits.startsWith('91')) return digits.slice(2);
  if (digits.length === 11 && digits.startsWith('0')) return digits.slice(1);
  return digits;
}

function isValidPhone(raw) {
  const digits = extractIndianPhoneDigits(raw);
  return /^[6-9]\d{9}$/.test(digits);
}

const validateAuthRegister = [
  body('name')
    .trim()
    .isLength({ min: 2, max: 100 })
    .withMessage('Full name must be between 2 and 100 characters.'),
  body('email')
    .trim()
    .isEmail()
    .withMessage('Please provide a valid email address.')
    .isLength({ max: 160 }),
  body('phone')
    .custom(val => isValidPhone(val))
    .withMessage('Please enter a valid 10-digit mobile number.'),
  body('password')
    .isString()
    .isLength({ min: 6, max: 128 })
    .withMessage('Password must be at least 6 characters long.'),
  handleValidation
];

const validateAuthLogin = [
  body('email')
    .trim()
    .isEmail()
    .withMessage('Please enter a valid email address.'),
  body('password')
    .isString()
    .notEmpty()
    .withMessage('Password is required.'),
  handleValidation
];

const validateProfileUpdate = [
  body('name')
    .optional({ nullable: true, checkFalsy: true })
    .trim()
    .isLength({ min: 2, max: 100 })
    .withMessage('Name must be between 2 and 100 characters.'),
  body('phone')
    .optional({ nullable: true, checkFalsy: true })
    .custom(val => isValidPhone(val))
    .withMessage('Please provide a valid 10-digit mobile number.'),
  handleValidation
];

const validateAddressPayload = [
  body('address_line1')
    .optional({ nullable: true })
    .trim()
    .isLength({ min: 3, max: 200 })
    .withMessage('Street address must be between 3 and 200 characters.'),
  body('line1')
    .optional({ nullable: true })
    .trim()
    .isLength({ min: 3, max: 200 })
    .withMessage('Street address must be between 3 and 200 characters.'),
  body().custom((val) => {
    const street = String(val?.address_line1 || val?.line1 || '').trim();
    if (street.length < 3) throw new Error('Street address is required.');
    return true;
  }),
  body('city')
    .trim()
    .isLength({ min: 2, max: 100 })
    .withMessage('City is required (2-100 characters).'),
  body('postal_code')
    .trim()
    .matches(/^\d{6}$/)
    .withMessage('Postal / PIN code must be a valid 6-digit number.'),
  body('phone')
    .optional({ nullable: true, checkFalsy: true })
    .custom(val => isValidPhone(val))
    .withMessage('Please provide a valid 10-digit mobile number.'),
  handleValidation
];

const validateContactMessage = [
  body('name')
    .trim()
    .isLength({ min: 2, max: 100 })
    .withMessage('Please enter your name (2-100 characters).'),
  body('email')
    .trim()
    .isEmail()
    .withMessage('Please enter a valid email address.')
    .isLength({ max: 160 }),
  body('subject')
    .optional({ nullable: true, checkFalsy: true })
    .trim()
    .isLength({ max: 150 })
    .withMessage('Subject cannot exceed 150 characters.'),
  body('message')
    .trim()
    .isLength({ min: 5, max: 2000 })
    .withMessage('Message must be between 5 and 2000 characters.'),
  handleValidation
];

const validateNewsletter = [
  body().custom((val) => {
    const email = String(val?.email || '').trim();
    const whatsapp = String(val?.phone || val?.whatsapp_number || '').trim();
    if (!email && !whatsapp) {
      throw new Error('WhatsApp number or email address is required.');
    }
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      throw new Error('Please enter a valid email address.');
    }
    if (whatsapp && !isValidPhone(whatsapp)) {
      throw new Error('Please enter a valid 10-digit WhatsApp number.');
    }
    return true;
  }),
  handleValidation
];

const validateCouponRequest = [
  body('code')
    .trim()
    .isLength({ min: 2, max: 50 })
    .withMessage('Please enter a valid promo code.'),
  body('subtotal')
    .optional({ nullable: true })
    .isFloat({ min: 0 })
    .withMessage('Invalid cart subtotal.'),
  handleValidation
];

const validateOrderPayload = [
  body('customer_name')
    .trim()
    .isLength({ min: 2, max: 100 })
    .withMessage('Full name must be between 2 and 100 characters.'),
  body('customer_email')
    .trim()
    .isEmail()
    .withMessage('Please enter a valid email address.')
    .isLength({ max: 160 }),
  body('customer_phone')
    .custom(val => isValidPhone(val))
    .withMessage('Please enter a valid 10-digit mobile number.'),
  body('shipping_address').custom((addr) => {
    const parsed = typeof addr === 'string'
      ? (() => { try { return JSON.parse(addr); } catch { return null; } })()
      : addr;
    if (!parsed || typeof parsed !== 'object') {
      throw new Error('Valid shipping address is required.');
    }
    const line1 = String(parsed.line1 || parsed.address_line1 || '').trim();
    const city = String(parsed.city || '').trim();
    const postal = String(parsed.postal_code || '').trim();
    if (line1.length < 3 || line1.length > 200) {
      throw new Error('Street address must be between 3 and 200 characters.');
    }
    if (city.length < 2 || city.length > 100) {
      throw new Error('City must be between 2 and 100 characters.');
    }
    if (!/^\d{6}$/.test(postal)) {
      throw new Error('Postal / PIN code must be a valid 6-digit number.');
    }
    return true;
  }),
  body('items')
    .isArray({ min: 1, max: 100 })
    .withMessage('Order must contain between 1 and 100 items.'),
  body('items.*.quantity')
    .optional({ nullable: true })
    .isInt({ min: 1, max: 99 })
    .withMessage('Item quantity must be between 1 and 99.'),
  body('items.*.qty')
    .optional({ nullable: true })
    .isInt({ min: 1, max: 99 })
    .withMessage('Item quantity must be between 1 and 99.'),
  body('notes')
    .optional({ nullable: true, checkFalsy: true })
    .trim()
    .isLength({ max: 500 })
    .withMessage('Order notes cannot exceed 500 characters.'),
  handleValidation
];

/**
 * Verifies Google reCAPTCHA (v3/v2) token on protected endpoints when RECAPTCHA_ENABLED=true.
 * Parameterized by expectedAction for v3 action enforcement across checkout, customer auth, and admin login.
 */
function createVerifyRecaptcha(expectedAction = null) {
  return async function verifyRecaptcha(req, res, next) {
    if (!env.recaptcha.enabled) {
      return next();
    }

    if (!env.recaptcha.secretKey) {
      return sendError(
        res,
        'Security verification is misconfigured on the server (missing RECAPTCHA_SECRET_KEY).',
        503
      );
    }

    const token = String(req.body?.recaptcha_token || req.body?.['g-recaptcha-response'] || '').trim();
    if (!token) {
      return sendError(res, 'Security verification failed (missing reCAPTCHA token). Please refresh and try again.', 400);
    }

    const LOGIN_ACTIONS = new Set(['admin_login', 'customer_login', 'customer_register']);
    const effectiveMinScore = LOGIN_ACTIONS.has(expectedAction)
      ? env.recaptcha.loginMinScore
      : env.recaptcha.minScore;

    const verifyOnce = async () => {
      const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
      const timer = controller ? setTimeout(() => controller.abort(), 5000) : null;
      const startMs = Date.now();
      try {
        const params = new URLSearchParams({
          secret: env.recaptcha.secretKey,
          response: token
        });
        // Omit remoteip by default behind reverse proxies (Nginx/Cloudflare/Lightsail) to avoid IP mismatch rejections
        if (env.recaptcha.sendRemoteIp && req.ip) {
          params.set('remoteip', String(req.ip).replace(/^::ffff:/, ''));
        }

        const verifyRes = await fetch('https://www.google.com/recaptcha/api/siteverify', {
          method: 'POST',
          headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
          body: params.toString(),
          ...(controller ? { signal: controller.signal } : {})
        });
        const data = await verifyRes.json();
        const elapsed = Date.now() - startMs;
        if (elapsed > 800) {
          console.warn(`[reCAPTCHA] Slow siteverify (${elapsed}ms) action=${expectedAction || 'any'}`);
        }
        return data;
      } finally {
        if (timer) clearTimeout(timer);
      }
    };

    let data = null;
    try {
      data = await verifyOnce();
    } catch (firstErr) {
      // Retry once on transient network/timeout failure
      try {
        await new Promise((r) => setTimeout(r, 300));
        data = await verifyOnce();
      } catch (err) {
        console.warn('[reCAPTCHA] Verification request error:', err?.message || firstErr?.message || err);
        if (process.env.RECAPTCHA_FAIL_OPEN === 'true') {
          console.warn(`[reCAPTCHA] RECAPTCHA_FAIL_OPEN=true allowing ${expectedAction || 'request'} after Google outage.`);
          return next();
        }
        return sendError(res, 'Unable to verify reCAPTCHA right now. Please try again.', 503);
      }
    }

    if (!data?.success) {
      console.warn(
        `[reCAPTCHA] Rejected action=${expectedAction || 'any'} hostname=${data?.hostname || 'unknown'} errorCodes=${JSON.stringify(data?.['error-codes'] || [])}`
      );
      return sendError(res, 'Google reCAPTCHA verification failed. Please refresh the page and try again.', 400);
    }

    if (expectedAction && data.action && data.action !== expectedAction) {
      console.warn(
        `[reCAPTCHA] Action mismatch expected=${expectedAction} actual=${data.action} hostname=${data?.hostname || 'unknown'}`
      );
      return sendError(res, 'Invalid reCAPTCHA action for this request. Please refresh and try again.', 400);
    }

    if (typeof data.score === 'number' && data.score < effectiveMinScore) {
      console.warn(
        `[reCAPTCHA] Low score=${data.score} minScore=${effectiveMinScore} action=${expectedAction || 'any'} hostname=${data?.hostname || 'unknown'}`
      );
      return sendError(res, 'Automated activity detected by security check. Please try again.', 400);
    }

    return next();
  };
}

const verifyRecaptcha = createVerifyRecaptcha(null);

module.exports = {
  sanitizeBodyStrings,
  authLimiter,
  formLimiter,
  checkoutLimiter,
  verifyRecaptcha,
  createVerifyRecaptcha,
  validateAuthRegister,
  validateAuthLogin,
  validateProfileUpdate,
  validateAddressPayload,
  validateContactMessage,
  validateNewsletter,
  validateCouponRequest,
  validateOrderPayload
};
