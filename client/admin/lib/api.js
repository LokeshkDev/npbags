import { compressImageFile } from './imageCapture.js';

const API_BASE = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:5000/api';

// In-flight GET deduplication & short-TTL response cache so switching admin tabs
// reuses shared reference data (categories, brands, branches, settings) instantaneously
const inflightGetRequests = new Map();
const responseCache = new Map();
const CACHE_TTL_BY_PREFIX = [
  ['/categories', 45000],
  ['/admin/brands', 45000],
  ['/brands', 45000],
  ['/admin/branches', 45000],
  ['/admin/settings', 60000],
  ['/admin/media', 20000]
];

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
    document.cookie = `npgrand_admin_token=${token}; path=/; max-age=86400; SameSite=Lax`;
  }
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

  // Invalidate cached reference data automatically on any mutation
  if (method !== 'GET') {
    if (endpoint.includes('/categor')) {
      invalidateAdminApiCache('/categories');
      invalidateAdminApiCache('/admin/media');
    } else if (endpoint.includes('/brand')) invalidateAdminApiCache('/brands');
    else if (endpoint.includes('/branch')) invalidateAdminApiCache('/branches');
    else if (endpoint.includes('/settings')) invalidateAdminApiCache('/settings');
    else if (endpoint.includes('/media') || endpoint.includes('/cms/upload') || endpoint.includes('/banner') || endpoint.includes('/blog')) {
      invalidateAdminApiCache('/admin/media');
    } else if (endpoint.includes('/product')) {
      invalidateAdminApiCache('/categories');
      invalidateAdminApiCache('/brands');
      invalidateAdminApiCache('/admin/media');
    }
  }

  const cacheTtl = method === 'GET' && !options.signal && !options.bypassCache ? getEndpointTtl(endpoint) : 0;
  const cacheKey = `${token || 'anon'}:${endpoint}`;

  if (cacheTtl > 0) {
    const cached = responseCache.get(cacheKey);
    if (cached && (Date.now() - cached.ts) < cacheTtl) {
      return cached.value;
    }
  }

  const dedupKey = method === 'GET' && !options.signal ? cacheKey : null;
  if (dedupKey && inflightGetRequests.has(dedupKey)) {
    return inflightGetRequests.get(dedupKey);
  }

  const execPromise = (async () => {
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

    const res = await fetch(`${API_BASE}${endpoint}`, {
      cache: 'no-store',
      ...fetchOpts,
      headers
    });

    const data = await res.json().catch(() => ({}));

    if (!res.ok) {
      if (res.status === 401 && typeof window !== 'undefined') {
        removeAdminToken();
        if (!window.location.pathname.startsWith('/login')) {
          window.location.href = '/login?expired=1';
        }
      }
      throw new Error(data.message || `Request failed with status ${res.status}`);
    }

    const result = data.data !== undefined ? data.data : data;
    if (cacheTtl > 0) {
      responseCache.set(cacheKey, { ts: Date.now(), value: result });
    }
    return result;
  })();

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

// Delivery Settings (NEW)
export async function getAdminDeliverySettings() {
  return adminFetch('/admin/cms/delivery-settings', { bypassCache: true });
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
  return adminFetch('/admin/coupons', { bypassCache: true });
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
  return adminFetch('/admin/label-settings', { bypassCache: true });
}

export async function updateAdminLabelSettings(payload) {
  return adminFetch('/admin/label-settings', {
    method: 'PUT',
    body: JSON.stringify(payload || {})
  });
}

// Storefront Grand Launch Screen Control
export async function getAdminLaunchScreen() {
  return adminFetch('/admin/launch-screen', { bypassCache: true });
}

export async function updateAdminLaunchScreen(enabled) {
  return adminFetch('/admin/launch-screen', {
    method: 'PUT',
    body: JSON.stringify({ enabled: Boolean(enabled) })
  });
}




