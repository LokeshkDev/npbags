import { compressImageFile } from './imageCapture.js';

const API_BASE = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:5000/api';

// In-flight GET deduplication & short-TTL response cache so switching admin tabs
// reuses shared reference data (categories, brands, branches, settings) instantaneously
const inflightGetRequests = new Map();
const responseCache = new Map();
const SESSION_CACHE_PREFIX = 'np_adm_c:';
const SESSION_CACHE_MAX_LEN = 500000;
const STALE_CACHE_WINDOW_MS = 5 * 60 * 1000;
const BG_REVALIDATE_AFTER_MS = 6000;
const lastPrefetchedAt = new Map();

const CACHE_TTL_BY_PREFIX = [
  ['/admin/stats/analytics', 45000],
  ['/admin/stats/telemetry-bills', 30000],
  ['/admin/stats', 45000],
  ['/admin/dashboard/aging', 60000],
  ['/admin/orders', 25000],
  ['/admin/products', 45000],
  ['/products', 45000],
  ['/categories', 90000],
  ['/admin/brands', 90000],
  ['/brands', 90000],
  ['/admin/branches', 90000],
  ['/admin/vendors', 45000],
  ['/admin/purchase-bills/outstanding', 30000],
  ['/admin/purchase-bills', 30000],
  ['/admin/inventory', 30000],
  ['/admin/barcodes', 45000],
  ['/admin/customers', 45000],
  ['/admin/salespersons', 45000],
  ['/admin/audit-logs', 30000],
  ['/admin/coupons', 60000],
  ['/admin/banners', 60000],
  ['/admin/blogs', 60000],
  ['/admin/cms/delivery-settings', 90000],
  ['/admin/cms/sections', 90000],
  ['/admin/settings', 90000],
  ['/admin/label-settings', 90000],
  ['/admin/launch-screen', 45000],
  ['/admin/messages', 45000],
  ['/admin/subscribers', 45000],
  ['/admin/held-bills', 15000],
  ['/admin/media', 30000]
];

function readSessionCache(cacheKey) {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.sessionStorage.getItem(`${SESSION_CACHE_PREFIX}${cacheKey}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed.ts !== 'number') return null;
    return parsed;
  } catch (_) {
    return null;
  }
}

function writeSessionCache(cacheKey, value) {
  if (typeof window === 'undefined') return;
  try {
    const payload = JSON.stringify({ ts: Date.now(), value });
    if (payload.length > SESSION_CACHE_MAX_LEN) return;
    window.sessionStorage.setItem(`${SESSION_CACHE_PREFIX}${cacheKey}`, payload);
  } catch (_) {
    // Evict older cached entries if storage quota is tight
    try {
      const keysToRemove = [];
      for (let i = 0; i < window.sessionStorage.length; i++) {
        const k = window.sessionStorage.key(i);
        if (k && k.startsWith(SESSION_CACHE_PREFIX)) keysToRemove.push(k);
      }
      for (let i = 0; i < Math.ceil(keysToRemove.length / 2); i++) {
        window.sessionStorage.removeItem(keysToRemove[i]);
      }
      const payload = JSON.stringify({ ts: Date.now(), value });
      if (payload.length <= SESSION_CACHE_MAX_LEN) {
        window.sessionStorage.setItem(`${SESSION_CACHE_PREFIX}${cacheKey}`, payload);
      }
    } catch (__) {}
  }
}

function invalidateSessionCachePrefix(prefix = '') {
  if (typeof window === 'undefined') return;
  try {
    const toDelete = [];
    for (let i = 0; i < window.sessionStorage.length; i++) {
      const k = window.sessionStorage.key(i);
      if (k && k.startsWith(SESSION_CACHE_PREFIX)) {
        if (!prefix || k.includes(prefix)) toDelete.push(k);
      }
    }
    for (const k of toDelete) {
      window.sessionStorage.removeItem(k);
    }
  } catch (_) {}
}

function invalidateMutationCaches(endpoint = '') {
  const clearGroup = (prefixes) => {
    for (const p of prefixes) {
      invalidateAdminApiCache(p);
      invalidateSessionCachePrefix(p);
    }
  };

  if (endpoint.includes('/categor')) {
    clearGroup(['/categories', '/admin/media', '/products', '/admin/products']);
  } else if (endpoint.includes('/brand')) {
    clearGroup(['/brands', '/admin/brands', '/products', '/admin/products']);
  } else if (endpoint.includes('/branch')) {
    clearGroup(['/branches', '/admin/branches', '/products', '/admin/products', '/admin/inventory', '/admin/stats', '/admin/vendors']);
  } else if (endpoint.includes('/launch-screen')) {
    clearGroup(['/admin/launch-screen', '/settings']);
  } else if (endpoint.includes('/label-settings')) {
    clearGroup(['/admin/label-settings', '/settings']);
  } else if (endpoint.includes('/settings')) {
    clearGroup(['/settings', '/admin/settings', '/admin/launch-screen', '/admin/label-settings']);
  } else if (endpoint.includes('/delivery-settings')) {
    clearGroup(['/admin/cms/delivery-settings', '/admin/cms']);
  } else if (endpoint.includes('/cms') || endpoint.includes('/media') || endpoint.includes('/banner') || endpoint.includes('/blog')) {
    clearGroup(['/admin/cms', '/admin/media', '/admin/banners', '/admin/blogs']);
  } else if (endpoint.includes('/coupon')) {
    clearGroup(['/admin/coupons']);
  } else if (endpoint.includes('/order') || endpoint.includes('/pos/')) {
    clearGroup(['/admin/orders', '/admin/stats', '/admin/dashboard', '/admin/inventory', '/products', '/admin/products', '/admin/branches', '/admin/salespersons', '/admin/held-bills', '/admin/audit-logs']);
  } else if (endpoint.includes('/held-bill')) {
    clearGroup(['/admin/held-bills', '/admin/orders']);
  } else if (endpoint.includes('/vendor') || endpoint.includes('/purchase-bill')) {
    clearGroup(['/admin/vendors', '/admin/purchase-bills', '/products', '/admin/products', '/admin/inventory', '/admin/barcodes', '/admin/stats', '/admin/audit-logs']);
  } else if (endpoint.includes('/barcode')) {
    clearGroup(['/admin/barcodes', '/products', '/admin/products', '/admin/inventory']);
  } else if (endpoint.includes('/inventory')) {
    clearGroup(['/admin/inventory', '/products', '/admin/products', '/admin/stats', '/admin/dashboard', '/admin/audit-logs']);
  } else if (endpoint.includes('/product')) {
    clearGroup(['/products', '/admin/products', '/categories', '/brands', '/admin/brands', '/admin/media', '/admin/inventory', '/admin/barcodes', '/admin/stats', '/admin/dashboard', '/admin/vendors', '/admin/audit-logs']);
  } else if (endpoint.includes('/customer')) {
    clearGroup(['/admin/customers', '/admin/orders']);
  } else if (endpoint.includes('/salesperson')) {
    clearGroup(['/admin/salespersons', '/admin/stats', '/admin/audit-logs']);
  } else {
    clearGroup(['']);
  }
}

function getEndpointTtl(endpoint) {
  for (const [prefix, ttl] of CACHE_TTL_BY_PREFIX) {
    if (endpoint === prefix || endpoint.startsWith(`${prefix}?`)) {
      return ttl;
    }
  }
  return 0;
}

export function invalidateAdminApiCache(prefix = null) {
  if (!prefix) {
    responseCache.clear();
    return;
  }
  for (const key of responseCache.keys()) {
    if (key.includes(prefix)) responseCache.delete(key);
  }
}

export function getAdminToken() {
  if (typeof window === 'undefined') return null;
  return localStorage.getItem('npgrand_admin_token');
}

export function setAdminToken(token) {
  if (typeof window !== 'undefined') {
    localStorage.setItem('npgrand_admin_token', token);
    // Persistent 10-year cookie so admin stays signed in until explicit logout
    document.cookie = `npgrand_admin_token=${token}; path=/; max-age=315360000; SameSite=Lax`;
  }
}

export function syncAdminTokenCookie() {
  if (typeof window === 'undefined') return;
  try {
    const token = localStorage.getItem('npgrand_admin_token');
    if (token && !document.cookie.includes('npgrand_admin_token=')) {
      document.cookie = `npgrand_admin_token=${token}; path=/; max-age=315360000; SameSite=Lax`;
    }
  } catch (_) {}
}

export function removeAdminToken() {
  if (typeof window !== 'undefined') {
    localStorage.removeItem('npgrand_admin_token');
    localStorage.removeItem('npgrand_admin_user');
    document.cookie = 'npgrand_admin_token=; path=/; max-age=0; SameSite=Lax';
    responseCache.clear();
  }
}

async function adminFetch(endpoint, options = {}) {
  const token = getAdminToken();
  const method = String(options.method || 'GET').toUpperCase();
  const headers = {
    ...(options.headers || {})
  };

  // Only set application/json if not sending FormData
  if (!(options.body instanceof FormData)) {
    headers['Content-Type'] = 'application/json';
  }

  if (token) {
    headers['Authorization'] = `Bearer ${token}`;
  }

  // Invalidate cached data automatically on any mutation
  if (method !== 'GET') {
    invalidateMutationCaches(endpoint);
  }

  const cacheTtl = method === 'GET' && !options.signal && !options.bypassCache ? getEndpointTtl(endpoint) : 0;
  const cacheKey = `${token || 'anon'}:${endpoint}`;

  const runNetworkFetch = async () => {
    const { bypassCache: _bc, ...fetchOpts } = options;

    // Ensure any multipart FormData image upload is compressed below 850KB
    // so reverse proxies (Nginx default 1MB limit) never return 413 without CORS headers.
    if (fetchOpts.body instanceof FormData && typeof document !== 'undefined') {
      const preparedForm = new FormData();
      let didModify = false;
      for (const [key, val] of fetchOpts.body.entries()) {
        if (typeof File !== 'undefined' && val instanceof File && val.type?.startsWith('image/') && val.size > 850 * 1024) {
          const compressed = await compressImageFile(val, { maxBytes: 850 * 1024 });
          preparedForm.append(key, compressed, compressed.name || val.name);
          didModify = true;
        } else {
          preparedForm.append(key, val);
        }
      }
      if (didModify) {
        fetchOpts.body = preparedForm;
      }
    }

    const timeoutMs = endpoint.includes('/auth/')
      ? 12000
      : (method === 'GET' ? 15000 : 30000);
    const hasExternalSignal = Boolean(fetchOpts.signal);
    const controller = !hasExternalSignal && typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timeoutTimer = controller ? setTimeout(() => controller.abort(), timeoutMs) : null;

    let res;
    try {
      res = await fetch(`${API_BASE}${endpoint}`, {
        cache: 'no-store',
        ...fetchOpts,
        ...(controller ? { signal: controller.signal } : {}),
        headers
      });
    } catch (fetchErr) {
      if (fetchErr && fetchErr.name === 'AbortError') {
        throw new Error(
          endpoint.includes('/auth/')
            ? 'Login request timed out. Please check your connection and try again.'
            : 'Request timed out. The server took too long to respond — please try again.'
        );
      }
      throw fetchErr;
    } finally {
      if (timeoutTimer) clearTimeout(timeoutTimer);
    }

    const data = await res.json().catch(() => ({}));

    if (!res.ok) {
      if (res.status === 401 && typeof window !== 'undefined') {
        removeAdminToken();
        invalidateSessionCachePrefix('');
        responseCache.clear();
        if (!window.location.pathname.startsWith('/login')) {
          window.location.href = '/login';
        }
      }
      throw new Error(data.message || `Request failed with status ${res.status}`);
    }

    const result = data.data !== undefined ? data.data : data;
    if (method !== 'GET') {
      invalidateMutationCaches(endpoint);
    } else if (cacheTtl > 0) {
      responseCache.set(cacheKey, { ts: Date.now(), value: result });
      writeSessionCache(cacheKey, result);
    }
    return result;
  };

  if (cacheTtl > 0) {
    let cached = responseCache.get(cacheKey);
    if (!cached) {
      const persisted = readSessionCache(cacheKey);
      if (persisted) {
        cached = persisted;
        responseCache.set(cacheKey, persisted);
      }
    }

    if (cached) {
      const age = Date.now() - cached.ts;
      if (age < cacheTtl || age < STALE_CACHE_WINDOW_MS) {
        if (age > BG_REVALIDATE_AFTER_MS && !inflightGetRequests.has(cacheKey)) {
          const bgPromise = runNetworkFetch().catch(() => null);
          inflightGetRequests.set(cacheKey, bgPromise);
          bgPromise.finally(() => {
            if (inflightGetRequests.get(cacheKey) === bgPromise) {
              inflightGetRequests.delete(cacheKey);
            }
          });
        }
        return cached.value;
      }
    }
  }

  const dedupKey = method === 'GET' && !options.signal ? cacheKey : null;
  if (dedupKey && inflightGetRequests.has(dedupKey)) {
    return inflightGetRequests.get(dedupKey);
  }

  const execPromise = runNetworkFetch();

  if (dedupKey) {
    inflightGetRequests.set(dedupKey, execPromise);
    execPromise.finally(() => {
      if (inflightGetRequests.get(dedupKey) === execPromise) {
        inflightGetRequests.delete(dedupKey);
      }
    });
  }

  return execPromise;
}

// Authentication
export async function loginAdmin(email, password, recaptchaToken = '') {
  return adminFetch('/auth/admin/login', {
    method: 'POST',
    body: JSON.stringify({
      email,
      password,
      ...(recaptchaToken ? { recaptcha_token: recaptchaToken } : {})
    })
  });
}

// Stats & Analytics
export async function getAdminStats() {
  return adminFetch('/admin/stats');
}

export async function getAdminDashboardAnalytics(params = {}) {
  const query = new URLSearchParams(params).toString();
  return adminFetch(`/admin/stats/analytics${query ? `?${query}` : ''}`);
}

export async function getAdminTelemetryBucketBills(params = {}, fetchOptions = {}) {
  const query = new URLSearchParams(params).toString();
  return adminFetch(`/admin/stats/telemetry-bills${query ? `?${query}` : ''}`, fetchOptions);
}

// Products
export async function getAdminProducts(params = {}, fetchOptions = {}) {
  const query = new URLSearchParams({ status: 'all', view: 'summary', ...params }).toString();
  return adminFetch(`/products${query ? `?${query}` : ''}`, fetchOptions);
}

export async function getAdminProductById(id) {
  return adminFetch(`/admin/products/${id}`);
}


export async function createAdminProduct(formData) {
  return adminFetch('/admin/products', {
    method: 'POST',
    body: formData
  });
}

export async function updateAdminProduct(id, formData) {
  return adminFetch(`/admin/products/${id}`, {
    method: 'PUT',
    body: formData
  });
}

export async function deleteAdminProduct(id) {
  return adminFetch(`/admin/products/${id}`, {
    method: 'DELETE'
  });
}

export async function duplicateAdminProduct(id) {
  return adminFetch(`/admin/products/${id}/duplicate`, {
    method: 'POST'
  });
}

export async function deleteProductImage(productId, imageId) {
  return adminFetch(`/admin/products/${productId}/images/${imageId}`, {
    method: 'DELETE'
  });
}

export async function replaceProductImage(productId, imageId, formData) {
  return adminFetch(`/admin/products/${productId}/images/${imageId}/replace`, {
    method: 'PUT',
    body: formData
  });
}

export async function setPrimaryProductImage(productId, imageId) {
  return adminFetch(`/admin/products/${productId}/images/${imageId}/primary`, {
    method: 'PUT'
  });
}

export async function uploadProductGalleryImage(productId, formData) {
  return adminFetch(`/admin/products/${productId}/images`, {
    method: 'POST',
    body: formData
  });
}

// Categories
export async function getAdminCategories() {
  return adminFetch('/categories?include_inactive=1');
}

export async function createAdminCategory(formData) {
  return adminFetch('/admin/categories', {
    method: 'POST',
    body: formData
  });
}

export async function updateAdminCategory(id, formData) {
  return adminFetch(`/admin/categories/${id}`, {
    method: 'PUT',
    body: formData
  });
}

export async function updateCategoryBanner(categoryId, bannerUrl, bannerLink) {
  const formData = new FormData();
  if (bannerUrl !== undefined) formData.append('banner_image', bannerUrl || '');
  if (bannerLink !== undefined) formData.append('banner_link', bannerLink || '');
  return adminFetch(`/admin/categories/${categoryId}`, {
    method: 'PUT',
    body: formData
  });
}

export async function deleteAdminCategory(id) {
  return adminFetch(`/admin/categories/${id}`, {
    method: 'DELETE'
  });
}

// Brands
export async function getAdminBrands() {
  try {
    return await adminFetch('/admin/brands');
  } catch (err) {
    try {
      return await adminFetch('/brands');
    } catch (_) {
      throw err;
    }
  }
}

export async function createAdminBrand(data) {
  return adminFetch('/admin/brands', {
    method: 'POST',
    body: JSON.stringify(data)
  });
}

export async function updateAdminBrand(id, data) {
  return adminFetch(`/admin/brands/${id}`, {
    method: 'PUT',
    body: JSON.stringify(data)
  });
}

export async function deleteAdminBrand(id) {
  return adminFetch(`/admin/brands/${id}`, {
    method: 'DELETE'
  });
}

// Orders
export async function getAdminOrders(params = {}, fetchOptions = {}) {
  const query = new URLSearchParams(params).toString();
  return adminFetch(`/admin/orders${query ? `?${query}` : ''}`, fetchOptions);
}

export async function updateOrderStatus(id, statusData) {
  return adminFetch(`/admin/orders/${id}/status`, {
    method: 'PUT',
    body: JSON.stringify(statusData)
  });
}

export async function deleteAdminOrder(id, restock = true) {
  return adminFetch(`/admin/orders/${id}?restock=${restock}`, {
    method: 'DELETE'
  });
}

export async function updateAdminPOSOrderItems(id, data) {
  return adminFetch(`/admin/orders/${id}/pos-items`, {
    method: 'PUT',
    body: JSON.stringify(data)
  });
}

// CMS & Homepage Sections (NEW)
export async function getAdminCMSSections() {
  return adminFetch('/admin/cms/sections');
}

export async function reorderAdminCMSSections(order) {
  return adminFetch('/admin/cms/sections-reorder', {
    method: 'PUT',
    body: JSON.stringify({ order })
  });
}

export async function updateAdminCMSSection(sectionKey, data) {
  return adminFetch(`/admin/cms/sections/${sectionKey}`, {
    method: 'PUT',
    body: JSON.stringify(data)
  });
}

export async function uploadCMSMedia(formData) {
  return adminFetch('/admin/cms/upload', {
    method: 'POST',
    body: formData
  });
}

// Delivery Settings
export async function getAdminDeliverySettings() {
  return adminFetch('/admin/cms/delivery-settings');
}

export async function updateAdminDeliverySettings(data) {
  return adminFetch('/admin/cms/delivery-settings', {
    method: 'PUT',
    body: JSON.stringify(data)
  });
}

// Banners
export async function getAdminBanners() {
  return adminFetch('/admin/banners');
}

export async function createAdminBanner(formData) {
  return adminFetch('/admin/banners', {
    method: 'POST',
    body: formData
  });
}

export async function updateAdminBanner(id, formData) {
  return adminFetch(`/admin/banners/${id}`, {
    method: 'PUT',
    body: formData
  });
}

export async function deleteAdminBanner(id) {
  return adminFetch(`/admin/banners/${id}`, {
    method: 'DELETE'
  });
}

// Coupons
export async function getAdminCoupons() {
  return adminFetch('/admin/coupons');
}

export async function createAdminCoupon(data) {
  return adminFetch('/admin/coupons', {
    method: 'POST',
    body: JSON.stringify(data)
  });
}

export async function updateAdminCoupon(id, data) {
  return adminFetch(`/admin/coupons/${id}`, {
    method: 'PUT',
    body: JSON.stringify(data)
  });
}

export async function deleteAdminCoupon(id) {
  return adminFetch(`/admin/coupons/${id}`, {
    method: 'DELETE'
  });
}

// Blogs
export async function getAdminBlogs() {
  return adminFetch('/admin/blogs');
}

export async function createAdminBlog(formData) {
  return adminFetch('/admin/blogs', {
    method: 'POST',
    body: formData
  });
}

export async function updateAdminBlog(id, formData) {
  return adminFetch(`/admin/blogs/${id}`, {
    method: 'PUT',
    body: formData
  });
}

export async function deleteAdminBlog(id) {
  return adminFetch(`/admin/blogs/${id}`, {
    method: 'DELETE'
  });
}

// Messages & Newsletter
export async function getAdminMessages() {
  return adminFetch('/admin/messages');
}

export async function getAdminSubscribers() {
  return adminFetch('/admin/subscribers');
}

// Store Settings
export async function getAdminStoreSettings() {
  return adminFetch('/admin/settings');
}

export async function updateAdminStoreSettings(formData) {
  return adminFetch('/admin/settings', {
    method: 'PUT',
    body: formData
  });
}

// Customers & Registered Users
export async function getAdminCustomers(search = '', fetchOptions = {}) {
  const query = search ? `?search=${encodeURIComponent(search)}` : '';
  return adminFetch(`/admin/customers${query}`, fetchOptions);
}

export async function getAdminCustomerById(id) {
  return adminFetch(`/admin/customers/${id}`);
}

export async function createAdminCustomer(data) {
  return adminFetch('/admin/customers', {
    method: 'POST',
    body: JSON.stringify(data)
  });
}

export async function updateAdminCustomer(id, data) {
  return adminFetch(`/admin/customers/${id}`, {
    method: 'PUT',
    body: JSON.stringify(data)
  });
}

export async function deleteAdminCustomer(id) {
  return adminFetch(`/admin/customers/${id}`, {
    method: 'DELETE'
  });
}

export async function resetAdminCustomerPassword(id, newPassword) {
  return adminFetch(`/admin/customers/${id}/reset-password`, {
    method: 'POST',
    body: JSON.stringify({ new_password: newPassword })
  });
}

// Barcodes & Label Generation
export async function getProductBarcodes(productId) {
  return adminFetch(`/admin/products/${productId}/barcodes`);
}

export async function generateProductBarcodes(productId, data = {}) {
  return adminFetch(`/admin/products/${productId}/barcodes/generate`, {
    method: 'POST',
    body: JSON.stringify(data)
  });
}

export async function regeneratePurchaseBillBarcodes(billId, data = {}) {
  return adminFetch(`/admin/purchase-bills/${billId}/barcodes/generate`, {
    method: 'POST',
    body: JSON.stringify(data)
  });
}

export async function lookupBarcode(code, branchId = null) {
  const branchParam = branchId ? `&branch_id=${encodeURIComponent(branchId)}` : '';
  return adminFetch(`/admin/barcodes/lookup?code=${encodeURIComponent(code)}${branchParam}`);
}

export async function scanPurchaseBarcode(code, branchId = null) {
  const branchParam = branchId ? `&branch_id=${encodeURIComponent(branchId)}` : '';
  return adminFetch(`/admin/purchase-bills/scan?code=${encodeURIComponent(code)}${branchParam}`);
}

export async function createProductFromScan(data) {
  return adminFetch('/admin/purchase-bills/scan/new-product', {
    method: 'POST',
    body: JSON.stringify(data)
  });
}

export async function applyScannedStock(data) {
  return adminFetch('/admin/purchase-bills/scan/apply-stock', {
    method: 'POST',
    body: JSON.stringify(data)
  });
}

export async function deactivateBarcode(id) {
  return adminFetch(`/admin/barcodes/${id}/deactivate`, {
    method: 'PUT'
  });
}

export async function deleteBarcode(id) {
  return adminFetch(`/admin/barcodes/${id}`, {
    method: 'DELETE'
  });
}

export async function getAdminProductPurchaseRateHistory(id) {
  return adminFetch(`/admin/products/${id}/purchase-rate-history`);
}

// POS Billing Counter
export async function createAdminPOSOrder(data) {
  return adminFetch('/admin/pos/orders', {
    method: 'POST',
    body: JSON.stringify(data)
  });
}

export async function processAdminOrderReturn(orderId, data) {
  return adminFetch(`/admin/orders/${orderId}/return`, {
    method: 'POST',
    body: JSON.stringify(data)
  });
}

// Inventory Tracking & Audit Trail
export async function getAdminInventoryTransactions(params = {}) {
  const query = new URLSearchParams(params).toString();
  return adminFetch(`/admin/inventory/transactions${query ? '?' + query : ''}`);
}

export async function getAdminVariantStock(params = {}) {
  const query = new URLSearchParams(params).toString();
  return adminFetch(`/admin/inventory/variants${query ? '?' + query : ''}`);
}

export async function adjustAdminVariantStock(data) {
  return adminFetch('/admin/inventory/variants/stock', {
    method: 'PUT',
    body: JSON.stringify(data)
  });
}

export async function getAdminAllBarcodes(params = {}, fetchOptions = {}) {
  const query = new URLSearchParams(params).toString();
  return adminFetch(`/admin/barcodes${query ? '?' + query : ''}`, fetchOptions);
}

export async function lookupCustomerByPhone(phone) {
  return adminFetch(`/admin/customers/lookup?phone=${encodeURIComponent(phone)}`);
}

// Vendors & Suppliers
export async function getAdminVendors(params = {}) {
  const query = new URLSearchParams(params).toString();
  return adminFetch(`/admin/vendors${query ? `?${query}` : ''}`);
}

export async function getAdminVendorById(id) {
  return adminFetch(`/admin/vendors/${id}`);
}

export async function createAdminVendor(data) {
  return adminFetch('/admin/vendors', {
    method: 'POST',
    body: JSON.stringify(data)
  });
}

export async function updateAdminVendor(id, data) {
  return adminFetch(`/admin/vendors/${id}`, {
    method: 'PUT',
    body: JSON.stringify(data)
  });
}

export async function deleteAdminVendor(id) {
  return adminFetch(`/admin/vendors/${id}`, {
    method: 'DELETE'
  });
}

export async function getAdminVendorPurchaseHistory(id) {
  return adminFetch(`/admin/vendors/${id}/purchase-history`);
}

export async function recordAdminVendorPayment(id, data) {
  return adminFetch(`/admin/vendors/${id}/payments`, {
    method: 'POST',
    body: JSON.stringify(data)
  });
}

export async function updateAdminPurchaseBillPayment(id, data) {
  return adminFetch(`/admin/purchase-bill-payments/${id}`, {
    method: 'PUT',
    body: JSON.stringify(data)
  });
}

export async function deleteAdminPurchaseBillPayment(id) {
  return adminFetch(`/admin/purchase-bill-payments/${id}`, {
    method: 'DELETE'
  });
}

// Purchase Bills
export async function getAdminPurchaseBills(params = {}) {
  const query = new URLSearchParams(params).toString();
  return adminFetch(`/admin/purchase-bills${query ? `?${query}` : ''}`);
}

export async function getAdminOutstandingPurchaseBills(params = {}) {
  const query = new URLSearchParams(params).toString();
  return adminFetch(`/admin/purchase-bills/outstanding${query ? `?${query}` : ''}`);
}

export async function getAdminPurchaseBillById(id) {
  return adminFetch(`/admin/purchase-bills/${id}`);
}

export async function getAdminPurchaseBillBarcodes(id) {
  return adminFetch(`/admin/purchase-bills/${id}/barcodes`);
}

export async function getNextPurchaseBillNumber() {
  return adminFetch('/admin/purchase-bills/next-number');
}

export async function createAdminPurchaseBill(data) {
  return adminFetch('/admin/purchase-bills', {
    method: 'POST',
    body: JSON.stringify(data)
  });
}

export async function updateAdminPurchaseBill(id, data) {
  return adminFetch(`/admin/purchase-bills/${id}`, {
    method: 'PUT',
    body: JSON.stringify(data)
  });
}

export async function confirmAdminPurchaseBill(id) {
  return adminFetch(`/admin/purchase-bills/${id}/confirm`, {
    method: 'POST'
  });
}

export async function addAdminPurchaseBillPayment(id, data) {
  return adminFetch(`/admin/purchase-bills/${id}/payments`, {
    method: 'POST',
    body: JSON.stringify(data)
  });
}

export async function deleteAdminPurchaseBill(id) {
  return adminFetch(`/admin/purchase-bills/${id}`, {
    method: 'DELETE'
  });
}

// POS Billing Hold / Resume
export async function getHeldBills(params = {}) {
  const query = new URLSearchParams(params).toString();
  return adminFetch(`/admin/held-bills${query ? `?${query}` : ''}`);
}

export async function getHeldBillById(id) {
  return adminFetch(`/admin/held-bills/${id}`);
}

export async function holdBill(data) {
  return adminFetch('/admin/held-bills', {
    method: 'POST',
    body: JSON.stringify(data)
  });
}

export async function updateHeldBill(id, data) {
  return adminFetch(`/admin/held-bills/${id}`, {
    method: 'PUT',
    body: JSON.stringify(data)
  });
}

export async function completeHeldBill(id, data = {}) {
  return adminFetch(`/admin/held-bills/${id}/complete`, {
    method: 'POST',
    body: JSON.stringify(data)
  });
}

export async function cancelHeldBill(id) {
  return adminFetch(`/admin/held-bills/${id}`, {
    method: 'DELETE'
  });
}

// Sales Persons / Staff
export async function getAdminSalespersons(params = {}) {
  const query = new URLSearchParams(params).toString();
  return adminFetch(`/admin/salespersons${query ? '?' + query : ''}`);
}

export async function getAdminSalespersonReport(params = {}) {
  const query = new URLSearchParams(params).toString();
  return adminFetch(`/admin/salespersons/report${query ? '?' + query : ''}`);
}

export async function createAdminSalesperson(data) {
  return adminFetch('/admin/salespersons', {
    method: 'POST',
    body: JSON.stringify(data)
  });
}

export async function updateAdminSalesperson(id, data) {
  return adminFetch(`/admin/salespersons/${id}`, {
    method: 'PUT',
    body: JSON.stringify(data)
  });
}

export async function deleteAdminSalesperson(id) {
  return adminFetch(`/admin/salespersons/${id}`, {
    method: 'DELETE'
  });
}

// Audit & Activity Logs
export async function getAdminAuditLogs(params = {}) {
  const query = new URLSearchParams(params).toString();
  return adminFetch(`/admin/audit-logs${query ? '?' + query : ''}`);
}

// Product Aging & Slow-Moving Stock Alerts
export async function getAdminProductAgingAlerts(params = {}) {
  const query = new URLSearchParams(params).toString();
  return adminFetch(`/admin/dashboard/aging${query ? '?' + query : ''}`);
}

// Branches & Multi-Branch Access Control
export async function getAdminBranches() {
  return adminFetch('/admin/branches');
}

export async function getAdminBranchById(id) {
  return adminFetch(`/admin/branches/${id}`);
}

export async function createAdminBranch(data) {
  return adminFetch('/admin/branches', {
    method: 'POST',
    body: JSON.stringify(data)
  });
}

export async function updateAdminBranch(id, data) {
  return adminFetch(`/admin/branches/${id}`, {
    method: 'PUT',
    body: JSON.stringify(data)
  });
}

export async function deleteAdminBranch(id) {
  return adminFetch(`/admin/branches/${id}`, {
    method: 'DELETE'
  });
}

export async function getAdminBranchUsers() {
  return adminFetch('/admin/branches/users');
}

export async function createAdminBranchUser(data) {
  return adminFetch('/admin/branches/users', {
    method: 'POST',
    body: JSON.stringify(data)
  });
}

export async function updateAdminBranchUser(id, data) {
  return adminFetch(`/admin/branches/users/${id}`, {
    method: 'PUT',
    body: JSON.stringify(data)
  });
}

export async function deleteAdminBranchUser(id) {
  return adminFetch(`/admin/branches/users/${id}`, {
    method: 'DELETE'
  });
}

// Branch Stock & Product/Category Push Distribution
export async function getAdminBranchStocks(branchId) {
  return adminFetch(`/admin/branches/${branchId}/stocks`);
}

export async function pushAdminBranchProducts(branchId, data) {
  return adminFetch(`/admin/branches/${branchId}/push-products`, {
    method: 'POST',
    body: JSON.stringify(data)
  });
}

export async function pushAdminBranchCategory(branchId, data) {
  return adminFetch(`/admin/branches/${branchId}/push-category`, {
    method: 'POST',
    body: JSON.stringify(data)
  });
}

export async function updateAdminBranchProductStock(branchId, productId, data) {
  return adminFetch(`/admin/branches/${branchId}/stocks/${productId}`, {
    method: 'PUT',
    body: JSON.stringify(data)
  });
}

export async function pushAdminStockToMainBranch(branchId, productId, data) {
  return adminFetch(`/admin/branches/${branchId}/stocks/${productId}/push-to-main`, {
    method: 'POST',
    body: JSON.stringify(data)
  });
}

export async function getAdminBranchTransferCatalog(params = {}, fetchOptions = {}) {
  const query = new URLSearchParams();
  if (params.branch_id) query.set('branch_id', params.branch_id);
  if (params.search) query.set('search', params.search);
  if (params.category_id && params.category_id !== 'all') query.set('category_id', params.category_id);
  if (params.stock_filter) query.set('stock_filter', params.stock_filter);
  const qs = query.toString();
  return adminFetch(`/admin/branches/transfer-catalog${qs ? `?${qs}` : ''}`, fetchOptions);
}

export async function transferAdminBranchStock(payload) {
  return adminFetch('/admin/branches/transfer-stock', {
    method: 'POST',
    body: JSON.stringify(payload)
  });
}

// Media Library (all uploaded images across R2 / local uploads / DB)
export async function getAdminMediaLibrary(params = {}, fetchOptions = {}) {
  const query = new URLSearchParams();
  if (params.folder && params.folder !== 'all') query.set('folder', params.folder);
  if (params.search) query.set('search', params.search);
  const qs = query.toString();
  return adminFetch(`/admin/media${qs ? `?${qs}` : ''}`, fetchOptions);
}

export async function deleteAdminMedia({ url = '', key = '' } = {}) {
  return adminFetch('/admin/media', {
    method: 'DELETE',
    body: JSON.stringify({ url, key })
  });
}

export function resolveAdminImageUrl(url) {
  if (!url || typeof url !== 'string') return '';
  if (url.startsWith('/uploads/')) {
    const origin = API_BASE.replace(/\/api\/?$/, '');
    return `${origin}${url}`;
  }
  return url;
}

let mediaProxyAvailable = true;

/**
 * Fetches an image URL as a same-origin blob ObjectURL via the authenticated backend proxy
 * so HTML5 <canvas> getImageData() can sample pixels cleanly even on remote R2 buckets.
 */
export async function fetchAdminMediaBlobUrl(url) {
  if (!url || typeof url !== 'string') return '';
  if (url.startsWith('blob:') || url.startsWith('data:')) return url;
  if (!mediaProxyAvailable) {
    const err = new Error('Media proxy endpoint unavailable');
    err.isProxyUnavailable = true;
    throw err;
  }

  const token = getAdminToken();
  const headers = token ? { Authorization: `Bearer ${token}` } : {};
  const res = await fetch(`${API_BASE}/admin/media/proxy?url=${encodeURIComponent(url)}`, {
    method: 'GET',
    headers
  });
  if (res.status === 404) {
    mediaProxyAvailable = false;
    const err = new Error('Media proxy endpoint unavailable (404)');
    err.isProxyUnavailable = true;
    throw err;
  }
  if (!res.ok) {
    throw new Error(`Image proxy error (${res.status})`);
  }
  const blob = await res.blob();
  return URL.createObjectURL(blob);
}

export function getAdminApiBase() {
  return API_BASE;
}

// Cloud TSC TE244 Print Queue (Admin -> Shop PC USB Agent)
export async function getCloudPrintStatus(agentCode = 'shop-te244') {
  const qs = agentCode ? `?agentCode=${encodeURIComponent(agentCode)}` : '';
  return adminFetch(`/admin/print-jobs/status${qs}`, { bypassCache: true });
}

export async function enqueueCloudPrintJob(payload) {
  return adminFetch('/admin/print-jobs', {
    method: 'POST',
    body: JSON.stringify(payload)
  });
}

export async function getCloudPrintJob(jobId) {
  return adminFetch(`/admin/print-jobs/${jobId}`, { bypassCache: true });
}

export async function rotateCloudPrintAgentKey(agentCode = 'shop-te244') {
  return adminFetch('/admin/print-jobs/rotate-key', {
    method: 'POST',
    body: JSON.stringify({ agentCode })
  });
}

// Barcode Label Print & Alignment Settings
export async function getAdminLabelSettings() {
  return adminFetch('/admin/label-settings');
}

export async function updateAdminLabelSettings(payload) {
  return adminFetch('/admin/label-settings', {
    method: 'PUT',
    body: JSON.stringify(payload || {})
  });
}

// Storefront Grand Launch Screen Control
export async function getAdminLaunchScreen() {
  return adminFetch('/admin/launch-screen');
}

export async function updateAdminLaunchScreen(enabled) {
  return adminFetch('/admin/launch-screen', {
    method: 'PUT',
    body: JSON.stringify({ enabled: Boolean(enabled) })
  });
}

// Prefetch admin route datasets silently on link hover / idle
const ROUTE_PREFETCH_MAP = {
  '/dashboard': ['/admin/stats/analytics?period=monthly', '/admin/dashboard/aging?minDays=60', '/admin/launch-screen', '/admin/branches'],
  '/products': ['/products?status=all&view=summary', '/categories?include_inactive=1', '/admin/brands', '/admin/vendors'],
  '/categories': ['/categories?include_inactive=1'],
  '/orders': ['/admin/orders'],
  '/pos': ['/products?status=all&view=summary&limit=500', '/admin/salespersons', '/admin/settings', '/admin/orders?limit=100'],
  '/barcodes': ['/admin/barcodes'],
  '/inventory': ['/admin/inventory/variants', '/admin/inventory/transactions'],
  '/vendors': ['/admin/vendors', '/admin/purchase-bills', '/categories?include_inactive=1'],
  '/audit-logs': ['/admin/audit-logs'],
  '/cms/sections': ['/admin/cms/sections', '/categories?include_inactive=1'],
  '/cms/delivery': ['/admin/cms/delivery-settings'],
  '/banners': ['/admin/banners'],
  '/coupons': ['/admin/coupons'],
  '/blogs': ['/admin/blogs'],
  '/customers': ['/admin/customers'],
  '/messages': ['/admin/messages', '/admin/subscribers'],
  '/branches': ['/admin/branches', '/admin/branches/users'],
  '/settings': ['/admin/settings'],
  '/salespersons': ['/admin/salespersons']
};

export function prefetchAdminRoute(href) {
  if (typeof window === 'undefined' || !href) return;
  const token = getAdminToken();
  if (!token) return;
  const basePath = String(href).split('?')[0];
  const now = Date.now();
  const prev = lastPrefetchedAt.get(basePath) || 0;
  if (now - prev < 15000) return;
  lastPrefetchedAt.set(basePath, now);

  const endpoints = ROUTE_PREFETCH_MAP[basePath];
  if (!endpoints) return;
  for (const ep of endpoints) {
    adminFetch(ep).catch(() => {});
  }
}

export function warmCoreAdminCaches() {
  if (typeof window === 'undefined') return;
  const token = getAdminToken();
  if (!token) return;
  const core = ['/admin/branches', '/categories?include_inactive=1', '/admin/brands', '/products?status=all&view=summary', '/admin/orders', '/admin/vendors'];
  core.forEach((ep, idx) => {
    setTimeout(() => {
      adminFetch(ep).catch(() => {});
    }, 150 * (idx + 1));
  });
}




