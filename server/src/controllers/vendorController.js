const { query } = require('../config/db');

// Helper to record audit log
async function logAudit({ entity_id, action, summary, old_values = null, new_values = null, performed_by = 'Admin' }) {
  try {
    await query(
      `INSERT INTO audit_logs (entity_type, entity_id, action, summary, old_values, new_values, performed_by)
       VALUES ('vendor', ?, ?, ?, ?, ?, ?)`,
      [
        entity_id ? String(entity_id) : null,
        action,
        summary,
        old_values ? JSON.stringify(old_values) : null,
        new_values ? JSON.stringify(new_values) : null,
        performed_by
      ]
    );
  } catch (err) {
    console.error('Audit log error (vendor):', err);
  }
}

// GET /api/vendors
async function getAllVendors(req, res) {
  try {
    const effectiveBranchId = (req.user && req.user.role !== 'admin')
      ? req.user.branch_id
      : (req.query.branch_id && req.query.branch_id !== 'all' ? parseInt(req.query.branch_id, 10) : null);

    let whereClause = '';
    const params = [];
    if (effectiveBranchId) {
      whereClause = 'WHERE (v.branch_id = ? OR v.branch_id IS NULL)';
      params.push(effectiveBranchId);
    }

    const rows = await query(`
      SELECT v.*, 
             b.name AS branch_name,
             b.code AS branch_code,
             COALESCE(p_agg.products_count, 0) AS products_count,
             COALESCE(p_agg.total_stock_units, 0) AS total_stock_units,
             COALESCE(p_agg.total_inventory_value, 0) AS total_inventory_value,
             COALESCE(pb_agg.total_purchase_value, 0) AS total_purchase_value,
             COALESCE(pb_agg.total_outstanding, 0) AS total_outstanding,
             COALESCE(pb_agg.purchase_bills_count, 0) AS purchase_bills_count,
             pb_agg.last_purchase_date
      FROM vendors v
      LEFT JOIN branches b ON v.branch_id = b.id
      LEFT JOIN (
        SELECT vendor_id,
               COUNT(*) AS products_count,
               COALESCE(SUM(stock), 0) AS total_stock_units,
               COALESCE(SUM(stock * COALESCE(purchase_price, price * 0.6)), 0) AS total_inventory_value
        FROM products
        WHERE is_active = TRUE
        GROUP BY vendor_id
      ) p_agg ON p_agg.vendor_id = v.id
      LEFT JOIN (
        SELECT vendor_id,
               COALESCE(SUM(grand_total), 0) AS total_purchase_value,
               COALESCE(SUM(outstanding_amount), 0) AS total_outstanding,
               COUNT(*) AS purchase_bills_count,
               MAX(purchase_date) AS last_purchase_date
        FROM purchase_bills
        WHERE status <> 'cancelled'
        GROUP BY vendor_id
      ) pb_agg ON pb_agg.vendor_id = v.id
      ${whereClause}
      ORDER BY v.name ASC
    `, params);
    res.json(rows);
  } catch (err) {
    console.error('Error fetching vendors:', err);
    res.status(500).json({ error: 'Failed to fetch vendors' });
  }
}

// GET /api/vendors/:id
async function getVendorById(req, res) {
  try {
    const { id } = req.params;
    const vendorRows = await query('SELECT * FROM vendors WHERE id = ?', [id]);
    if (vendorRows.length === 0) {
      return res.status(404).json({ error: 'Vendor not found' });
    }

    const vendor = vendorRows[0];
    const products = await query(`
      SELECT id, name, slug, price, sale_price, purchase_price, purchased_rate, stock, mrp
      FROM products
      WHERE vendor_id = ? AND is_active = TRUE
      ORDER BY name ASC
    `, [id]);

    res.json({ ...vendor, products });
  } catch (err) {
    console.error('Error fetching vendor by id:', err);
    res.status(500).json({ error: 'Failed to fetch vendor' });
  }
}

// POST /api/vendors
async function createVendor(req, res) {
  try {
    const {
      name,
      company_name,
      contact_person,
      phone,
      email,
      gstin,
      address,
      city,
      state,
      pincode,
      bank_details,
      notes,
      branch_id
    } = req.body;

    if (!name || !name.trim()) {
      return res.status(400).json({ error: 'Vendor name is required' });
    }

    let assignedBranchId;
    if (req.user && req.user.role !== 'admin' && req.user.branch_id) {
      assignedBranchId = parseInt(req.user.branch_id, 10);
    } else if (branch_id === null || branch_id === '' || String(branch_id).toLowerCase() === 'all') {
      assignedBranchId = null;
    } else if (branch_id !== undefined) {
      assignedBranchId = parseInt(branch_id, 10) || 1;
    } else {
      assignedBranchId = req.user?.branch_id ? parseInt(req.user.branch_id, 10) : 1;
    }

    const result = await query(`
      INSERT INTO vendors (
        branch_id, name, company_name, contact_person, phone, email, gstin, address, city, state, pincode, bank_details, notes
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `, [
      assignedBranchId,
      name.trim(),
      company_name || null,
      contact_person || null,
      phone || null,
      email || null,
      gstin || null,
      address || null,
      city || null,
      state || null,
      pincode || null,
      bank_details || null,
      notes || null
    ]);

    const newId = result.insertId;
    void logAudit({
      entity_id: newId,
      action: 'vendor_created',
      summary: `Created new vendor "${name.trim()}" (${company_name || 'Individual'})`,
      new_values: req.body
    }).catch(() => {});

    const createdRows = await query('SELECT * FROM vendors WHERE id = ?', [newId]);
    res.status(201).json(createdRows[0]);
  } catch (err) {
    console.error('Error creating vendor:', err);
    res.status(500).json({ error: 'Failed to create vendor' });
  }
}

// PUT /api/vendors/:id
async function updateVendor(req, res) {
  try {
    const { id } = req.params;
    const existing = await query('SELECT * FROM vendors WHERE id = ?', [id]);
    if (existing.length === 0) {
      return res.status(404).json({ error: 'Vendor not found' });
    }

    const {
      name,
      company_name,
      contact_person,
      phone,
      email,
      gstin,
      address,
      city,
      state,
      pincode,
      bank_details,
      notes,
      is_active,
      branch_id
    } = req.body;

    let nextBranchId = existing[0].branch_id;
    if (req.user && req.user.role !== 'admin' && req.user.branch_id) {
      nextBranchId = parseInt(req.user.branch_id, 10);
    } else if (branch_id !== undefined) {
      if (branch_id === null || branch_id === '' || String(branch_id).toLowerCase() === 'all') {
        nextBranchId = null;
      } else {
        const parsedBranch = parseInt(branch_id, 10);
        if (Number.isFinite(parsedBranch) && parsedBranch > 0) nextBranchId = parsedBranch;
      }
    }

    await query(`
      UPDATE vendors SET
        name = COALESCE(?, name),
        company_name = COALESCE(?, company_name),
        contact_person = COALESCE(?, contact_person),
        phone = COALESCE(?, phone),
        email = COALESCE(?, email),
        gstin = COALESCE(?, gstin),
        address = COALESCE(?, address),
        city = COALESCE(?, city),
        state = COALESCE(?, state),
        pincode = COALESCE(?, pincode),
        bank_details = COALESCE(?, bank_details),
        notes = COALESCE(?, notes),
        is_active = COALESCE(?, is_active),
        branch_id = ?
      WHERE id = ?
    `, [
      name !== undefined ? name.trim() : null,
      company_name !== undefined ? company_name : null,
      contact_person !== undefined ? contact_person : null,
      phone !== undefined ? phone : null,
      email !== undefined ? email : null,
      gstin !== undefined ? gstin : null,
      address !== undefined ? address : null,
      city !== undefined ? city : null,
      state !== undefined ? state : null,
      pincode !== undefined ? pincode : null,
      bank_details !== undefined ? bank_details : null,
      notes !== undefined ? notes : null,
      is_active !== undefined ? is_active : null,
      nextBranchId,
      id
    ]);

    void logAudit({
      entity_id: id,
      action: 'vendor_updated',
      summary: `Updated vendor details for "${name || existing[0].name}"`,
      old_values: existing[0],
      new_values: req.body
    }).catch(() => {});

    res.json({
      ...existing[0],
      ...(name !== undefined ? { name: name.trim() } : {}),
      ...(company_name !== undefined ? { company_name } : {}),
      ...(contact_person !== undefined ? { contact_person } : {}),
      ...(phone !== undefined ? { phone } : {}),
      ...(email !== undefined ? { email } : {}),
      ...(gstin !== undefined ? { gstin } : {}),
      ...(address !== undefined ? { address } : {}),
      ...(city !== undefined ? { city } : {}),
      ...(state !== undefined ? { state } : {}),
      ...(pincode !== undefined ? { pincode } : {}),
      ...(bank_details !== undefined ? { bank_details } : {}),
      ...(notes !== undefined ? { notes } : {}),
      ...(is_active !== undefined ? { is_active } : {}),
      branch_id: nextBranchId
    });
  } catch (err) {
    console.error('Error updating vendor:', err);
    res.status(500).json({ error: 'Failed to update vendor' });
  }
}

// DELETE /api/vendors/:id
async function deleteVendor(req, res) {
  try {
    const { id } = req.params;
    const existing = await query('SELECT * FROM vendors WHERE id = ?', [id]);
    if (existing.length === 0) {
      return res.status(404).json({ error: 'Vendor not found' });
    }

    // Unlink products before deleting
    await query('UPDATE products SET vendor_id = NULL WHERE vendor_id = ?', [id]);
    await query('DELETE FROM vendors WHERE id = ?', [id]);

    void logAudit({
      entity_id: id,
      action: 'vendor_deleted',
      summary: `Deleted vendor "${existing[0].name}"`,
      old_values: existing[0]
    }).catch(() => {});

    res.json({ success: true, message: 'Vendor removed successfully' });
  } catch (err) {
    console.error('Error deleting vendor:', err);
    res.status(500).json({ error: 'Failed to delete vendor' });
  }
}

module.exports = {
  getAllVendors,
  getVendorById,
  createVendor,
  updateVendor,
  deleteVendor
};

