const bcrypt = require('bcryptjs');
const { query } = require('../config/db');
const { sendSuccess, sendError } = require('../utils/response');
const { getMainBranchId, invalidateMainBranchCache } = require('../utils/branchStock');
const { invalidateUserAuthCache } = require('../middleware/auth');

/**
 * Ensures pushed branch_stocks allocations propagate to branch_variant_stocks so POS never hits 0 on variants.
 */
async function syncBranchPushVariants(branchId, productId, targetStock, mainBranchId) {
  const bId = parseInt(branchId, 10);
  if (!bId || bId === mainBranchId || !productId) return;
  const variants = await query('SELECT id, stock_quantity FROM product_variants WHERE product_id = ? ORDER BY id ASC', [productId]);
  if (variants.length === 0) return;

  if (variants.length === 1) {
    await query(
      `INSERT INTO branch_variant_stocks (branch_id, product_id, variant_id, stock, is_active)
       VALUES (?, ?, ?, ?, 1)
       ON DUPLICATE KEY UPDATE stock = VALUES(stock), is_active = 1, updated_at = CURRENT_TIMESTAMP`,
      [bId, productId, variants[0].id, targetStock]
    );
    return;
  }

  // Multi-variant: preserve existing non-zero BVS split; seed from main ratios (or first variant) when empty
  const existingSumRows = await query(
    'SELECT COALESCE(SUM(stock), 0) AS total FROM branch_variant_stocks WHERE branch_id = ? AND product_id = ?',
    [bId, productId]
  );
  const existingSum = parseInt(existingSumRows[0]?.total || 0, 10);
  if (existingSum > 0 || targetStock <= 0) return;

  const totalMainVar = variants.reduce((sum, v) => sum + Math.max(0, parseInt(v.stock_quantity, 10) || 0), 0);
  let remaining = targetStock;
  for (let i = 0; i < variants.length; i++) {
    const v = variants[i];
    let alloc = 0;
    if (totalMainVar > 0) {
      alloc = i === variants.length - 1
        ? remaining
        : Math.min(remaining, Math.floor((Math.max(0, parseInt(v.stock_quantity, 10) || 0) / totalMainVar) * targetStock));
    } else if (i === 0) {
      alloc = remaining;
    }
    remaining = Math.max(0, remaining - alloc);
    await query(
      `INSERT INTO branch_variant_stocks (branch_id, product_id, variant_id, stock, is_active)
       VALUES (?, ?, ?, ?, 1)
       ON DUPLICATE KEY UPDATE stock = VALUES(stock), is_active = 1, updated_at = CURRENT_TIMESTAMP`,
      [bId, productId, v.id, alloc]
    );
  }
}

// 1. Get all branches with user count
async function getAllBranches(req, res, next) {
  try {
    const branches = await query(`
      SELECT b.*,
             (SELECT COUNT(*) FROM users u WHERE u.branch_id = b.id AND u.role IN ('branch_admin', 'branch_staff', 'admin')) AS staff_count
      FROM branches b
      ORDER BY b.id ASC
    `);

    return sendSuccess(res, { branches }, 'Branches retrieved successfully');
  } catch (error) {
    next(error);
  }
}

// 2. Get single branch by ID with its users
async function getBranchById(req, res, next) {
  try {
    const { id } = req.params;
    const branches = await query('SELECT * FROM branches WHERE id = ?', [id]);
    if (!branches || branches.length === 0) {
      return sendError(res, 'Branch not found', 404);
    }

    const branch = branches[0];
    const users = await query(
      `SELECT id, name, email, role, phone, allowed_menus, created_at
       FROM users
       WHERE branch_id = ? AND role IN ('branch_admin', 'branch_staff', 'admin')
       ORDER BY id ASC`,
      [id]
    );

    branch.users = users.map(u => ({
      ...u,
      allowed_menus: u.allowed_menus ? (typeof u.allowed_menus === 'string' ? JSON.parse(u.allowed_menus) : u.allowed_menus) : null
    }));

    return sendSuccess(res, { branch }, 'Branch details retrieved');
  } catch (error) {
    next(error);
  }
}

// 3. Create a new branch
async function createBranch(req, res, next) {
  try {
    const { name, code, phone, email, address, city, state, pincode, is_active } = req.body;

    if (!name || !code) {
      return sendError(res, 'Branch Name and unique Code are required', 400);
    }

    const cleanCode = code.trim().toUpperCase();
    const existing = await query('SELECT id FROM branches WHERE UPPER(code) = ?', [cleanCode]);
    if (existing.length > 0) {
      return sendError(res, `A branch with code "${cleanCode}" already exists`, 409);
    }

    const result = await query(
      `INSERT INTO branches (name, code, phone, email, address, city, state, pincode, is_active)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        name.trim(),
        cleanCode,
        phone ? phone.trim() : null,
        email ? email.trim() : null,
        address ? address.trim() : null,
        city ? city.trim() : null,
        state ? state.trim() : null,
        pincode ? pincode.trim() : null,
        is_active === false || is_active === 0 ? 0 : 1
      ]
    );

    const newBranch = await query('SELECT * FROM branches WHERE id = ?', [result.insertId]);
    invalidateMainBranchCache();
    return sendSuccess(res, { branch: newBranch[0] }, 'Branch created successfully', 201);
  } catch (error) {
    next(error);
  }
}

// 4. Update branch
async function updateBranch(req, res, next) {
  try {
    const { id } = req.params;
    const { name, code, phone, email, address, city, state, pincode, is_active } = req.body;

    const existing = await query('SELECT * FROM branches WHERE id = ?', [id]);
    if (existing.length === 0) {
      return sendError(res, 'Branch not found', 404);
    }

    let cleanCode = existing[0].code;
    if (code) {
      cleanCode = code.trim().toUpperCase();
      const duplicate = await query('SELECT id FROM branches WHERE UPPER(code) = ? AND id != ?', [cleanCode, id]);
      if (duplicate.length > 0) {
        return sendError(res, `Code "${cleanCode}" is already in use by another branch`, 409);
      }
    }

    await query(
      `UPDATE branches SET
         name = COALESCE(?, name),
         code = COALESCE(?, code),
         phone = ?,
         email = ?,
         address = ?,
         city = ?,
         state = ?,
         pincode = ?,
         is_active = COALESCE(?, is_active)
       WHERE id = ?`,
      [
        name ? name.trim() : null,
        cleanCode,
        phone !== undefined ? (phone ? phone.trim() : null) : existing[0].phone,
        email !== undefined ? (email ? email.trim() : null) : existing[0].email,
        address !== undefined ? (address ? address.trim() : null) : existing[0].address,
        city !== undefined ? (city ? city.trim() : null) : existing[0].city,
        state !== undefined ? (state ? state.trim() : null) : existing[0].state,
        pincode !== undefined ? (pincode ? pincode.trim() : null) : existing[0].pincode,
        is_active !== undefined ? (is_active ? 1 : 0) : existing[0].is_active,
        id
      ]
    );

    const updated = await query('SELECT * FROM branches WHERE id = ?', [id]);
    invalidateMainBranchCache();
    return sendSuccess(res, { branch: updated[0] }, 'Branch updated successfully');
  } catch (error) {
    next(error);
  }
}

// 5. Delete branch
async function deleteBranch(req, res, next) {
  try {
    const { id } = req.params;
    if (String(id) === '1') {
      return sendError(res, 'Cannot delete the Main Head Store branch', 400);
    }

    const branch = await query('SELECT id, name FROM branches WHERE id = ?', [id]);
    if (branch.length === 0) {
      return sendError(res, 'Branch not found', 404);
    }

    // Unlink users from this branch
    await query('UPDATE users SET branch_id = 1 WHERE branch_id = ?', [id]);
    await query('DELETE FROM branches WHERE id = ?', [id]);

    return sendSuccess(res, null, `Branch "${branch[0].name}" deleted successfully`);
  } catch (error) {
    next(error);
  }
}

// 6. Get all branch users across all branches
async function getAllBranchUsers(req, res, next) {
  try {
    const users = await query(`
      SELECT u.id, u.name, u.email, u.role, u.branch_id, u.allowed_menus, u.phone, u.created_at,
             b.name AS branch_name, b.code AS branch_code
      FROM users u
      LEFT JOIN branches b ON u.branch_id = b.id
      WHERE u.role IN ('branch_admin', 'branch_staff', 'admin')
      ORDER BY u.id ASC
    `);

    const parsedUsers = users.map(u => ({
      ...u,
      allowed_menus: u.allowed_menus ? (typeof u.allowed_menus === 'string' ? JSON.parse(u.allowed_menus) : u.allowed_menus) : null
    }));

    return sendSuccess(res, { users: parsedUsers }, 'Branch users retrieved');
  } catch (error) {
    next(error);
  }
}

// 7. Create a new branch user login
async function createBranchUser(req, res, next) {
  try {
    const { name, email, password, role, branch_id, allowed_menus, phone } = req.body;

    if (!name || !email || !password) {
      return sendError(res, 'Name, email, and password are required', 400);
    }

    const cleanEmail = email.toLowerCase().trim();
    const existing = await query('SELECT id FROM users WHERE email = ?', [cleanEmail]);
    if (existing.length > 0) {
      return sendError(res, `A user with email "${cleanEmail}" already exists`, 409);
    }

    const assignedRole = role && ['branch_admin', 'branch_staff', 'admin'].includes(role) ? role : 'branch_admin';
    const assignedBranchId = branch_id ? parseInt(branch_id, 10) : 1;

    // Default allowed menus for branch staff if not explicitly configured
    const menus = Array.isArray(allowed_menus) && allowed_menus.length > 0
      ? allowed_menus
      : ['dashboard', 'pos', 'orders', 'inventory', 'products', 'customers'];

    const passwordHash = await bcrypt.hash(password, 10);

    const result = await query(
      `INSERT INTO users (name, email, password, role, branch_id, allowed_menus, phone)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [name.trim(), cleanEmail, passwordHash, assignedRole, assignedBranchId, JSON.stringify(menus), phone ? phone.trim() : null]
    );

    const created = await query(
      `SELECT u.id, u.name, u.email, u.role, u.branch_id, u.allowed_menus, u.phone,
              b.name AS branch_name, b.code AS branch_code
       FROM users u
       LEFT JOIN branches b ON u.branch_id = b.id
       WHERE u.id = ?`,
      [result.insertId]
    );

    const u = created[0];
    if (u.allowed_menus && typeof u.allowed_menus === 'string') {
      try { u.allowed_menus = JSON.parse(u.allowed_menus); } catch (e) {}
    }

    return sendSuccess(res, { user: u }, 'Branch user created successfully', 201);
  } catch (error) {
    next(error);
  }
}

// 8. Update branch user
async function updateBranchUser(req, res, next) {
  try {
    const { id } = req.params;
    const { name, email, password, role, branch_id, allowed_menus, phone } = req.body;

    const existing = await query('SELECT * FROM users WHERE id = ?', [id]);
    if (existing.length === 0) {
      return sendError(res, 'User not found', 404);
    }

    if (email) {
      const cleanEmail = email.toLowerCase().trim();
      const duplicate = await query('SELECT id FROM users WHERE email = ? AND id != ?', [cleanEmail, id]);
      if (duplicate.length > 0) {
        return sendError(res, `Email "${cleanEmail}" is already used by another user`, 409);
      }
    }

    let passwordHash = existing[0].password;
    if (password && password.trim()) {
      passwordHash = await bcrypt.hash(password.trim(), 10);
    }

    const assignedRole = role && ['branch_admin', 'branch_staff', 'admin'].includes(role) ? role : existing[0].role;
    const assignedBranchId = branch_id !== undefined ? (branch_id ? parseInt(branch_id, 10) : null) : existing[0].branch_id;

    let menusJson = existing[0].allowed_menus;
    if (allowed_menus !== undefined) {
      menusJson = Array.isArray(allowed_menus) ? JSON.stringify(allowed_menus) : null;
    }

    await query(
      `UPDATE users SET
         name = COALESCE(?, name),
         email = COALESCE(?, email),
         password = ?,
         role = ?,
         branch_id = ?,
         allowed_menus = ?,
         phone = ?
       WHERE id = ?`,
      [
        name ? name.trim() : null,
        email ? email.toLowerCase().trim() : null,
        passwordHash,
        assignedRole,
        assignedBranchId,
        menusJson,
        phone !== undefined ? (phone ? phone.trim() : null) : existing[0].phone,
        id
      ]
    );

    const updated = await query(
      `SELECT u.id, u.name, u.email, u.role, u.branch_id, u.allowed_menus, u.phone,
              b.name AS branch_name, b.code AS branch_code
       FROM users u
       LEFT JOIN branches b ON u.branch_id = b.id
       WHERE u.id = ?`,
      [id]
    );

    const u = updated[0];
    if (u.allowed_menus && typeof u.allowed_menus === 'string') {
      try { u.allowed_menus = JSON.parse(u.allowed_menus); } catch (e) {}
    }
    invalidateUserAuthCache(id);

    return sendSuccess(res, { user: u }, 'Branch user updated successfully');
  } catch (error) {
    next(error);
  }
}

// 9. Delete branch user
async function deleteBranchUser(req, res, next) {
  try {
    const { id } = req.params;
    if (String(id) === '1') {
      return sendError(res, 'Cannot delete the primary Store Administrator account', 400);
    }

    const user = await query('SELECT id, name FROM users WHERE id = ?', [id]);
    if (user.length === 0) {
      return sendError(res, 'User not found', 404);
    }

    await query('DELETE FROM users WHERE id = ?', [id]);
    invalidateUserAuthCache(id);
    return sendSuccess(res, null, `Branch user "${user[0].name}" deleted`);
  } catch (error) {
    next(error);
  }
}

// 10. Get all products and live stock pushed to a branch
async function getBranchStocks(req, res, next) {
  try {
    const { id } = req.params;
    const stocks = await query(`
      SELECT bs.id, bs.branch_id, bs.product_id, bs.stock, bs.low_stock_threshold, bs.is_active, bs.updated_at,
             p.name AS product_name, p.price, p.sale_price, p.mrp, p.barcode_short_name,
             COALESCE(p.stock, 0) AS main_branch_stock,
             (SELECT barcode FROM product_barcodes WHERE product_id = p.id AND status = 'active' ORDER BY is_primary DESC, id ASC LIMIT 1) AS barcode,
             (SELECT GROUP_CONCAT(barcode) FROM product_barcodes WHERE product_id = p.id AND status = 'active') AS barcodes,
             (SELECT sku FROM product_variants WHERE product_id = p.id ORDER BY id ASC LIMIT 1) AS sku,
             (SELECT image_url FROM product_images WHERE product_id = p.id ORDER BY is_primary DESC, id ASC LIMIT 1) AS image,
             c.name AS category_name, c.id AS category_id
      FROM branch_stocks bs
      JOIN products p ON bs.product_id = p.id
      LEFT JOIN categories c ON p.category_id = c.id
      WHERE bs.branch_id = ?
      ORDER BY bs.updated_at DESC, p.name ASC
    `, [id]);

    return sendSuccess(res, { stocks }, 'Branch stocks retrieved');
  } catch (error) {
    next(error);
  }
}

// 11. Push specific product(s) to a branch with allocated stock
async function pushProductsToBranch(req, res, next) {
  try {
    const { id } = req.params;
    const { products } = req.body; // Array of { product_id, stock, low_stock_threshold } or single object

    const branch = await query('SELECT id, name FROM branches WHERE id = ?', [id]);
    if (branch.length === 0) {
      return sendError(res, 'Target branch not found', 404);
    }

    const items = Array.isArray(products) ? products : [req.body];
    if (items.length === 0 || !items[0].product_id) {
      return sendError(res, 'At least one product with product_id is required', 400);
    }

    const mainBranchId = await getMainBranchId({ query });
    let affectedCount = 0;
    for (const item of items) {
      const pId = String(item.product_id);
      const stock = Math.max(0, parseInt(item.stock, 10) || 0);
      const lowThresh = Math.max(1, parseInt(item.low_stock_threshold, 10) || 5);

      await query(`
        INSERT INTO branch_stocks (branch_id, product_id, stock, low_stock_threshold, is_active)
        VALUES (?, ?, ?, ?, 1)
        ON DUPLICATE KEY UPDATE
          stock = VALUES(stock),
          low_stock_threshold = VALUES(low_stock_threshold),
          is_active = 1,
          updated_at = CURRENT_TIMESTAMP
      `, [id, pId, stock, lowThresh]);
      await syncBranchPushVariants(id, pId, stock, mainBranchId);
      affectedCount++;
    }

    return sendSuccess(res, { count: affectedCount }, `Successfully pushed ${affectedCount} product(s) to ${branch[0].name}`);
  } catch (error) {
    next(error);
  }
}

// 12. Push an entire Category to a branch with default stock
async function pushCategoryToBranch(req, res, next) {
  try {
    const { id } = req.params;
    const { category_id, default_stock = 10, low_stock_threshold = 5 } = req.body;

    if (!category_id) {
      return sendError(res, 'Category ID is required', 400);
    }

    const branch = await query('SELECT id, name FROM branches WHERE id = ?', [id]);
    if (branch.length === 0) {
      return sendError(res, 'Target branch not found', 404);
    }

    const cat = await query('SELECT id, name FROM categories WHERE id = ?', [category_id]);
    if (cat.length === 0) {
      return sendError(res, 'Category not found', 404);
    }

    // Get all products belonging to this category
    const catProducts = await query('SELECT id, name FROM products WHERE category_id = ?', [category_id]);
    if (catProducts.length === 0) {
      return sendError(res, `No products found under category "${cat[0].name}"`, 404);
    }

    const mainBranchId = await getMainBranchId({ query });
    const stock = Math.max(0, parseInt(default_stock, 10) || 0);
    const lowThresh = Math.max(1, parseInt(low_stock_threshold, 10) || 5);

    let pushedCount = 0;
    for (const prod of catProducts) {
      await query(`
        INSERT INTO branch_stocks (branch_id, product_id, stock, low_stock_threshold, is_active)
        VALUES (?, ?, ?, ?, 1)
        ON DUPLICATE KEY UPDATE
          stock = VALUES(stock),
          low_stock_threshold = VALUES(low_stock_threshold),
          is_active = 1,
          updated_at = CURRENT_TIMESTAMP
      `, [id, prod.id, stock, lowThresh]);
      await syncBranchPushVariants(id, prod.id, stock, mainBranchId);
      pushedCount++;
    }

    return sendSuccess(
      res,
      { pushed_count: pushedCount, category_name: cat[0].name, branch_name: branch[0].name },
      `Successfully pushed ${pushedCount} products from category "${cat[0].name}" to ${branch[0].name}`
    );
  } catch (error) {
    next(error);
  }
}

// 13. Update branch product stock
async function updateBranchProductStock(req, res, next) {
  try {
    const { id, productId } = req.params;
    const { stock, low_stock_threshold, is_active } = req.body;

    const existing = await query('SELECT id, stock, is_active, low_stock_threshold FROM branch_stocks WHERE branch_id = ? AND product_id = ?', [id, productId]);
    if (existing.length === 0) {
      await query(`
        INSERT INTO branch_stocks (branch_id, product_id, stock, low_stock_threshold, is_active)
        VALUES (?, ?, ?, ?, ?)
      `, [
        id,
        productId,
        stock !== undefined ? parseInt(stock, 10) : 0,
        low_stock_threshold !== undefined ? parseInt(low_stock_threshold, 10) : 5,
        is_active !== undefined ? (is_active ? 1 : 0) : 1
      ]);
    } else {
      await query(`
        UPDATE branch_stocks
        SET stock = COALESCE(?, stock),
            low_stock_threshold = COALESCE(?, low_stock_threshold),
            is_active = COALESCE(?, is_active),
            updated_at = CURRENT_TIMESTAMP
        WHERE branch_id = ? AND product_id = ?
      `, [
        stock !== undefined ? parseInt(stock, 10) : null,
        low_stock_threshold !== undefined ? parseInt(low_stock_threshold, 10) : null,
        is_active !== undefined ? (is_active ? 1 : 0) : null,
        id,
        productId
      ]);
    }

    if (Array.isArray(req.body.variants)) {
      for (const v of req.body.variants) {
        if (v.id && v.branch_stock !== undefined) {
          await query(`
            INSERT INTO branch_variant_stocks (branch_id, product_id, variant_id, stock)
            VALUES (?, ?, ?, ?)
            ON DUPLICATE KEY UPDATE stock = VALUES(stock)
          `, [id, productId, v.id, parseInt(v.branch_stock, 10) || 0]);
        }
      }
      const sumBvs = await query('SELECT COALESCE(SUM(stock), 0) AS total FROM branch_variant_stocks WHERE branch_id = ? AND product_id = ?', [id, productId]);
      if (sumBvs[0]?.total > 0 || req.body.variants.length > 0) {
        await query('UPDATE branch_stocks SET stock = ? WHERE branch_id = ? AND product_id = ?', [sumBvs[0]?.total || 0, id, productId]);
      }
    }

    return sendSuccess(res, null, 'Branch product stock updated');
  } catch (error) {
    next(error);
  }
}

// 14. Push / transfer stock from regional branch back to Main Branch (Head Warehouse)
async function pushStockToMainBranch(req, res, next) {
  try {
    const { id, productId } = req.params;
    const { quantity } = req.body;
    const transferQty = parseInt(quantity, 10);

    if (!transferQty || transferQty <= 0) {
      return sendError(res, 'Transfer quantity must be greater than 0', 400);
    }

    // 1. Fetch current branch stock
    const branchRows = await query(`
      SELECT bs.*, b.name AS branch_name, p.name AS product_name, COALESCE(p.stock, 0) AS main_stock
      FROM branch_stocks bs
      JOIN branches b ON bs.branch_id = b.id
      JOIN products p ON bs.product_id = p.id
      WHERE bs.branch_id = ? AND bs.product_id = ?
    `, [id, productId]);

    if (branchRows.length === 0) {
      return sendError(res, 'Product is not allocated to this branch', 404);
    }

    const currentBranchStock = parseInt(branchRows[0].stock, 10) || 0;
    if (currentBranchStock < transferQty) {
      return sendError(res, `Cannot transfer ${transferQty} unit(s). Branch only has ${currentBranchStock} unit(s) available.`, 400);
    }

    // 2. Decrement branch stock
    await query(`
      UPDATE branch_stocks
      SET stock = stock - ?,
          updated_at = CURRENT_TIMESTAMP
      WHERE branch_id = ? AND product_id = ?
    `, [transferQty, id, productId]);

    // 3. Increment Main Branch stock (Central warehouse products table)
    await query(`
      UPDATE products
      SET stock = stock + ?,
          updated_at = CURRENT_TIMESTAMP
      WHERE id = ?
    `, [transferQty, productId]);

    // Update variant stock symmetrically if single variant exists
    try {
      const vRows = await query('SELECT id, stock_quantity FROM product_variants WHERE product_id = ?', [productId]);
      if (vRows.length === 1) {
        await query('UPDATE product_variants SET stock_quantity = stock_quantity + ? WHERE id = ?', [transferQty, vRows[0].id]);
        await query(
          `INSERT INTO branch_variant_stocks (branch_id, product_id, variant_id, stock, is_active)
           VALUES (?, ?, ?, ?, 1)
           ON DUPLICATE KEY UPDATE stock = GREATEST(0, stock - ?), is_active = 1, updated_at = CURRENT_TIMESTAMP`,
          [id, productId, vRows[0].id, Math.max(0, currentBranchStock - transferQty), transferQty]
        );
      }
    } catch (vErr) {
      console.warn('Variant stock update skipped:', vErr.message);
    }

    // 4. Record transaction in audit log for both source and Main destination
    const mainBranchId = await getMainBranchId({ query });
    const newBranchStock = currentBranchStock - transferQty;
    const newMainStock = (parseInt(branchRows[0].main_stock, 10) || 0) + transferQty;

    try {
      await query(`
        INSERT INTO inventory_transactions (
          product_id, variant_sku, type, change_qty, balance_after, reference, notes, quantity_before, source, user_id, branch_id
        )
        VALUES
          (?, ?, 'Branch Push to Main', ?, ?, ?, ?, ?, 'branch_transfer', ?, ?),
          (?, ?, 'Branch Push to Main', ?, ?, ?, ?, ?, 'branch_transfer', ?, ?)
      `, [
        productId,
        branchRows[0].sku || 'DEFAULT',
        -transferQty,
        newBranchStock,
        `TRANSFER-FROM-BR-${id}`,
        `Stock pushed to Main Store from ${branchRows[0].branch_name}`,
        currentBranchStock,
        req.user?.id || null,
        id,
        productId,
        branchRows[0].sku || 'DEFAULT',
        transferQty,
        newMainStock,
        `TRANSFER-FROM-BR-${id}`,
        `Stock received at Main Store from ${branchRows[0].branch_name}`,
        parseInt(branchRows[0].main_stock, 10) || 0,
        req.user?.id || null,
        mainBranchId
      ]);
    } catch (tErr) {
      console.warn('Inventory transaction log skipped:', tErr.message);
    }

    return sendSuccess(res, {
      product_id: productId,
      product_name: branchRows[0].product_name,
      transferred_qty: transferQty,
      branch_stock: newBranchStock,
      main_branch_stock: newMainStock
    }, `Successfully transferred ${transferQty} unit(s) of "${branchRows[0].product_name}" to Main Branch! Main Branch stock is now ${newMainStock}.`);
  } catch (error) {
    next(error);
  }
}

// 14. Get complete catalog with main stock, branch stocks, and variant/model names for Branch Push page
async function getBranchTransferCatalog(req, res, next) {
  try {
    const mainBranchId = await getMainBranchId({ query });
    let branchId = parseInt(req.query.branch_id, 10);
    if (!branchId) {
      const firstRegional = await query("SELECT id FROM branches WHERE id <> ? AND UPPER(code) <> 'MAIN' ORDER BY id ASC LIMIT 1", [mainBranchId]);
      branchId = firstRegional[0]?.id || mainBranchId;
    }
    const { search, category_id, stock_filter } = req.query;

    let sql = `
      SELECT p.id, p.name, p.slug, p.price, p.sale_price, p.mrp, p.category_id, p.barcode_short_name,
             COALESCE(p.stock, 0) AS main_stock,
             c.name AS category_name,
             COALESCE(bs.stock, 0) AS branch_stock,
             COALESCE(bs.is_active, 1) AS is_branch_active
      FROM products p
      LEFT JOIN categories c ON p.category_id = c.id
      LEFT JOIN branch_stocks bs ON bs.product_id = p.id AND bs.branch_id = ?
      WHERE COALESCE(p.is_active, 1) = 1
        AND (
          p.branch_id IS NULL
          OR p.branch_id = ?
          OR p.branch_id = ?
          OR EXISTS (
            SELECT 1 FROM branch_stocks bsm
            WHERE bsm.product_id = p.id AND bsm.branch_id = ? AND bsm.is_active = 1
          )
        )
    `;
    const params = [branchId, mainBranchId, branchId, mainBranchId];

    if (category_id && category_id !== 'all') {
      sql += ` AND p.category_id = ?`;
      params.push(category_id);
    }

    if (search && search.trim()) {
      const q = `%${search.trim()}%`;
      sql += ` AND (
        p.name LIKE ? OR p.barcode_short_name LIKE ?
        OR EXISTS (
          SELECT 1 FROM product_barcodes pb
          WHERE pb.product_id = p.id AND pb.status = 'active' AND pb.barcode LIKE ?
        )
        OR EXISTS (
          SELECT 1 FROM product_variants pv
          WHERE pv.product_id = p.id AND (pv.model_name LIKE ? OR pv.sku LIKE ? OR pv.color_name LIKE ?)
        )
      )`;
      params.push(q, q, q, q, q, q);
    }

    sql += ` ORDER BY p.name ASC`;

    const products = await query(sql, params);
    if (products.length === 0) {
      return sendSuccess(res, { products: [], total: 0 });
    }

    const productIds = products.map(p => p.id);
    const placeholders = productIds.map(() => '?').join(',');

    // Batch fetch variants, images, and active barcodes in 3 parallel queries (zero correlated subqueries)
    const [variants, allImages, allBarcodes] = await Promise.all([
      query(`
        SELECT pv.id, pv.product_id, pv.color_name, pv.color_hex, pv.model_name, pv.size_name,
               COALESCE(pv.stock_quantity, 0) AS main_stock,
               pv.purchase_price, pv.purchase_rate_alias, pv.price, pv.sale_price, pv.mrp, pv.sku,
               pv.image_url,
               COALESCE(bvs.stock, 0) AS branch_stock
        FROM product_variants pv
        LEFT JOIN branch_variant_stocks bvs ON bvs.variant_id = pv.id AND bvs.branch_id = ?
        WHERE pv.product_id IN (${placeholders})
        ORDER BY pv.id ASC
      `, [branchId, ...productIds]),
      query(
        `SELECT product_id, image_url, color_name, is_primary FROM product_images
         WHERE product_id IN (${placeholders}) ORDER BY is_primary DESC, id ASC`,
        productIds
      ),
      query(
        `SELECT product_id, variant_id, barcode, is_primary FROM product_barcodes
         WHERE product_id IN (${placeholders}) AND status = 'active'
         ORDER BY is_primary DESC, id ASC`,
        productIds
      )
    ]);

    const primaryImageByProd = new Map();
    const colorImagesByProd = new Map();
    for (const img of allImages) {
      if (!primaryImageByProd.has(img.product_id) && img.image_url) {
        primaryImageByProd.set(img.product_id, img.image_url);
      }
      if (img.image_url && img.color_name) {
        if (!colorImagesByProd.has(img.product_id)) colorImagesByProd.set(img.product_id, []);
        colorImagesByProd.get(img.product_id).push(img);
      }
    }

    const primaryBarcodeByProd = new Map();
    const barcodeByVar = new Map();
    for (const b of allBarcodes) {
      if (!primaryBarcodeByProd.has(b.product_id)) primaryBarcodeByProd.set(b.product_id, b.barcode);
      if (b.variant_id && !barcodeByVar.has(b.variant_id)) barcodeByVar.set(b.variant_id, b.barcode);
    }

    const variantMap = new Map();
    for (const v of variants) {
      v.barcode = barcodeByVar.get(v.id) || null;
      if (v.image_url && String(v.image_url).trim()) {
        v.effective_image = v.image_url;
      } else {
        const imgs = colorImagesByProd.get(v.product_id) || [];
        const matchedImg = imgs.find(img =>
          (v.model_name && img.color_name === v.model_name) ||
          (v.color_name && img.color_name === v.color_name)
        );
        v.effective_image = matchedImg ? matchedImg.image_url : null;
      }
      if (!variantMap.has(v.product_id)) {
        variantMap.set(v.product_id, []);
      }
      variantMap.get(v.product_id).push(v);
    }

    let result = products.map(p => {
      const pVariants = variantMap.get(p.id) || [];
      if (pVariants.length === 1 && Number(pVariants[0].branch_stock || 0) === 0 && Number(p.branch_stock || 0) > 0) {
        pVariants[0].branch_stock = Number(p.branch_stock) || 0;
      }
      const sumVariantBranchStock = pVariants.reduce((sum, v) => sum + (Number(v.branch_stock) || 0), 0);
      const branchStock = sumVariantBranchStock > 0 ? sumVariantBranchStock : (Number(p.branch_stock) || 0);
      return {
        ...p,
        barcode: primaryBarcodeByProd.get(p.id) || null,
        image: primaryImageByProd.get(p.id) || null,
        branch_stock: branchStock,
        variants: pVariants
      };
    });

    // Optional stock filtering
    if (stock_filter === 'source_available') {
      result = result.filter(p => p.main_stock > 0 || p.variants.some(v => v.main_stock > 0));
    } else if (stock_filter === 'branch_has_stock') {
      result = result.filter(p => p.branch_stock > 0 || p.variants.some(v => v.branch_stock > 0));
    } else if (stock_filter === 'branch_low') {
      result = result.filter(p => p.branch_stock <= 5);
    } else if (stock_filter === 'branch_out') {
      result = result.filter(p => p.branch_stock === 0);
    }

    return sendSuccess(res, { products: result, total: result.length });
  } catch (error) {
    next(error);
  }
}

// 15. Unified Branch Stock Transfer (Main ➔ Branch and Branch ➔ Main) with variant/model support
async function transferBranchStock(req, res, next) {
  try {
    const fromBranchId = parseInt(req.body.from_branch_id, 10);
    const toBranchId = parseInt(req.body.to_branch_id, 10);
    const items = Array.isArray(req.body.items) ? req.body.items : [];

    if (!fromBranchId || !toBranchId || fromBranchId === toBranchId) {
      return sendError(res, 'Valid distinct source and destination branches are required', 400);
    }
    if (items.length === 0) {
      return sendError(res, 'At least one item is required to transfer', 400);
    }

    const mainBranchId = await getMainBranchId({ query });
    const branches = await query('SELECT id, name, code FROM branches WHERE id IN (?, ?)', [fromBranchId, toBranchId]);
    const fromBranch = branches.find(b => b.id === fromBranchId) || { id: fromBranchId, name: fromBranchId === mainBranchId ? 'Main Store' : `Branch #${fromBranchId}` };
    const toBranch = branches.find(b => b.id === toBranchId) || { id: toBranchId, name: toBranchId === mainBranchId ? 'Main Store' : `Branch #${toBranchId}` };

    let totalTransferred = 0;
    const transferSummary = [];

    for (const item of items) {
      const pId = item.product_id;
      let vId = item.variant_id ? Number(item.variant_id) : null;
      const qty = parseInt(item.quantity, 10);

      if (!pId || !qty || qty <= 0) continue;

      const prodRows = await query('SELECT id, name, COALESCE(stock, 0) AS stock FROM products WHERE id = ?', [pId]);
      if (prodRows.length === 0) continue;
      const product = prodRows[0];

      let variant = null;
      if (vId) {
        const vRows = await query('SELECT id, model_name, sku, COALESCE(stock_quantity, 0) AS stock FROM product_variants WHERE id = ?', [vId]);
        if (vRows.length > 0) variant = vRows[0];
      } else {
        const allVarRows = await query('SELECT id, model_name, sku, COALESCE(stock_quantity, 0) AS stock FROM product_variants WHERE product_id = ? ORDER BY id ASC', [pId]);
        if (allVarRows.length === 1) {
          variant = allVarRows[0];
          vId = variant.id;
        }
      }

      let fromBefore = 0;
      let fromAfter = 0;
      let toBefore = 0;
      let toAfter = 0;

      // Check available stock at source
      if (fromBranchId === mainBranchId) {
        const availableStock = variant
          ? ((variant.stock === 0 && !item.variant_id && product.stock > 0) ? product.stock : variant.stock)
          : product.stock;
        if (availableStock < qty) {
          return sendError(res, `Cannot transfer ${qty} unit(s) of "${product.name}${variant?.model_name ? ` (${variant.model_name})` : ''}". ${fromBranch.name} only has ${availableStock} available.`, 400);
        }
        fromBefore = availableStock;
        fromAfter = Math.max(0, fromBefore - qty);

        if (vId) {
          await query('UPDATE product_variants SET stock_quantity = ? WHERE id = ?', [fromAfter, vId]);
          const sumRow = await query('SELECT COALESCE(SUM(stock_quantity), 0) as total FROM product_variants WHERE product_id = ?', [pId]);
          await query('UPDATE products SET stock = ? WHERE id = ?', [sumRow[0]?.total || 0, pId]);
        } else {
          await query('UPDATE products SET stock = GREATEST(0, stock - ?) WHERE id = ?', [qty, pId]);
        }

        // Increment Target Branch stock
        const toBsBefore = await query('SELECT stock FROM branch_stocks WHERE branch_id = ? AND product_id = ?', [toBranchId, pId]);
        const toBvsBefore = vId ? await query('SELECT stock FROM branch_variant_stocks WHERE branch_id = ? AND variant_id = ?', [toBranchId, vId]) : [];
        toBefore = vId
          ? (toBvsBefore.length > 0 ? (parseInt(toBvsBefore[0].stock, 10) || 0) : (!item.variant_id && toBsBefore.length > 0 ? (parseInt(toBsBefore[0].stock, 10) || 0) : 0))
          : (toBsBefore.length > 0 ? (parseInt(toBsBefore[0].stock, 10) || 0) : 0);
        toAfter = toBefore + qty;

        await query(`
          INSERT INTO branch_stocks (branch_id, product_id, stock, low_stock_threshold, is_active)
          VALUES (?, ?, ?, 5, 1)
          ON DUPLICATE KEY UPDATE stock = stock + VALUES(stock), is_active = 1
        `, [toBranchId, pId, qty]);

        if (vId) {
          await query(`
            INSERT INTO branch_variant_stocks (branch_id, product_id, variant_id, stock, is_active)
            VALUES (?, ?, ?, ?, 1)
            ON DUPLICATE KEY UPDATE stock = ?, is_active = 1, updated_at = CURRENT_TIMESTAMP
          `, [toBranchId, pId, vId, toAfter, toAfter]);
        }
      } else {
        // Source is Regional Branch
        const fromBsRows = await query('SELECT stock FROM branch_stocks WHERE branch_id = ? AND product_id = ?', [fromBranchId, pId]);
        const bsFromStock = fromBsRows.length > 0 ? (parseInt(fromBsRows[0].stock, 10) || 0) : 0;

        if (vId) {
          const bvsRows = await query('SELECT stock FROM branch_variant_stocks WHERE branch_id = ? AND variant_id = ?', [fromBranchId, vId]);
          const currentBvs = bvsRows.length > 0
            ? (parseInt(bvsRows[0].stock, 10) || 0)
            : (!item.variant_id ? bsFromStock : 0);
          if (currentBvs < qty) {
            return sendError(res, `Cannot transfer ${qty} unit(s) of "${product.name}${variant?.model_name ? ` (${variant.model_name})` : ''}". ${fromBranch.name} only has ${currentBvs} unit(s) available.`, 400);
          }
          fromBefore = currentBvs;
          fromAfter = Math.max(0, fromBefore - qty);
          await query(
            `INSERT INTO branch_variant_stocks (branch_id, product_id, variant_id, stock, is_active)
             VALUES (?, ?, ?, ?, 1)
             ON DUPLICATE KEY UPDATE stock = ?, is_active = 1, updated_at = CURRENT_TIMESTAMP`,
            [fromBranchId, pId, vId, fromAfter, fromAfter]
          );
          await query('UPDATE branch_stocks SET stock = GREATEST(0, stock - ?) WHERE branch_id = ? AND product_id = ?', [qty, fromBranchId, pId]);
        } else {
          if (bsFromStock < qty) {
            return sendError(res, `Cannot transfer ${qty} unit(s) of "${product.name}". ${fromBranch.name} only has ${bsFromStock} unit(s) available.`, 400);
          }
          fromBefore = bsFromStock;
          fromAfter = Math.max(0, fromBefore - qty);
          await query('UPDATE branch_stocks SET stock = GREATEST(0, stock - ?) WHERE branch_id = ? AND product_id = ?', [qty, fromBranchId, pId]);
        }

        // Increment Target Branch
        if (toBranchId === mainBranchId) {
          toBefore = variant ? variant.stock : product.stock;
          toAfter = toBefore + qty;
          if (vId) {
            await query('UPDATE product_variants SET stock_quantity = stock_quantity + ? WHERE id = ?', [qty, vId]);
            const sumRow = await query('SELECT COALESCE(SUM(stock_quantity), 0) as total FROM product_variants WHERE product_id = ?', [pId]);
            await query('UPDATE products SET stock = ? WHERE id = ?', [sumRow[0]?.total || 0, pId]);
          } else {
            await query('UPDATE products SET stock = stock + ? WHERE id = ?', [qty, pId]);
          }
        } else {
          const toBsBefore = await query('SELECT stock FROM branch_stocks WHERE branch_id = ? AND product_id = ?', [toBranchId, pId]);
          const toBvsBefore = vId ? await query('SELECT stock FROM branch_variant_stocks WHERE branch_id = ? AND variant_id = ?', [toBranchId, vId]) : [];
          toBefore = vId
            ? (toBvsBefore.length > 0 ? (parseInt(toBvsBefore[0].stock, 10) || 0) : (!item.variant_id && toBsBefore.length > 0 ? (parseInt(toBsBefore[0].stock, 10) || 0) : 0))
            : (toBsBefore.length > 0 ? (parseInt(toBsBefore[0].stock, 10) || 0) : 0);
          toAfter = toBefore + qty;

          await query(`
            INSERT INTO branch_stocks (branch_id, product_id, stock, low_stock_threshold, is_active)
            VALUES (?, ?, ?, 5, 1)
            ON DUPLICATE KEY UPDATE stock = stock + VALUES(stock), is_active = 1
          `, [toBranchId, pId, qty]);

          if (vId) {
            await query(`
              INSERT INTO branch_variant_stocks (branch_id, product_id, variant_id, stock, is_active)
              VALUES (?, ?, ?, ?, 1)
              ON DUPLICATE KEY UPDATE stock = ?, is_active = 1, updated_at = CURRENT_TIMESTAMP
            `, [toBranchId, pId, vId, toAfter, toAfter]);
          }
        }
      }

      // Record branch-scoped transactions for both source and target branches
      try {
        const skuVal = variant?.sku || variant?.model_name || 'DEFAULT';
        const ref = `${fromBranch.name} -> ${toBranch.name}`;
        const label = `${product.name}${variant?.model_name ? ` (${variant.model_name})` : ''}`;
        await query(`
          INSERT INTO inventory_transactions (
            product_id, variant_sku, type, change_qty, balance_after, reference, notes, quantity_before, source, user_id, branch_id
          )
          VALUES
            (?, ?, 'Branch Transfer Out', ?, ?, ?, ?, ?, 'branch_push', ?, ?),
            (?, ?, 'Branch Transfer', ?, ?, ?, ?, ?, 'branch_push', ?, ?)
        `, [
          pId, skuVal, -qty, fromAfter, ref, `Transferred ${qty} unit(s) of ${label} out to ${toBranch.name}`, fromBefore, req.user?.id || null, fromBranchId,
          pId, skuVal, qty, toAfter, ref, `Received ${qty} unit(s) of ${label} from ${fromBranch.name}`, toBefore, req.user?.id || null, toBranchId
        ]);
      } catch (tErr) {
        console.warn('Transfer transaction log skipped:', tErr.message);
      }

      totalTransferred += qty;
      transferSummary.push({
        product_id: pId,
        product_name: product.name,
        variant_id: vId,
        model_name: variant?.model_name || null,
        transferred_qty: qty
      });
    }

    return sendSuccess(res, {
      total_items: transferSummary.length,
      total_units: totalTransferred,
      items: transferSummary
    }, `Successfully transferred ${totalTransferred} unit(s) from ${fromBranch.name} to ${toBranch.name}!`);
  } catch (error) {
    next(error);
  }
}

module.exports = {
  getAllBranches,
  getBranchById,
  createBranch,
  updateBranch,
  deleteBranch,
  getAllBranchUsers,
  createBranchUser,
  updateBranchUser,
  deleteBranchUser,
  getBranchStocks,
  pushProductsToBranch,
  pushCategoryToBranch,
  updateBranchProductStock,
  pushStockToMainBranch,
  getBranchTransferCatalog,
  transferBranchStock
};

