import { gcm } from '@noble/ciphers/aes.js';
import { blake3 } from '@noble/hashes/blake3.js';
import { xchacha20poly1305 } from '@noble/ciphers/chacha.js';
import { sha1 } from '@noble/hashes/legacy.js';
import { pbkdf2 } from '@noble/hashes/pbkdf2.js';

const STORAGE_KEY = 'autopelago-master-key';
const UTF8_ENCODER = new TextEncoder();
const UTF8_DECODER = new TextDecoder();

function getCipher(slotName: string, version: '0' | '1', nonce: Uint8Array) {
  let k = localStorage.getItem(STORAGE_KEY) ?? '';
  if (!k) {
    k = crypto.getRandomValues(new Uint8Array(32)).toBase64();
    localStorage.setItem(STORAGE_KEY, k);
  }
  // v0 did some key stretching. it was pointless then, and even more pointless now. more likely than not, the only
  // real-world "protection" this adds is "protecting" it from being decrypted by other crypto libraries that might not
  // happen to make it as easy or streamlined to use such an absolutely weaksauce stretching function. it also used a
  // really crappy "encoding", being built atop node-forge which used strings for everything.
  //
  // for v1, we still do a derivation step, just no stretching.
  return version === '0'
    ? gcm(pbkdf2(sha1, Uint8Array.fromBase64(k), encodeSlotNameForV0(slotName), { c: 5000, dkLen: 32 }), nonce)
    : xchacha20poly1305(blake3(UTF8_ENCODER.encode(slotName), { key: Uint8Array.fromBase64(k) }), nonce);
}

export function encrypt(slotName: string, plaintext: string) {
  const nonce = crypto.getRandomValues(new Uint8Array(24));
  const cipher = getCipher(slotName, '1', nonce);

  const ciphertextAndTag = cipher.encrypt(UTF8_ENCODER.encode(plaintext));
  const payload = new Uint8Array(nonce.length + ciphertextAndTag.length);
  payload.set(nonce, 0);
  payload.set(ciphertextAndTag, nonce.length);
  return `1${payload.toBase64()}`;
}

export function decrypt(slotName: string, payloadEncoded: string) {
  const v0 = payloadEncoded.startsWith('0');
  const nonceLength = v0 ? 12 : 24;
  const raw = Uint8Array.fromBase64(payloadEncoded.slice(1));
  if (raw.length < nonceLength + 16) {
    throw new Error('Invalid payload');
  }
  const nonce = raw.slice(0, nonceLength);
  const decipher = getCipher(slotName, v0 ? '0' : '1', nonce);
  const ciphertextAndTag = raw.slice(nonceLength);
  if (v0) {
    swapCiphertextAndTagInPlace(ciphertextAndTag);
  }
  const encodedPlaintext = decipher.decrypt(ciphertextAndTag);
  return UTF8_DECODER.decode(encodedPlaintext);
}

// replicate the old "encoding" of the slot name from v0, where the slot name was being passed as-is to node-forge's
// routines that expected each UTF-16 code unit in the string to be a byte value <256.
const V0_SALT = UTF8_ENCODER.encode(
  'this encryption does not need to be super bulletproof, but it really ought not to be trivially breakable',
);
function encodeSlotNameForV0(str: string): Uint8Array {
  const bytes = new Uint8Array(str.length + V0_SALT.length);
  for (let i = 0; i < str.length; i++) {
    bytes[i] = str.charCodeAt(i) & 0xff;
  }
  bytes.set(V0_SALT, str.length);
  return bytes;
}

// @noble/ciphers puts the tag at the end, which is (of course) where it expects it to be on decrypt.
// we happened to put it at the beginning in format v0, so for the sake of compat, we may need to handle either.
const SCRATCH_FOR_TAG = new Uint8Array(16); // again, not super bulletproof. it's fine to leave stale data in memory!
function swapCiphertextAndTagInPlace(ciphertextAndTag: Uint8Array) {
  SCRATCH_FOR_TAG.set(ciphertextAndTag.slice(0, 16));
  ciphertextAndTag.set(ciphertextAndTag.slice(16), 0);
  ciphertextAndTag.set(SCRATCH_FOR_TAG, ciphertextAndTag.length - 16);
}
