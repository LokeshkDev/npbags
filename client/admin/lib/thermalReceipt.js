const DEFAULT_THERMAL_SETTINGS = { paperWidth: '80mm', copies: 1, density: '300bol' };
const PRINT_FRAME_ID = 'np-thermal-print-frame';

export function readThermalPrinterSettings(overrideSettings) {
  let base = { ...DEFAULT_THERMAL_SETTINGS };
  if (typeof window !== 'undefined') {
    try {
      const stored = window.localStorage.getItem('np_thermal_settings');
      if (stored) base = { ...base, ...JSON.parse(stored) };
    } catch (_) {}
  }
  return overrideSettings ? { ...base, ...overrideSettings } : base;
}

export function warmupThermalPrintFrame() {
  if (typeof document === 'undefined') return null;
  let frame = document.getElementById(PRINT_FRAME_ID);
  if (!frame) {
    frame = document.createElement('iframe');
    frame.id = PRINT_FRAME_ID;
    frame.setAttribute('aria-hidden', 'true');
    frame.tabIndex = -1;
    Object.assign(frame.style, {
      position: 'fixed',
      left: '-9999px',
      top: '0',
      width: '85mm',
      height: '1px',
      border: '0',
      opacity: '0',
      pointerEvents: 'none'
    });
    document.body.appendChild(frame);
  }
  return frame;
}

export function buildThermalReceiptHtml(orderData, overrideSettings, options = {}) {
  const order = orderData;
  if (!order) return '';

  const {
    fallbackCustomerPhone = '',
    fallbackCustomerName = '',
    fallbackDiscountAmount = 0,
    fallbackGrandTotal = null,
    fallbackPointsEarned = ''
  } = options;

  const settings = readThermalPrinterSettings(overrideSettings);
  const items = Array.isArray(order.items) ? order.items : [];
  const orderNo = order.order_number || order.order?.order_number || `POS-${order.id || Date.now().toString().slice(-6)}`;
  const is58mm = settings.paperWidth === '58mm';
  const bodyWidth = is58mm ? '52mm' : '72mm';
  const fontSize = is58mm ? '9.5px' : '11px';
  const is300Bol = settings.density === '300bol';

  const storeTitle = 'NP GRAND';
  const addrLine1 = 'Rajaji saalai,Opp to';
  const addrLine2 = 'kalaisangam,Theradi';
  const addrLine3 = 'Thiruvallur - 602001';
  const phoneStr = 'Mobile No : 9655858231';
  const gstStr = 'GST No : 33AJCPN5984H1ZZ';
  const webStr = 'Website : www.npgrandshopping.com';

  const orderDate = new Date(order.created_at || Date.now());
  const dd = String(orderDate.getDate()).padStart(2, '0');
  const mm = String(orderDate.getMonth() + 1).padStart(2, '0');
  const yy = String(orderDate.getFullYear()).slice(-2);
  const dateFormatted = `${dd}/${mm}/${yy}`;

  let hours = orderDate.getHours();
  const minutes = String(orderDate.getMinutes()).padStart(2, '0');
  const ampm = hours >= 12 ? 'PM' : 'AM';
  hours = hours % 12;
  hours = hours ? hours : 12;
  const hh = String(hours).padStart(2, '0');
  const timeFormatted = `${hh}:${minutes} ${ampm}`;

  const customerIdent = (
    order.customer_phone ||
    fallbackCustomerPhone ||
    order.customer_name ||
    fallbackCustomerName ||
    'Walk-in'
  ).toUpperCase();

  const totalQty = items.reduce((s, i) => s + Number(i.quantity || 1), 0);
  const totalItemsCount = items.length;
  const totalMrp = items.reduce((s, it) => s + (Number(it.mrp || it.regular_price || it.price || 0) * Number(it.quantity || 1)), 0);
  const totalGross = items.reduce((s, it) => s + (Number(it.price || 0) * Number(it.quantity || 1)), 0);
  const billDiscount = Number(order.discount ?? order.discount_amount ?? fallbackDiscountAmount ?? 0);
  const netPayable = Math.max(0, Math.round(Number(
    order.total_amount ?? fallbackGrandTotal ?? (totalGross - billDiscount)
  )));
  const totalSavings = Math.max(0, totalMrp - netPayable);

  const gstMap = {};
  for (let i = 0; i < items.length; i++) {
    const it = items[i];
    let rate = 0;
    if (it.gst_rate !== undefined && it.gst_rate !== null && it.gst_rate !== '') {
      rate = Number(it.gst_rate);
    } else if (it.tax_rate !== undefined && it.tax_rate !== null && it.tax_rate !== '') {
      rate = Number(it.tax_rate);
    } else if (order.is_accountable === 0) {
      rate = 0;
    } else {
      rate = 18;
    }
    if (Number.isNaN(rate)) rate = 0;
    const itTotal = Number(it.quantity || 1) * Number(it.price || 0);
    if (!gstMap[rate]) gstMap[rate] = { rate, gross: 0 };
    gstMap[rate].gross += itTotal;
  }

  const slabRates = Object.keys(gstMap).map(Number).sort((a, b) => a - b);
  const slabBreakup = slabRates.length > 0
    ? slabRates.map((rate) => {
        const slab = gstMap[rate];
        const fraction = totalGross > 0 ? (slab.gross / totalGross) : 0;
        const slabNet = Math.max(0, slab.gross - (billDiscount * fraction));
        if (rate === 0) return { rate: 0, sgst: 0, cgst: 0, taxable: slabNet };
        const taxable = slabNet / (1 + (rate / 100));
        const halfTax = (slabNet - taxable) / 2;
        return { rate, sgst: halfTax, cgst: halfTax, taxable };
      })
    : [{ rate: 0, sgst: 0, cgst: 0, taxable: netPayable }];

  const loyaltyPts = order.customer_np_points !== undefined && order.customer_np_points !== null
    ? order.customer_np_points
    : (order.points_earned || fallbackPointsEarned || '');

  const itemsHtml = items.map((it) => {
    const itName = (it.product_name || it.name || 'ITEM').toUpperCase();
    const itQty = Number(it.quantity || 1);
    const itMrp = Number(it.mrp || it.regular_price || it.price || 0);
    const itRate = Number(it.price || 0);
    const itAmount = itQty * itRate;
    return `<tr>
      <td class="col-item">${itName}</td>
      <td class="col-qty">${itQty}</td>
      <td class="col-mrp">${itMrp.toFixed(2)}</td>
      <td class="col-rate">${itRate.toFixed(2)}</td>
      <td class="col-amt">${itAmount.toFixed(2)}</td>
    </tr>`;
  }).join('');

  const gstHtml = slabBreakup.map((s) => `<tr>
    <td class="gst-col-rate">${s.rate}</td>
    <td class="gst-col-sgst">${s.sgst.toFixed(2)}</td>
    <td class="gst-col-cgst">${s.cgst.toFixed(2)}</td>
    <td class="gst-col-tax">${s.taxable.toFixed(2)}</td>
  </tr>`).join('');

  const renderReceiptBody = (copyLabel) => `
    <div class="receipt-section">
      <div class="center">
        <div class="store-title">${storeTitle}</div>
        <div class="header-line">${addrLine1}</div>
        <div class="header-line">${addrLine2}</div>
        <div class="header-line">${addrLine3}</div>
        <div class="header-line">${phoneStr}</div>
        <div class="header-line">${gstStr}</div>
        <div class="header-line">${webStr}</div>
        <div class="divider"></div>
        <div class="doc-title">TAX INVOICE</div>
        ${copyLabel && settings.copies === 2 ? `<div style="font-size: 9.5px; font-weight: 800; margin-top: 1px;">[ ${copyLabel} ]</div>` : ''}
      </div>
      <div class="divider"></div>
      <div class="meta-row">
        <div class="meta-left">NAME: ${customerIdent}</div>
        <div class="meta-right"><div>Bill No: ${orderNo}</div><div>Date   : ${dateFormatted}</div><div>Time   : ${timeFormatted}</div></div>
      </div>
      <div class="divider"></div>
      <table class="items-table">
        <thead>
          <tr>
            <th class="col-item">Particulars</th>
            <th class="col-qty">Qty</th>
            <th class="col-mrp">MRP</th>
            <th class="col-rate">Rate</th>
            <th class="col-amt">Amount</th>
          </tr>
        </thead>
        <tbody>${itemsHtml}</tbody>
      </table>
      <div class="divider"></div>
      <div class="summary-row">
        <div class="summary-left">
          <div>Tot Items: &nbsp;${totalItemsCount}</div>
          <div>Tot Qty: &nbsp;&nbsp;&nbsp;${totalQty}</div>
        </div>
        <div class="summary-right">
          <div class="flex-line"><span>Total MRP :</span><span>${totalMrp.toFixed(2)}</span></div>
          ${billDiscount > 0 ? `<div class="flex-line"><span>Bill Discount :</span><span>${billDiscount.toFixed(2)}</span></div>` : ''}
          <div style="border-top: 1px dashed #000000; margin: 3px 0;"></div>
          <div class="flex-line net-amt"><span>Net Amt :</span><span>${netPayable.toFixed(2)}</span></div>
        </div>
      </div>
      <div class="divider"></div>
      <div class="savings-banner">YOU HAVE SAVED: &nbsp;${Math.max(0, Math.round(totalSavings))}</div>
      <div class="divider"></div>
      <table class="gst-table">
        <thead>
          <tr>
            <th class="gst-col-rate">GST %</th>
            <th class="gst-col-sgst">SGST AMT</th>
            <th class="gst-col-cgst">CGST AMT</th>
            <th class="gst-col-tax">TAXABLE AMT</th>
          </tr>
        </thead>
        <tbody>${gstHtml}</tbody>
      </table>
      <div class="divider"></div>
      <div class="loyalty-row">Total Loyalty Points : ${loyaltyPts !== '' ? loyaltyPts : ''}</div>
      <div class="divider"></div>
      <div class="terms-footer">
        <div class="terms-title">TERMS &amp; CONDITIONS</div>
        <div>Goods once sold can't be taken back</div>
        <div>***No Exchange***No Return***</div>
        <div class="divider"></div>
        <div class="thank-you">*** Thank for Shopping Visit Again ***</div>
      </div>
    </div>
  `;

  return `<!DOCTYPE html>
<html>
<head>
<meta charset="utf-8">
<title>POS Receipt - ${orderNo}</title>
<style>
  @page { size: ${is58mm ? '58mm' : '80mm'} auto; margin: 0; }
  * { color: #000000 !important; -webkit-text-fill-color: #000000 !important; border-color: #000000 !important; box-sizing: border-box; }
  body {
    width: ${bodyWidth};
    margin: 0 auto;
    padding: 3mm 2mm;
    font-family: 'Courier New', Courier, monospace, 'Lucida Console';
    font-size: ${fontSize};
    line-height: 1.3;
    color: #000000 !important;
    -webkit-text-fill-color: #000000 !important;
    -webkit-print-color-adjust: exact !important;
    print-color-adjust: exact !important;
    font-weight: 800;
    ${is300Bol ? 'text-shadow: 0 0 0.35px #000000; -webkit-font-smoothing: none;' : ''}
  }
  .receipt-section { page-break-inside: avoid; }
  .center { text-align: center; }
  .bold { font-weight: 900 !important; color: #000000 !important; }
  .store-title { font-size: ${is58mm ? '13px' : '15px'}; font-weight: 900; letter-spacing: 0.5px; margin-bottom: 2px; }
  .header-line { font-size: ${is58mm ? '9px' : '10.5px'}; line-height: 1.25; }
  .doc-title { font-size: ${is58mm ? '11px' : '12px'}; font-weight: 900; letter-spacing: 0.5px; margin: 2px 0; }
  .divider { border-top: 1px dashed #000000 !important; margin: 4px 0; }
  .meta-row { display: flex; justify-content: space-between; align-items: flex-start; font-size: ${fontSize}; line-height: 1.35; margin: 2px 0; }
  .meta-left { text-align: left; max-width: 48%; word-break: break-word; }
  .meta-right { text-align: right; white-space: pre; }
  .items-table { width: 100%; border-collapse: collapse; table-layout: fixed; font-size: ${is58mm ? '9px' : '10.5px'}; margin: 2px 0; }
  .items-table th { border-bottom: 1px dashed #000000; padding: 3px 0; font-weight: 800; }
  .items-table td { padding: 2px 0; vertical-align: top; }
  .col-item { text-align: left; width: 28%; padding-left: 0 !important; padding-right: 2px !important; word-break: break-word; overflow-wrap: break-word; }
  .col-qty { text-align: right; width: 11%; white-space: nowrap; padding-left: 2px !important; padding-right: 4px !important; }
  .col-mrp { text-align: right; width: 19%; white-space: nowrap; padding-left: 2px !important; padding-right: 4px !important; }
  .col-rate { text-align: right; width: 19%; white-space: nowrap; padding-left: 2px !important; padding-right: 4px !important; }
  .col-amt { text-align: right; width: 23%; white-space: nowrap; padding-left: 4px !important; padding-right: 0 !important; }
  .summary-row { display: flex; justify-content: space-between; align-items: flex-start; font-size: ${fontSize}; margin: 2px 0; }
  .summary-left { text-align: left; line-height: 1.4; }
  .summary-right { text-align: right; min-width: 55%; line-height: 1.4; }
  .flex-line { display: flex; justify-content: space-between; gap: 8px; }
  .net-amt { font-size: ${is58mm ? '12px' : '13.5px'}; font-weight: 900; }
  .savings-banner { font-size: ${is58mm ? '11px' : '12px'}; font-weight: 900; letter-spacing: 0.5px; margin: 3px 0; }
  .gst-table { width: 100%; border-collapse: collapse; table-layout: fixed; font-size: ${is58mm ? '8.5px' : '9.5px'}; margin: 2px 0; }
  .gst-table th { padding: 2px 0; font-weight: 800; }
  .gst-table td { padding: 2px 0; }
  .gst-col-rate { text-align: left; width: 18%; padding-left: 0 !important; padding-right: 2px !important; }
  .gst-col-sgst { text-align: right; width: 26%; white-space: nowrap; padding-left: 2px !important; padding-right: 3px !important; }
  .gst-col-cgst { text-align: right; width: 26%; white-space: nowrap; padding-left: 2px !important; padding-right: 3px !important; }
  .gst-col-tax { text-align: right; width: 30%; white-space: nowrap; padding-left: 3px !important; padding-right: 0 !important; }
  .loyalty-row { font-size: ${fontSize}; font-weight: 800; margin: 3px 0; }
  .terms-footer { text-align: center; font-size: ${is58mm ? '9px' : '10px'}; line-height: 1.35; margin-top: 4px; }
  .terms-title { font-weight: 900; letter-spacing: 0.5px; }
  .thank-you { font-weight: 900; margin-top: 2px; }
  .cut-divider { border-top: 2px dashed #000000 !important; margin: 16px 0; text-align: center; }
  .cut-divider span { background: #ffffff; padding: 0 6px; font-size: 9px; font-weight: 900; position: relative; top: -7px; }
</style>
</head>
<body>
  ${renderReceiptBody('CUSTOMER COPY')}
  ${settings.copies === 2 ? `<div class="cut-divider"><span>--- CUT HERE / STORE COPY ---</span></div>${renderReceiptBody('MERCHANT / STORE COPY')}` : ''}
</body>
</html>`;
}

/**
 * Prints a thermal receipt rapidly using a persistent hidden offscreen iframe (~15ms, zero popup blockers)
 * with window.open fallback only if iframe document access is blocked.
 */
export function printThermalReceipt(orderData, overrideSettings, options = {}) {
  const printHtml = buildThermalReceiptHtml(orderData, overrideSettings, options);
  if (!printHtml) return;

  const settings = readThermalPrinterSettings(overrideSettings);
  const is58mm = settings.paperWidth === '58mm';

  try {
    const frame = warmupThermalPrintFrame();
    const frameWin = frame?.contentWindow;
    const frameDoc = frame?.contentDocument || frameWin?.document;
    if (frameWin && frameDoc) {
      frameDoc.open();
      frameDoc.write(printHtml);
      frameDoc.close();
      requestAnimationFrame(() => {
        try {
          frameWin.focus();
          frameWin.print();
        } catch (_) {}
      });
      return;
    }
  } catch (_) {}

  const printWin = window.open('', '_blank', `width=${is58mm ? 400 : 500},height=650`);
  if (printWin) {
    printWin.document.open();
    printWin.document.write(printHtml);
    printWin.document.close();
    requestAnimationFrame(() => {
      printWin.focus();
      printWin.print();
      setTimeout(() => {
        try { printWin.close(); } catch (_) {}
      }, 300);
    });
  }
}
