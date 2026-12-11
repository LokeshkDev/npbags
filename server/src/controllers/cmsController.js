const fs = require('fs');
const path = require('path');
const { query } = require('../config/db');
const { sendSuccess, sendError } = require('../utils/response');
const { processUploadedFile } = require('../middleware/upload');
const { listObjectsInR2, deleteFromR2, buildPublicUrl, isR2Configured, isR2Url, getObjectFromR2 } = require('../services/r2Service');
const { invalidatePublicCache } = require('../utils/publicCache');

const IMAGE_URL_EXT_REGEX = /\.(jpe?g|png|webp|gif|avif|svg|bmp)(\?.*)?$/i;
const UPLOADS_ROOT = path.join(__dirname, '../../uploads');

function extractMediaMeta(rawUrl, fallbackFolder = 'general', fallbackDate = null, source = 'db') {
  if (!rawUrl || typeof rawUrl !== 'string') return null;
  const trimmed = rawUrl.trim();
  if (!trimmed) return null;
  if (!trimmed.startsWith('http://') && !trimmed.startsWith('https://') && !trimmed.startsWith('/uploads/')) {
    return null;
  }

  let pathname = trimmed;
  try {
    if (trimmed.startsWith('http://') || trimmed.startsWith('https://')) {
      pathname = new URL(trimmed).pathname || trimmed;
    }
  } catch (e) {
    pathname = trimmed.split('?')[0];
  }

  const parts = pathname.replace(/^\/+/, '').split('/').filter(Boolean);
  const filename = parts[parts.length - 1] || trimmed;
  let folder = fallbackFolder;
  if (parts.length >= 2) {
    const idx = parts[0] === 'uploads' ? 1 : 0;
    if (parts[idx] && idx < parts.length - 1) {
      folder = parts[idx];
    }
  }

  return {
    url: trimmed,
    filename,
    folder,
    size: 0,
    lastModified: fallbackDate ? new Date(fallbackDate).toISOString() : null,
    source
  };
}

function collectImageUrlsFromJson(value, results) {
  if (!value) return;
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (
      (trimmed.startsWith('http://') || trimmed.startsWith('https://') || trimmed.startsWith('/uploads/')) &&
      IMAGE_URL_EXT_REGEX.test(trimmed)
    ) {
      results.push(trimmed);
    }
    return;
  }
  if (Array.isArray(value)) {
    value.forEach((item) => collectImageUrlsFromJson(item, results));
    return;
  }
  if (typeof value === 'object') {
    Object.values(value).forEach((val) => collectImageUrlsFromJson(val, results));
  }
}

async function listLocalUploadFiles(uploadsRoot = UPLOADS_ROOT) {
  const results = [];
  try {
    if (!fs.existsSync(uploadsRoot)) return results;
    const walk = async (dir, relFolder) => {
      const entries = await fs.promises.readdir(dir, { withFileTypes: true });
      for (const entry of entries) {
        const fullPath = path.join(dir, entry.name);
        if (entry.isDirectory()) {
          await walk(fullPath, relFolder ? `${relFolder}/${entry.name}` : entry.name);
        } else if (entry.isFile() && IMAGE_URL_EXT_REGEX.test(entry.name)) {
          const stat = await fs.promises.stat(fullPath).catch(() => null);
          const relPath = relFolder ? `${relFolder}/${entry.name}` : entry.name;
          results.push({
            url: `/uploads/${relPath}`,
            filename: entry.name,
            folder: relFolder ? relFolder.split('/')[0] : 'general',
            size: stat ? Number(stat.size) || 0 : 0,
            lastModified: stat ? new Date(stat.mtimeMs).toISOString() : null,
            source: 'local'
          });
        }
      }
    };
    await walk(uploadsRoot, '');
  } catch (err) {
    console.warn('[Media Library] Failed to read local uploads:', err.message);
  }
  return results;
}

async function collectMediaLibraryItems({ folder = 'all', category = 'all', search = '' } = {}, deps = {}) {
  const listR2 = deps.listObjectsInR2 || listObjectsInR2;
  const runQuery = deps.query || query;
  const listLocal = deps.listLocalUploadFiles || listLocalUploadFiles;

  const [r2Res, localRes, dbSettled] = await Promise.all([
    Promise.resolve().then(() => listR2({ maxKeys: 800 })).catch((err) => {
      console.warn('[Media Library] R2 listing fallback:', err.message);
      return [];
    }),
    Promise.resolve().then(() => listLocal()).catch(() => []),
    Promise.allSettled([
      runQuery(
        `SELECT pi.image_url AS url,
                p.id AS product_id, p.name AS product_name,
                c.id AS category_id, c.name AS category_name,
                parent.name AS parent_category_name
         FROM product_images pi
         LEFT JOIN products p ON pi.product_id = p.id
         LEFT JOIN categories c ON p.category_id = c.id
         LEFT JOIN categories parent ON c.parent_id = parent.id
         WHERE pi.image_url IS NOT NULL AND pi.image_url != ''
         ORDER BY pi.id DESC LIMIT 600`
      ),
      runQuery(
        `SELECT pv.image_url AS url,
                p.id AS product_id, p.name AS product_name,
                c.id AS category_id, c.name AS category_name,
                parent.name AS parent_category_name
         FROM product_variants pv
         LEFT JOIN products p ON pv.product_id = p.id
         LEFT JOIN categories c ON p.category_id = c.id
         LEFT JOIN categories parent ON c.parent_id = parent.id
         WHERE pv.image_url IS NOT NULL AND pv.image_url != ''
         LIMIT 400`
      ),
      runQuery(`SELECT id, name, parent_id, display_order, image AS url, banner_image FROM categories ORDER BY display_order ASC, name ASC`),
      runQuery(`SELECT image AS url, title FROM banners WHERE image IS NOT NULL AND image != ''`),
      runQuery(`SELECT cover_image AS url, title FROM blogs WHERE cover_image IS NOT NULL AND cover_image != ''`),
      runQuery(`SELECT content FROM cms_sections WHERE content IS NOT NULL`)
    ])
  ]);

  const byUrl = new Map();
  const upsertItem = (item) => {
    if (!item || !item.url) return;
    const key = item.url.trim();
    const existing = byUrl.get(key);
    const incomingCategories = Array.isArray(item.category_names) ? item.category_names.filter(Boolean) : [];
    const incomingProducts = Array.isArray(item.product_names) ? item.product_names.filter(Boolean) : [];
    if (!existing) {
      byUrl.set(key, {
        ...item,
        category_names: Array.from(new Set(incomingCategories)),
        product_names: Array.from(new Set(incomingProducts))
      });
      return;
    }
    byUrl.set(key, {
      ...existing,
      size: existing.size || item.size || 0,
      lastModified: existing.lastModified || item.lastModified || null,
      folder: (existing.folder && existing.folder !== 'general') ? existing.folder : item.folder,
      category_names: Array.from(new Set([...(existing.category_names || []), ...incomingCategories])),
      product_names: Array.from(new Set([...(existing.product_names || []), ...incomingProducts]))
    });
  };

  // Prefer actual storage objects first so file size / timestamp / folder are exact
  (Array.isArray(r2Res) ? r2Res : []).forEach(upsertItem);
  (Array.isArray(localRes) ? localRes : []).forEach(upsertItem);

  const [prodImgsRes, varImgsRes, catImgsRes, bannerImgsRes, blogImgsRes, cmsRes] = dbSettled;

  const dbCategoryOrder = [];
  if (catImgsRes?.status === 'fulfilled' && Array.isArray(catImgsRes.value)) {
    const catById = new Map();
    catImgsRes.value.forEach((c) => {
      if (c && c.id !== undefined) catById.set(c.id, c);
      if (c && c.name) dbCategoryOrder.push(String(c.name).trim());
    });
    catImgsRes.value.forEach((r) => {
      const catNames = [];
      if (r.name) catNames.push(String(r.name).trim());
      if (r.parent_id && catById.has(r.parent_id) && catById.get(r.parent_id).name) {
        catNames.push(String(catById.get(r.parent_id).name).trim());
      }
      if (r.url) {
        upsertItem({
          ...extractMediaMeta(r.url, 'categories', null, 'db'),
          category_names: catNames
        });
      }
      if (r.banner_image) {
        upsertItem({
          ...extractMediaMeta(r.banner_image, 'category-banners', null, 'db'),
          category_names: catNames
        });
      }
    });
  }

  const addProductRow = (r) => {
    const meta = extractMediaMeta(r.url, 'products', r.created_at || null, 'db');
    if (!meta) return;
    const cats = [];
    if (r.category_name) cats.push(String(r.category_name).trim());
    if (r.parent_category_name) cats.push(String(r.parent_category_name).trim());
    upsertItem({
      ...meta,
      category_names: cats,
      product_names: r.product_name ? [String(r.product_name).trim()] : []
    });
  };

  if (prodImgsRes?.status === 'fulfilled' && Array.isArray(prodImgsRes.value)) {
    prodImgsRes.value.forEach(addProductRow);
  }
  if (varImgsRes?.status === 'fulfilled' && Array.isArray(varImgsRes.value)) {
    varImgsRes.value.forEach(addProductRow);
  }
  if (bannerImgsRes?.status === 'fulfilled' && Array.isArray(bannerImgsRes.value)) {
    bannerImgsRes.value.forEach((r) => {
      const meta = extractMediaMeta(r.url, 'banners', null, 'db');
      if (meta) upsertItem({ ...meta, category_names: ['Banners'] });
    });
  }
  if (blogImgsRes?.status === 'fulfilled' && Array.isArray(blogImgsRes.value)) {
    blogImgsRes.value.forEach((r) => {
      const meta = extractMediaMeta(r.url, 'blogs', null, 'db');
      if (meta) upsertItem({ ...meta, category_names: ['Blogs'] });
    });
  }
  if (cmsRes?.status === 'fulfilled' && Array.isArray(cmsRes.value)) {
    const cmsUrls = [];
    cmsRes.value.forEach((r) => {
      let parsed = r.content;
      if (typeof parsed === 'string') {
        try { parsed = JSON.parse(parsed); } catch (e) {}
      }
      collectImageUrlsFromJson(parsed, cmsUrls);
    });
    cmsUrls.forEach((u) => {
      const meta = extractMediaMeta(u, 'cms', null, 'db');
      if (meta) upsertItem({ ...meta, category_names: ['CMS & Banners'] });
    });
  }

  let items = Array.from(byUrl.values());
  items.sort((a, b) => {
    const ta = a.lastModified ? Date.parse(a.lastModified) : 0;
    const tb = b.lastModified ? Date.parse(b.lastModified) : 0;
    if (tb !== ta) return tb - ta;
    return String(a.filename).localeCompare(String(b.filename));
  });

  const folders = Array.from(new Set(items.map((i) => i.folder || 'general'))).sort();

  // Build ordered category summary (DB product categories with counts + extra storage groups)
  const categoryCountMap = new Map();
  items.forEach((item) => {
    const names = Array.isArray(item.category_names) && item.category_names.length > 0
      ? item.category_names
      : [item.folder === 'banners' ? 'Banners' : item.folder === 'blogs' ? 'Blogs' : item.folder === 'cms' ? 'CMS & Banners' : 'Other Uploads'];
    item.category_names = names;
    names.forEach((cname) => {
      categoryCountMap.set(cname, (categoryCountMap.get(cname) || 0) + 1);
    });
  });

  const orderedCategories = [];
  const seenCatNames = new Set();
  dbCategoryOrder.forEach((cname) => {
    if (!seenCatNames.has(cname) && categoryCountMap.get(cname) > 0) {
      seenCatNames.add(cname);
      orderedCategories.push({ name: cname, count: categoryCountMap.get(cname), isProductCategory: true });
    }
  });
  Array.from(categoryCountMap.entries()).forEach(([cname, count]) => {
    if (!seenCatNames.has(cname) && count > 0) {
      seenCatNames.add(cname);
      orderedCategories.push({ name: cname, count, isProductCategory: !['Banners', 'Blogs', 'CMS & Banners', 'Other Uploads'].includes(cname) });
    }
  });

  const folderFilter = String(folder || 'all').trim().toLowerCase();
  if (folderFilter && folderFilter !== 'all') {
    items = items.filter((i) => String(i.folder || '').toLowerCase() === folderFilter);
  }

  const categoryFilter = String(category || 'all').trim().toLowerCase();
  if (categoryFilter && categoryFilter !== 'all') {
    items = items.filter((i) =>
      Array.isArray(i.category_names) &&
      i.category_names.some((c) => String(c).toLowerCase() === categoryFilter)
    );
  }

  const searchFilter = String(search || '').trim().toLowerCase();
  if (searchFilter) {
    items = items.filter((i) =>
      String(i.filename || '').toLowerCase().includes(searchFilter) ||
      String(i.folder || '').toLowerCase().includes(searchFilter) ||
      String(i.url || '').toLowerCase().includes(searchFilter) ||
      (i.product_names || []).some((p) => String(p).toLowerCase().includes(searchFilter)) ||
      (i.category_names || []).some((c) => String(c).toLowerCase().includes(searchFilter))
    );
  }

  return { items, folders, categories: orderedCategories };
}

// Get all CMS sections for storefront
async function getCMSSections(req, res, next) {
  try {
    const rows = await query(`SELECT section_key, title, subtitle, content, is_visible, COALESCE(display_order, 0) AS display_order FROM cms_sections ORDER BY display_order ASC, section_key ASC`);
    const sections = {};
    const sectionOrder = [];
    rows.forEach(r => {
      let content = r.content;
      if (typeof content === 'string') {
        try { content = JSON.parse(content); } catch (e) {}
      }
      sections[r.section_key] = {
        title: r.title,
        subtitle: r.subtitle,
        is_visible: Boolean(r.is_visible),
        display_order: Number(r.display_order) || 0,
        content: content,
        ...(typeof content === 'object' && content !== null ? content : {})
      };
      sectionOrder.push(r.section_key);
    });

    sections._order = sectionOrder;
    return sendSuccess(res, sections);
  } catch (error) {
    next(error);
  }
}

// Admin: Get all sections with metadata for management
async function getAdminCMSSections(req, res, next) {
  try {
    const rows = await query(`SELECT *, COALESCE(display_order, 0) AS display_order FROM cms_sections ORDER BY display_order ASC, section_key ASC`);
    const formatted = rows.map(r => {
      let content = r.content;
      if (typeof content === 'string') {
        try { content = JSON.parse(content); } catch (e) {}
      }
      return {
        ...r,
        is_visible: Boolean(r.is_visible),
        display_order: Number(r.display_order) || 0,
        content
      };
    });
    return sendSuccess(res, formatted);
  } catch (error) {
    next(error);
  }
}

// Admin: Update section content
async function updateCMSSection(req, res, next) {
  try {
    const { section_key } = req.params;
    const { title, subtitle, content, is_visible, display_order } = req.body;

    const existing = await query(`SELECT section_key FROM cms_sections WHERE section_key = ?`, [section_key]);

    const contentJson = typeof content === 'string' ? content : JSON.stringify(content || {});

    if (existing.length === 0) {
      await query(
        `INSERT INTO cms_sections (section_key, title, subtitle, content, is_visible, display_order)
         VALUES (?, ?, ?, ?, ?, ?)`,
        [section_key, title || null, subtitle || null, contentJson, is_visible !== undefined ? is_visible : true, display_order !== undefined ? display_order : 0]
      );
    } else {
      await query(
        `UPDATE cms_sections SET
           title = COALESCE(?, title),
           subtitle = COALESCE(?, subtitle),
           content = COALESCE(?, content),
           is_visible = COALESCE(?, is_visible),
           display_order = COALESCE(?, display_order)
         WHERE section_key = ?`,
        [title || null, subtitle || null, content ? contentJson : null, is_visible !== undefined ? is_visible : null, display_order !== undefined ? display_order : null, section_key]
      );
    }

    invalidatePublicCache();
    return sendSuccess(res, { section_key }, `Section '${section_key}' updated successfully`);
  } catch (error) {
    next(error);
  }
}

// Admin: Reorder sections placement
async function reorderCMSSections(req, res, next) {
  try {
    const { order } = req.body; // array of section_keys in order
    if (!Array.isArray(order) || order.length === 0) {
      return sendError(res, 'Order must be an array of section keys.', 400);
    }

    await Promise.all(
      order.map((sectionKey, idx) =>
        query(`UPDATE cms_sections SET display_order = ? WHERE section_key = ?`, [idx, sectionKey])
      )
    );

    invalidatePublicCache();
    return sendSuccess(res, { order }, 'Homepage sections placement updated successfully');
  } catch (error) {
    next(error);
  }
}

// Upload CMS media (banners, editorial images, category covers)
async function uploadCMSImage(req, res, next) {
  try {
    if (!req.file) {
      return sendError(res, 'No image file uploaded.', 400);
    }
    const folder = (req.body && typeof req.body.folder === 'string' && req.body.folder.trim())
      ? req.body.folder.trim().replace(/[^a-zA-Z0-9_-]/g, '') || 'cms'
      : 'cms';
    const imageUrl = await processUploadedFile(req.file, folder);
    return sendSuccess(res, { url: imageUrl }, 'Image uploaded successfully', 201);
  } catch (error) {
    next(error);
  }
}

function replaceUrlInJson(value, targetUrl) {
  if (typeof value === 'string') {
    return value.trim() === targetUrl ? '' : value;
  }
  if (Array.isArray(value)) {
    return value.map((item) => replaceUrlInJson(item, targetUrl));
  }
  if (value && typeof value === 'object') {
    const out = {};
    for (const [k, v] of Object.entries(value)) {
      out[k] = replaceUrlInJson(v, targetUrl);
    }
    return out;
  }
  return value;
}

async function removeMediaLibraryItem({ url = '', key = '' } = {}, deps = {}) {
  const runQuery = deps.query || query;
  const deleteR2 = deps.deleteFromR2 || deleteFromR2;
  const r2Enabled = deps.isR2Configured !== undefined ? deps.isR2Configured : isR2Configured;
  const buildUrl = deps.buildPublicUrl || buildPublicUrl;
  const uploadsRoot = path.resolve(deps.uploadsRoot || UPLOADS_ROOT);

  const cleanKey = typeof key === 'string' ? key.trim().replace(/^\/+/, '') : '';
  let cleanUrl = typeof url === 'string' ? url.trim() : '';
  if (!cleanUrl && cleanKey) {
    cleanUrl = buildUrl(cleanKey);
  }

  if (!cleanUrl && !cleanKey) {
    const err = new Error('Image url or key is required');
    err.statusCode = 400;
    throw err;
  }

  let r2Result = { deleted: false, key: null };
  let localDeleted = false;

  // 1. Delete from Cloudflare R2 when key is specified or URL is remote and R2 is configured
  const isRemoteUrl = cleanUrl.startsWith('http://') || cleanUrl.startsWith('https://');
  if (r2Enabled && (cleanKey || isRemoteUrl)) {
    r2Result = await deleteR2(cleanKey || cleanUrl);
    if (r2Result && r2Result.error) {
      const err = new Error(`Cloudflare R2 delete failed: ${r2Result.error}`);
      err.statusCode = 502;
      throw err;
    }
  }

  // 2. Delete local disk file if under /uploads/
  if (cleanUrl.startsWith('/uploads/')) {
    const relPath = cleanUrl.replace(/^\/uploads\/+/, '');
    const resolvedTarget = path.resolve(uploadsRoot, relPath);
    const relativeToRoot = path.relative(uploadsRoot, resolvedTarget);
    if (relativeToRoot && !relativeToRoot.startsWith('..') && !path.isAbsolute(relativeToRoot)) {
      if (fs.existsSync(resolvedTarget)) {
        await fs.promises.unlink(resolvedTarget);
        localDeleted = true;
      }
    }
  }

  // 3. Remove orphaned references in DB tables so the image won't reappear as stale URL
  if (cleanUrl) {
    await Promise.allSettled([
      runQuery(`DELETE FROM product_images WHERE image_url = ?`, [cleanUrl]),
      runQuery(`UPDATE product_variants SET image_url = NULL WHERE image_url = ?`, [cleanUrl]),
      runQuery(`UPDATE categories SET image = NULL WHERE image = ?`, [cleanUrl]),
      runQuery(`UPDATE categories SET banner_image = NULL WHERE banner_image = ?`, [cleanUrl]),
      runQuery(`UPDATE banners SET image = '' WHERE image = ?`, [cleanUrl]),
      runQuery(`UPDATE blogs SET cover_image = NULL WHERE cover_image = ?`, [cleanUrl])
    ]);

    try {
      const cmsRows = await runQuery(`SELECT section_key, content FROM cms_sections WHERE content IS NOT NULL`);
      if (Array.isArray(cmsRows)) {
        for (const row of cmsRows) {
          const rawStr = typeof row.content === 'string' ? row.content : JSON.stringify(row.content || {});
          if (!rawStr.includes(cleanUrl)) continue;
          let parsed = row.content;
          if (typeof parsed === 'string') {
            try { parsed = JSON.parse(parsed); } catch (e) { continue; }
          }
          const updated = replaceUrlInJson(parsed, cleanUrl);
          await runQuery(`UPDATE cms_sections SET content = ? WHERE section_key = ?`, [JSON.stringify(updated), row.section_key]);
        }
      }
    } catch (cmsErr) {
      console.warn('[Media Library] CMS cleanup skipped:', cmsErr.message);
    }
  }

  return {
    url: cleanUrl,
    key: r2Result?.key || cleanKey || null,
    r2Deleted: Boolean(r2Result?.deleted),
    localDeleted
  };
}

// List all uploaded images across R2 / local uploads / DB for admin image picker
async function getUploadedMediaLibrary(req, res, next) {
  try {
    const { folder = 'all', category = 'all', search = '' } = req.query || {};
    const { items, folders, categories } = await collectMediaLibraryItems({ folder, category, search });
    return sendSuccess(res, { items, folders, categories, total: items.length }, 'Media library retrieved successfully');
  } catch (error) {
    next(error);
  }
}

// Delete an existing uploaded image from Cloudflare R2 / local uploads / DB references
async function deleteUploadedMediaItem(req, res, next) {
  try {
    const url = req.body?.url || req.query?.url || '';
    const key = req.body?.key || req.query?.key || '';
    if (!url && !key) {
      return sendError(res, 'Image url or key is required.', 400);
    }
    const result = await removeMediaLibraryItem({ url, key });
    return sendSuccess(res, result, 'Image deleted successfully');
  } catch (error) {
    if (error && error.statusCode) {
      return sendError(res, error.message, error.statusCode);
    }
    next(error);
  }
}

function isDisallowedProxyHost(hostname) {
  const h = String(hostname || '').trim().toLowerCase().replace(/^\[|\]$/g, '');
  if (!h) return true;
  if (h === 'localhost' || h === '::1' || h === '0.0.0.0' || h.endsWith('.local') || h.endsWith('.internal')) {
    return true;
  }
  const ipv4Match = h.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (ipv4Match) {
    const [, a, b] = ipv4Match.map(Number);
    if (a === 10 || a === 127 || a === 0) return true;
    if (a === 169 && b === 254) return true;
    if (a === 192 && b === 168) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
  }
  if (h.startsWith('fc') || h.startsWith('fd') || h.startsWith('fe80:')) return true;
  return false;
}

// Authenticated image proxy for admin canvas color-picker so remote R2 images avoid CORS tainted-canvas errors
async function proxyAdminMediaImage(req, res, next) {
  try {
    const rawUrl = typeof req.query?.url === 'string' ? req.query.url.trim() : '';
    if (!rawUrl) {
      return sendError(res, 'Image url query parameter is required.', 400);
    }

    if (rawUrl.startsWith('/uploads/')) {
      const uploadsRoot = path.resolve(UPLOADS_ROOT);
      const relPath = rawUrl.replace(/^\/uploads\/+/, '');
      const resolvedTarget = path.resolve(uploadsRoot, relPath);
      const relativeToRoot = path.relative(uploadsRoot, resolvedTarget);
      if (!relativeToRoot || relativeToRoot.startsWith('..') || path.isAbsolute(relativeToRoot)) {
        return sendError(res, 'Invalid upload path.', 400);
      }
      if (!fs.existsSync(resolvedTarget)) {
        return sendError(res, 'Image not found.', 404);
      }
      res.setHeader('Cache-Control', 'private, max-age=300');
      return res.sendFile(resolvedTarget);
    }

    let parsed;
    try {
      parsed = new URL(rawUrl);
    } catch (e) {
      return sendError(res, 'Invalid image URL.', 400);
    }

    if (!['http:', 'https:'].includes(parsed.protocol) || isDisallowedProxyHost(parsed.hostname)) {
      return sendError(res, 'Unsupported image URL host.', 400);
    }

    // Read directly from R2 S3 client when URL belongs to our configured R2 bucket
    if (isR2Configured && isR2Url(rawUrl)) {
      try {
        const obj = await getObjectFromR2(rawUrl);
        if (obj && obj.buffer && String(obj.contentType || '').toLowerCase().startsWith('image/')) {
          res.setHeader('Content-Type', String(obj.contentType).split(';')[0]);
          res.setHeader('Cache-Control', 'private, max-age=300');
          return res.send(obj.buffer);
        }
      } catch (r2Err) {
        console.warn('[Media Proxy] R2 direct read fallback to HTTP fetch:', r2Err.message);
      }
    }

    const upstream = await fetch(parsed.toString(), {
      signal: AbortSignal.timeout(12000),
      headers: { Accept: 'image/*' }
    });
    if (!upstream.ok) {
      return sendError(res, `Could not fetch image (HTTP ${upstream.status}).`, 502);
    }

    const contentType = String(upstream.headers.get('content-type') || '').toLowerCase();
    if (!contentType.startsWith('image/')) {
      return sendError(res, 'Target resource is not an image.', 400);
    }

    const arrayBuf = await upstream.arrayBuffer();
    if (arrayBuf.byteLength > 10 * 1024 * 1024) {
      return sendError(res, 'Image exceeds 10MB proxy limit.', 413);
    }

    res.setHeader('Content-Type', contentType.split(';')[0]);
    res.setHeader('Cache-Control', 'private, max-age=300');
    return res.send(Buffer.from(arrayBuf));
  } catch (error) {
    next(error);
  }
}

function parseDeliveryBool(value, fallback = true) {
  if (value === undefined || value === null) return fallback;
  if (typeof value === 'boolean') return value;
  if (typeof value === 'number') return value !== 0;
  const normalized = String(value).trim().toLowerCase();
  if (normalized === 'false' || normalized === '0' || normalized === 'no' || normalized === '') return false;
  if (normalized === 'true' || normalized === '1' || normalized === 'yes') return true;
  return Boolean(value);
}

// Get delivery settings
async function getDeliverySettings(req, res, next) {
  try {
    const rows = await query(`SELECT * FROM delivery_settings WHERE id = 1`);
    const raw = rows[0] || {
      free_delivery_threshold: 499.00,
      standard_shipping_fee: 49.00,
      estimated_delivery_days: '2-4 business days',
      cod_enabled: 1,
      return_window_days: 30
    };
    const codEnabled = parseDeliveryBool(raw.cod_enabled, true);
    const { express_shipping_fee: _removedExpress, ...cleanRaw } = raw;
    const settings = {
      ...cleanRaw,
      free_delivery_threshold: Number(cleanRaw.free_delivery_threshold ?? 499),
      standard_shipping_fee: Number(cleanRaw.standard_shipping_fee ?? 49),
      cod_enabled: codEnabled,
      cod_available: codEnabled
    };
    return sendSuccess(res, settings);
  } catch (error) {
    next(error);
  }
}

// Admin: Update delivery settings
async function updateDeliverySettings(req, res, next) {
  try {
    const {
      free_delivery_threshold,
      free_shipping_threshold,
      standard_shipping_fee,
      estimated_delivery_days,
      cod_enabled,
      cod_available,
      return_window_days
    } = req.body;

    const rawFreeThreshold = free_delivery_threshold !== undefined ? free_delivery_threshold : free_shipping_threshold;
    const parsedFreeThreshold = rawFreeThreshold !== undefined && Number.isFinite(Number(rawFreeThreshold))
      ? Math.max(0, parseFloat(rawFreeThreshold))
      : 499.00;
    const parsedStandardFee = standard_shipping_fee !== undefined && Number.isFinite(Number(standard_shipping_fee))
      ? Math.max(0, parseFloat(standard_shipping_fee))
      : 49.00;
    const parsedReturnDays = return_window_days !== undefined && Number.isFinite(Number(return_window_days))
      ? Math.max(0, parseInt(return_window_days, 10))
      : 30;

    const rawCodFlag = cod_enabled !== undefined ? cod_enabled : cod_available;
    const codEnabledValue = rawCodFlag !== undefined ? (parseDeliveryBool(rawCodFlag, true) ? 1 : 0) : 1;

    await query(
      `INSERT INTO delivery_settings (id, free_delivery_threshold, standard_shipping_fee, estimated_delivery_days, cod_enabled, return_window_days)
       VALUES (1, ?, ?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE
         free_delivery_threshold = VALUES(free_delivery_threshold),
         standard_shipping_fee = VALUES(standard_shipping_fee),
         estimated_delivery_days = VALUES(estimated_delivery_days),
         cod_enabled = VALUES(cod_enabled),
         return_window_days = VALUES(return_window_days)`,
      [
        parsedFreeThreshold,
        parsedStandardFee,
        estimated_delivery_days || '2-4 business days',
        codEnabledValue,
        parsedReturnDays
      ]
    );

    invalidatePublicCache();
    const updated = await query(`SELECT * FROM delivery_settings WHERE id = 1`);
    const rawUpdated = updated[0] || {};
    const { express_shipping_fee: _removedExpress, ...cleanUpdated } = rawUpdated;
    const codFlag = parseDeliveryBool(cleanUpdated.cod_enabled, Boolean(codEnabledValue));
    return sendSuccess(
      res,
      {
        ...cleanUpdated,
        free_delivery_threshold: Number(cleanUpdated.free_delivery_threshold ?? parsedFreeThreshold),
        standard_shipping_fee: Number(cleanUpdated.standard_shipping_fee ?? parsedStandardFee),
        cod_enabled: codFlag,
        cod_available: codFlag
      },
      'Delivery settings updated successfully'
    );
  } catch (error) {
    next(error);
  }
}

module.exports = {
  getCMSSections,
  getAdminCMSSections,
  updateCMSSection,
  reorderCMSSections,
  uploadCMSImage,
  getUploadedMediaLibrary,
  deleteUploadedMediaItem,
  proxyAdminMediaImage,
  isDisallowedProxyHost,
  collectMediaLibraryItems,
  removeMediaLibraryItem,
  getDeliverySettings,
  updateDeliverySettings
};

