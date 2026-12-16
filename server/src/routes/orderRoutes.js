const express = require('express');
const router = express.Router();
const orderController = require('../controllers/orderController');
const { optionalAuth, authenticate } = require('../middleware/auth');
const {
  checkoutLimiter,
  createVerifyRecaptcha,
  validateOrderPayload,
  validateCouponRequest
} = require('../middleware/security');

const verifyCheckoutRecaptcha = createVerifyRecaptcha('checkout');

router.post('/', optionalAuth, checkoutLimiter, verifyCheckoutRecaptcha, validateOrderPayload, orderController.createOrder);
router.post('/razorpay/create', optionalAuth, checkoutLimiter, verifyCheckoutRecaptcha, validateOrderPayload, orderController.createRazorpayPayment);
router.post('/razorpay/verify', optionalAuth, orderController.verifyRazorpayPayment);
router.post('/razorpay/cancel', optionalAuth, orderController.cancelRazorpayPayment);
router.post('/razorpay/webhook', orderController.handleRazorpayWebhook);
router.post('/validate-coupon', checkoutLimiter, validateCouponRequest, orderController.validateCoupon);
router.get('/my-orders', authenticate, orderController.getMyOrders);
router.post('/:identifier/cancel', authenticate, orderController.cancelCustomerOrder);
router.get('/:identifier', orderController.getOrderDetails);

module.exports = router;

