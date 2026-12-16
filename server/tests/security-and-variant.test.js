const test = require('node:test');
const assert = require('node:assert/strict');
const env = require('../src/config/env');
const {
  sanitizeBodyStrings,
  verifyRecaptcha,
  createVerifyRecaptcha,
  validateOrderPayload,
  validateContactMessage,
  validateAuthRegister
} = require('../src/middleware/security');

function createMockRes() {
  return {
    statusCode: 200,
    body: null,
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(payload) {
      this.body = payload;
      return this;
    }
  };
}

async function runChain(middlewares, req) {
  const res = createMockRes();
  for (const mw of middlewares) {
    let nextCalled = false;
    await new Promise((resolve) => {
      const next = (err) => {
        if (err) throw err;
        nextCalled = true;
        resolve();
      };
      Promise.resolve(mw(req, res, next)).then(() => {
        if (!nextCalled && res.body !== null) resolve();
      });
    });
    if (!nextCalled) {
      return { passed: false, status: res.statusCode, body: res.body, req };
    }
  }
  return { passed: true, status: res.statusCode, body: res.body, req };
}

test('sanitizeBodyStrings strips script tags and preserves password fidelity', async () => {
  const req = {
    body: {
      name: '  <script>alert(1)</script>Lokesh  ',
      password: 'My<Secret>123!',
      shipping_address: {
        line1: '12 Main St <b>Flat</b>'
      }
    }
  };
  await new Promise(resolve => sanitizeBodyStrings(req, {}, resolve));
  assert.equal(req.body.name, 'Lokesh');
  assert.equal(req.body.password, 'My<Secret>123!');
  assert.equal(req.body.shipping_address.line1, '12 Main St bFlat/b');
});

test('validateOrderPayload accepts valid checkout input and rejects bad phone/PIN', async () => {
  const badReq = {
    body: {
      customer_name: 'Lokesh',
      customer_email: 'lokesh@example.com',
      customer_phone: '12345',
      shipping_address: { line1: '12 Gandhi Rd', city: 'Chennai', postal_code: '6000' },
      items: [{ product_id: 'bag-1', quantity: 1 }]
    }
  };
  const badResult = await runChain(validateOrderPayload, badReq);
  assert.equal(badResult.passed, false);
  assert.equal(badResult.status, 400);

  const goodReq = {
    body: {
      customer_name: 'Lokesh',
      customer_email: 'lokesh@example.com',
      customer_phone: '+91 9876543210',
      shipping_address: { line1: '12 Gandhi Rd', city: 'Chennai', postal_code: '600001' },
      items: [{ product_id: 'bag-1', quantity: 2 }]
    }
  };
  const goodResult = await runChain(validateOrderPayload, goodReq);
  assert.equal(goodResult.passed, true);
});

test('validateContactMessage and validateAuthRegister enforce input rules', async () => {
  const contactFail = await runChain(validateContactMessage, {
    body: { name: 'A', email: 'not-email', message: 'hi' }
  });
  assert.equal(contactFail.passed, false);
  assert.equal(contactFail.status, 400);

  const registerFail = await runChain(validateAuthRegister, {
    body: { name: 'Lokesh', email: 'lokesh@example.com', phone: '999', password: 'secret' }
  });
  assert.equal(registerFail.passed, false);
  assert.equal(registerFail.status, 400);
});

test('verifyRecaptcha & createVerifyRecaptcha enforce token, action, and score when enabled', async () => {
  const origEnabled = env.recaptcha.enabled;
  const origSecret = env.recaptcha.secretKey;
  const origFetch = global.fetch;

  try {
    env.recaptcha.enabled = true;
    env.recaptcha.secretKey = 'test_secret_key';

    // Missing token should fail 400
    const missingRes = createMockRes();
    let nextCalled = false;
    await verifyRecaptcha({ body: {} }, missingRes, () => { nextCalled = true; });
    assert.equal(nextCalled, false);
    assert.equal(missingRes.statusCode, 400);

    // Mismatched v3 action should fail 400
    global.fetch = async () => ({
      json: async () => ({ success: true, score: 0.9, action: 'checkout' })
    });
    const wrongActionRes = createMockRes();
    let wrongActionNext = false;
    await createVerifyRecaptcha('admin_login')({ body: { recaptcha_token: 'tok' } }, wrongActionRes, () => { wrongActionNext = true; });
    assert.equal(wrongActionNext, false);
    assert.equal(wrongActionRes.statusCode, 400);

    // Valid mocked siteverify response matching action & score should succeed
    global.fetch = async () => ({
      json: async () => ({ success: true, score: 0.9, action: 'admin_login' })
    });
    const validRes = createMockRes();
    let validNext = false;
    await createVerifyRecaptcha('admin_login')({ body: { recaptcha_token: 'valid-tok' } }, validRes, () => { validNext = true; });
    assert.equal(validNext, true);
  } finally {
    env.recaptcha.enabled = origEnabled;
    env.recaptcha.secretKey = origSecret;
    global.fetch = origFetch;
  }
});
