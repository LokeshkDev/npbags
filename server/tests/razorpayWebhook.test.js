const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');

const env = require('../src/config/env');
const db = require('../src/config/db');
const originalQuery = db.query;
const originalWebhookSecret = env.razorpay.webhookSecret;

let mockHandler = null;
db.query = (sql, params = []) => {
  if (!mockHandler) return originalQuery(sql, params);
  return mockHandler(String(sql).replace(/\s+/g, ' ').trim(), params);
};

const {
  isValidRazorpayWebhookSignature,
  handleRazorpayWebhook
} = require('../src/controllers/orderController');

function createRes() {
  const res = { statusCode: 200, body: null };
  res.status = (code) => { res.statusCode = code; return res; };
  res.json = (payload) => { res.body = payload; return res; };
  return res;
}

const throwNext = (err) => { if (err) throw err; };

test.after(() => {
  db.query = originalQuery;
  env.razorpay.webhookSecret = originalWebhookSecret;
});

test('isValidRazorpayWebhookSignature validates raw payload HMAC-SHA256', () => {
  const secret = 'rzp_whsec_test_12345';
  const raw = Buffer.from(JSON.stringify({ event: 'payment.captured', id: 1 }), 'utf8');
  const validSig = crypto.createHmac('sha256', secret).update(raw).digest('hex');

  assert.equal(isValidRazorpayWebhookSignature(raw, validSig, secret), true);
  assert.equal(isValidRazorpayWebhookSignature(raw, '0'.repeat(validSig.length), secret), false);
  assert.equal(isValidRazorpayWebhookSignature(raw, validSig, ''), false);
});

test('handleRazorpayWebhook rejects bad signature and marks pending Razorpay order paid on payment.captured', async () => {
  const secret = 'rzp_whsec_live_test';
  env.razorpay.webhookSecret = secret;

  const sqlCalls = [];
  mockHandler = async (sql, params) => {
    sqlCalls.push({ sql, params });
    if (sql.startsWith('SELECT * FROM orders WHERE order_number = ?')) {
      return [
        {
          id: 99,
          order_number: 'NP-20261206-1001',
          payment_method: 'razorpay',
          payment_status: 'pending',
          order_status: 'pending',
          total_amount: 349
        }
      ];
    }
    if (sql.startsWith('UPDATE orders SET payment_status =')) {
      return { affectedRows: 1 };
    }
    return [];
  };

  const payload = {
    event: 'payment.captured',
    payload: {
      payment: {
        entity: {
          id: 'pay_Live123456',
          order_id: 'order_Live123',
          amount: 34900,
          notes: { order_number: 'NP-20261206-1001' }
        }
      }
    }
  };
  const rawBody = Buffer.from(JSON.stringify(payload), 'utf8');
  const validSig = crypto.createHmac('sha256', secret).update(rawBody).digest('hex');

  // Bad signature -> 400
  const badRes = createRes();
  await handleRazorpayWebhook(
    { headers: { 'x-razorpay-signature': 'deadbeef' }, rawBody, body: payload },
    badRes,
    throwNext
  );
  assert.equal(badRes.statusCode, 400);
  assert.equal(sqlCalls.length, 0);

  // Valid signature -> marks order paid
  const okRes = createRes();
  await handleRazorpayWebhook(
    { headers: { 'x-razorpay-signature': validSig }, rawBody, body: payload },
    okRes,
    throwNext
  );
  assert.equal(okRes.statusCode, 200);
  assert.equal(okRes.body?.success, true);
  assert.equal(okRes.body?.data?.updated, true);
  assert.ok(sqlCalls.some((c) => c.sql.startsWith('UPDATE orders SET payment_status =')));
});
