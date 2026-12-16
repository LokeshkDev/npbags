const express = require('express');
const router = express.Router();
const authController = require('../controllers/authController');
const { authenticate } = require('../middleware/auth');
const {
  authLimiter,
  createVerifyRecaptcha,
  validateAuthRegister,
  validateAuthLogin,
  validateProfileUpdate,
  validateAddressPayload
} = require('../middleware/security');

router.post('/register', authLimiter, createVerifyRecaptcha('customer_register'), validateAuthRegister, authController.register);
router.post('/login', authLimiter, createVerifyRecaptcha('customer_login'), validateAuthLogin, authController.login);
router.post('/admin/login', authLimiter, createVerifyRecaptcha('admin_login'), validateAuthLogin, authController.adminLogin);
router.get('/me', authenticate, authController.getMe);
router.put('/me', authenticate, validateProfileUpdate, authController.updateProfile);
router.get('/addresses', authenticate, authController.getUserAddresses);
router.post('/addresses', authenticate, validateAddressPayload, authController.saveUserAddress);

module.exports = router;

