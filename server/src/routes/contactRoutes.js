const express = require('express');
const router = express.Router();
const contactController = require('../controllers/contactController');
const { formLimiter, validateContactMessage, validateNewsletter } = require('../middleware/security');

router.post('/message', formLimiter, validateContactMessage, contactController.submitContactMessage);
router.post('/newsletter', formLimiter, validateNewsletter, contactController.subscribeNewsletter);

module.exports = router;

