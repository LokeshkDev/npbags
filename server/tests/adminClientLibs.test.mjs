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
const labelSettings = await import('file:///c:/Users/Lokesh/Desktop/E-commerce/NPGrand/client/admin/lib/labelSettings.js');
const tsplLabel = await import('file:///c:/Users/Lokesh/Desktop/E-commerce/NPGrand/client/admin/lib/tsplLabel.js');
const colorFromImage = await import('file:///c:/Users/Lokesh/Desktop/E-commerce/NPGrand/client/admin/lib/colorFromImage.js');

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
  assert.ok(normalHtml.includes('font-size: 5.6pt;'));
  assert.ok(normalHtml.includes('font-weight: 800;'));
  assert.ok(normalHtml.includes('top: -2px;'));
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

test('multi-copy jewellery tags default to per-tag gap pages without shrinking or blank page overflow', async () => {
  const sample = { barcode: '00041234', product_name: 'NP BAND', purchase_rate_alias: 'HB2281102', mrp: 349 };
  const html = await label.buildStickerPrintHtml([sample], 4, { stickerType: 'jewellery_50x12' });

  // Fixed single-tag page height so N copies never shrink onto 1 tag or trigger continuous scaling
  assert.ok(html.includes('size: 50mm 12.40mm;'));
  // Per-page wrapper height (12.00mm) stays strictly below @page height (12.40mm) to avoid blank overflow pages
  assert.ok(html.includes('height:12.00mm;'));
  assert.ok(html.includes('.jewel-sticker-wrapper:not(:last-child) { page-break-after:always;'));
  assert.equal((html.match(/class="jewel-sticker-wrapper"/g) || []).length, 4);

  const calib = label.buildJewelleryCalibrationHtml({ count: 5, continuous: false, pitchMm: 12.4 });
  assert.ok(calib.includes('size: 50mm 12.40mm;'));
  assert.ok(calib.includes('height: 12.00mm;'));
});

test('jewellery copies never merge onto one tall page, even if continuous mode is requested', async () => {
  const sample = { barcode: '00041234', product_name: 'NP BAND', mrp: 349 };
  const html = await label.buildStickerPrintHtml([sample], 3, { stickerType: 'jewellery_50x12', jewelContinuous: true });
  const calib = label.buildJewelleryCalibrationHtml({ count: 3, continuous: true, pitchMm: 12.4 });

  for (const out of [html, calib]) {
    assert.ok(out.includes('size: 50mm 12.40mm'));
    assert.ok(!out.includes('37.20mm'));
    assert.ok(!out.includes('position:absolute; top:'));
  }
});

test('colorFromImage converts RGB, suggests color names, and extracts separated dominant colors', () => {
  assert.equal(colorFromImage.rgbToHex(190, 32, 46), '#BE202E');
  assert.equal(colorFromImage.suggestColorNameFromHex('#BE202E'), 'Crimson Red');
  assert.equal(colorFromImage.suggestColorNameFromHex('#121216'), 'Black');

  // 4 Crimson Red pixels + 2 Teal pixels + white background pixels (ignored)
  const rgba = new Uint8ClampedArray([
    190, 32, 46, 255,
    190, 32, 46, 255,
    190, 32, 46, 255,
    190, 32, 46, 255,
    18, 124, 130, 255,
    18, 124, 130, 255,
    255, 255, 255, 255,
    255, 255, 255, 255
  ]);
  const extracted = colorFromImage.extractDominantColorsFromRgba(rgba, 4);
  assert.equal(extracted[0], '#BE202E');
  assert.ok(extracted.includes('#127C82'));
  assert.ok(!extracted.includes('#FFFFFF'));
});

test('fetchAdminMediaBlobUrl passes inline blobs through and stops retrying if proxy returns 404', async () => {
  assert.equal(await api.fetchAdminMediaBlobUrl('blob:http://localhost/abc'), 'blob:http://localhost/abc');

  const origFetch = globalThis.fetch;
  let calls = 0;
  globalThis.fetch = async () => {
    calls++;
    return { ok: false, status: 404, blob: async () => null };
  };
  await assert.rejects(() => api.fetchAdminMediaBlobUrl('https://pub-test.r2.dev/a.webp'), (err) => err?.isProxyUnavailable === true);
  await assert.rejects(() => api.fetchAdminMediaBlobUrl('https://pub-test.r2.dev/b.webp'), (err) => err?.isProxyUnavailable === true);
  // 2nd call skips hitting the network once 404 was observed
  assert.equal(calls, 1);
  globalThis.fetch = origFetch;
});

test('tsplLabel builds TE244 80x12mm commands with Rupee BITMAP, 2-flap coordinates, and PRINT N,1', async () => {
  const rupee = tsplLabel.getRupeeBitmapBytes();
  assert.equal(rupee.length, 36); // 2 bytes/row * 18 rows
  // Row 0 all white in active-low TSPL (0xFF), Row 1 bar contains black 0 bits (< 0xFF)
  assert.equal(rupee[0], 0xFF);
  assert.equal(rupee[1], 0xFF);
  assert.ok(rupee[2] < 0xFF);

  const out = tsplLabel.buildTE244JewelleryTSPL(
    { barcode: '00041234', product_name: 'TANDAM CLIP', purchase_rate_alias: 'HB2281102', mrp: 349 },
    5,
    { offsetX: 0.5, offsetY: -0.5 }
  );

  assert.equal(out.totalLabels, 5);
  assert.ok(out.bytes instanceof Uint8Array);
  assert.ok(out.bytesBase64.length > 20);
  assert.ok(out.tsplPreview.includes('SIZE 80 mm, 12 mm'));
  assert.ok(out.tsplPreview.includes('GAP 3 mm, 0 mm'));
  assert.ok(out.tsplPreview.includes('SPEED 2'));
  assert.ok(out.tsplPreview.includes('DENSITY 11'));
  // OffsetX +0.5mm = +4 dots, OffsetY -0.5mm = -4 dots
  assert.ok(out.tsplPreview.includes('BARCODE 16,10,"128",52,0,0,1,2,"00041234"'));
  assert.ok(out.tsplPreview.includes('BAR 204,2,2,84'));
  assert.ok(out.tsplPreview.includes('TEXT 212,14,"2",0,1,1,"MRP:"'));
  assert.ok(out.tsplPreview.includes('BITMAP 262,14,2,18,0,'));
  assert.ok(out.tsplPreview.includes('TEXT 278,14,"2",0,1,1,"349"'));
  assert.ok(out.tsplPreview.includes('PRINT 5,1'));

  // Raw bytes round-trip exact length matches decoded Base64
  assert.equal(Buffer.from(out.bytesBase64, 'base64').length, out.bytes.length);

  // printBarcodeLabels routes jewellery_80x12 directly to USB agent when printMethod is te244_usb
  const events = [];
  globalThis.window.dispatchEvent = (ev) => events.push(ev);
  globalThis.window.alert = () => {};
  let postedBody = null;
  const prevFetch = globalThis.fetch;
  globalThis.fetch = async (url, opts) => {
    postedBody = { url, body: JSON.parse(opts.body) };
    return { ok: true, status: 200, json: async () => ({ success: true }) };
  };

  const ok = await label.printBarcodeLabels(
    { barcode: '00041234', product_name: 'NP CLIP', mrp: 349 },
    2,
    { stickerType: 'jewellery_80x12', printMethod: 'te244_usb' }
  );
  assert.equal(ok, true);
  assert.equal(postedBody.url, 'http://127.0.0.1:9876/print-tag');
  assert.ok(postedBody.body.bytesBase64);
  globalThis.fetch = prevFetch;
});

test('printBarcodeLabels routes cloud_queue jewellery print jobs through backend API and polls job completion', async () => {
  assert.ok(labelSettings.ALLOWED_PRINT_METHODS.includes('cloud_queue'));

  const events = [];
  globalThis.window.dispatchEvent = (ev) => events.push(ev);
  globalThis.window.alert = () => {};
  const calls = [];
  const prevFetch = globalThis.fetch;
  globalThis.fetch = async (url, opts = {}) => {
    calls.push({ url: String(url), method: opts.method || 'GET', body: opts.body ? JSON.parse(opts.body) : null });
    if (String(url).endsWith('/admin/print-jobs')) {
      return {
        ok: true,
        status: 201,
        json: async () => ({ success: true, data: { job: { id: 42, status: 'pending' }, agent: { online: true } } })
      };
    }
    return {
      ok: true,
      status: 200,
      json: async () => ({ success: true, data: { id: 42, status: 'printed' } })
    };
  };

  const ok = await label.printBarcodeLabels(
    { barcode: '00041234', product_name: 'NP CLOUD TAG', mrp: 499 },
    3,
    { stickerType: 'jewellery_80x12', printMethod: 'cloud_queue', sourcePage: 'vendors' }
  );
  assert.equal(ok, true);
  assert.equal(calls[0].method, 'POST');
  assert.ok(calls[0].url.endsWith('/admin/print-jobs'));
  assert.equal(calls[0].body.totalLabels, 3);
  assert.equal(calls[0].body.sourcePage, 'vendors');
  assert.ok(calls[0].body.bytesBase64.length > 20);
  assert.ok(calls.some((c) => c.url.endsWith('/admin/print-jobs/42')));
  assert.equal(events[0]?.detail?.mode, 'cloud_queue');
  assert.equal(events[0]?.detail?.status, 'printed');
  globalThis.fetch = prevFetch;
});
