import crypto from 'node:crypto';

/**
 * Derives a 32-byte AES-256 key from either a 64-char hex string or arbitrary passphrase.
 */
function deriveAesKey(rawKey: string): Buffer {
  if (/^[0-9a-fA-F]{64}$/.test(rawKey)) {
    return Buffer.from(rawKey, 'hex');
  }
  return crypto.createHash('sha256').update(rawKey, 'utf8').digest();
}

export interface KeyRing {
  currentVersion: number;
  keys: Record<number, Buffer>;
}

/**
 * Parses primary ENCRYPTION_KEY + optional ENCRYPTION_PREVIOUS_KEYS ("0:oldhex,1:...")
 * to support seamless key rotation.
 */
export function buildKeyRing(
  currentKey: string,
  currentVersion = 1,
  previousKeysRaw?: string,
): KeyRing {
  const keys: Record<number, Buffer> = {
    [currentVersion]: deriveAesKey(currentKey),
  };

  if (previousKeysRaw) {
    for (const entry of previousKeysRaw.split(',')) {
      const trimmed = entry.trim();
      if (!trimmed) continue;
      const sep = trimmed.indexOf(':');
      if (sep <= 0) continue;
      const ver = Number.parseInt(trimmed.slice(0, sep), 10);
      const secret = trimmed.slice(sep + 1).trim();
      if (Number.isFinite(ver) && secret.length >= 16) {
        keys[ver] = deriveAesKey(secret);
      }
    }
  }

  return { currentVersion, keys };
}

/**
 * Encrypts a provider API key using AES-256-GCM.
 * Envelope format: v1:<keyVersion>:<ivHex>:<authTagHex>:<ciphertextHex>
 */
export function encryptSecret(plaintext: string, keyRing: KeyRing): string {
  const key = keyRing.keys[keyRing.currentVersion];
  if (!key) {
    throw new Error(`Missing encryption key for version ${keyRing.currentVersion}`);
  }
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const authTag = cipher.getAuthTag();

  return [
    'v1',
    String(keyRing.currentVersion),
    iv.toString('hex'),
    authTag.toString('hex'),
    encrypted.toString('hex'),
  ].join(':');
}

export function decryptSecret(envelope: string, keyRing: KeyRing): string {
  const parts = envelope.split(':');
  if (parts.length !== 5 || parts[0] !== 'v1') {
    throw new Error('Unsupported encrypted secret envelope format');
  }
  const version = Number.parseInt(parts[1] ?? '', 10);
  const ivHex = parts[2] ?? '';
  const tagHex = parts[3] ?? '';
  const dataHex = parts[4] ?? '';

  const key = keyRing.keys[version];
  if (!key) {
    throw new Error(`Encryption key version ${version} is not configured`);
  }

  const iv = Buffer.from(ivHex, 'hex');
  const tag = Buffer.from(tagHex, 'hex');
  const data = Buffer.from(dataHex, 'hex');
  if (iv.length !== 12 || tag.length !== 16) {
    throw new Error('Invalid AES-256-GCM envelope parameters');
  }

  const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv, {
    authTagLength: 16,
  });
  decipher.setAuthTag(tag);
  const decrypted = Buffer.concat([decipher.update(data), decipher.final()]);
  return decrypted.toString('utf8');
}

export function hashVirtualKey(rawKey: string): string {
  return crypto.createHash('sha256').update(rawKey, 'utf8').digest('hex');
}

export function generateVirtualKey(): {
  rawKey: string;
  keyPrefix: string;
  keyHash: string;
} {
  const token = crypto.randomBytes(24).toString('hex');
  const rawKey = `gs_live_${token}`;
  const keyPrefix = rawKey.slice(0, 14);
  const keyHash = hashVirtualKey(rawKey);
  return { rawKey, keyPrefix, keyHash };
}

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `scrypt$${salt}$${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  const parts = storedHash.split('$');
  if (parts.length !== 3 || parts[0] !== 'scrypt') return false;
  const [, salt, expectedHex] = parts;
  if (!salt || !expectedHex) return false;
  const derived = crypto.scryptSync(password, salt, 64);
  const expected = Buffer.from(expectedHex, 'hex');
  if (derived.length !== expected.length) return false;
  return crypto.timingSafeEqual(derived, expected);
}

function scryptAsync(password: string, salt: string): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    crypto.scrypt(password, salt, 64, (err, derivedKey) => {
      if (err) reject(err);
      else resolve(derivedKey);
    });
  });
}

export async function hashPasswordAsync(password: string): Promise<string> {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = await scryptAsync(password, salt);
  return `scrypt$${salt}$${derived.toString('hex')}`;
}

export async function verifyPasswordAsync(password: string, storedHash: string): Promise<boolean> {
  const parts = storedHash.split('$');
  if (parts.length !== 3 || parts[0] !== 'scrypt') return false;
  const [, salt, expectedHex] = parts;
  if (!salt || !expectedHex) return false;
  const derived = await scryptAsync(password, salt);
  const expected = Buffer.from(expectedHex, 'hex');
  if (derived.length !== expected.length) return false;
  return crypto.timingSafeEqual(derived, expected);
}
