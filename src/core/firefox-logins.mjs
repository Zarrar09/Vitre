// Opens the names and passwords of a Firefox profile, for bringing them over (issue #277). They
// are locked with a key, and that key with one made from the profile's primary password, which is
// empty unless someone set one. What is locked says in DER (der.mjs) how it was done. Only the way
// Firefox does it today is known here: it locks older logins anew when it starts.

import { hex, numberOf, readDer } from './der.mjs';

const SCHEME = '2a864886f70d01050d', DERIVATION = '2a864886f70d01050c', DIGEST = '2a864886f70d0209', CIPHER = '60864801650304012a';
const KEY_SIZE = 32;   // bytes

const utf8 = new TextDecoder('utf-8', { fatal: true });
const fromBase64 = text => Uint8Array.from(atob(text), c => c.charCodeAt(0));

function expect(part, id) {
  if (hex(part.value) !== id) throw new Error(`locked in a way that is not known: ${hex(part.value)}`);
}

// salt, keys [{ id, locked }]: from the profile's key store. subtle: WebCrypto.
// Resolves to open(base64), which resolves to the text, or to null when no key opens: there is a
// primary password, or none of the keys is of today's kind.
export async function loginOpener({ salt, keys, subtle = globalThis.crypto.subtle }) {
  const secret = new Uint8Array(await subtle.digest('SHA-1', salt));   // and after the salt the password, which is empty
  const decrypt = async (key, iv, data) => new Uint8Array(await subtle.decrypt({ name: 'AES-CBC', iv }, key, data));

  // Something locked with the password: [[scheme, [[derivation, [salt, rounds, size, [digest]]], [cipher, iv]]], data]
  const openWithPassword = async bytes => {
    const [{ parts: [scheme, { parts: [derivation, cipher] }] }, data] = readDer(bytes).parts;
    const [ownSalt, rounds, , digest] = derivation.parts[1].parts, [, iv] = cipher.parts;
    for (const [part, id] of [[scheme, SCHEME], [derivation.parts[0], DERIVATION], [digest.parts[0], DIGEST], [cipher.parts[0], CIPHER]]) expect(part, id);
    const from = await subtle.importKey('raw', secret, 'PBKDF2', false, ['deriveKey']);
    const key = await subtle.deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt: ownSalt.value, iterations: numberOf(rounds) }, from, { name: 'AES-CBC', length: 256 }, false, ['decrypt']);
    // It keeps 14 bytes of the 16 this cipher starts from: the tag and the length before them are the others.
    return decrypt(key, iv.value.length === 16 ? iv.value : iv.all, data.value);
  };

  // What another password has locked never comes out whole, so a key of the right size is the proof.
  const opened = new Map();
  for (const { id, locked } of keys) {
    const key = await openWithPassword(locked).catch(() => null);
    if (key?.length === KEY_SIZE) opened.set(hex(id), await subtle.importKey('raw', key, 'AES-CBC', false, ['decrypt']));
  }
  if (!opened.size) return null;

  // [key, [cipher, iv], data]
  return async base64 => {
    const [id, { parts: [cipher, iv] }, data] = readDer(fromBase64(base64)).parts;
    expect(cipher, CIPHER);
    const key = opened.get(hex(id.value));
    if (!key) throw new Error('locked with a key that is not there');
    return utf8.decode(await decrypt(key, iv.value, data.value));
  };
}
