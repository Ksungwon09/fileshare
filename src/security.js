import crypto from 'node:crypto';
import path from 'node:path';

const SCRYPT_KEYLEN = 64;
const SCRYPT_PARAMS = { N: 16384, r: 8, p: 1 };
const TOKEN_TTL_MS = 30 * 60 * 1000; // 30 minutes
const TOKEN_SECRET = process.env.TOKEN_SECRET || crypto.randomBytes(32).toString('hex');

const RATE_WINDOW_MS = 5 * 60 * 1000; // 5 minutes
const RATE_MAX_FAILURES = 15;
const failedAttempts = new Map();

export function hashPassword(password) {
  return new Promise((resolve, reject) => {
    const salt = crypto.randomBytes(16).toString('hex');
    crypto.scrypt(password, salt, SCRYPT_KEYLEN, SCRYPT_PARAMS, (err, derivedKey) => {
      if (err) return reject(err);
      resolve(`scrypt$${salt}$${derivedKey.toString('hex')}`);
    });
  });
}

export function verifyPassword(password, storedHash) {
  return new Promise((resolve, reject) => {
    if (typeof password !== 'string' || typeof storedHash !== 'string') {
      return resolve(false);
    }
    const parts = storedHash.split('$');
    if (parts.length !== 3 || parts[0] !== 'scrypt') {
      return resolve(false);
    }
    const [, salt, keyHex] = parts;
    const expected = Buffer.from(keyHex, 'hex');
    crypto.scrypt(password, salt, expected.length, SCRYPT_PARAMS, (err, derivedKey) => {
      if (err) return reject(err);
      if (derivedKey.length !== expected.length) return resolve(false);
      resolve(crypto.timingSafeEqual(derivedKey, expected));
    });
  });
}

export function createUnlockToken(itemId, passwordVersion) {
  const payload = {
    id: itemId,
    pv: Number(passwordVersion),
    exp: Date.now() + TOKEN_TTL_MS,
  };
  const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = crypto.createHmac('sha256', TOKEN_SECRET).update(encoded).digest('base64url');
  return `${encoded}.${sig}`;
}

export function verifyUnlockToken(token, itemId, passwordVersion) {
  if (typeof token !== 'string' || !token.includes('.')) return false;
  const parts = token.split('.');
  if (parts.length !== 2) return false;
  const [encoded, sig] = parts;
  const expectedSig = crypto.createHmac('sha256', TOKEN_SECRET).update(encoded).digest('base64url');
  const sigBuf = Buffer.from(sig, 'utf8');
  const expBuf = Buffer.from(expectedSig, 'utf8');
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return false;
  }
  try {
    const payload = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8'));
    if (payload.id !== itemId) return false;
    if (Number(payload.pv) !== Number(passwordVersion)) return false;
    if (typeof payload.exp !== 'number' || Date.now() > payload.exp) return false;
    return true;
  } catch {
    return false;
  }
}

export function checkUnlockRateLimit(ip, itemId) {
  const key = `${ip}:${itemId}`;
  const now = Date.now();
  const recent = (failedAttempts.get(key) || []).filter((ts) => now - ts < RATE_WINDOW_MS);
  if (recent.length === 0) {
    failedAttempts.delete(key);
    return { allowed: true, retryAfterSec: 0 };
  }
  failedAttempts.set(key, recent);
  if (recent.length >= RATE_MAX_FAILURES) {
    const oldest = recent[0];
    const retryAfterSec = Math.max(1, Math.ceil((RATE_WINDOW_MS - (now - oldest)) / 1000));
    return { allowed: false, retryAfterSec };
  }
  return { allowed: true, retryAfterSec: 0 };
}

export function recordUnlockFailure(ip, itemId) {
  const key = `${ip}:${itemId}`;
  const now = Date.now();
  const recent = (failedAttempts.get(key) || []).filter((ts) => now - ts < RATE_WINDOW_MS);
  recent.push(now);
  failedAttempts.set(key, recent);

  if (failedAttempts.size > 5000) {
    for (const [k, list] of failedAttempts.entries()) {
      const kept = list.filter((ts) => now - ts < RATE_WINDOW_MS);
      if (kept.length === 0) failedAttempts.delete(k);
      else failedAttempts.set(k, kept);
    }
  }
}

export function clearUnlockFailures(ip, itemId) {
  failedAttempts.delete(`${ip}:${itemId}`);
}

export function decodeFilename(rawName) {
  let name = typeof rawName === 'string' ? rawName : 'file';
  let hasHighUnicode = false;
  for (let i = 0; i < name.length; i += 1) {
    if (name.charCodeAt(i) > 255) {
      hasHighUnicode = true;
      break;
    }
  }
  if (!hasHighUnicode) {
    const utf8Decoded = Buffer.from(name, 'latin1').toString('utf8');
    if (!utf8Decoded.includes('\uFFFD')) {
      name = utf8Decoded;
    }
  }
  name = name
    .replace(/[\x00-\x1f\x7f]/g, '')
    .replace(/[\\/]+/g, '_')
    .trim();
  if (!name || name === '.' || name === '..') {
    return 'file';
  }
  if (name.length > 240) {
    const ext = path.extname(name).slice(0, 20);
    const base = path.basename(name, ext).slice(0, 240 - ext.length);
    return `${base}${ext}`;
  }
  return name;
}

export function safeExtension(filename) {
  const ext = path.extname(filename || '').toLowerCase();
  if (/^\.[a-z0-9]{1,12}$/.test(ext)) {
    return ext;
  }
  return '';
}

const SAFE_INLINE_MIMES = new Set([
  'image/png',
  'image/jpeg',
  'image/gif',
  'image/webp',
  'image/avif',
  'application/pdf',
  'video/mp4',
  'video/webm',
  'audio/mpeg',
  'audio/wav',
  'audio/ogg',
  'audio/mp4',
  'text/plain',
]);

export function isSafePreviewMime(mimeType) {
  return SAFE_INLINE_MIMES.has(String(mimeType || '').toLowerCase().split(';')[0].trim());
}
