const crypto = require('crypto');
const slugify = require('slugify');
const Razorpay = require('razorpay');
const env = require('../config/env');
const { query } = require('../config/db');
const { sendSuccess, sendError } = require('../utils/response');
const { deductInventoryForOrder, restoreInventoryForOrder } = require('../utils/inventory');
const { getMainBranchId, resolveRequestBranchId, assertBranchAccess } = require('../utils/branchStock');
const { calculateOrderTax } = require('../utils/gst');
const { findOrCreateCustomer, cleanCustomerEmail } = require('../utils/customerHelper');
const { DEFAULT_PRODUCT_IMAGE } = require('../utils/productDefaults');

function isPlaceholderImageUrl(url) {
  const s = String(url || '').trim();
  return !s || s.includes('best-handbag.png') || s.includes('brand-logo.png');
}

function normText(v) {
  return String(v || '').trim().toLowerCase();
}

/**
 * Resolves the exact product variant, clean variant label, SKU, and variant-matched image.
 */
function resolveOrderVariantAndImage(item = {}, variants = [], images = []) {
  const reqVariantId = item.variant_id ? String(item.variant_id) : '';
  const reqSku = normText(item.sku);
  const reqModel = normText(item.model_name);
  const reqColor = normText(item.color || item.color_name);
  const reqSize = normText(item.size || item.size_name);
  const reqInfo = normText(item.variant_info);

  let matchedVariant = null;
  if (variants.length > 0) {
    if (reqVariantId) {
      matchedVariant = variants.find(v => String(v.id) === reqVariantId) || null;
    }
    if (!matchedVariant && reqSku) {
      matchedVariant = variants.find(v => normText(v.sku) === reqSku) || null;
    }
    if (!matchedVariant && reqModel && reqColor) {
      matchedVariant = variants.find(v => normText(v.model_name) === reqModel && normText(v.color_name) === reqColor) || null;
    }
    if (!matchedVariant && reqColor && reqSize) {
      matchedVariant = variants.find(v => normText(v.color_name) === reqColor && normText(v.size_name) === reqSize) || null;
    }
    if (!matchedVariant && reqModel) {
      matchedVariant = variants.find(v => normText(v.model_name) === reqModel) || null;
    }
    if (!matchedVariant && reqColor) {
      matchedVariant = variants.find(v => normText(v.color_name) === reqColor) || null;
    }
    if (!matchedVariant && reqSize) {
      matchedVariant = variants.find(v => normText(v.size_name) === reqSize) || null;
    }
    if (!matchedVariant && reqInfo) {
      const tokens = reqInfo.split(/[·/|,-]/).map(t => t.trim()).filter(Boolean);
      matchedVariant = variants.find(v => {
        const vm = normText(v.model_name);
        const vc = normText(v.color_name);
        return tokens.some(tok => (vm && vm === tok) || (vc && vc === tok));
      }) || variants.find(v => {
        const vm = normText(v.model_name);
        const vc = normText(v.color_name);
        return (vm && reqInfo.includes(vm)) || (vc && reqInfo.includes(vc));
      }) || null;
    }
  }

  const resolvedModel = matchedVariant?.model_name || item.model_name || null;
  const resolvedColor = matchedVariant?.color_name || item.color || item.color_name || null;
  const resolvedSize = matchedVariant?.size_name || item.size || item.size_name || null;
  const cleanColor = resolvedColor && !/^standard$/i.test(resolvedColor) ? resolvedColor : null;
  const cleanSize = resolvedSize && !/^(standard|one size)$/i.test(resolvedSize) ? resolvedSize : null;
  const labelParts = [];
  for (const part of [resolvedModel, cleanColor, cleanSize]) {
    if (part && !labelParts.some(existing => normText(existing) === normText(part))) {
      labelParts.push(part);
    }
  }
  const computedVariantInfo = (item.variant_info && String(item.variant_info).trim())
    || labelParts.join(' · ')
    || resolvedColor
    || null;

  const targetColorNorm = normText(resolvedColor);
  const colorMatchedImg = targetColorNorm
    ? images.find(img => normText(img.color_name) === targetColorNorm && !isPlaceholderImageUrl(img.image_url))?.image_url
    : null;
  const primaryImg = images.find(img => !isPlaceholderImageUrl(img.image_url))?.image_url || null;
  const clientImg = item.image || item.image_url;

  let resolvedImage = null;
  if (!isPlaceholderImageUrl(matchedVariant?.image_url)) {
    resolvedImage = String(matchedVariant.image_url).trim();
  } else if (colorMatchedImg) {
    resolvedImage = String(colorMatchedImg).trim();
  } else if (!isPlaceholderImageUrl(clientImg)) {
    resolvedImage = String(clientImg).trim();
  } else {
    resolvedImage = primaryImg || DEFAULT_PRODUCT_IMAGE;
  }

  return {
    matchedVariant,
    resolvedModel,
    resolvedColor,
    resolvedSize,
    sku: matchedVariant?.sku || item.sku || null,
    variantInfo: computedVariantInfo,
    imageUrl: resolvedImage
  };
}

// Generate daily sequential POS bill numbers: NP-YYYYMMDD-0001, 0002, ...
async function generateNextPosOrderNumber() {
  const now = new Date();
  const dateStr = `${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, '0')}${String(now.getDate()).padStart(2, '0')}`;
  const prefix = `NP-${dateStr}-`;

  const rows = await query(
    `SELECT COALESCE(MAX(CAST(SUBSTRING(order_number, ?) AS UNSIGNED)), 0) AS max_seq
     FROM orders
     WHERE order_number LIKE ? AND order_type = 'pos'`,
    [prefix.length + 1, `${prefix}%`]
  );

  const nextSeq = Number(rows[0]?.max_seq || 0) + 1;
  return `${prefix}${String(nextSeq).padStart(4, '0')}`;
}

async function getOrCreateUncategorizedCategory() {
  await query(
    `INSERT INTO categories (parent_id, slug, name, description, display_order, gender, is_active)
     VALUES (NULL, 'uncategorized', 'Uncategorized', 'Products created from POS custom billing items', 9999, 'none', FALSE)
     ON DUPLICATE KEY UPDATE id = LAST_INSERT_ID(id)`
  );
  const rows = await query(`SELECT id FROM categories WHERE slug = 'uncategorized' LIMIT 1`);
  return rows[0]?.id || null;
}

async function generateUniqueProductSlug(name) {
  const fallback = `custom-item-${Date.now()}`;
  const base = (slugify(String(name || fallback), { lower: true, strict: true }) || fallback).slice(0, 150);
  let slug = base;

  for (let attempt = 0; attempt < 5; attempt += 1) {
    const existing = await query(`SELECT id FROM products WHERE id = ? OR slug = ? LIMIT 1`, [slug, slug]);
    if (existing.length === 0) return slug;
    slug = `${base}-${Date.now().toString().slice(-6)}${attempt > 0 ? `-${attempt}` : ''}`;
  }

  return `${base}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
}

async function createCustomProductFromOrderItem(item, categoryId) {
  const name = String(item.product_name || item.name || 'Custom item').trim().slice(0, 255) || 'Custom item';
  const sellingPrice = Number(item.price) || 0;
  const requestedMrp = Number(item.mrp || item.regular_price || item.price) || sellingPrice;
  const listPrice = Math.max(requestedMrp, sellingPrice);
  const salePrice = sellingPrice < listPrice ? sellingPrice : 0;
  const gstRate = Number(item.gst_rate || item.gstRate) || 18;
  const hsnCode = item.hsn_code || '4202';
  const id = await generateUniqueProductSlug(name);

  await query(
    `INSERT INTO products (
       id, slug, name, category_id, gender, price, sale_price, badge, tagline,
       description, features, is_featured, is_new_arrival, is_best_selling,
       is_active, is_online, barcode_short_name, mrp, gst_type, gst_rate, stock, hsn_code
     ) VALUES (?, ?, ?, ?, 'none', ?, ?, NULL, 'POS custom item', ?, ?, 0, 0, 0, 1, 0, ?, ?, 'inclusive', ?, 0, ?)`,
    [
      id,
      id,
      name,
      categoryId,
      listPrice,
      salePrice,
      'Product created from POS custom billing',
      JSON.stringify([]),
      name,
      listPrice,
      gstRate,
      hsnCode
    ]
  );

  return id;
}

async function ensureCustomItemsAsProducts(items) {
  if (!Array.isArray(items) || items.length === 0) return items;

  const customItems = items.filter(item => (
    item.is_custom ||
    !item.product_id ||
    String(item.product_id).startsWith('custom-')
  ));
  if (customItems.length === 0) return items;

  const categoryId = await getOrCreateUncategorizedCategory();

  for (const item of customItems) {
    const productId = await createCustomProductFromOrderItem(item, categoryId);
    item.product_id = productId;
    item.id = productId;
    item.is_custom = false;
  }

  return items;
}

async function buildOrderDraft({
  customer_name,
  customer_email,
  customer_phone,
  shipping_address,
  items,
  payment_method = 'cod',
  coupon_code,
  notes,
  userId = null
}) {
  if (!customer_name || !customer_email || !customer_phone || !shipping_address) {
    const error = new Error('Customer contact and shipping address are required.');
    error.statusCode = 400;
    throw error;
  }

  if (!items || !Array.isArray(items) || items.length === 0) {
    const error = new Error('Order must contain at least one item.');
    error.statusCode = 400;
    throw error;
  }

  // 1. Batch-fetch products, variants, images, and delivery settings in parallel
  const productIds = Array.from(new Set(items.map(it => it.id || it.product_id).filter(Boolean)));
  const idPlaceholders = productIds.map(() => '?').join(', ');
  const [prodRows, allVariantRows, allImageRows, deliveryRows] = await Promise.all([
    productIds.length > 0
      ? query(`SELECT id, name, price, sale_price FROM products WHERE id IN (${idPlaceholders})`, productIds)
      : Promise.resolve([]),
    productIds.length > 0
      ? query(
          `SELECT id, product_id, color_name, model_name, size_name, price, sale_price, sku, image_url FROM product_variants WHERE product_id IN (${idPlaceholders})`,
          productIds
        ).catch(() => [])
      : Promise.resolve([]),
    productIds.length > 0
      ? query(
          `SELECT product_id, image_url, color_name, is_primary, display_order FROM product_images WHERE product_id IN (${idPlaceholders}) ORDER BY is_primary DESC, display_order ASC, id ASC`,
          productIds
        ).catch(() => [])
      : Promise.resolve([]),
    query(`SELECT * FROM delivery_settings WHERE id = 1`)
  ]);

  const prodById = new Map(prodRows.map(p => [String(p.id), p]));
  const variantsByProdId = new Map();
  for (const v of allVariantRows) {
    const k = String(v.product_id);
    if (!variantsByProdId.has(k)) variantsByProdId.set(k, []);
    variantsByProdId.get(k).push(v);
  }
  const imagesByProdId = new Map();
  for (const img of allImageRows) {
    const k = String(img.product_id);
    if (!imagesByProdId.has(k)) imagesByProdId.set(k, []);
    imagesByProdId.get(k).push(img);
  }

  let subtotal = 0;
  const validatedItems = [];

  for (const item of items) {
    const prod = prodById.get(String(item.id || item.product_id));
    if (!prod) {
      const error = new Error(`Product not found: ${item.name || item.id}`);
      error.statusCode = 400;
      throw error;
    }

    const pVariants = variantsByProdId.get(String(prod.id)) || [];
    const pImages = imagesByProdId.get(String(prod.id)) || [];

    const resolved = resolveOrderVariantAndImage(item, pVariants, pImages);
    const matchedVariant = resolved.matchedVariant;

    const basePrice = matchedVariant?.price !== null && matchedVariant?.price !== undefined && Number(matchedVariant.price) > 0
      ? parseFloat(matchedVariant.price)
      : parseFloat(prod.price);
    const variantSale = matchedVariant?.sale_price !== null && matchedVariant?.sale_price !== undefined && Number(matchedVariant.sale_price) > 0
      ? parseFloat(matchedVariant.sale_price)
      : (prod.sale_price > 0 ? parseFloat(prod.sale_price) : 0);
    const itemPrice = (variantSale > 0 && variantSale < basePrice)
      ? variantSale
      : (matchedVariant?.sale_price > 0 ? parseFloat(matchedVariant.sale_price) : (matchedVariant?.price > 0 ? parseFloat(matchedVariant.price) : (prod.sale_price > 0 ? parseFloat(prod.sale_price) : parseFloat(prod.price))));

    const qty = parseInt(item.qty || item.quantity, 10) || 1;
    const itemTotal = itemPrice * qty;

    subtotal += itemTotal;
    validatedItems.push({
      product_id: prod.id,
      product_name: prod.name,
      variant_id: matchedVariant?.id || item.variant_id || null,
      model_name: resolved.resolvedModel,
      color: resolved.resolvedColor,
      size: resolved.resolvedSize,
      sku: resolved.sku,
      variant_info: resolved.variantInfo,
      price: itemPrice,
      quantity: qty,
      total: itemTotal,
      image_url: resolved.imageUrl
    });
  }

  // 2. Delivery settings already fetched above
  const delivery = deliveryRows[0] || { free_delivery_threshold: 499.00, standard_shipping_fee: 49.00, cod_enabled: 1 };

  const codDisabled =
    delivery.cod_enabled === false ||
    delivery.cod_enabled === 0 ||
    delivery.cod_enabled === '0' ||
    String(delivery.cod_enabled || '').trim().toLowerCase() === 'false';
  if (codDisabled && String(payment_method || '').trim().toLowerCase() === 'cod') {
    const error = new Error('Cash on Delivery (COD) is currently disabled. Please choose online payment.');
    error.statusCode = 400;
    throw error;
  }

  const shipping_fee = subtotal >= parseFloat(delivery.free_delivery_threshold) ? 0.00 : parseFloat(delivery.standard_shipping_fee);

  // 3. Check coupon if provided
  let discount = 0.00;
  if (coupon_code) {
    const coupons = await query(
      `SELECT * FROM coupons WHERE UPPER(code) = UPPER(?) AND is_active = TRUE`,
      [coupon_code.trim()]
    );

    if (coupons.length > 0) {
      const evaluated = evaluateCouponDiscount(coupons[0], subtotal);
      if (evaluated.valid) {
        discount = evaluated.discount;
      }
    }
  }

  const total_amount = Math.max(0, subtotal - discount + shipping_fee);

  // Generate readable order number: NP-20261014-XXXX
  const dateStr = new Date().toISOString().slice(0, 10).replace(/-/g, '');
  const randomSuffix = Math.floor(1000 + Math.random() * 9000);
  const order_number = `NP-${dateStr}-${randomSuffix}`;

  return {
    order_number,
    userId,
    customer_name,
    customer_email: String(customer_email).toLowerCase().trim(),
    customer_phone,
    shipping_address: typeof shipping_address === 'string' ? shipping_address : JSON.stringify(shipping_address),
    subtotal,
    discount,
    shipping_fee,
    total_amount,
    payment_method,
    notes: notes || null,
    validatedItems
  };
}

async function persistOrder(draft) {
  const orderResult = await query(
    `INSERT INTO orders (order_number, user_id, customer_name, customer_email, customer_phone, shipping_address, subtotal, discount, shipping_fee, total_amount, payment_method, payment_status, order_status, notes)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', 'pending', ?)`,
    [
      draft.order_number,
      draft.userId,
      draft.customer_name,
      draft.customer_email,
      draft.customer_phone,
      draft.shipping_address,
      draft.subtotal,
      draft.discount,
      draft.shipping_fee,
      draft.total_amount,
      draft.payment_method,
      draft.notes
    ]
  );

  const orderId = orderResult.insertId;

  // Insert order items with variant SKU & snapshot image
  for (const vItem of draft.validatedItems) {
    await query(
      `INSERT INTO order_items (order_id, product_id, product_name, variant_info, sku, price, quantity, total, image_url)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [orderId, vItem.product_id, vItem.product_name, vItem.variant_info, vItem.sku || null, vItem.price, vItem.quantity, vItem.total, vItem.image_url]
    );
  }

  // Automatically deduct inventory for online order and log transaction
  await deductInventoryForOrder(draft.validatedItems, draft.order_number, { query });

  return {
    order_id: orderId,
    order_number: draft.order_number,
    total_amount: draft.total_amount,
    subtotal: draft.subtotal,
    discount: draft.discount,
    shipping_fee: draft.shipping_fee
  };
}

async function createOrder(req, res, next) {
  try {
    const draft = await buildOrderDraft({
      ...req.body,
      payment_method: req.body.payment_method || 'cod',
      userId: req.user ? req.user.id : null
    });
    const order = await persistOrder(draft);

    return sendSuccess(res, order, 'Order placed successfully', 201);
  } catch (error) {
    next(error);
  }
}

function getRazorpayClient() {
  if (!env.razorpay.keyId || !env.razorpay.keySecret) {
    const error = new Error('Razorpay is not configured. Add RAZORPAY_KEY_ID and RAZORPAY_KEY_SECRET to the server environment.');
    error.statusCode = 503;
    throw error;
  }
  return new Razorpay({
    key_id: env.razorpay.keyId,
    key_secret: env.razorpay.keySecret
  });
}

function isValidRazorpaySignature(orderId, paymentId, signature) {
  const expected = crypto
    .createHmac('sha256', env.razorpay.keySecret)
    .update(`${orderId}|${paymentId}`)
    .digest('hex');
  const expectedBuffer = Buffer.from(expected, 'utf8');
  const providedBuffer = Buffer.from(String(signature || ''), 'utf8');
  return expectedBuffer.length === providedBuffer.length && crypto.timingSafeEqual(expectedBuffer, providedBuffer);
}

async function createRazorpayPayment(req, res, next) {
  try {
    const client = getRazorpayClient();
    const draft = await buildOrderDraft({
      ...req.body,
      payment_method: 'razorpay',
      userId: req.user ? req.user.id : null
    });

    const amountInPaise = Math.round(Number(draft.total_amount) * 100);
    if (!Number.isFinite(amountInPaise) || amountInPaise < 100) {
      return sendError(res, 'Order amount must be at least ₹1 to pay online.', 400);
    }

    const razorpayOrder = await client.orders.create({
      amount: amountInPaise,
      currency: 'INR',
      receipt: draft.order_number,
      payment_capture: 1,
      notes: {
        order_number: draft.order_number,
        customer_name: String(draft.customer_name),
        customer_email: draft.customer_email,
        customer_phone: String(draft.customer_phone)
      }
    });

    const order = await persistOrder(draft);

    return sendSuccess(res, {
      ...order,
      razorpay_order_id: razorpayOrder.id,
      razorpay_key_id: env.razorpay.keyId,
      amount: razorpayOrder.amount,
      currency: razorpayOrder.currency,
      prefill: {
        name: draft.customer_name,
        email: draft.customer_email,
        contact: draft.customer_phone
      }
    }, 'Razorpay order created successfully', 201);
  } catch (error) {
    next(error);
  }
}

async function verifyRazorpayPayment(req, res, next) {
  try {
    const {
      order_number,
      razorpay_order_id,
      razorpay_payment_id,
      razorpay_signature
    } = req.body;

    if (!order_number || !razorpay_order_id || !razorpay_payment_id || !razorpay_signature) {
      return sendError(res, 'Incomplete Razorpay payment verification details.', 400);
    }

    const client = getRazorpayClient();

    if (!isValidRazorpaySignature(razorpay_order_id, razorpay_payment_id, razorpay_signature)) {
      return sendError(res, 'Invalid Razorpay payment signature.', 400);
    }

    const orders = await query(`SELECT * FROM orders WHERE order_number = ? LIMIT 1`, [order_number]);
    if (orders.length === 0) {
      return sendError(res, 'Order not found.', 404);
    }

    const order = orders[0];
    if (String(order.payment_method || '').toLowerCase() !== 'razorpay') {
      return sendError(res, 'This order is not an online payment order.', 400);
    }
    if (order.order_status === 'cancelled') {
      return sendError(res, 'This order has already been cancelled.', 400);
    }
    if (order.payment_status === 'paid') {
      return sendSuccess(res, {
        order_number: order.order_number,
        payment_status: 'paid',
        payment_id: razorpay_payment_id
      }, 'Payment already verified');
    }

    const expectedAmount = Math.round(Number(order.total_amount) * 100);
    const [razorpayOrder, razorpayPayment] = await Promise.all([
      client.orders.fetch(razorpay_order_id),
      client.payments.fetch(razorpay_payment_id)
    ]);

    if (
      String(razorpayOrder.receipt || '') !== String(order.order_number) ||
      Number(razorpayOrder.amount) !== expectedAmount
    ) {
      return sendError(res, 'Razorpay order details do not match this order.', 400);
    }

    if (
      razorpayPayment.order_id !== razorpay_order_id ||
      Number(razorpayPayment.amount) !== expectedAmount ||
      !['authorized', 'captured'].includes(razorpayPayment.status)
    ) {
      return sendError(res, 'Razorpay payment was not successful.', 400);
    }

    if (razorpayPayment.status === 'authorized') {
      const capturedPayment = await client.payments.capture(
        razorpay_payment_id,
        expectedAmount,
        razorpayPayment.currency || razorpayOrder.currency || 'INR'
      );
      if (!capturedPayment || capturedPayment.status !== 'captured') {
        return sendError(res, 'Razorpay payment authorization could not be captured.', 400);
      }
    }

    const updateResult = await query(
      `UPDATE orders
       SET payment_status = 'paid',
           order_status = 'paid',
           notes = CONCAT(COALESCE(notes, ''), ?)
       WHERE id = ? AND payment_status <> 'paid' AND order_status <> 'cancelled'`,
      [`\nRazorpay Payment ID: ${razorpay_payment_id}`, order.id]
    );

    if (updateResult.affectedRows === 0) {
      return sendError(res, 'Order could not be marked as paid. Please contact support.', 409);
    }

    return sendSuccess(res, {
      order_number: order.order_number,
      payment_status: 'paid',
      payment_id: razorpay_payment_id
    }, 'Payment verified successfully');
  } catch (error) {
    next(error);
  }
}

async function cancelRazorpayPayment(req, res, next) {
  try {
    const {
      order_number,
      reason = 'Payment cancelled by customer',
      outcome = 'cancelled'
    } = req.body;
    if (!order_number) {
      return sendError(res, 'Order number is required.', 400);
    }

    const orders = await query(`SELECT * FROM orders WHERE order_number = ? LIMIT 1`, [order_number]);
    if (orders.length === 0) {
      return sendError(res, 'Order not found.', 404);
    }

    const order = orders[0];
    if (String(order.payment_method || '').toLowerCase() !== 'razorpay') {
      return sendError(res, 'This order is not an online payment order.', 400);
    }
    if (order.payment_status === 'paid') {
      return sendSuccess(res, {
        order_number: order.order_number,
        payment_status: 'paid',
        order_status: order.order_status
      }, 'Payment already completed');
    }

    const normalizedOutcome = String(outcome || '').toLowerCase() === 'failed' ? 'failed' : 'cancelled';
    const noteLabel = normalizedOutcome === 'failed' ? 'Online payment failed' : 'Online payment cancelled';

    const updateResult = await query(
      `UPDATE orders
       SET payment_status = 'failed',
           order_status = 'cancelled',
           notes = CONCAT(COALESCE(notes, ''), ?)
       WHERE id = ? AND payment_status <> 'paid' AND order_status <> 'cancelled'`,
      [`\n${noteLabel}: ${reason}`, order.id]
    );

    if (updateResult.affectedRows > 0) {
      const items = await query(`SELECT * FROM order_items WHERE order_id = ?`, [order.id]);
      await restoreInventoryForOrder(items, `RAZORPAY-${normalizedOutcome.toUpperCase()}-${order.order_number}`, { query });
    }

    return sendSuccess(res, {
      order_number: order.order_number,
      payment_status: 'failed',
      order_status: 'cancelled',
      outcome: normalizedOutcome
    }, normalizedOutcome === 'failed' ? 'Online payment marked as failed' : 'Online payment cancelled');
  } catch (error) {
    next(error);
  }
}

async function cancelCustomerOrder(req, res, next) {
  try {
    const { identifier } = req.params;
    const reason = String(req.body?.reason || 'Cancelled by customer').trim().slice(0, 250);
    const orders = await query(
      `SELECT * FROM orders WHERE id = ? OR order_number = ? LIMIT 1`,
      [identifier, identifier]
    );

    if (orders.length === 0) {
      return sendError(res, 'Order not found.', 404);
    }

    const order = orders[0];
    const reqEmail = String(req.user?.email || '').toLowerCase().trim();
    const orderEmail = String(cleanCustomerEmail(order.customer_email) || '').toLowerCase().trim();
    const isOwner = (order.user_id && Number(order.user_id) === Number(req.user?.id))
      || (reqEmail && orderEmail && reqEmail === orderEmail);

    if (!isOwner && req.user?.role !== 'admin') {
      return sendError(res, 'You do not have permission to cancel this order.', 403);
    }

    const currentStatus = String(order.order_status || '').toLowerCase();
    if (currentStatus === 'cancelled') {
      return sendSuccess(res, {
        order_number: order.order_number,
        order_status: 'cancelled',
        payment_status: order.payment_status
      }, 'Order is already cancelled');
    }

    const cancellableStatuses = new Set(['pending', 'placed', 'confirmed', 'paid']);
    if (!cancellableStatuses.has(currentStatus)) {
      return sendError(res, 'This order has already been dispatched or completed and cannot be cancelled.', 400);
    }

    const updateResult = await query(
      `UPDATE orders
       SET order_status = 'cancelled',
           notes = CONCAT(COALESCE(notes, ''), ?)
       WHERE id = ? AND order_status <> 'cancelled'`,
      [`\nCustomer cancelled order: ${reason}`, order.id]
    );

    if (updateResult.affectedRows > 0) {
      const items = await query(`SELECT * FROM order_items WHERE order_id = ?`, [order.id]);
      await restoreInventoryForOrder(items, `CUST-CANCEL-${order.order_number}`, { query });
    }

    return sendSuccess(res, {
      order_number: order.order_number,
      order_status: 'cancelled',
      payment_status: order.payment_status
    }, 'Order cancelled successfully');
  } catch (error) {
    next(error);
  }
}

function isValidRazorpayWebhookSignature(rawBody, signature, webhookSecret = env.razorpay.webhookSecret) {
  if (!webhookSecret || !signature) return false;
  const payload = Buffer.isBuffer(rawBody)
    ? rawBody
    : Buffer.from(typeof rawBody === 'string' ? rawBody : JSON.stringify(rawBody || {}), 'utf8');
  const expected = crypto
    .createHmac('sha256', String(webhookSecret))
    .update(payload)
    .digest('hex');
  const expectedBuf = Buffer.from(expected, 'utf8');
  const providedBuf = Buffer.from(String(signature).trim(), 'utf8');
  return expectedBuf.length === providedBuf.length && crypto.timingSafeEqual(expectedBuf, providedBuf);
}

async function handleRazorpayWebhook(req, res, next) {
  try {
    const webhookSecret = env.razorpay.webhookSecret;
    if (!webhookSecret) {
      return sendError(res, 'Razorpay webhook secret is not configured.', 503);
    }

    const signature = req.headers['x-razorpay-signature'];
    const rawPayload = req.rawBody || JSON.stringify(req.body || {});
    if (!isValidRazorpayWebhookSignature(rawPayload, signature, webhookSecret)) {
      return sendError(res, 'Invalid Razorpay webhook signature.', 400);
    }

    const event = String(req.body?.event || '');
    const paymentEntity = req.body?.payload?.payment?.entity || null;
    const orderEntity = req.body?.payload?.order?.entity || null;

    if (event !== 'payment.captured' && event !== 'order.paid') {
      return sendSuccess(res, { event, ignored: true }, 'Webhook acknowledged');
    }

    const orderNumber = paymentEntity?.notes?.order_number || orderEntity?.receipt || orderEntity?.notes?.order_number;
    const razorpayPaymentId = paymentEntity?.id || '';
    const paidAmount = Number(paymentEntity?.amount || orderEntity?.amount_paid || 0);

    if (!orderNumber) {
      return sendSuccess(res, { event, skipped: 'Missing order_number' }, 'Webhook acknowledged');
    }

    const orders = await query(`SELECT * FROM orders WHERE order_number = ? LIMIT 1`, [orderNumber]);
    if (orders.length === 0) {
      return sendSuccess(res, { event, skipped: 'Order not found' }, 'Webhook acknowledged');
    }

    const order = orders[0];
    if (String(order.payment_method || '').toLowerCase() !== 'razorpay') {
      return sendSuccess(res, { event, skipped: 'Not a Razorpay order' }, 'Webhook acknowledged');
    }

    if (order.payment_status === 'paid') {
      return sendSuccess(res, { order_number: order.order_number, status: 'already_paid' }, 'Already marked paid');
    }

    const expectedAmount = Math.round(Number(order.total_amount) * 100);
    if (!Number.isFinite(paidAmount) || paidAmount !== expectedAmount) {
      return sendError(res, 'Razorpay webhook amount mismatch.', 400);
    }

    const result = await query(
      `UPDATE orders
       SET payment_status = 'paid',
           order_status = 'paid',
           notes = CONCAT(COALESCE(notes, ''), ?)
       WHERE id = ? AND payment_status <> 'paid' AND order_status <> 'cancelled'`,
      [`\nRazorpay Webhook Payment ID: ${razorpayPaymentId || 'captured'}`, order.id]
    );

    return sendSuccess(
      res,
      {
        order_number: order.order_number,
        updated: result.affectedRows > 0
      },
      'Webhook processed'
    );
  } catch (error) {
    next(error);
  }
}

async function getOrderDetails(req, res, next) {
  try {
    const { identifier } = req.params;
    const orders = await query(
      `SELECT * FROM orders WHERE id = ? OR order_number = ?`,
      [identifier, identifier]
    );

    if (orders.length === 0) {
      return sendError(res, 'Order not found', 404);
    }

    const order = orders[0];
    await attachItemsAndImagesToOrders([order]);

    return sendSuccess(res, order);
  } catch (error) {
    next(error);
  }
}

async function attachItemsAndImagesToOrders(orders) {
  const itemsByOrderId = new Map();
  if (orders.length > 0) {
    const orderIds = orders.map(o => o.id);
    const orderPlaceholders = orderIds.map(() => '?').join(',');
    const allItems = await query(
      `SELECT oi.* FROM order_items oi WHERE oi.order_id IN (${orderPlaceholders}) ORDER BY oi.id ASC`,
      orderIds
    );

    const fallbackProdIds = Array.from(new Set(
      allItems
        .filter(it => it.product_id && isPlaceholderImageUrl(it.image_url))
        .map(it => it.product_id)
    ));

    const variantsByProd = new Map();
    const imagesByProd = new Map();
    if (fallbackProdIds.length > 0) {
      const prodPlaceholders = fallbackProdIds.map(() => '?').join(',');
      const [varRows, imgRows] = await Promise.all([
        query(
          `SELECT id, product_id, color_name, model_name, size_name, sku, image_url FROM product_variants WHERE product_id IN (${prodPlaceholders})`,
          fallbackProdIds
        ),
        query(
          `SELECT product_id, image_url, color_name, is_primary, display_order FROM product_images
           WHERE product_id IN (${prodPlaceholders})
           ORDER BY is_primary DESC, display_order ASC, id ASC`,
          fallbackProdIds
        )
      ]);
      for (const vr of varRows) {
        if (!variantsByProd.has(vr.product_id)) variantsByProd.set(vr.product_id, []);
        variantsByProd.get(vr.product_id).push(vr);
      }
      for (const ir of imgRows) {
        if (!imagesByProd.has(ir.product_id)) imagesByProd.set(ir.product_id, []);
        imagesByProd.get(ir.product_id).push(ir);
      }
    }

    for (const it of allItems) {
      let finalImg = it.image_url;
      if (isPlaceholderImageUrl(finalImg)) {
        const resolved = resolveOrderVariantAndImage(
          it,
          variantsByProd.get(it.product_id) || [],
          imagesByProd.get(it.product_id) || []
        );
        finalImg = resolved.imageUrl;
      }
      if (!itemsByOrderId.has(it.order_id)) itemsByOrderId.set(it.order_id, []);
      itemsByOrderId.get(it.order_id).push({
        ...it,
        image_url: finalImg,
        image: finalImg
      });
    }
  }

  for (const order of orders) {
    order.items = itemsByOrderId.get(order.id) || [];
    if (typeof order.shipping_address === 'string') {
      try { order.shipping_address = JSON.parse(order.shipping_address); } catch (e) {}
    }
    order.customer_email = cleanCustomerEmail(order.customer_email);
  }
  return orders;
}

async function getMyOrders(req, res, next) {
  try {
    const orders = await query(
      `SELECT * FROM orders WHERE user_id = ? OR LOWER(customer_email) = LOWER(?) ORDER BY created_at DESC LIMIT 100`,
      [req.user.id, req.user.email]
    );
    await attachItemsAndImagesToOrders(orders);
    return sendSuccess(res, orders);
  } catch (error) {
    next(error);
  }
}

function getTodayIstDateString() {
  return new Date(Date.now() + 330 * 60 * 1000).toISOString().slice(0, 10);
}

function evaluateCouponDiscount(coupon, subtotal) {
  if (!coupon || coupon.is_active === false || Number(coupon.is_active) === 0) {
    return { valid: false, message: 'Invalid or inactive coupon code.', discount: 0 };
  }

  if (coupon.expiry_date) {
    const expiryStr = coupon.expiry_date instanceof Date
      ? coupon.expiry_date.toISOString().slice(0, 10)
      : String(coupon.expiry_date).trim().slice(0, 10);
    if (/^\d{4}-\d{2}-\d{2}$/.test(expiryStr) && expiryStr < getTodayIstDateString()) {
      return { valid: false, message: 'This coupon code has expired.', discount: 0 };
    }
  }

  const parsedSubtotal = Number.isFinite(Number(subtotal)) ? Math.max(0, parseFloat(subtotal)) : 0;
  const minOrder = Number.isFinite(Number(coupon.min_order_amount)) ? Math.max(0, parseFloat(coupon.min_order_amount)) : 0;

  if (parsedSubtotal < minOrder) {
    return {
      valid: false,
      message: `Minimum order amount of ₹${minOrder} required for this coupon.`,
      discount: 0
    };
  }

  const discountVal = Number.isFinite(Number(coupon.discount_value)) ? Math.max(0, parseFloat(coupon.discount_value)) : 0;
  let discount = String(coupon.discount_type || '').toLowerCase() === 'percentage'
    ? (parsedSubtotal * discountVal) / 100
    : discountVal;

  const maxDiscount = coupon.max_discount !== null && coupon.max_discount !== undefined && coupon.max_discount !== ''
    ? parseFloat(coupon.max_discount)
    : null;
  if (maxDiscount !== null && Number.isFinite(maxDiscount) && maxDiscount >= 0 && discount > maxDiscount) {
    discount = maxDiscount;
  }

  discount = Math.min(parsedSubtotal, Math.max(0, Math.round(discount * 100) / 100));
  return { valid: true, message: 'Coupon applied successfully', discount };
}

async function validateCoupon(req, res, next) {
  try {
    const { code, subtotal = 0 } = req.body;
    if (!code) return sendError(res, 'Coupon code is required.', 400);

    const coupons = await query(
      `SELECT * FROM coupons WHERE UPPER(code) = UPPER(?) AND is_active = TRUE`,
      [String(code).trim()]
    );

    if (coupons.length === 0) {
      return sendError(res, 'Invalid or expired coupon code.', 400);
    }

    const coupon = coupons[0];
    const evaluation = evaluateCouponDiscount(coupon, subtotal);
    if (!evaluation.valid) {
      return sendError(res, evaluation.message, 400);
    }

    return sendSuccess(res, {
      code: coupon.code,
      discount_type: coupon.discount_type,
      discount_value: coupon.discount_value,
      discount_amount: evaluation.discount
    }, evaluation.message);
  } catch (error) {
    next(error);
  }
}

// Admin: List all orders
async function getAllOrdersAdmin(req, res, next) {
  try {
    const { status, search, page = 1, limit = 20, is_accountable, order_type } = req.query;

    // Branch scoping: Branch staff see only their branch; Super Admin can filter by branch_id
    const effectiveBranchId = (req.user && req.user.role !== 'admin')
      ? req.user.branch_id
      : (req.query.branch_id && req.query.branch_id !== 'all' ? parseInt(req.query.branch_id, 10) : null);

    const parsedPage = Math.max(1, parseInt(page, 10) || 1);
    const parsedLimit = Math.min(200, Math.max(1, parseInt(limit, 10) || 20));
    const offset = (parsedPage - 1) * parsedLimit;

    // Base filters shared across tab counts so All / Online / POS badges stay exact
    let baseFilterSql = '';
    const baseFilterParams = [];
    if (is_accountable === '0' || is_accountable === 0) {
      baseFilterSql += ` AND o.is_accountable = 0`;
    } else if (is_accountable !== 'all') {
      baseFilterSql += ` AND COALESCE(o.is_accountable, 1) = 1`;
    }
    if (effectiveBranchId) {
      const mainBranchId = await getMainBranchId({ query });
      baseFilterSql += ` AND (o.branch_id = ? OR (o.branch_id IS NULL AND ? = ?))`;
      baseFilterParams.push(effectiveBranchId, effectiveBranchId, mainBranchId);
    }
    if (status && status !== 'all') {
      baseFilterSql += ` AND o.order_status = ?`;
      baseFilterParams.push(status);
    }
    if (search) {
      baseFilterSql += ` AND (o.order_number LIKE ? OR o.customer_name LIKE ? OR o.customer_email LIKE ? OR o.customer_phone LIKE ?)`;
      baseFilterParams.push(`%${search}%`, `%${search}%`, `%${search}%`, `%${search}%`);
    }

    const normalizedType = String(order_type || 'all').trim().toLowerCase();
    let listFilterSql = baseFilterSql;
    if (normalizedType === 'online') {
      listFilterSql += ` AND LOWER(COALESCE(o.order_type, '')) != 'pos'`;
    } else if (normalizedType === 'pos') {
      listFilterSql += ` AND LOWER(COALESCE(o.order_type, '')) = 'pos'`;
    }

    const listSql = `SELECT o.*, b.name AS branch_name, b.code AS branch_code
      FROM orders o
      LEFT JOIN branches b ON o.branch_id = b.id
      WHERE 1=1 ${listFilterSql}
      ORDER BY o.created_at DESC
      LIMIT ? OFFSET ?`;

    const countsSql = `SELECT
        COUNT(*) AS total_all,
        SUM(CASE WHEN LOWER(COALESCE(o.order_type, '')) != 'pos' THEN 1 ELSE 0 END) AS total_online,
        SUM(CASE WHEN LOWER(COALESCE(o.order_type, '')) = 'pos' THEN 1 ELSE 0 END) AS total_pos
      FROM orders o
      WHERE 1=1 ${baseFilterSql}`;

    const [orders, countRows] = await Promise.all([
      query(listSql, [...baseFilterParams, parsedLimit, offset]),
      query(countsSql, baseFilterParams)
    ]);

    await attachItemsAndImagesToOrders(orders);

    const allCount = Number(countRows?.[0]?.total_all || 0);
    const onlineCount = Number(countRows?.[0]?.total_online || 0);
    const posCount = Number(countRows?.[0]?.total_pos || 0);
    const total = normalizedType === 'online' ? onlineCount : normalizedType === 'pos' ? posCount : allCount;

    return sendSuccess(res, {
      orders,
      counts: {
        all: allCount,
        online: onlineCount,
        pos: posCount
      },
      pagination: {
        total,
        page: parsedPage,
        limit: parsedLimit,
        pages: Math.max(1, Math.ceil(total / parsedLimit))
      }
    });
  } catch (error) {
    next(error);
  }
}

// Admin: Update order status (with auto-restock if cancelled)
async function updateOrderStatus(req, res, next) {
  try {
    const { id } = req.params;
    const { order_status, payment_status, notes } = req.body;

    const existingOrders = await query(`SELECT * FROM orders WHERE id = ?`, [id]);
    if (existingOrders.length === 0) {
      return sendError(res, 'Order not found', 404);
    }
    const existing = existingOrders[0];
    assertBranchAccess(req, existing.branch_id);

    // If changing to cancelled and was not already cancelled, restock items to that order's branch
    if (order_status === 'cancelled' && existing.order_status !== 'cancelled') {
      const items = await query(`SELECT * FROM order_items WHERE order_id = ?`, [id]);
      const mainBranchId = await getMainBranchId({ query });
      const orderBranchId = existing.branch_id ? parseInt(existing.branch_id, 10) : mainBranchId;
      await restoreInventoryForOrder(items, `CANCEL-${existing.order_number}`, { query, branchId: orderBranchId });
    }

    await query(
      `UPDATE orders SET
         order_status = COALESCE(?, order_status),
         payment_status = COALESCE(?, payment_status),
         notes = COALESCE(?, notes)
       WHERE id = ?`,
      [order_status || null, payment_status || null, notes || null, id]
    );

    return sendSuccess(res, { id }, 'Order status updated successfully');
  } catch (error) {
    next(error);
  }
}

// Admin / POS Counter: Create In-Store POS Order
async function createPOSOrder(req, res, next) {
  try {
    const {
      customer_name = 'Walk-in Customer',
      customer_phone = '',
      customer_email = '',
      items = [],
      payment_method = 'Cash',
      received_amount = 0,
      discount_amount = 0,
      discount_type = 'flat',
      discount_value = 0,
      sales_person_id = null,
      sales_person_name = null,
      notes = ''
    } = req.body;

    if (!items || !Array.isArray(items) || items.length === 0) {
      return sendError(res, 'POS order must contain at least one item', 400);
    }

    // 1. Calculate tax breakdown via GST engine
    const taxSummary = calculateOrderTax({
      items,
      discountAmount: discount_amount,
      shippingAmount: 0,
      isGstInclusive: true,
      shippingState: 'Tamil Nadu'
    });

    const mainBranchId = await getMainBranchId({ query });
    const branch_id = resolveRequestBranchId(req, req.body.branch_id, mainBranchId);

    // Only auto-save custom items as permanent products in catalog for Main Store (not for regional branches)
    const isMainStore = branch_id === mainBranchId;
    if (isMainStore) {
      await ensureCustomItemsAsProducts(taxSummary.items);
    }

    const [order_number, customerUserId] = await Promise.all([
      generateNextPosOrderNumber(),
      findOrCreateCustomer({
        name: customer_name,
        phone: customer_phone,
        email: customer_email
      }).catch((custErr) => {
        console.warn('[POS] Could not auto-save customer info:', custErr.message);
        return null;
      })
    ]);
    const grandTotal = Math.ceil(taxSummary.grandTotal);

    // NPPoints Loyalty Calculation: 1 pt = ₹0.25 (redeem), ₹100 spent = 1 pt (earn)
    const points_redeemed_req = parseInt(req.body.points_redeemed, 10) || 0;
    let currentCustomerPoints = 0;
    if (customerUserId) {
      const uRows = await query('SELECT COALESCE(np_points, 0) AS np_points FROM users WHERE id = ?', [customerUserId]);
      if (uRows.length > 0) currentCustomerPoints = Number(uRows[0].np_points) || 0;
    }

    // Cashier option to adjust/override customer loyalty points balance in the bill
    if (req.body.adjusted_customer_points !== undefined && req.body.adjusted_customer_points !== null) {
      const manualAdjustVal = parseInt(req.body.adjusted_customer_points, 10);
      if (!Number.isNaN(manualAdjustVal) && manualAdjustVal >= 0) {
        currentCustomerPoints = manualAdjustVal;
      }
    }

    const points_redeemed = Math.min(currentCustomerPoints, Math.max(0, points_redeemed_req));
    const points_discount = req.body.points_discount !== undefined && Number(req.body.points_discount) >= 0
      ? Math.min(grandTotal, Number(req.body.points_discount))
      : Math.min(grandTotal, Math.round(points_redeemed * 0.25 * 100) / 100);

    // User requirement: No paise (e.g. ₹150.25 becomes 151)
    const finalTotal = Math.ceil(Math.max(0, grandTotal - points_discount));
    const points_earned = Math.floor(finalTotal / 100);

    let updatedPointsBalance = currentCustomerPoints;
    if (customerUserId) {
      updatedPointsBalance = Math.max(0, currentCustomerPoints - points_redeemed) + points_earned;
    }

    const received = Number(received_amount) > 0 ? Number(received_amount) : finalTotal;
    const balance = Math.max(0, received - finalTotal);
    const is_accountable = req.body.is_accountable !== undefined && req.body.is_accountable !== null
      ? (Number(req.body.is_accountable) === 0 ? 0 : 1)
      : 1;

    const orderResult = await query(
      `INSERT INTO orders (
        order_number, user_id, customer_name, customer_email, customer_phone,
        shipping_address, subtotal, discount, shipping_fee, total_amount,
        payment_method, payment_status, order_status, notes,
        order_type, is_accountable, received_amount, balance_amount, gst_rate, is_gst_inclusive,
        taxable_amount, cgst_amount, sgst_amount, igst_amount,
        sales_person_id, sales_person_name, discount_type, discount_value,
        points_redeemed, points_discount, points_earned, branch_id
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0.00, ?, ?, 'paid', 'delivered', ?, 'pos', ?, ?, ?, 18.00, 1, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        order_number,
        customerUserId || (req.user ? req.user.id : null),
        customer_name.trim() || 'Walk-in Customer',
        customer_email.trim() || '',
        customer_phone.trim() || '',
        JSON.stringify({ address: 'In-Store POS Billing Counter', city: 'Chennai', state: 'Tamil Nadu' }),
        taxSummary.subtotal,
        taxSummary.discountAmount,
        finalTotal,
        payment_method,
        notes || 'In-store POS counter billing',
        is_accountable,
        received,
        balance,
        taxSummary.taxableAmount,
        taxSummary.cgstAmount,
        taxSummary.sgstAmount,
        taxSummary.igstAmount,
        sales_person_id ? parseInt(sales_person_id, 10) : null,
        sales_person_name || null,
        discount_type || 'flat',
        parseFloat(discount_value) || parseFloat(discount_amount) || 0,
        points_redeemed,
        points_discount,
        points_earned,
        branch_id
      ]
    );

    const orderId = orderResult.insertId;

    // 2. Batch-insert all line items in a single SQL query + update loyalty points + deduct stock in parallel
    const itemPlaceholders = [];
    const itemValues = [];
    for (const item of taxSummary.items) {
      const itemSalesPersonId = item.sales_person_id ? parseInt(item.sales_person_id, 10) : (sales_person_id ? parseInt(sales_person_id, 10) : null);
      const itemSalesPersonName = item.sales_person_name || sales_person_name || null;
      itemPlaceholders.push('(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)');
      itemValues.push(
        orderId,
        item.product_id || item.id,
        item.product_name || item.name,
        item.variant_info || item.model_name || (item.size ? `${item.color || ''} · ${item.size}` : item.color || null),
        item.sku || null,
        item.hsn_code || '4202',
        item.price,
        item.quantity,
        item.gstRate || 18.00,
        item.taxableAmount,
        item.cgstAmount,
        item.sgstAmount,
        item.igstAmount,
        item.totalTax,
        item.lineTotal,
        item.image || item.image_url || null,
        itemSalesPersonId,
        itemSalesPersonName
      );
    }

    await Promise.all([
      itemPlaceholders.length > 0
        ? query(
            `INSERT INTO order_items (
              order_id, product_id, product_name, variant_info, sku, hsn_code,
              price, quantity, gst_rate, taxable_amount, cgst_amount, sgst_amount,
              igst_amount, total_tax, total, image_url,
              sales_person_id, sales_person_name
            ) VALUES ${itemPlaceholders.join(', ')}`,
            itemValues
          )
        : Promise.resolve(),
      customerUserId
        ? query('UPDATE users SET np_points = ? WHERE id = ?', [updatedPointsBalance, customerUserId])
        : Promise.resolve(),
      // 3. Deduct stock strictly within the order's target branch (Main vs Regional)
      deductInventoryForOrder(taxSummary.items, order_number, { query, branchId: branch_id })
    ]);

    // 4. Log POS sale in audit logs asynchronously so receipt prints faster
    void (async () => {
      try {
        const { recordAuditLog } = require('./auditLogController');
        const firstItem = taxSummary.items[0];
        await recordAuditLog({
          entity_type: 'pos',
          entity_id: order_number,
          action: 'pos_sale',
          summary: `Walk-in POS Bill ${order_number} created for ${customer_name.trim() || 'Walk-in'} (Total: ₹${grandTotal}, ${taxSummary.items.length} items)`,
          product_name: firstItem?.product_name || 'POS Bill',
          product_image: firstItem?.image || firstItem?.image_url || null,
          performed_by: sales_person_name || 'Cashier Counter'
        });
      } catch (e) {
        console.error('Audit log error on POS order:', e);
      }
    })();

    return sendSuccess(res, {
      order_id: orderId,
      order_number,
      total_amount: finalTotal,
      subtotal: taxSummary.subtotal,
      discount: taxSummary.discountAmount,
      points_redeemed,
      points_discount,
      points_earned,
      customer_np_points: updatedPointsBalance,
      taxable_amount: taxSummary.taxableAmount,
      cgst_amount: taxSummary.cgstAmount,
      sgst_amount: taxSummary.sgstAmount,
      igst_amount: taxSummary.igstAmount,
      received_amount: received,
      balance_amount: balance,
      customer_name: customer_name.trim() || 'Walk-in Customer',
      customer_phone,
      payment_method,
      items: taxSummary.items,
      created_at: new Date().toISOString()
    }, 'POS order placed successfully', 201);
  } catch (error) {
    next(error);
  }
}

// Admin / POS: Process Order Returns or Replacements
async function processOrderReturn(req, res, next) {
  try {
    const { id: orderId } = req.params;
    const {
      return_type = 'return',
      returned_items = [],
      replacement_items = [],
      refund_amount = 0,
      balance_collected = 0,
      reason = 'Customer Request'
    } = req.body;

    const orders = await query(`SELECT * FROM orders WHERE id = ?`, [orderId]);
    if (orders.length === 0) {
      return sendError(res, 'Order not found', 404);
    }
    const order = orders[0];
    assertBranchAccess(req, order.branch_id);
    const mainBranchId = await getMainBranchId({ query });
    const orderBranchId = order.branch_id ? parseInt(order.branch_id, 10) : mainBranchId;

    // 1. Record return in order_returns table
    await query(
      `INSERT INTO order_returns (
        order_id, order_number, return_type, returned_items, replacement_items,
        total_refund_amount, balance_collected, reason
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        orderId,
        order.order_number,
        return_type,
        JSON.stringify(returned_items),
        JSON.stringify(replacement_items),
        Number(refund_amount) || 0,
        Number(balance_collected) || 0,
        reason
      ]
    );

    // 2. Restore stock for returned items within the order's branch
    if (returned_items.length > 0) {
      await restoreInventoryForOrder(returned_items, `RETURN-${order.order_number}`, { query, branchId: orderBranchId });

      // Update returned_quantity on order_items
      for (const ret of returned_items) {
        if (ret.item_id || ret.id) {
          await query(
            `UPDATE order_items SET returned_quantity = returned_quantity + ? WHERE id = ?`,
            [ret.quantity || 1, ret.item_id || ret.id]
          );
        }
      }
    }

    // 3. If replacements, deduct inventory for replacement items within the order's branch
    if (replacement_items.length > 0) {
      await deductInventoryForOrder(replacement_items, `EXCHANGE-${order.order_number}`, { query, branchId: orderBranchId });
    }

    return sendSuccess(res, { order_id: orderId, return_type }, 'Return processed successfully');
  } catch (error) {
    next(error);
  }
}

// Admin: Delete order (with auto-inventory restock)
async function deleteOrderAdmin(req, res, next) {
  try {
    const { id } = req.params;
    const { restock = 'true' } = req.query;

    const orders = await query(`SELECT * FROM orders WHERE id = ?`, [id]);
    if (orders.length === 0) {
      return sendError(res, 'Order not found', 404);
    }
    const order = orders[0];
    assertBranchAccess(req, order.branch_id);

    // If restock is enabled and order was not already cancelled, restore inventory to the order's branch
    if (restock !== 'false' && order.order_status !== 'cancelled') {
      const items = await query(`SELECT * FROM order_items WHERE order_id = ?`, [id]);
      if (items.length > 0) {
        const mainBranchId = await getMainBranchId({ query });
        const orderBranchId = order.branch_id ? parseInt(order.branch_id, 10) : mainBranchId;
        await restoreInventoryForOrder(items, `DELETE-${order.order_number}`, { query, branchId: orderBranchId });
      }
    }

    // Delete order (cascades to order_items and order_returns)
    await query(`DELETE FROM orders WHERE id = ?`, [id]);

    return sendSuccess(res, { id, order_number: order.order_number }, 'Order deleted successfully');
  } catch (error) {
    next(error);
  }
}

// Admin / POS: Edit products/items in a POS Billing order
async function updatePOSOrderItems(req, res, next) {
  try {
    const { id } = req.params;
    const { items = [], discount_amount = 0, notes = '' } = req.body;

    const orders = await query(`SELECT * FROM orders WHERE id = ?`, [id]);
    if (orders.length === 0) {
      return sendError(res, 'Order not found', 404);
    }
    const order = orders[0];
    assertBranchAccess(req, order.branch_id);

    if ((order.order_type || '').toLowerCase() !== 'pos') {
      return sendError(res, 'Only POS billing orders can have line items edited directly', 400);
    }

    if (!items || !Array.isArray(items) || items.length === 0) {
      return sendError(res, 'Order must contain at least one item', 400);
    }

    const mainBranchId = await getMainBranchId({ query });
    const orderBranchId = order.branch_id
      ? parseInt(order.branch_id, 10)
      : resolveRequestBranchId(req, req.body.branch_id, mainBranchId);

    // 1. Restore previous inventory for this order inside its branch
    const oldItems = await query(`SELECT * FROM order_items WHERE order_id = ?`, [id]);
    if (oldItems.length > 0 && order.order_status !== 'cancelled') {
      await restoreInventoryForOrder(oldItems, `POS-EDIT-RESTORE-${order.order_number}`, { query, branchId: orderBranchId });
    }

    // 2. Calculate updated taxes
    const taxSummary = calculateOrderTax({
      items,
      discountAmount: Number(discount_amount) || 0,
      shippingAmount: 0,
      isGstInclusive: true,
      shippingState: 'Tamil Nadu'
    });

    const isMainStore = orderBranchId === mainBranchId;
    if (isMainStore) {
      await ensureCustomItemsAsProducts(taxSummary.items);
    }

    const grandTotal = Math.ceil(taxSummary.grandTotal);

    // 3. Delete old items and insert updated items
    await query(`DELETE FROM order_items WHERE order_id = ?`, [id]);

    for (const item of taxSummary.items) {
      await query(
        `INSERT INTO order_items (
          order_id, product_id, product_name, variant_info, sku, hsn_code,
          price, quantity, gst_rate, taxable_amount, cgst_amount, sgst_amount,
          igst_amount, total_tax, total, image_url
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          id,
          item.product_id || item.id,
          item.product_name || item.name,
          item.variant_info || item.model_name || (item.size ? `${item.color || ''} · ${item.size}` : item.color || null),
          item.sku || null,
          item.hsn_code || '4202',
          item.price,
          item.quantity,
          item.gstRate || 18.00,
          item.taxableAmount,
          item.cgstAmount,
          item.sgstAmount,
          item.igstAmount,
          item.totalTax,
          item.lineTotal,
          item.image || item.image_url || null
        ]
      );
    }

    // 4. Update order financial totals
    await query(
      `UPDATE orders SET
         subtotal = ?,
         discount = ?,
         total_amount = ?,
         taxable_amount = ?,
         cgst_amount = ?,
         sgst_amount = ?,
         igst_amount = ?,
         notes = COALESCE(?, notes)
       WHERE id = ?`,
      [
        taxSummary.subtotal,
        taxSummary.discountAmount,
        grandTotal,
        taxSummary.taxableAmount,
        taxSummary.cgstAmount,
        taxSummary.sgstAmount,
        taxSummary.igstAmount,
        notes || null,
        id
      ]
    );

    // 5. Deduct new inventory for updated items inside the order's branch
    if (order.order_status !== 'cancelled') {
      await deductInventoryForOrder(taxSummary.items, `POS-EDIT-DEDUCT-${order.order_number}`, { query, branchId: orderBranchId });
    }

    // Fetch updated order and items
    const updatedOrder = (await query(`SELECT * FROM orders WHERE id = ?`, [id]))[0];
    updatedOrder.items = await query(`SELECT * FROM order_items WHERE order_id = ?`, [id]);
    updatedOrder.customer_email = cleanCustomerEmail(updatedOrder.customer_email);

    return sendSuccess(res, updatedOrder, 'POS order items updated successfully');
  } catch (error) {
    next(error);
  }
}

module.exports = {
  createOrder,
  createRazorpayPayment,
  verifyRazorpayPayment,
  cancelRazorpayPayment,
  cancelCustomerOrder,
  handleRazorpayWebhook,
  isValidRazorpayWebhookSignature,
  getOrderDetails,
  getMyOrders,
  validateCoupon,
  getAllOrdersAdmin,
  updateOrderStatus,
  createPOSOrder,
  processOrderReturn,
  deleteOrderAdmin,
  updatePOSOrderItems
};


