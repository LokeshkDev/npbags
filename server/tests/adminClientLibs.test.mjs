import test from 'node:test';
import assert from 'node:assert/strict';

const store = new Map();
globalThis.window = {
  location: { pathname: '/dashboard', href: '' },
  localStorage: {
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => store.set(k, String(v)),
    removeItem: (k) => store.delete(k)
  }
};
globalThis.localStorage = globalThis.window.localStorage;
globalThis.document = { cookie: '' };

let fetchCount = 0;
let lastUrl = '';
let lastSignal = null;
globalThis.fetch = async (url, opts = {}) => {
  fetchCount++;
  lastUrl = url;
  lastSignal = opts.signal || null;
  return {
    ok: true,
    status: 200,
    json: async () => ({ success: true, data: [{ id: 1, name: 'Test' }] })
  };
};

const api = await import('file:///c:/Users/Lokesh/Desktop/E-commerce/NPGrand/client/admin/lib/api.js');
const label = await import('file:///c:/Users/Lokesh/Desktop/E-commerce/NPGrand/client/admin/lib/barcodeLabel.js');

test('api.js deduplicates in-flight GETs, caches reference data, invalidates on mutation, and passes view=summary & signal', async () => {
  store.set('npgrand_admin_token', 'tok-123');
  fetchCount = 0;

  // Concurrent identical reference fetches share 1 network call
  const [c1, c2] = await Promise.all([api.getAdminCategories(), api.getAdminCategories()]);
  assert.equal(fetchCount, 1);
  assert.equal(c1.length, 1);
  assert.equal(c2.length, 1);

  // Subsequent cached fetch hits memory cache
  await api.getAdminCategories();
  assert.equal(fetchCount, 1);

  // Mutation invalidates /categories cache automatically
  await api.createAdminCategory({ mock: true });
  assert.equal(fetchCount, 2);
  await api.getAdminCategories();
  assert.equal(fetchCount, 3);

  // getAdminProducts defaults to view=summary & status=all, and forwards signal
  const ac = new AbortController();
  await api.getAdminProducts({ limit: 50 }, { signal: ac.signal });
  assert.ok(lastUrl.includes('view=summary'));
  assert.ok(lastUrl.includes('status=all'));
  assert.equal(lastSignal, ac.signal);
});

test('barcodeLabel.js supports 48/50/52/80mm jewellery layouts and normal/toy stickers', async () => {
  const sample = { barcode: '00041234', product_name: 'NP BAND', purchase_rate_alias: 'C111N47', mrp: 10 };

  for (const w of [48, 50, 52, 80]) {
    const html = await label.buildStickerPrintHtml([sample], 1, {
      stickerType: 'jewellery_50x12',
      jewelWidthMm: w,
      jewelPitchMm: 14.5
    });
    assert.ok(html.includes(`size: ${w}mm 14.50mm`));
    assert.ok(html.includes('preserveAspectRatio="xMinYMid meet"'));
    assert.ok(html.includes('border-right:0.35mm solid #000000'));
    assert.ok(html.includes('MRP:&#8377;10'));
  }

  const normalHtml = await label.buildStickerPrintHtml([sample], 3, { stickerType: 'normal_35x25' });
  assert.ok(normalHtml.includes('size: 110mm 25mm'));
  assert.ok(normalHtml.includes('00041234'));
});

test('api.js exposes getAdminMediaLibrary and resolveAdminImageUrl and invalidates /admin/media on upload', async () => {
  fetchCount = 0;
  await api.getAdminMediaLibrary({ folder: 'products', search: 'bag' });
  assert.equal(fetchCount, 1);
  assert.ok(lastUrl.includes('/admin/media'));
  assert.ok(lastUrl.includes('folder=products'));
  assert.ok(lastUrl.includes('search=bag'));

  // Cached hit
  await api.getAdminMediaLibrary({ folder: 'products', search: 'bag' });
  assert.equal(fetchCount, 1);

  // Upload invalidates media library cache
  await api.uploadCMSMedia({});
  assert.equal(fetchCount, 2);
  await api.getAdminMediaLibrary({ folder: 'products', search: 'bag' });
  assert.equal(fetchCount, 3);

  // Delete media hits DELETE /admin/media and invalidates /admin/media cache
  await api.deleteAdminMedia({ url: 'https://cdn.example.com/a.webp', key: 'a.webp' });
  assert.equal(fetchCount, 4);
  await api.getAdminMediaLibrary({ folder: 'products', search: 'bag' });
  assert.equal(fetchCount, 5);

  assert.equal(api.resolveAdminImageUrl('https://cdn.example.com/a.webp'), 'https://cdn.example.com/a.webp');
  assert.equal(api.resolveAdminImageUrl('/uploads/cms/test.png'), 'http://localhost:5000/uploads/cms/test.png');
});
