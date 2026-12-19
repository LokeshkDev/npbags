import { cache } from 'react';
import { DEMO_SETTINGS, DEMO_DELIVERY, DEMO_CMS_SECTIONS, DEMO_PRODUCTS, DEMO_CATEGORIES } from './demo-data';

const API_BASE = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:5000/api';

async function safeFetch(endpoint, options = {}, fallback = null) {
  let timeoutId = null;
  try {
    const url = `${API_BASE}${endpoint}`;
    const method = String(options.method || 'GET').toUpperCase();
    const hasAuth = Boolean(options.headers && (options.headers.Authorization || options.headers.authorization));
    const { revalidateSeconds, tags, ...fetchOptions } = options;

    const cacheConfig =
      method !== 'GET' || hasAuth || fetchOptions.cache === 'no-store'
        ? { cache: 'no-store' }
        : typeof revalidateSeconds === 'number' && revalidateSeconds > 0
          ? { next: { revalidate: revalidateSeconds, ...(Array.isArray(tags) && tags.length > 0 ? { tags } : {}) } }
          : { cache: 'no-store' };

    // Prevent slow origin spikes from hanging SSR or stalling browser auth/save buttons
    let signal = fetchOptions.signal;
    if (!signal && typeof AbortController !== 'undefined') {
      const controller = new AbortController();
      const timeoutMs = typeof window === 'undefined'
        ? 4500
        : (endpoint.startsWith('/auth/') ? 12000 : (method === 'GET' ? 15000 : 25000));
      timeoutId = setTimeout(() => controller.abort(), timeoutMs);
      signal = controller.signal;
    }

    const res = await fetch(url, {
      ...fetchOptions,
      ...cacheConfig,
      ...(signal ? { signal } : {}),
      headers: {
        'Content-Type': 'application/json',
        ...(fetchOptions.headers || {})
      }
    });

    if (!res.ok) {
      if (fallback !== null) return fallback;
      const errorData = await res.json().catch(() => ({}));
      const error = new Error(errorData.message || `Request failed with status ${res.status}`);
      error.status = res.status;
      throw error;
    }

    const data = await res.json();
    return data.data !== undefined ? data.data : data;
  } catch (error) {
    if (fallback !== null) return fallback;
    if (error && error.name === 'AbortError') {
      throw new Error(
        endpoint.startsWith('/auth/')
          ? 'Login request timed out. Please check your connection and try again.'
          : 'Request timed out. The server took too long to respond — please try again.'
      );
    }
    throw error;
  } finally {
    if (timeoutId) clearTimeout(timeoutId);
  }
}

export const getCMSSections = cache(async () => {
  return safeFetch('/cms/sections', { revalidateSeconds: 15, tags: ['cms'] }, DEMO_CMS_SECTIONS);
});

export async function getDeliverySettings(options = {}) {
  return safeFetch('/cms/delivery-settings', { cache: 'no-store', ...options }, DEMO_DELIVERY);
}

export async function getStoreSettings() {
  return safeFetch('/settings', { revalidateSeconds: 15, tags: ['settings'] }, DEMO_SETTINGS);
}

export async function getProducts(params = {}) {
  const finalParams = { ...params };
  if (!finalParams.view) finalParams.view = 'summary';
  const query = new URLSearchParams(finalParams).toString();
  const endpoint = `/products${query ? `?${query}` : ''}`;
  const fallback = { products: [], pagination: { total: 0, page: 1, limit: 24, pages: 1 } };
  return safeFetch(endpoint, { revalidateSeconds: 15, tags: ['products'] }, fallback);
}

export async function getProductByIdOrSlug(idOrSlug) {
  return safeFetch(`/products/${idOrSlug}`, { revalidateSeconds: 15, tags: ['products'] }, null);
}

export async function getCategories(params = {}) {
  const query = new URLSearchParams(params).toString();
  const endpoint = `/categories${query ? `?${query}` : ''}`;
  return safeFetch(endpoint, { revalidateSeconds: 15, tags: ['categories'] }, DEMO_CATEGORIES);
}

export async function getBanners() {
  return safeFetch('/banners', { revalidateSeconds: 15, tags: ['banners'] }, []);
}

export async function createOrder(orderData, token = null) {
  const headers = {};
  if (token) headers['Authorization'] = `Bearer ${token}`;
  return safeFetch('/orders', {
    method: 'POST',
    body: JSON.stringify(orderData),
    headers
  });
}

export async function createRazorpayPayment(orderData, token = null) {
  const headers = {};
  if (token) headers['Authorization'] = `Bearer ${token}`;
  return safeFetch('/orders/razorpay/create', {
    method: 'POST',
    body: JSON.stringify(orderData),
    headers
  });
}

export async function verifyRazorpayPayment(paymentData, token = null) {
  const headers = {};
  if (token) headers['Authorization'] = `Bearer ${token}`;
  return safeFetch('/orders/razorpay/verify', {
    method: 'POST',
    body: JSON.stringify(paymentData),
    headers
  });
}

export async function cancelRazorpayPayment(orderNumber, token = null, reason = 'Payment cancelled by customer', outcome = 'cancelled') {
  const headers = {};
  if (token) headers['Authorization'] = `Bearer ${token}`;
  return safeFetch('/orders/razorpay/cancel', {
    method: 'POST',
    body: JSON.stringify({ order_number: orderNumber, reason, outcome }),
    headers
  });
}

export async function cancelCustomerOrder(identifier, token, reason = 'Cancelled by customer') {
  return safeFetch(`/orders/${encodeURIComponent(identifier)}/cancel`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`
    },
    body: JSON.stringify({ reason })
  });
}

export async function getOrderDetails(identifier) {
  return safeFetch(`/orders/${encodeURIComponent(identifier)}`);
}

export async function validateCoupon(code, subtotal) {
  return safeFetch('/orders/validate-coupon', {
    method: 'POST',
    body: JSON.stringify({ code, subtotal })
  });
}

export async function submitContact(data) {
  return safeFetch('/contact/message', {
    method: 'POST',
    body: JSON.stringify(data)
  });
}

export async function subscribeNewsletter(contact) {
  const isPhone = /^[0-9+ -]{7,16}$/.test(String(contact || '').trim());
  return safeFetch('/contact/newsletter', {
    method: 'POST',
    body: JSON.stringify(isPhone ? { phone: String(contact).trim(), whatsapp_number: String(contact).trim() } : { email: String(contact).trim() })
  });
}

export async function loginUser(email, password, recaptchaToken = '') {
  return safeFetch('/auth/login', {
    method: 'POST',
    body: JSON.stringify({
      email,
      password,
      ...(recaptchaToken ? { recaptcha_token: recaptchaToken } : {})
    })
  });
}

export async function registerUser(userData) {
  return safeFetch('/auth/register', {
    method: 'POST',
    body: JSON.stringify(userData)
  });
}

export async function getMyProfile(token) {
  return safeFetch('/auth/me', {
    headers: { Authorization: `Bearer ${token}` }
  });
}

export async function updateMyProfile(data, token) {
  return safeFetch('/auth/me', {
    method: 'PUT',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`
    },
    body: JSON.stringify(data)
  });
}

export async function getMyOrders(token) {
  return safeFetch('/orders/my-orders', {
    headers: { Authorization: `Bearer ${token}` }
  });
}

export async function getUserAddresses(token) {
  return safeFetch('/auth/addresses', {
    headers: { Authorization: `Bearer ${token}` }
  });
}

export async function saveUserAddress(data, token) {
  return safeFetch('/auth/addresses', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`
    },
    body: JSON.stringify(data)
  });
}

