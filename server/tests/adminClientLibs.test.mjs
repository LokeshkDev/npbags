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
const jewellery = await import('file:///c:/Users/Lokesh/Desktop/E-commerce/NPGrand/client/admin/lib/jewelleryLabel.js');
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

test('barcodeLabel.js renders the 80x12mm jewellery tag with barcode, human-readable code, MRP and tail', async () => {
  const sample = { barcode: '00041234', product_name: 'NP BAND', purchase_rate_alias: 'C111N47', mrp: 349 };

  const html = await label.buildStickerPrintHtml([sample], 1, { stickerType: 'jewellery_80x12' });
  assert.ok(html.includes('size: 80mm 12mm'));
  assert.ok(html.includes('class="npg-jewel-tag"'));
  assert.ok(html.includes('npg-jewel-bars'));
  assert.ok(html.includes('npg-jewel-human'));
  assert.ok(html.includes('00041234'));
  assert.ok(html.includes('MRP:&#8377;349'));
  assert.ok(html.includes('npg-jewel-tail'));
  assert.ok(html.includes('npg-jewel-info-row'));
  assert.ok(html.includes('C111N47'));
  assert.ok(html.includes('npg-jewel-alias'));
  assert.ok(html.includes('<div class="npg-jewel-meta">NP BAND</div>'));

  const longAliasHtml = await label.buildStickerPrintHtml(
    [{ barcode: 'NP-1072', product_name: 'SOFT TOY', purchase_rate_alias: 'TY2TONM0945', mrp: 3949 }],
    1,
    { stickerType: 'jewellery_80x12' }
  );
  assert.ok(longAliasHtml.includes('TY2TONM0945'));
  assert.ok(longAliasHtml.includes('font-size:3.8pt'));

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

test('multi-copy jewellery tags support continuous strip default and fixed 80x12mm per-label page mode', async () => {
  const sample = { barcode: '00041234', product_name: 'NP BAND', purchase_rate_alias: 'HB2281102', mrp: 349 };
  const stripHtml = await label.buildStickerPrintHtml([sample], 4, { stickerType: 'jewellery_80x12' });
  assert.ok(stripHtml.includes('.npg-jewel-strip'));
  assert.equal((stripHtml.match(/class="npg-jewel-strip-slot"/g) || []).length, 4);
  assert.equal((stripHtml.match(/class="npg-jewel-tag"/g) || []).length, 4);

  const html = await label.buildStickerPrintHtml([sample], 4, { stickerType: 'jewellery_80x12', rollFeedMode: 'per_label' });
  assert.ok(html.includes('size: 80mm 12mm;'));
  assert.ok(html.includes('.npg-jewel-page'));
  assert.ok(html.includes('page-break-after: always'));
  assert.equal((html.match(/class="npg-jewel-page"/g) || []).length, 4);
  assert.equal((html.match(/class="npg-jewel-tag"/g) || []).length, 4);

  const calib = await jewellery.buildJewelleryCalibrationHtml({ count: 5 });
  assert.ok(calib.includes('size: 80mm 12mm;'));
  assert.ok(calib.includes('80×12mm · tail 3mm'));
});

test('getJewelleryFields resolves barcode, MRP, product name and arrival alias with fallbacks', async () => {
  const fields = jewellery.getJewelleryFields({
    sku: '00041234',
    variant_mrp: 349,
    title: 'NP BAND',
    alias: 'C111N47'
  });
  assert.deepEqual(fields, {
    barcode: '00041234',
    mrp: '349',
    productName: 'NP BAND',
    arrivalCode: 'C111N47'
  });

  const html = jewellery.renderJewelleryStickerHTML(
    { barcode: '00041234', mrp: 349, product_name: 'NP' },
    { offsetY: 0.5 }
  );
  assert.ok(html.includes('transform:translate(0mm,0.5mm)'));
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

test('buildJewelleryTspl emits TE244 80x12mm commands with Rupee BITMAP, human-readable code, and PRINT N,1', async () => {
  const rupee = jewellery.getRupeeBitmapBytes();
  assert.equal(rupee.length, 36); // 2 bytes/row * 18 rows
  // Row 0 all white in active-low TSPL (0xFF), Row 1 bar contains black 0 bits (< 0xFF)
  assert.equal(rupee[0], 0xFF);
  assert.equal(rupee[1], 0xFF);
  assert.ok(rupee[2] < 0xFF);

  const out = jewellery.buildJewelleryTspl(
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
  assert.ok(out.tsplPreview.includes('DIRECTION 1'));
  // OffsetX +0.5mm = +4 dots; OffsetY -0.5mm pulls the 1.5mm (12-dot) top margin up to 8 dots
  assert.ok(out.tsplPreview.includes('BARCODE 14,8,"128",44,0,0,2,4,"00041234"'));
  assert.ok(out.tsplPreview.includes('TEXT 14,56,"1",0,1,1,"00041234"'));
  assert.ok(out.tsplPreview.includes('TEXT 166,56,"1",0,1,1,"HB2281102"'));
  assert.ok(out.tsplPreview.includes('BAR 248,8,2,60'));
  assert.ok(out.tsplPreview.includes('TEXT 254,8,"2",0,1,1,"MRP:"'));
  assert.ok(out.tsplPreview.includes('BITMAP 302,8,2,18,0,<RUPEE_BITMAP>'));
  assert.ok(out.tsplPreview.includes('TEXT 320,8,"2",0,1,1,"349"'));
  assert.ok(out.tsplPreview.includes('TEXT 254,34,"1",0,1,1,"TANDAM CLIP"'));
  assert.ok(out.tsplPreview.includes('PRINT 5,1'));

  // Raw bytes round-trip exact length matches decoded Base64
  assert.equal(Buffer.from(out.bytesBase64, 'base64').length, out.bytes.length);

  // Mixed alphanumeric 9-char barcode drops to narrow=1 so it stays inside the 50mm divider
  const mixedOut = jewellery.buildJewelleryTspl({ barcode: 'NP-ABC123', product_name: 'RING', mrp: 199 }, 1, { gapMm: 0.5 });
  assert.ok(mixedOut.tsplPreview.includes('BARCODE 10,12,"128",44,0,0,1,2,"NP-ABC123"'));
  assert.ok(mixedOut.tsplPreview.includes('GAP 0.5 mm, 0 mm'));
  const negGapOut = jewellery.buildJewelleryTspl({ barcode: 'NP-ABC123', product_name: 'RING', mrp: 199 }, 1, { gapMm: -1.5 });
  assert.ok(negGapOut.tsplPreview.includes('GAP 0 mm, -1.5 mm'));
  const negHtml = await label.buildStickerPrintHtml([{ barcode: 'NP-ABC123', mrp: 199 }], 1, { stickerType: 'jewellery_80x12', gapMm: -1.5 });
  assert.ok(negHtml.includes('size: 80mm 10.5mm'));
  labelSettings.saveLabelSettings({ gapMm: -1.5 });
  assert.equal(labelSettings.getLabelSettings().gapMm, -1.5);

  // Continuous strip HTML respects exact pitch (12 + (-4) = 8mm) across multiple tags
  const stripHtml = jewellery.buildJewelleryPrintHtml(
    [{ barcode: 'NP-ABC123', product_name: 'RING', mrp: 199 }],
    3,
    { rollFeedMode: 'strip', gapMm: -4 }
  );
  assert.ok(stripHtml.includes('npg-jewel-strip'));
  assert.ok(stripHtml.includes('size: 80mm 28mm'));
  assert.ok(stripHtml.includes('top:8.00mm'));
  assert.ok(stripHtml.includes('top:16.00mm'));

  // Exact-pitch TSPL converts pitch into SIZE + GAP 0 and sensor calibration emits GAPDETECT
  const contTspl = jewellery.buildJewelleryTspl(
    { barcode: 'NP-ABC123', product_name: 'RING', mrp: 199 },
    2,
    { tsplPitchMode: 'continuous', gapMm: -4 }
  );
  assert.ok(contTspl.tsplPreview.includes('SIZE 80 mm, 8 mm'));
  assert.ok(contTspl.tsplPreview.includes('GAP 0 mm, 0 mm'));
  assert.equal(jewellery.buildJewellerySensorCalibrateTspl().tsplPreview, 'GAPDETECT');

  // Negative X shift on normal 35x25 stickers applies via translateX in shared CSS
  const normalShiftHtml = await label.buildStickerPrintHtml([{ barcode: 'NP-9902', mrp: 105 }], 1, {
    stickerType: 'normal_35x25',
    normalOffsetX: -2
  });
  assert.ok(normalShiftHtml.includes('translateX(-2.00mm)'));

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

test('printBarcodeLabels handles offline cloud_queue fallback, calibration offsets in browser print, and auto preference tracking', async () => {
  // 1) Auto-enabled printMethod should NOT lock out future re-evaluation; manual choice should.
  labelSettings.saveLabelSettings({ printMethod: 'cloud_queue', _printMethodAuto: true });
  assert.equal(labelSettings.hasExplicitPrintMethodPreference(), false);
  labelSettings.saveLabelSettings({ printMethod: 'cloud_queue' });
  assert.equal(labelSettings.hasExplicitPrintMethodPreference(), true);

  // Reset to browser with calibration offsets
  labelSettings.saveLabelSettings({ printMethod: 'browser', offsetX: 1.5, offsetY: -1 });

  // 2) Browser print forwards stored offsets and works cleanly when window.open returns a popup
  let popupHtml = '';
  let printed = false;
  globalThis.window.open = () => ({
    closed: false,
    document: {
      readyState: 'complete',
      open: () => {},
      write: (h) => { popupHtml = h; },
      close: () => {}
    },
    addEventListener: () => {},
    focus: () => {},
    print: () => { printed = true; },
    close: () => {}
  });
  globalThis.window.alert = () => {};

  const okBrowser = await label.printBarcodeLabels(
    { barcode: '00041234', product_name: 'NP RING', mrp: 299 },
    1,
    { stickerType: 'jewellery_80x12' }
  );
  assert.equal(okBrowser, true);
  assert.ok(popupHtml.includes('translate(1.5mm,-1mm)'));

  // 3) Offline cloud_queue triggers confirm and falls back to browser popup/iframe without throwing
  const prevFetch = globalThis.fetch;
  globalThis.fetch = async (url) => {
    if (String(url).endsWith('/admin/print-jobs')) {
      return {
        ok: true,
        status: 201,
        json: async () => ({ success: true, data: { job: { id: 99, status: 'pending' }, agent: { online: false } } })
      };
    }
    return {
      ok: true,
      status: 200,
      json: async () => ({ success: true, data: { id: 99, status: 'pending' } })
    };
  };
  let confirmCalls = 0;
  let alertCalls = 0;
  globalThis.window.confirm = () => {
    confirmCalls++;
    return true;
  };
  globalThis.window.alert = () => {
    alertCalls++;
  };
  popupHtml = '';
  const okFallback = await label.printBarcodeLabels(
    { barcode: '00041234', product_name: 'NP RING', mrp: 299 },
    1,
    { stickerType: 'jewellery_80x12', printMethod: 'cloud_queue' }
  );
  assert.equal(confirmCalls, 0);
  assert.equal(alertCalls, 0);
  assert.equal(okFallback, true);
  assert.ok(popupHtml.includes('NP RING'));
  labelSettings.saveLabelSettings({ normalGapMm: 4 });
  assert.equal(labelSettings.getLabelSettings().normalGapMm, 4);

  // 4) persistLabelSettings writes to backend and syncLabelSettingsFromServer hydrates print settings on fresh clients
  store.set('npgrand_admin_token', 'tok-label');
  let savedServerPayload = null;
  globalThis.fetch = async (url, opts = {}) => {
    if (String(url).endsWith('/admin/label-settings') && opts.method === 'PUT') {
      savedServerPayload = JSON.parse(opts.body);
      return { ok: true, status: 200, json: async () => ({ success: true, data: savedServerPayload }) };
    }
    if (String(url).endsWith('/admin/label-settings')) {
      return { ok: true, status: 200, json: async () => ({ success: true, data: savedServerPayload || {} }) };
    }
    return { ok: true, status: 200, json: async () => ({ success: true, data: {} }) };
  };

  const persisted = await labelSettings.persistLabelSettings({
    offsetX: -1.5,
    offsetY: 2.0,
    gapMm: 4,
    normalOffsetX: 1.5,
    normalOffsetY: 5.5,
    normalGapMm: 3,
    printMethod: 'browser'
  });
  assert.equal(persisted.syncedToServer, true);
  assert.equal(savedServerPayload.offsetX, -1.5);
  assert.equal(savedServerPayload.normalOffsetY, 5.5);

  // Simulate another device clearing localStorage and syncing from server before printing
  store.delete('npgrand_jewel_offset_x');
  store.delete('npgrand_normal_offset_y');
  const hydrated = await labelSettings.syncLabelSettingsFromServer(true);
  assert.equal(hydrated.offsetX, -1.5);
  assert.equal(hydrated.normalOffsetY, 5.5);

  popupHtml = '';
  await label.printBarcodeLabels(
    { barcode: '00041234', product_name: 'NP SAVED', mrp: 299 },
    1,
    { stickerType: 'jewellery_80x12' }
  );
  assert.ok(popupHtml.includes('translate(-1.5mm,2mm)'));

  // Browser X origin combines only in Browser Print while offsetX stays separate for preview/TSPL
  labelSettings.saveLabelSettings({ offsetX: 1, driverOffsetX: 13, rollFeedMode: 'strip', tsplPitchMode: 'continuous' });
  const splitSettings = labelSettings.getLabelSettings();
  assert.equal(splitSettings.offsetX, 1);
  assert.equal(splitSettings.driverOffsetX, 13);
  popupHtml = '';
  await label.printBarcodeLabels(
    { barcode: '00041234', product_name: 'NP ORIGIN', mrp: 299 },
    2,
    { stickerType: 'jewellery_80x12', printMethod: 'browser' }
  );
  assert.ok(popupHtml.includes('translate(14mm,2mm)'));
  assert.ok(popupHtml.includes('npg-jewel-strip'));
  labelSettings.saveLabelSettings({ driverOffsetX: 0 });
  globalThis.fetch = prevFetch;
});
