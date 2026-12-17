/**
 * Idempotent maintenance script to re-link orphaned variant barcodes and generate
 * missing unique barcodes for every active product and variant.
 */
require('../config/env');
const { query, end } = require('../config/db');
const { relinkAndBackfillVariantBarcodes } = require('../utils/barcode');

async function main() {
  const result = await relinkAndBackfillVariantBarcodes({ query });
  console.log('[Barcode Backfill] Complete:', result);
  if (typeof end === 'function') await end();
}

main()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error('[Barcode Backfill] Failed:', err);
    process.exit(1);
  });
