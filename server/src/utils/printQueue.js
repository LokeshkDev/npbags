const crypto = require('node:crypto');

const DEFAULT_AGENT_CODE = 'shop-te244';
const AGENT_ONLINE_WINDOW_MS = 20000;
const MAX_TSPL_PAYLOAD_BYTES = 2 * 1024 * 1024;

function normalizeAgentCode(value) {
  const cleaned = String(value || DEFAULT_AGENT_CODE)
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]/g, '')
    .slice(0, 64);
  return cleaned || DEFAULT_AGENT_CODE;
}

function safeCompareKeys(provided, expected) {
  const a = String(provided || '').trim();
  const b = String(expected || '').trim();
  if (!a || !b) return false;
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

function validateTsplBase64Payload(bytesBase64) {
  if (typeof bytesBase64 !== 'string') {
    return { ok: false, error: 'bytesBase64 string is required.' };
  }
  const trimmed = bytesBase64.trim();
  if (!trimmed) {
    return { ok: false, error: 'bytesBase64 payload cannot be empty.' };
  }
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(trimmed) || trimmed.length % 4 !== 0) {
    return { ok: false, error: 'Invalid base64 TSPL payload.' };
  }
  const decoded = Buffer.from(trimmed, 'base64');
  if (decoded.length === 0) {
    return { ok: false, error: 'Decoded TSPL payload is empty.' };
  }
  if (decoded.length > MAX_TSPL_PAYLOAD_BYTES) {
    return { ok: false, error: 'TSPL payload exceeds 2MB limit.' };
  }
  return { ok: true, bytesBase64: trimmed, byteLength: decoded.length };
}

function getAgentOnlineState(lastSeenAt, nowMs = Date.now(), windowMs = AGENT_ONLINE_WINDOW_MS) {
  if (!lastSeenAt) {
    return { online: false, lastSeenAt: null, secondsSinceSeen: null };
  }
  const seenMs = lastSeenAt instanceof Date ? lastSeenAt.getTime() : Date.parse(String(lastSeenAt));
  if (!Number.isFinite(seenMs)) {
    return { online: false, lastSeenAt: null, secondsSinceSeen: null };
  }
  const diffMs = Math.max(0, nowMs - seenMs);
  return {
    online: diffMs <= windowMs,
    lastSeenAt: new Date(seenMs).toISOString(),
    secondsSinceSeen: Math.round(diffMs / 1000)
  };
}

module.exports = {
  DEFAULT_AGENT_CODE,
  AGENT_ONLINE_WINDOW_MS,
  MAX_TSPL_PAYLOAD_BYTES,
  normalizeAgentCode,
  safeCompareKeys,
  validateTsplBase64Payload,
  getAgentOnlineState
};
