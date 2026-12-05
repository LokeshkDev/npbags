const test = require('node:test');
const assert = require('node:assert/strict');

const db = require('../src/config/db');
const uploadMw = require('../src/middleware/upload');

let activeDb = null;
const deletedUrls = [];

db.query = (sql, params) => activeDb.query(sql, params);
uploadMw.deleteUploadedFile = async (url) => {
  deletedUrls.push(url);
};

const { collectMediaLibraryItems, getUploadedMediaLibrary, removeMediaLibraryItem, deleteUploadedMediaItem, proxyAdminMediaImage, isDisallowedProxyHost } = require('../src/controllers/cmsController');
const { extractR2Key, isR2Url } = require('../src/services/r2Service');
const { createCategory, updateCategory } = require('../src/controllers/categoryController');
const { uploadProductGalleryImage, deleteProductImage, createProduct, updateProduct } = require('../src/controllers/productController');

function createMockRes() {
  return {
    statusCode: 200,
    body: null,
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(payload) {
      this.body = payload;
      return this;
    }
  };
}

test('collectMediaLibraryItems aggregates R2, local uploads, and DB sources with dedupe & filters', async () => {
  const mockDeps = {
    listObjectsInR2: async () => [
      {
        key: 'products/hero-bag.webp',
        url: 'https://cdn.example.com/products/hero-bag.webp',
        filename: 'hero-bag.webp',
        folder: 'products',
        size: 52000,
        lastModified: '2026-11-28T10:00:00.000Z',
        source: 'r2'
      },
      {
        key: 'banners/festive.webp',
        url: 'https://cdn.example.com/banners/festive.webp',
        filename: 'festive.webp',
        folder: 'banners',
        size: 91000,
        lastModified: '2026-11-30T10:00:00.000Z',
        source: 'r2'
      }
    ],
    listLocalUploadFiles: async () => [
      {
        url: '/uploads/categories/local-cat.png',
        filename: 'local-cat.png',
        folder: 'categories',
        size: 14000,
        lastModified: '2026-11-29T08:00:00.000Z',
        source: 'local'
      }
    ],
    query: async (sql) => {
      if (sql.includes('FROM product_images')) {
        return [{ url: 'https://cdn.example.com/products/hero-bag.webp', created_at: '2026-11-20T00:00:00.000Z', product_name: 'Hero Leather Tote', category_name: 'Handbags' }];
      }
      if (sql.includes('FROM product_variants')) {
        return [{ url: 'https://cdn.example.com/products/variant-red.webp', product_name: 'Hero Leather Tote', category_name: 'Handbags' }];
      }
      if (sql.includes('FROM categories')) {
        return [{ id: 5, name: 'Handbags', parent_id: null, display_order: 1, url: '/uploads/categories/local-cat.png', banner_image: 'https://cdn.example.com/category-banners/totebag.webp' }];
      }
      if (sql.includes('FROM banners')) {
        return [{ url: 'https://cdn.example.com/banners/festive.webp' }];
      }
      if (sql.includes('FROM blogs')) {
        return [{ url: 'https://cdn.example.com/blogs/story-1.jpg' }];
      }
      if (sql.includes('FROM cms_sections')) {
        return [
          {
            content: JSON.stringify({
              hero: 'https://cdn.example.com/cms/lookbook.webp',
              title: 'Not an image',
              nested: [{ image: 'https://cdn.example.com/cms/section-card.png' }]
            })
          }
        ];
      }
      return [];
    }
  };

  const all = await collectMediaLibraryItems({}, mockDeps);
  assert.equal(all.items.length, 8); // 2 R2 + 1 local + 5 unique DB URLs
  // Sorted newest first among timestamped items
  assert.equal(all.items[0].filename, 'festive.webp');
  assert.equal(all.items[1].filename, 'local-cat.png');
  assert.equal(all.items[2].filename, 'hero-bag.webp');
  assert.equal(all.items[2].size, 52000); // Retains R2 metadata over DB row
  assert.deepEqual(all.items[2].product_names, ['Hero Leather Tote']);
  assert.deepEqual(all.items[2].category_names, ['Handbags']);
  assert.ok(Array.isArray(all.categories));
  assert.ok(all.categories.some((c) => c.name === 'Handbags' && c.count === 4 && c.isProductCategory === true));

  assert.ok(all.folders.includes('products'));
  assert.ok(all.folders.includes('cms'));
  assert.ok(all.folders.includes('category-banners'));

  const handbagsOnly = await collectMediaLibraryItems({ category: 'Handbags' }, mockDeps);
  assert.equal(handbagsOnly.items.length, 4);

  const cmsOnly = await collectMediaLibraryItems({ folder: 'cms' }, mockDeps);
  assert.equal(cmsOnly.items.length, 2);

  const searched = await collectMediaLibraryItems({ search: 'variant-red' }, mockDeps);
  assert.equal(searched.items.length, 1);
  assert.equal(searched.items[0].folder, 'products');
});

test('categoryController supports existing image URL string without deleting reused file', async () => {
  deletedUrls.length = 0;
  const inserts = [];
  const updates = [];

  activeDb = {
    async query(sql, params) {
      if (sql.includes('SELECT id FROM categories WHERE slug = ?')) return [];
      if (sql.includes('INSERT INTO categories')) {
        inserts.push(params);
        return { insertId: 42 };
      }
      if (sql.includes('UPDATE categories SET')) {
        updates.push({ sql, params });
        return { affectedRows: 1 };
      }
      return [];
    }
  };

  const reqCreate = {
    body: {
      name: 'Travel Totes',
      image: 'https://cdn.example.com/categories/reused.webp',
      gender: 'women'
    }
  };
  const resCreate = createMockRes();
  await createCategory(reqCreate, resCreate, (e) => { throw e; });
  assert.equal(resCreate.statusCode, 201);
  assert.equal(inserts.length, 1);
  assert.equal(inserts[0][4], 'https://cdn.example.com/categories/reused.webp');

  const reqUpdate = {
    params: { id: '42' },
    body: {
      name: 'Travel Totes Updated',
      image: 'https://cdn.example.com/products/hero-bag.webp'
    }
  };
  const resUpdate = createMockRes();
  await updateCategory(reqUpdate, resUpdate, (e) => { throw e; });
  assert.equal(resUpdate.statusCode, 200);
  assert.equal(updates.length, 1);
  assert.ok(updates[0].sql.includes('image = ?'));
  assert.ok(updates[0].params.includes('https://cdn.example.com/products/hero-bag.webp'));
  assert.equal(deletedUrls.length, 0);
});

test('productController accepts existing image_url in gallery upload, createProduct, and updateProduct', async () => {
  const imageInserts = [];
  const queriesRun = [];

  activeDb = {
    async query(sql, params = []) {
      const normalized = String(sql).replace(/\s+/g, ' ').trim();
      queriesRun.push({ sql: normalized, params });
      if (normalized.includes('SELECT COUNT(*) AS count FROM product_images')) return [{ count: 1 }];
      if (normalized.includes('INSERT INTO product_images')) {
        imageInserts.push(params);
        return { insertId: 77 };
      }
      if (normalized.includes('SELECT id FROM products WHERE slug = ?')) return [];
      if (normalized.includes('SELECT * FROM products WHERE id = ?')) return [{ id: 'p-1', purchase_price: 100, mrp: 200, price: 180, sale_price: 0, gst_type: 'exclusive', gst_rate: 18 }];
      if (normalized.includes('SELECT id FROM product_images WHERE product_id = ? AND image_url = ?')) return [];
      if (normalized.includes('SELECT id FROM product_images WHERE product_id = ? AND is_primary = 1')) return [{ id: 77 }];
      return [];
    }
  };

  // Gallery upload via existing image_url
  const resGallery = createMockRes();
  await uploadProductGalleryImage(
    { params: { id: 'p-1' }, body: { image_url: 'https://cdn.example.com/products/reused.webp' } },
    resGallery,
    (e) => { throw e; }
  );
  assert.equal(resGallery.statusCode, 201);
  assert.equal(resGallery.body.data.image_url, 'https://cdn.example.com/products/reused.webp');
  assert.equal(imageInserts[0][1], 'https://cdn.example.com/products/reused.webp');

  // Create product with existing_image_url
  const resCreate = createMockRes();
  await createProduct(
    {
      body: {
        name: 'Clutch Mini',
        price: 499,
        existing_image_url: 'https://cdn.example.com/products/cover-reused.webp',
        variants: '[]'
      }
    },
    resCreate,
    (e) => { throw e; }
  );
  assert.equal(resCreate.statusCode, 201);
  assert.equal(imageInserts[1][1], 'https://cdn.example.com/products/cover-reused.webp');
  assert.equal(imageInserts[1][2], 1);

  // Update product with existing_image_url promotes/adds as primary
  const resUpdate = createMockRes();
  await updateProduct(
    {
      params: { id: 'p-1' },
      body: {
        name: 'Clutch Mini Updated',
        price: 599,
        existing_image_url: 'https://cdn.example.com/cms/updated-cover.webp'
      }
    },
    resUpdate,
    (e) => { throw e; }
  );
  assert.equal(resUpdate.statusCode, 200);
  assert.equal(imageInserts[2][1], 'https://cdn.example.com/cms/updated-cover.webp');
  assert.equal(imageInserts[2][2], 1);
  assert.ok(queriesRun.some((q) => q.sql.includes('UPDATE product_images SET is_primary = 0')));
});

test('getUploadedMediaLibrary route controller responds cleanly', async () => {
  activeDb = {
    async query() {
      return [];
    }
  };
  const res = createMockRes();
  await getUploadedMediaLibrary({ query: { folder: 'all', search: '' } }, res, (e) => { throw e; });
  assert.equal(res.statusCode, 200);
  assert.equal(res.body.success, true);
  assert.ok(Array.isArray(res.body.data.items));
  assert.ok(Array.isArray(res.body.data.folders));
});

test('extractR2Key parses full R2 URLs, bucket paths, and raw keys', () => {
  assert.equal(extractR2Key('https://cdn.example.com/products/bag-1.webp'), 'products/bag-1.webp');
  assert.equal(extractR2Key('cms/hero-banner.png'), 'cms/hero-banner.png');
  assert.equal(extractR2Key('/banners/offer.webp'), 'banners/offer.webp');
  assert.equal(extractR2Key(''), '');
  assert.equal(isR2Url('https://pub-0ab0409617d644dc89e6a794ae514f56.r2.dev/cms/1796299471656-717573886.webp'), true);
  assert.equal(isR2Url('https://example.com/external.webp'), false);
});

test('removeMediaLibraryItem deletes object from Cloudflare R2 and cleans DB + CMS references', async () => {
  const r2Calls = [];
  const executedQueries = [];
  const cmsUpdates = [];

  const targetUrl = 'https://cdn.example.com/products/old-tote.webp';

  const result = await removeMediaLibraryItem(
    { url: targetUrl, key: 'products/old-tote.webp' },
    {
      isR2Configured: true,
      deleteFromR2: async (target) => {
        r2Calls.push(target);
        return { deleted: true, key: 'products/old-tote.webp' };
      },
      query: async (sql, params = []) => {
        const normalized = String(sql).replace(/\s+/g, ' ').trim();
        executedQueries.push({ sql: normalized, params });
        if (normalized.includes('SELECT section_key, content FROM cms_sections')) {
          return [
            {
              section_key: 'hero_grid',
              content: JSON.stringify({
                banner: targetUrl,
                keep: 'https://cdn.example.com/cms/keep.webp'
              })
            }
          ];
        }
        if (normalized.includes('UPDATE cms_sections SET content = ?')) {
          cmsUpdates.push({ params });
        }
        return { affectedRows: 1 };
      }
    }
  );

  assert.equal(r2Calls.length, 1);
  assert.equal(r2Calls[0], 'products/old-tote.webp');
  assert.equal(result.r2Deleted, true);
  assert.equal(result.key, 'products/old-tote.webp');

  assert.ok(executedQueries.some((q) => q.sql.includes('DELETE FROM product_images WHERE image_url = ?') && q.params[0] === targetUrl));
  assert.ok(executedQueries.some((q) => q.sql.includes('UPDATE product_variants SET image_url = NULL WHERE image_url = ?') && q.params[0] === targetUrl));
  assert.ok(executedQueries.some((q) => q.sql.includes('UPDATE categories SET image = NULL WHERE image = ?') && q.params[0] === targetUrl));
  assert.ok(executedQueries.some((q) => q.sql.includes('UPDATE banners SET image = \'\' WHERE image = ?') && q.params[0] === targetUrl));
  assert.equal(cmsUpdates.length, 1);
  const cleanedContent = JSON.parse(cmsUpdates[0].params[0]);
  assert.equal(cleanedContent.banner, '');
  assert.equal(cleanedContent.keep, 'https://cdn.example.com/cms/keep.webp');
});

test('deleteUploadedMediaItem validates input and returns 400 when missing url and key', async () => {
  const res = createMockRes();
  await deleteUploadedMediaItem({ body: {}, query: {} }, res, (e) => { throw e; });
  assert.equal(res.statusCode, 400);
  assert.equal(res.body.success, false);
});

test('proxyAdminMediaImage blocks SSRF private hosts and invalid URLs', async () => {
  assert.equal(isDisallowedProxyHost('localhost'), true);
  assert.equal(isDisallowedProxyHost('127.0.0.1'), true);
  assert.equal(isDisallowedProxyHost('169.254.169.254'), true);
  assert.equal(isDisallowedProxyHost('192.168.1.10'), true);
  assert.equal(isDisallowedProxyHost('media.npgrandshopping.com'), false);

  const resMissing = createMockRes();
  await proxyAdminMediaImage({ query: {} }, resMissing, (e) => { throw e; });
  assert.equal(resMissing.statusCode, 400);

  const resPrivate = createMockRes();
  await proxyAdminMediaImage({ query: { url: 'http://127.0.0.1:8080/secret.png' } }, resPrivate, (e) => { throw e; });
  assert.equal(resPrivate.statusCode, 400);
});

test('deleteProductImage removes gallery image from product and clears variants without deleting R2 file', async () => {
  deletedUrls.length = 0;
  const queriesRun = [];

  activeDb = {
    async query(sql, params = []) {
      const normalized = String(sql).replace(/\s+/g, ' ').trim();
      queriesRun.push({ sql: normalized, params });
      if (normalized.includes('SELECT * FROM product_images WHERE id = ? AND product_id = ?')) {
        return [{ id: 10, product_id: 'p-1', image_url: 'https://cdn.example.com/products/bag-1.webp', is_primary: 1 }];
      }
      if (normalized.includes('SELECT id FROM product_images WHERE product_id = ? ORDER BY display_order ASC LIMIT 1')) {
        return [{ id: 11 }];
      }
      return { affectedRows: 1 };
    }
  };

  const res = createMockRes();
  await deleteProductImage({ params: { id: 'p-1', imageId: '10' } }, res, (e) => { throw e; });
  assert.equal(res.statusCode, 200);
  assert.equal(res.body.success, true);
  assert.equal(res.body.data.removed, true);
  assert.equal(deletedUrls.length, 0); // Does NOT delete R2/storage file
  assert.ok(queriesRun.some((q) => q.sql.includes('DELETE FROM product_images WHERE id = ?') && q.params[0] === '10'));
  assert.ok(queriesRun.some((q) => q.sql.includes('UPDATE product_variants SET image_url = NULL WHERE product_id = ? AND image_url = ?') && q.params[0] === 'p-1'));
  assert.ok(queriesRun.some((q) => q.sql.includes('UPDATE product_images SET is_primary = 1 WHERE id = ?') && q.params[0] === 11));
});
