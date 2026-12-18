const express = require('express');
const router = express.Router();
const { authenticate } = require('../middleware/auth');
const { requireAdmin } = require('../middleware/role');
const { upload } = require('../middleware/upload');
const { adminCacheMiddleware } = require('../utils/adminCache');

const productController = require('../controllers/productController');
const categoryController = require('../controllers/categoryController');
const orderController = require('../controllers/orderController');
const cmsController = require('../controllers/cmsController');
const bannerController = require('../controllers/bannerController');
const blogController = require('../controllers/blogController');
const contactController = require('../controllers/contactController');
const settingsController = require('../controllers/settingsController');
const customerController = require('../controllers/customerController');
const barcodeController = require('../controllers/barcodeController');
const inventoryController = require('../controllers/inventoryController');
const vendorController = require('../controllers/vendorController');
const salespersonController = require('../controllers/salespersonController');
const auditLogController = require('../controllers/auditLogController');
const agingController = require('../controllers/agingController');
const purchaseBillController = require('../controllers/purchaseBillController');
const purchaseScanController = require('../controllers/purchaseScanController');
const heldBillController = require('../controllers/heldBillController');
const brandController = require('../controllers/brandController');
const printQueueController = require('../controllers/printQueueController');

// All admin routes require authentication and admin role
router.use(authenticate, requireAdmin);
router.use(adminCacheMiddleware(20, {
  skipPaths: [
    '/print-jobs',
    '/barcodes/lookup',
    '/purchase-bills/scan',
    '/purchase-bills/next-number',
    '/customers/lookup',
    '/held-bills',
    '/media/proxy'
  ]
}));

// Analytics / Stats
router.get('/stats', settingsController.getAdminStats);
router.get('/stats/analytics', settingsController.getDashboardAnalytics);
router.get('/stats/telemetry-bills', settingsController.getTelemetryBucketBills);

// Storefront Launch Screen control (Enable / Disable curtain ceremony)
router.get('/launch-screen', settingsController.getLaunchScreenStatus);
router.put('/launch-screen', settingsController.updateLaunchScreenStatus);

// Products
router.get('/products/:id', productController.getProductByIdAdmin);
router.get('/products/:id/purchase-rate-history', productController.getProductPurchaseRateHistory);
router.post('/products', upload.array('images', 8), productController.createProduct);
router.put('/products/:id', upload.array('images', 8), productController.updateProduct);
router.delete('/products/:id', productController.deleteProduct);
router.post('/products/:id/duplicate', productController.duplicateProduct);
router.delete('/products/:id/images/:imageId', productController.deleteProductImage);
router.put('/products/:id/images/:imageId/replace', upload.single('image'), productController.replaceProductImage);
router.put('/products/:id/images/:imageId/primary', productController.setPrimaryProductImage);
router.post('/products/:id/images', upload.single('image'), productController.uploadProductGalleryImage);

// Categories
router.post('/categories', upload.single('image'), categoryController.createCategory);
router.put('/categories/:id', upload.single('image'), categoryController.updateCategory);
router.delete('/categories/:id', categoryController.deleteCategory);

// Brands
router.get('/brands', brandController.getAllBrands);
router.post('/brands', brandController.createBrand);
router.put('/brands/:id', brandController.updateBrand);
router.delete('/brands/:id', brandController.deleteBrand);

// Orders
router.get('/orders', orderController.getAllOrdersAdmin);
router.put('/orders/:id/status', orderController.updateOrderStatus);
router.post('/orders/:id/return', orderController.processOrderReturn);
router.delete('/orders/:id', orderController.deleteOrderAdmin);
router.put('/orders/:id/pos-items', orderController.updatePOSOrderItems);
router.post('/pos/orders', orderController.createPOSOrder);

// Barcodes
router.get('/barcodes', barcodeController.getAllBarcodesAdmin);
router.get('/products/:id/barcodes', barcodeController.getProductBarcodes);
router.post('/products/:id/barcodes/generate', barcodeController.generateBarcodesForProduct);
router.get('/barcodes/lookup', barcodeController.lookupBarcode);
router.put('/barcodes/:id/deactivate', barcodeController.deactivateBarcode);
router.delete('/barcodes/:id', barcodeController.deleteBarcode);

// Cloud TSC TE244 Print Queue (Admin -> Shop PC USB Agent)
router.get('/print-jobs/status', printQueueController.getCloudPrintStatus);
router.post('/print-jobs/rotate-key', printQueueController.rotatePrintAgentKey);
router.get('/print-jobs/:id', printQueueController.getCloudPrintJobById);
router.post('/print-jobs', printQueueController.enqueueCloudPrintJob);

// Barcode Label Print & Alignment Settings
router.get('/label-settings', settingsController.getLabelSettingsAdmin);
router.put('/label-settings', settingsController.updateLabelSettingsAdmin);

// Inventory
router.get('/inventory/transactions', inventoryController.getInventoryTransactions);
router.get('/inventory/variants', inventoryController.getVariantStockSummary);
router.put('/inventory/variants/stock', inventoryController.adjustVariantStock);

// CMS & Homepage Sections
router.get('/cms/sections', cmsController.getAdminCMSSections);
router.put('/cms/sections-reorder', cmsController.reorderCMSSections);
router.put('/cms/sections/:section_key', cmsController.updateCMSSection);
router.post('/cms/upload', upload.single('image'), cmsController.uploadCMSImage);
router.get('/media', cmsController.getUploadedMediaLibrary);
router.delete('/media', cmsController.deleteUploadedMediaItem);
router.get('/media/proxy', cmsController.proxyAdminMediaImage);
router.get('/cms/media', cmsController.getUploadedMediaLibrary);
router.delete('/cms/media', cmsController.deleteUploadedMediaItem);

// Delivery Settings
router.get('/cms/delivery-settings', cmsController.getDeliverySettings);
router.put('/cms/delivery-settings', cmsController.updateDeliverySettings);

// Banners
router.get('/banners', bannerController.getAllBannersAdmin);
router.post('/banners', upload.single('image'), bannerController.createBanner);
router.put('/banners/:id', upload.single('image'), bannerController.updateBanner);
router.delete('/banners/:id', bannerController.deleteBanner);

// Coupons
router.get('/coupons', settingsController.getCoupons);
router.post('/coupons', settingsController.createCoupon);
router.put('/coupons/:id', settingsController.updateCoupon);
router.delete('/coupons/:id', settingsController.deleteCoupon);

// Blogs
router.get('/blogs', blogController.getAllBlogsAdmin);
router.post('/blogs', upload.single('cover_image'), blogController.createBlog);
router.put('/blogs/:id', upload.single('cover_image'), blogController.updateBlog);
router.delete('/blogs/:id', blogController.deleteBlog);

// Contact & Newsletter
router.get('/messages', contactController.getContactMessagesAdmin);
router.get('/subscribers', contactController.getSubscribersAdmin);

// Store Settings
router.get('/settings', settingsController.getStoreSettings);
router.put('/settings', upload.single('logo'), settingsController.updateStoreSettings);

// Customers & Registered Users CRUD + Reset Password
router.get('/customers/lookup', customerController.lookupCustomerByPhone);
router.get('/customers', customerController.getAllCustomersAdmin);
router.get('/customers/:id', customerController.getCustomerByIdAdmin);
router.post('/customers', customerController.createCustomerAdmin);
router.put('/customers/:id', customerController.updateCustomerAdmin);
router.delete('/customers/:id', customerController.deleteCustomerAdmin);
router.post('/customers/:id/reset-password', customerController.resetCustomerPasswordAdmin);

// Vendors
router.get('/vendors', vendorController.getAllVendors);
router.get('/vendors/:id/purchase-history', purchaseBillController.getVendorPurchaseHistory);
router.post('/vendors/:id/payments', purchaseBillController.recordVendorPayment);
router.get('/vendors/:id', vendorController.getVendorById);
router.post('/vendors', vendorController.createVendor);
router.put('/vendors/:id', vendorController.updateVendor);
router.delete('/vendors/:id', vendorController.deleteVendor);

// Purchase Bills
router.get('/purchase-bills/outstanding', purchaseBillController.getOutstandingPurchaseBills);
router.get('/purchase-bills/next-number', purchaseBillController.getSuggestedBillNumber);
router.get('/purchase-bills/scan', purchaseScanController.scanPurchaseItem);
router.post('/purchase-bills/scan/new-product', purchaseScanController.createPurchaseScanProduct);
router.post('/purchase-bills/scan/apply-stock', purchaseScanController.applyScanStock);
router.get('/purchase-bills', purchaseBillController.getAllPurchaseBills);
router.get('/purchase-bills/:id', purchaseBillController.getPurchaseBillById);
router.get('/purchase-bills/:id/barcodes', purchaseBillController.getPurchaseBillBarcodes);
router.post('/purchase-bills/:id/barcodes/generate', purchaseBillController.regenerateBillBarcodes);
router.post('/purchase-bills', purchaseBillController.createPurchaseBill);
router.put('/purchase-bills/:id', purchaseBillController.updatePurchaseBill);
router.post('/purchase-bills/:id/confirm', purchaseBillController.confirmPurchaseBill);
router.post('/purchase-bills/:id/payments', purchaseBillController.addPurchaseBillPayment);
router.put('/purchase-bill-payments/:id', purchaseBillController.updatePurchaseBillPayment);
router.delete('/purchase-bill-payments/:id', purchaseBillController.deletePurchaseBillPayment);
router.delete('/purchase-bills/:id', purchaseBillController.deletePurchaseBill);

// Held Bills (POS Billing Hold / Resume)
router.get('/held-bills', heldBillController.getHeldBills);
router.get('/held-bills/:id', heldBillController.getHeldBillById);
router.post('/held-bills', heldBillController.holdBill);
router.put('/held-bills/:id', heldBillController.updateHeldBill);
router.post('/held-bills/:id/complete', heldBillController.completeHeldBill);
router.delete('/held-bills/:id', heldBillController.cancelHeldBill);

// Sales Persons / Staff & Commission Reports
router.get('/salespersons/report', salespersonController.getSalespersonReport);
router.get('/salespersons', salespersonController.getAllSalespersons);
router.post('/salespersons', salespersonController.createSalesperson);
router.put('/salespersons/:id', salespersonController.updateSalesperson);
router.delete('/salespersons/:id', salespersonController.deleteSalesperson);

// Audit & Activity Logs
router.get('/audit-logs', auditLogController.getAuditLogs);

// Dashboard Product Aging & Slow-Moving Stock Alerts
router.get('/dashboard/aging', agingController.getProductAgingAlerts);

module.exports = router;

