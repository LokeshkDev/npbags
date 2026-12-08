const slugify = require('slugify');
const { query } = require('../config/db');
const { sendSuccess, sendError } = require('../utils/response');
const { processUploadedFile, deleteUploadedFile } = require('../middleware/upload');

function normalizeDepartmentGender(value) {
  if (!value) return 'none';
  if (Array.isArray(value)) {
    const valid = value.map(v => String(v).trim().toLowerCase()).filter(v => ['women', 'men', 'boys', 'girls', 'kids', 'all', 'none'].includes(v));
    return valid.length > 0 ? Array.from(new Set(valid)).join(',') : 'none';
  }
  const parts = String(value).split(',').map(s => s.trim().toLowerCase()).filter(s => ['women', 'men', 'boys', 'girls', 'kids', 'all', 'none'].includes(s));
  return parts.length > 0 ? Array.from(new Set(parts)).join(',') : 'none';
}

async function getAllCategories(req, res, next) {
  try {
    const { gender, include_inactive } = req.query;
    const includeInactive = include_inactive === '1' || include_inactive === 'true';
    let whereClause = includeInactive ? 'WHERE 1=1' : 'WHERE c.is_active = TRUE';
    const params = [];

    if (gender && gender !== 'all') {
      const g = gender.toLowerCase();
      whereClause += ` AND (
        FIND_IN_SET(?, REPLACE(LOWER(c.gender), ' ', '')) > 0
        OR LOWER(c.gender) = 'all'
        OR FIND_IN_SET(?, REPLACE(LOWER(COALESCE(parent.gender, '')), ' ', '')) > 0
        OR LOWER(parent.gender) = 'all'
        OR c.id IN (SELECT DISTINCT sub.parent_id FROM categories sub WHERE (FIND_IN_SET(?, REPLACE(LOWER(sub.gender), ' ', '')) > 0 OR LOWER(sub.gender) = 'all') AND sub.parent_id IS NOT NULL)
      )`;
      params.push(g, g, g);
    }

    const categories = await query(
      `SELECT c.*, parent.name AS parent_name, parent.slug AS parent_slug, COUNT(p.id) AS product_count
       FROM categories c
       LEFT JOIN categories parent ON c.parent_id = parent.id
       LEFT JOIN products p ON p.category_id = c.id AND p.is_active = TRUE
       ${whereClause}
       GROUP BY c.id
       ORDER BY COALESCE(c.parent_id, c.id) ASC, (c.parent_id IS NOT NULL) ASC, c.display_order ASC, c.name ASC`,
      params
    );

    // Also build a nested tree: main categories with their subcategories array
    const categoryMap = {};
    const rootCategories = [];

    categories.forEach(cat => {
      categoryMap[cat.id] = { ...cat, subcategories: [] };
    });

    categories.forEach(cat => {
      if (cat.parent_id && categoryMap[cat.parent_id]) {
        categoryMap[cat.parent_id].subcategories.push(categoryMap[cat.id]);
      } else if (!cat.parent_id) {
        rootCategories.push(categoryMap[cat.id]);
      }
    });

    return sendSuccess(res, categories, 'Categories retrieved successfully', 200, {
      tree: rootCategories
    });
  } catch (error) {
    next(error);
  }
}

async function createCategory(req, res, next) {
  try {
    const { name, slug: customSlug, parent_id, description, display_order, gender, banner_image, banner_link } = req.body;
    if (!name) return sendError(res, 'Category name is required.', 400);

    let slug = customSlug
      ? slugify(customSlug, { lower: true, strict: true })
      : slugify(name, { lower: true, strict: true });

    const existing = await query(`SELECT id FROM categories WHERE slug = ?`, [slug]);
    if (existing.length > 0) {
      slug = `${slug}-${Math.floor(100 + Math.random() * 900)}`;
    }

    let image = (req.body.image && typeof req.body.image === 'string' && req.body.image.trim())
      ? req.body.image.trim()
      : null;
    if (req.file) {
      image = await processUploadedFile(req.file, 'categories');
    }

    const parentIdVal = parent_id && parent_id !== '0' && parent_id !== 'null' ? parseInt(parent_id, 10) : null;
    const genderVal = normalizeDepartmentGender(gender);

    const result = await query(
      `INSERT INTO categories (parent_id, slug, name, description, image, banner_image, banner_link, display_order, gender, is_active)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, TRUE)`,
      [parentIdVal, slug, name, description || null, image, banner_image || null, banner_link || null, Number(display_order) || 0, genderVal]
    );

    return sendSuccess(res, { id: result.insertId, parent_id: parentIdVal, slug, name, gender: genderVal, banner_link }, 'Category created successfully', 201);
  } catch (error) {
    next(error);
  }
}

async function updateCategory(req, res, next) {
  try {
    const { id } = req.params;
    const { name, slug: customSlug, parent_id, description, display_order, is_active, gender, banner_image, banner_link } = req.body;

    let image = null;
    let hasNewImage = false;
    if (req.file) {
      image = await processUploadedFile(req.file, 'categories');
      hasNewImage = true;
      const old = await query(`SELECT image FROM categories WHERE id = ?`, [id]);
      if (old.length > 0 && old[0].image) {
        await deleteUploadedFile(old[0].image);
      }
    } else if (req.body.image && typeof req.body.image === 'string' && req.body.image.trim()) {
      image = req.body.image.trim();
      hasNewImage = true;
    }

    let newSlug = null;
    if (customSlug) {
      newSlug = slugify(customSlug, { lower: true, strict: true });
      const duplicateSlug = await query(`SELECT id FROM categories WHERE slug = ? AND id != ?`, [newSlug, id]);
      if (duplicateSlug.length > 0) {
        return sendError(res, `Slug "${newSlug}" is already taken by another category.`, 400);
      }
    }

    let parentIdVal = null;
    let hasParentUpdate = false;
    if (parent_id !== undefined) {
      hasParentUpdate = true;
      parentIdVal = (parent_id && parent_id !== '0' && parent_id !== 'null') ? parseInt(parent_id, 10) : null;
      // Prevent setting parent to itself
      if (parentIdVal === parseInt(id, 10)) {
        return sendError(res, 'A category cannot be its own parent.', 400);
      }

      // Prevent circular hierarchy: parent cannot be one of this category's descendants
      if (parentIdVal !== null) {
        const allCats = await query(`SELECT id, parent_id FROM categories`);
        const childrenMap = new Map();
        allCats.forEach(c => {
          const key = c.parent_id ? String(c.parent_id) : 'root';
          if (!childrenMap.has(key)) childrenMap.set(key, []);
          childrenMap.get(key).push(Number(c.id));
        });

        const descendants = new Set();
        const stack = [...(childrenMap.get(String(id)) || [])];
        while (stack.length > 0) {
          const childId = stack.pop();
          if (descendants.has(childId)) continue;
          descendants.add(childId);
          stack.push(...(childrenMap.get(String(childId)) || []));
        }

        if (descendants.has(parentIdVal)) {
          return sendError(res, 'Cannot move a category under one of its own sub-items (circular hierarchy).', 400);
        }
      }
    }

    // Build dynamic UPDATE query so only provided fields are touched and NO undefined bind params exist
    const updates = [];
    const params = [];

    if (name !== undefined) {
      updates.push('name = ?');
      params.push(name);
    }
    if (newSlug) {
      updates.push('slug = ?');
      params.push(newSlug);
    }
    if (hasParentUpdate) {
      updates.push('parent_id = ?');
      params.push(parentIdVal);
    }
    if (description !== undefined) {
      updates.push('description = ?');
      params.push(description || null);
    }
    if (hasNewImage) {
      updates.push('image = ?');
      params.push(image);
    }
    if (display_order !== undefined) {
      updates.push('display_order = ?');
      params.push(Number(display_order) || 0);
    }
    if (is_active !== undefined) {
      updates.push('is_active = ?');
      params.push(is_active === true || is_active === 'true' || is_active === 1 || is_active === '1');
    }
    if (gender !== undefined) {
      updates.push('gender = ?');
      params.push(normalizeDepartmentGender(gender));
    }
    if (banner_image !== undefined) {
      updates.push('banner_image = ?');
      params.push(banner_image || null);
    }
    if (banner_link !== undefined) {
      updates.push('banner_link = ?');
      params.push(banner_link || null);
    }

    if (updates.length > 0) {
      params.push(id);
      await query(`UPDATE categories SET ${updates.join(', ')} WHERE id = ?`, params);
    }

    return sendSuccess(res, { id }, 'Category updated successfully');
  } catch (error) {
    next(error);
  }
}

async function deleteCategory(req, res, next) {
  try {
    const { id } = req.params;
    const old = await query(`SELECT image FROM categories WHERE id = ?`, [id]);
    if (old.length > 0 && old[0].image) {
      await deleteUploadedFile(old[0].image);
    }

    // Children will have parent_id set to NULL automatically by foreign key ON DELETE SET NULL
    await query(`DELETE FROM categories WHERE id = ?`, [id]);
    return sendSuccess(res, null, 'Category deleted successfully');
  } catch (error) {
    next(error);
  }
}

module.exports = {
  getAllCategories,
  createCategory,
  updateCategory,
  deleteCategory
};
