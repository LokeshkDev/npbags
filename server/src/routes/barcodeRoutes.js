/**
 * Barcode Routes for NP Grand Shopping
 * Fast lookup used by POS scanner and storefront/admin.
 */

const express = require('express');
const router = express.Router();
const barcodeController = require('../controllers/barcodeController');
const printQueueController = require('../controllers/printQueueController');

router.get('/lookup', barcodeController.lookupBarcode);
router.get('/svg/:code', barcodeController.getBarcodeSvg);

// Shop PC print-agent polling endpoints (authenticated via x-print-agent-key)
router.post('/print-agent/poll', printQueueController.verifyPrintAgentKey, printQueueController.pollNextPrintJob);
router.post('/print-agent/jobs/:id/complete', printQueueController.verifyPrintAgentKey, printQueueController.completePrintJob);

module.exports = router;

