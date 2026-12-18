const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const morgan = require('morgan');
const compression = require('compression');
const path = require('path');
const env = require('./src/config/env');
const { testConnection } = require('./src/config/db');
const { notFound, errorHandler } = require('./src/middleware/error');
const { sanitizeBodyStrings } = require('./src/middleware/security');

// Import route modules
const authRoutes = require('./src/routes/authRoutes');
const productRoutes = require('./src/routes/productRoutes');
const categoryRoutes = require('./src/routes/categoryRoutes');
const orderRoutes = require('./src/routes/orderRoutes');
const wishlistRoutes = require('./src/routes/wishlistRoutes');
const cmsRoutes = require('./src/routes/cmsRoutes');
const bannerRoutes = require('./src/routes/bannerRoutes');
const blogRoutes = require('./src/routes/blogRoutes');
const contactRoutes = require('./src/routes/contactRoutes');
const barcodeRoutes = require('./src/routes/barcodeRoutes');
const branchRoutes = require('./src/routes/branchRoutes');
const adminRoutes = require('./src/routes/adminRoutes');
const {
  getStoreSettings,
  ensureLaunchScreenColumns,
  getLaunchScreenStatus,
  completeLaunchScreen
} = require('./src/controllers/settingsController');
const cmsController = require('./src/controllers/cmsController');
const brandController = require('./src/controllers/brandController');
const { publicCacheMiddleware, invalidatePublicCache } = require('./src/utils/publicCache');
const { invalidateAdminCache } = require('./src/utils/adminCache');

const app = express();
app.set('trust proxy', 1);
app.set('etag', 'weak');

// CORS configuration - MUST run before other middlewares to guarantee preflight responses
const configuredOrigins = [
  env.cors.clientUrl,
  env.cors.adminUrl,
  ...(env.cors.allowedOrigins ? env.cors.allowedOrigins.split(',') : []),
  ...(process.env.FRONTEND_URL ? process.env.FRONTEND_URL.split(',') : []),
  'https://npgrandshopping.com',
  'https://www.npgrandshopping.com',
  'https://admin.npgrandshopping.com',
  'https://api.npgrandshopping.com',
  'http://api.npgrandshopping.com:5014',
  'https://npbags.vercel.app',
  'https://npbags-admin.vercel.app',
  'https://npbags-backend.onrender.com',
  'http://localhost:3000',
  'http://localhost:3001',
  'http://127.0.0.1:3000',
  'http://127.0.0.1:3001'
]
  .filter(Boolean)
  .map(o => o.trim().replace(/\/+$/, ''));

function isOriginAllowed(origin) {
  // Allow requests with no origin (e.g. mobile apps, curl, server-to-server)
  if (!origin) return true;

  const cleanOrigin = origin.trim().replace(/\/+$/, '');

  // 1. Matches configured or wildcard origins
  if (configuredOrigins.includes(cleanOrigin) || configuredOrigins.includes('*')) {
    return true;
  }

  // 2. Allow all npgrandshopping.com subdomains and ports
  if (/^https?:\/\/([a-zA-Z0-9_-]+\.)*npgrandshopping\.com(:[0-9]+)?$/i.test(cleanOrigin)) {
    return true;
  }

  // 3. Allow all Vercel deployments (production, branch preview URLs)
  if (/^https:\/\/([a-zA-Z0-9_-]+\.)*vercel\.app$/i.test(cleanOrigin)) {
    return true;
  }

  // 4. Allow all Render URLs
  if (/^https:\/\/([a-zA-Z0-9_-]+\.)*onrender\.com$/i.test(cleanOrigin)) {
    return true;
  }

  // 5. Allow any localhost or 127.0.0.1 on any port
  if (/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(cleanOrigin)) {
    return true;
  }

  // 6. Permissive fallback for custom domains unless strict mode is enabled
  if (process.env.CORS_STRICT !== 'true') {
    return true;
  }

  return false;
}

const corsOptions = {
  origin: (origin, callback) => {
    if (isOriginAllowed(origin)) {
      return callback(null, true);
    }
    console.warn(`[CORS] Blocked unallowed origin: ${origin}`);
    return callback(null, false);
  },
  credentials: true,
  methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
  allowedHeaders: [
    'Content-Type',
    'Authorization',
    'X-Requested-With',
    'Accept',
    'Origin',
    'Cache-Control',
    'cache-control',
    'Pragma',
    'pragma',
    'Expires',
    'X-File-Name',
    'X-Print-Agent-Key'
  ],
  exposedHeaders: ['Content-Range', 'X-Content-Range', 'Authorization'],
  maxAge: 86400,
  optionsSuccessStatus: 204
};

app.use(cors(corsOptions));
app.options('*', cors(corsOptions));

// Security and utility middlewares
app.use(helmet({
  crossOriginResourcePolicy: { policy: 'cross-origin' }
}));
app.use(compression());
app.use(morgan(env.nodeEnv === 'development' ? 'dev' : 'combined'));

app.use(express.json({
  limit: '10mb',
  verify: (req, _res, buf) => {
    if (req.originalUrl && req.originalUrl.startsWith('/api/orders/razorpay/webhook')) {
      req.rawBody = buf;
    }
  }
}));
app.use(express.urlencoded({ extended: true, limit: '10mb' }));
app.use(sanitizeBodyStrings);

// Private endpoints must never be cached; public storefront GETs use short TTL cache & ETag
const noStorePrivate = (req, res, next) => {
  res.set('Cache-Control', 'no-store, no-cache, must-revalidate, private');
  res.set('Pragma', 'no-cache');
  res.set('Expires', '0');
  next();
};
app.use('/api/auth', noStorePrivate);
app.use('/api/orders', noStorePrivate);
app.use('/api/wishlist', noStorePrivate);
function triggerStorefrontRevalidate(tags = ['cms', 'categories', 'banners', 'products', 'settings']) {
  const rawBase = (process.env.STOREFRONT_URL || env.cors.clientUrl || '').split(',')[0].trim().replace(/\/+$/, '');
  if (!rawBase || !/^https?:\/\//i.test(rawBase) || typeof fetch !== 'function') return;

  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer = controller ? setTimeout(() => controller.abort(), 2000) : null;
  const headers = { 'Content-Type': 'application/json' };
  if (process.env.REVALIDATE_SECRET) {
    headers['x-revalidate-secret'] = process.env.REVALIDATE_SECRET;
  }

  fetch(`${rawBase}/api/revalidate`, {
    method: 'POST',
    headers,
    body: JSON.stringify({ tags }),
    ...(controller ? { signal: controller.signal } : {})
  })
    .catch(() => {})
    .finally(() => {
      if (timer) clearTimeout(timer);
    });
}

app.use((req, res, next) => {
  if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method) && !req.originalUrl.startsWith('/api/settings/launch-screen/complete')) {
    res.on('finish', () => {
      if (res.statusCode < 400) {
        invalidateAdminCache();
      }
    });
  }
  next();
});

app.use('/api/admin', noStorePrivate, (req, res, next) => {
  if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method)) {
    invalidateAdminCache();
    res.on('finish', () => {
      if (res.statusCode < 400) {
        invalidateAdminCache();
        invalidatePublicCache();
        triggerStorefrontRevalidate();
      }
    });
  }
  next();
});

// Static uploads serving with immutable long-lived browser cache
app.use('/uploads', express.static(path.resolve(__dirname, 'uploads'), {
  maxAge: '30d',
  immutable: true
}));

// Health check endpoint
app.get('/api/health', noStorePrivate, (req, res) => {
  res.json({
    success: true,
    message: 'NPGrand E-Commerce API is running',
    timestamp: new Date().toISOString(),
    env: env.nodeEnv
  });
});

// Settings & public routes (short edge/in-memory cache for fast storefront TTFB; launch screen stays uncached)
app.get('/api/settings/launch-screen', noStorePrivate, getLaunchScreenStatus);
app.post('/api/settings/launch-screen/complete', noStorePrivate, completeLaunchScreen);
app.get('/api/settings', publicCacheMiddleware(15, 60), getStoreSettings);
app.get('/api/brands', publicCacheMiddleware(15, 60), brandController.getAllBrands);

// API route registrations
app.use('/api/auth', authRoutes);
app.use('/api/products', publicCacheMiddleware(15, 60), productRoutes);
app.use('/api/categories', publicCacheMiddleware(15, 60), categoryRoutes);
app.use('/api/orders', orderRoutes);
app.use('/api/wishlist', wishlistRoutes);
app.get('/api/cms/delivery-settings', noStorePrivate, cmsController.getDeliverySettings);
app.use('/api/cms', publicCacheMiddleware(15, 60), cmsRoutes);
app.use('/api/banners', publicCacheMiddleware(15, 60), bannerRoutes);
app.use('/api/blogs', publicCacheMiddleware(15, 60), blogRoutes);
app.use('/api/contact', contactRoutes);
app.use('/api/barcodes', barcodeRoutes);
app.use('/api/admin/branches', branchRoutes);
app.use('/api/admin', adminRoutes);

// Error handlers
app.use(notFound);
app.use(errorHandler);

// Start server
async function startServer() {
  await testConnection();
  try {
    const { ensureVendorBillingTables } = require('./src/scripts/migrate-vendor-purchase-billing');
    await ensureVendorBillingTables();
    const migrateBrands = require('./src/scripts/migrate-brands');
    await migrateBrands();
    const { migrateVariantPrices } = require('./src/scripts/migrate-variant-prices');
    await migrateVariantPrices();
    const { ensurePrintQueueTables } = require('./src/scripts/migrate-print-queue');
    await ensurePrintQueueTables();
    const { migratePerfIndexes } = require('./src/scripts/migrate-perf-indexes');
    await migratePerfIndexes();
    const { ensureBranchIsolationColumns } = require('./src/scripts/migrate-branch-isolation');
    await ensureBranchIsolationColumns();
    await ensureLaunchScreenColumns();
  } catch (migErr) {
    console.warn('[DB Auto-Migration] Warning during startup table check:', migErr.message);
  }
  try {
    const { ensureR2BucketCors } = require('./src/services/r2Service');
    ensureR2BucketCors();
  } catch (corsErr) {
    // Non-fatal
  }
  app.listen(env.port, () => {
    console.log(`🚀 [NPGrand API] Server running on http://localhost:${env.port}`);
    console.log(`📁 Static uploads served at http://localhost:${env.port}/uploads`);
  });
}

startServer();

module.exports = app;

