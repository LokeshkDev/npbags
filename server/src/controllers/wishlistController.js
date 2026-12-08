const { query } = require('../config/db');
const { sendSuccess, sendError } = require('../utils/response');

async function getWishlist(req, res, next) {
  try {
    const items = await query(
      `SELECT w.id AS wishlist_id, w.created_at AS added_at, p.*
       FROM wishlist w
       JOIN products p ON w.product_id = p.id
       WHERE w.user_id = ?
       ORDER BY w.created_at DESC`,
      [req.user.id]
    );

    if (items.length > 0) {
      const prodIds = Array.from(new Set(items.map((it) => it.id).filter(Boolean)));
      const ph = prodIds.map(() => '?').join(',');
      const imgRows = await query(
        `SELECT product_id, image_url FROM product_images WHERE product_id IN (${ph}) ORDER BY is_primary DESC, display_order ASC, id ASC`,
        prodIds
      );
      const imgMap = new Map();
      for (const row of imgRows) {
        if (!imgMap.has(row.product_id) && row.image_url) {
          imgMap.set(row.product_id, row.image_url);
        }
      }
      for (const item of items) {
        item.primary_image = imgMap.get(item.id) || null;
      }
    }

    return sendSuccess(res, items);
  } catch (error) {
    next(error);
  }
}

async function addToWishlist(req, res, next) {
  try {
    const { product_id } = req.body;
    if (!product_id) return sendError(res, 'Product ID is required.', 400);

    await query(
      `INSERT IGNORE INTO wishlist (user_id, product_id) VALUES (?, ?)`,
      [req.user.id, product_id]
    );

    return sendSuccess(res, { product_id }, 'Product added to wishlist');
  } catch (error) {
    next(error);
  }
}

async function removeFromWishlist(req, res, next) {
  try {
    const { productId } = req.params;
    await query(`DELETE FROM wishlist WHERE user_id = ? AND product_id = ?`, [req.user.id, productId]);
    return sendSuccess(res, { product_id: productId }, 'Product removed from wishlist');
  } catch (error) {
    next(error);
  }
}

module.exports = {
  getWishlist,
  addToWishlist,
  removeFromWishlist
};

