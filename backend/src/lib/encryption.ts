import {
  createCipheriv,
  createDecipheriv,
  randomBytes,
  scrypt as scryptCb,
  timingSafeEqual,
} from "node:crypto";
import type { ScryptOptions } from "node:crypto";

function scryptAsync(
  password: string | Buffer,
  salt: string | Buffer,
  keylen: number,
  options?: ScryptOptions,
): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const cb = (err: Error | null, derivedKey: Buffer) => {
      if (err) return reject(err);
      resolve(derivedKey);
    };
    if (options) {
      scryptCb(password, salt, keylen, options, cb);
    } else {
      scryptCb(password, salt, keylen, cb);
    }
  });
}

type EncryptionParts = {
  iv: Buffer;
  authTag: Buffer;
  ciphertext: Buffer;
};

export class EncryptionError extends Error {
  constructor(message: string, public readonly cause?: unknown) {
    super(message);
    this.name = "EncryptionError";
  }
}

function requiredEnv(name: string): string {
  const v = process.env[name];
  if (!v) throw new EncryptionError(`Missing required environment variable: ${name}`);
  return v;
}

function b64encode(buf: Buffer): string {
  return buf.toString("base64");
}

function b64decode(str: string): Buffer {
  try {
    return Buffer.from(str, "base64");
  } catch (e) {
    throw new EncryptionError("Invalid base64 encoding", e);
  }
}

/**
 * Derive a 32-byte AES key from a master secret using scrypt.
 *
 * Required env vars:
 * - ENCRYPTION_KEY_BASE64: base64-encoded master secret (recommended 32 bytes or more)
 * - ENCRYPTION_SALT: a stable, random salt (at least 16 bytes; store as plain text)
 *
 * Optional tuning:
 * - ENCRYPTION_SCRYPT_N (default 16384)
 * - ENCRYPTION_SCRYPT_R (default 8)
 * - ENCRYPTION_SCRYPT_P (default 1)
 */
async function deriveAesKey(): Promise<Buffer> {
  const master = b64decode(requiredEnv("ENCRYPTION_KEY_BASE64"));
  const salt = Buffer.from(requiredEnv("ENCRYPTION_SALT"), "utf8");

  const N = Number(process.env.ENCRYPTION_SCRYPT_N ?? 16384);
  const r = Number(process.env.ENCRYPTION_SCRYPT_R ?? 8);
  const p = Number(process.env.ENCRYPTION_SCRYPT_P ?? 1);

  if (!Number.isFinite(N) || !Number.isFinite(r) || !Number.isFinite(p)) {
    throw new EncryptionError("Invalid scrypt parameters (N/r/p must be numbers).");
  }

  try {
    const key = await scryptAsync(master, salt, 32, { N, r, p });
    if (key.length !== 32) throw new EncryptionError("Derived key length is not 32 bytes.");
    return key;
  } catch (e) {
    throw new EncryptionError("Failed to derive encryption key via scrypt.", e);
  }
}

function parseEncryptedPayload(payload: string): EncryptionParts {
  const parts = payload.split(":");
  if (parts.length !== 3) {
    throw new EncryptionError('Invalid encrypted payload format. Expected "iv:authTag:encryptedData".');
  }

  const [ivB64, authTagB64, dataB64] = parts;
  const iv = b64decode(ivB64);
  const authTag = b64decode(authTagB64);
  const ciphertext = b64decode(dataB64);

  // AES-GCM recommended IV length is 12 bytes.
  if (iv.length !== 12) throw new EncryptionError("Invalid IV length (expected 12 bytes for AES-GCM).");
  // Node uses 16-byte auth tags by default for GCM.
  if (authTag.length !== 16) throw new EncryptionError("Invalid authTag length (expected 16 bytes).");
  if (ciphertext.length === 0) throw new EncryptionError("Invalid ciphertext (empty).");

  return { iv, authTag, ciphertext };
}

/**
 * Encrypt PII text using AES-256-GCM.
 *
 * Output format (base64 components, colon-delimited):
 *   iv:authTag:encryptedData
 */
export async function encrypt(text: string): Promise<string> {
  if (typeof text !== "string") throw new EncryptionError("encrypt(text) expects a string.");
  const key = await deriveAesKey();

  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);

  try {
    const ciphertext = Buffer.concat([cipher.update(text, "utf8"), cipher.final()]);
    const authTag = cipher.getAuthTag();
    return `${b64encode(iv)}:${b64encode(authTag)}:${b64encode(ciphertext)}`;
  } catch (e) {
    throw new EncryptionError("Encryption failed.", e);
  }
}

/**
 * Decrypt PII text encrypted by `encrypt`.
 */
export async function decrypt(encryptedText: string): Promise<string> {
  if (typeof encryptedText !== "string") throw new EncryptionError("decrypt(encryptedText) expects a string.");

  const { iv, authTag, ciphertext } = parseEncryptedPayload(encryptedText);
  const key = await deriveAesKey();
  const decipher = createDecipheriv("aes-256-gcm", key, iv);
  decipher.setAuthTag(authTag);

  try {
    const plaintext = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
    return plaintext.toString("utf8");
  } catch (e) {
    // This typically means authTag verification failed (tampering/wrong key).
    throw new EncryptionError("Decryption failed (payload may be corrupted or key is incorrect).", e);
  }
}

// -----------------------------------------------------------------------------
// Password hashing (scrypt)
// -----------------------------------------------------------------------------

type ScryptParams = {
  N: number;
  r: number;
  p: number;
  keyLen: number;
};

const DEFAULT_SCRYPT: ScryptParams = {
  N: 16384,
  r: 8,
  p: 1,
  keyLen: 64,
};

function encodeScryptHash(params: ScryptParams, salt: Buffer, derivedKey: Buffer): string {
  // Format:
  //   scrypt$N$r$p$keyLen$saltB64$hashB64
  return [
    "scrypt",
    String(params.N),
    String(params.r),
    String(params.p),
    String(params.keyLen),
    b64encode(salt),
    b64encode(derivedKey),
  ].join("$");
}

function decodeScryptHash(hash: string): { params: ScryptParams; salt: Buffer; derivedKey: Buffer } {
  const parts = hash.split("$");
  if (parts.length !== 7 || parts[0] !== "scrypt") {
    throw new EncryptionError("Unsupported password hash format.");
  }

  const N = Number(parts[1]);
  const r = Number(parts[2]);
  const p = Number(parts[3]);
  const keyLen = Number(parts[4]);
  const salt = b64decode(parts[5]);
  const derivedKey = b64decode(parts[6]);

  if (![N, r, p, keyLen].every((n) => Number.isFinite(n) && n > 0)) {
    throw new EncryptionError("Invalid scrypt parameters in stored password hash.");
  }
  if (derivedKey.length !== keyLen) {
    throw new EncryptionError("Invalid derived key length in stored password hash.");
  }

  return { params: { N, r, p, keyLen }, salt, derivedKey };
}

/**
 * Hash a password using scrypt with a random salt.
 *
 * Returns a self-describing hash string:
 *   scrypt$N$r$p$keyLen$saltB64$hashB64
 */
export async function hashPassword(password: string): Promise<string> {
  if (typeof password !== "string" || password.length === 0) {
    throw new EncryptionError("hashPassword(password) expects a non-empty string.");
  }

  const params = DEFAULT_SCRYPT;
  const salt = randomBytes(16);

  try {
    const derivedKey = await scryptAsync(password, salt, params.keyLen, {
      N: params.N,
      r: params.r,
      p: params.p,
    });
    return encodeScryptHash(params, salt, derivedKey);
  } catch (e) {
    throw new EncryptionError("Password hashing failed.", e);
  }
}

/**
 * Verify a password against a stored scrypt hash.
 */
export async function verifyPassword(password: string, hash: string): Promise<boolean> {
  if (typeof password !== "string" || typeof hash !== "string") {
    throw new EncryptionError("verifyPassword(password, hash) expects strings.");
  }

  const { params, salt, derivedKey } = decodeScryptHash(hash);

  try {
    const candidate = await scryptAsync(password, salt, params.keyLen, {
      N: params.N,
      r: params.r,
      p: params.p,
    });

    // Constant-time comparison to mitigate timing attacks.
    return candidate.length === derivedKey.length && timingSafeEqual(candidate, derivedKey);
  } catch (e) {
    throw new EncryptionError("Password verification failed.", e);
  }
}

