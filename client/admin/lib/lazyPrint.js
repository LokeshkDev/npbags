/**
 * Lazy-loads the thermal/HTML barcode print engine on demand so admin routes
 * do not bundle TSPL, label CSS, and print drivers on initial page load.
 */
export async function lazyPrintBarcodeLabels(items, copiesPerItem = 1, options = {}) {
  const { printBarcodeLabels } = await import('./barcodeLabel');
  return printBarcodeLabels(items, copiesPerItem, options);
}
