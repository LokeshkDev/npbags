import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const {
  normalizeAgentCode,
  safeCompareKeys,
  validateTsplBase64Payload,
  getAgentOnlineState
} = require('../src/utils/printQueue.js');

test('printQueue utilities normalize agent code, verify keys safely, and validate base64 payloads', () => {
  assert.equal(normalizeAgentCode('Shop TE244!'), 'shopte244');
  assert.equal(normalizeAgentCode(''), 'shop-te244');

  assert.equal(safeCompareKeys('abc123', 'abc123'), true);
  assert.equal(safeCompareKeys('abc123', 'abc124'), false);
  assert.equal(safeCompareKeys('', ''), false);

  const sampleB64 = Buffer.from('SIZE 80 mm, 12 mm\r\nPRINT 1,1\r\n', 'ascii').toString('base64');
  const valid = validateTsplBase64Payload(sampleB64);
  assert.equal(valid.ok, true);
  assert.ok(valid.byteLength > 10);

  assert.equal(validateTsplBase64Payload('').ok, false);
  assert.equal(validateTsplBase64Payload('not-valid-b64!').ok, false);

  const now = Date.now();
  assert.equal(getAgentOnlineState(new Date(now - 5000), now).online, true);
  assert.equal(getAgentOnlineState(new Date(now - 45000), now).online, false);
  assert.equal(getAgentOnlineState(null, now).online, false);
});
