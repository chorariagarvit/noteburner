// Client-side encryption utilities using Web Crypto API

// How a key is derived from the password. A message records its version, so older ones still open:
// 1 = 300,000 iterations of PBKDF2-SHA256, 2 = 600,000 (OWASP's current figure). New messages use the latest.
export const KDF_VERSION = 2;
const ITERATIONS = { 1: 300000, 2: 600000 };
const iterationsFor = (kdf) => ITERATIONS[kdf] ?? ITERATIONS[1];

/**
 * Derive encryption key from password using PBKDF2
 */
export async function deriveKey(password, salt, kdf = 1) {
  const encoder = new TextEncoder();
  const passwordBuffer = encoder.encode(password);
  
  const keyMaterial = await crypto.subtle.importKey(
    'raw',
    passwordBuffer,
    { name: 'PBKDF2' },
    false,
    ['deriveBits', 'deriveKey']
  );
  
  return crypto.subtle.deriveKey(
    {
      name: 'PBKDF2',
      salt: salt,
      iterations: iterationsFor(kdf),
      hash: 'SHA-256'
    },
    keyMaterial,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  );
}

/**
 * Derive a password-proof "auth tag" (independent of the encryption key).
 * Domain-separated PBKDF2 so the tag reveals nothing about the AES key. The server only
 * stores SHA-256(tag), and requires it to release ciphertext or accept a burn.
 * @param {string} password
 * @param {string} saltBase64 - the message salt (base64)
 * @returns {Promise<string>} base64 tag
 */
export async function deriveAuthTag(password, saltBase64, kdf = 1) {
  const encoder = new TextEncoder();
  const salt = new Uint8Array(base64ToArrayBuffer(saltBase64));
  const label = encoder.encode('nb-auth-v1');
  const authSalt = new Uint8Array(salt.length + label.length);
  authSalt.set(salt, 0);
  authSalt.set(label, salt.length);

  const keyMaterial = await crypto.subtle.importKey(
    'raw', encoder.encode(password), { name: 'PBKDF2' }, false, ['deriveBits']
  );
  const bits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', salt: authSalt, iterations: iterationsFor(kdf), hash: 'SHA-256' },
    keyMaterial,
    256
  );
  return arrayBufferToBase64(bits);
}

/**
 * Encrypt message with password
 */
export async function encryptMessage(message, password, kdf = 1) {
  try {
    // Generate random salt and IV
    const salt = crypto.getRandomValues(new Uint8Array(16));
    const iv = crypto.getRandomValues(new Uint8Array(12));
    
    // Derive key from password
    const key = await deriveKey(password, salt, kdf);
    
    // Encrypt message
    const encoder = new TextEncoder();
    const messageBuffer = encoder.encode(message);
    
    const encryptedBuffer = await crypto.subtle.encrypt(
      { name: 'AES-GCM', iv: iv },
      key,
      messageBuffer
    );
    
    // Convert to base64 for transmission
    return {
      encryptedData: arrayBufferToBase64(encryptedBuffer),
      iv: arrayBufferToBase64(iv),
      salt: arrayBufferToBase64(salt)
    };
  } catch (error) {
    console.error('Encryption error:', error);
    throw new Error('Failed to encrypt message');
  }
}

/**
 * Decrypt message with password
 */
export async function decryptMessage(encryptedData, iv, salt, password, kdf = 1) {
  try {
    // Convert from base64
    const encryptedBuffer = base64ToArrayBuffer(encryptedData);
    const ivBuffer = base64ToArrayBuffer(iv);
    const saltBuffer = base64ToArrayBuffer(salt);
    
    // Derive key from password
    const key = await deriveKey(password, saltBuffer, kdf);
    
    // Decrypt message
    const decryptedBuffer = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: ivBuffer },
      key,
      encryptedBuffer
    );
    
    // Convert to string
    const decoder = new TextDecoder();
    return decoder.decode(decryptedBuffer);
  } catch (error) {
    console.error('Decryption error:', error);
    throw new Error('Failed to decrypt message - incorrect password or corrupted data');
  }
}

/**
 * Encrypt file with password
 */
export async function encryptFile(file, password, kdf = 1) {
  try {
    const salt = crypto.getRandomValues(new Uint8Array(16));
    const iv = crypto.getRandomValues(new Uint8Array(12));
    
    const key = await deriveKey(password, salt, kdf);
    
    // Read file as array buffer
    const fileBuffer = await file.arrayBuffer();
    
    // Encrypt file
    const encryptedBuffer = await crypto.subtle.encrypt(
      { name: 'AES-GCM', iv: iv },
      key,
      fileBuffer
    );
    
    return {
      encryptedData: arrayBufferToBase64(encryptedBuffer),
      iv: arrayBufferToBase64(iv),
      salt: arrayBufferToBase64(salt),
      fileName: file.name,
      fileType: file.type
    };
  } catch (error) {
    console.error('File encryption error:', error);
    throw new Error('Failed to encrypt file');
  }
}

/**
 * Decrypt file with password
 */
export async function decryptFile(encryptedData, iv, salt, password, fileName, fileType, kdf = 1) {
  try {
    // Handle both base64 string (small files) and Blob (large streamed files)
    let encryptedBuffer;
    if (encryptedData instanceof Blob) {
      // Large file - already downloaded as blob
      encryptedBuffer = await encryptedData.arrayBuffer();
    } else {
      // Small file - convert from base64
      encryptedBuffer = base64ToArrayBuffer(encryptedData);
    }
    
    const ivBuffer = base64ToArrayBuffer(iv);
    const saltBuffer = base64ToArrayBuffer(salt);
    
    const key = await deriveKey(password, saltBuffer, kdf);
    
    const decryptedBuffer = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: ivBuffer },
      key,
      encryptedBuffer
    );
    
    // Create blob from decrypted data
    const blob = new Blob([decryptedBuffer], { type: fileType });
    return { blob, fileName };
  } catch (error) {
    console.error('File decryption error:', error);
    throw new Error('Failed to decrypt file');
  }
}

/**
 * Helper: Convert ArrayBuffer to base64
 * Uses chunked approach to avoid stack overflow with large files
 */
function arrayBufferToBase64(buffer) {
  const bytes = new Uint8Array(buffer);
  const CHUNK_SIZE = 8192; // Process 8KB at a time
  let binary = '';
  
  for (let i = 0; i < bytes.length; i += CHUNK_SIZE) {
    const chunk = bytes.subarray(i, Math.min(i + CHUNK_SIZE, bytes.length));
    binary += String.fromCharCode.apply(null, chunk);
  }
  
  return btoa(binary);
}

/**
 * Helper: Convert base64 to ArrayBuffer
 * Uses efficient direct conversion without string concatenation
 */
function base64ToArrayBuffer(base64) {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes.buffer;
}

/**
 * Generate strong random password using rejection sampling to avoid modulo bias.
 * Characters with index >= floor(256/chars.length)*chars.length are discarded
 * so every character has exactly equal probability.
 */
export function generatePassword(length = 16) {
  const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789!@#$%^&*()_+-=[]{}|;:,.<>?';
  const limit = Math.floor(256 / chars.length) * chars.length;
  const result = [];
  while (result.length < length) {
    const randomValues = crypto.getRandomValues(new Uint8Array(length * 2));
    for (const byte of randomValues) {
      if (result.length >= length) break;
      if (byte < limit) {
        result.push(chars[byte % chars.length]);
      }
    }
  }
  return result.join('');
}
