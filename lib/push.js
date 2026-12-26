// Alerts on phones and computers through Web Push: RFC 8291 encryption and RFC 8292 sign-in, with nothing to install.
import { createCipheriv, createECDH, createHmac, createPrivateKey, generateKeyPairSync, randomBytes, sign } from 'node:crypto';

const b64 = (b) => Buffer.from(b).toString('base64url');
const hmac = (key, ...parts) => createHmac('sha256', key).update(Buffer.concat(parts.map((p) => Buffer.from(p)))).digest();
// Only the browsers' own push services, so a made-up address can't point the server somewhere else.
const SERVICE = /(^|\.)(googleapis\.com|google\.com|push\.apple\.com|push\.services\.mozilla\.com|notify\.windows\.com)$/;

export function goodAddress(endpoint) {
  try { const u = new URL(endpoint); return u.protocol === 'https:' && !u.port && !u.username && SERVICE.test(u.hostname) && endpoint.length <= 1000; } catch { return false; }
}
export const goodKeys = (p256dh, auth) => {
  const p = Buffer.from(String(p256dh), 'base64url'), a = Buffer.from(String(auth), 'base64url');
  return p.length === 65 && p[0] === 4 && a.length === 16;
};

export function newKeys() {
  const jwk = generateKeyPairSync('ec', { namedCurve: 'prime256v1' }).privateKey.export({ format: 'jwk' });
  return { jwk, publicKey: b64(Buffer.concat([Buffer.from([4]), Buffer.from(jwk.x, 'base64url'), Buffer.from(jwk.y, 'base64url')])) };
}

export function encrypt(text, p256dh, auth) {
  const theirs = Buffer.from(p256dh, 'base64url'), ecdh = createECDH('prime256v1'), ours = ecdh.generateKeys(), salt = randomBytes(16);
  const ikm = hmac(hmac(Buffer.from(auth, 'base64url'), ecdh.computeSecret(theirs)), 'WebPush: info\0', theirs, ours, [1]);
  const prk = hmac(salt, ikm);
  const cipher = createCipheriv('aes-128-gcm', hmac(prk, 'Content-Encoding: aes128gcm\0', [1]).subarray(0, 16), hmac(prk, 'Content-Encoding: nonce\0', [1]).subarray(0, 12));
  const size = Buffer.alloc(4);
  size.writeUInt32BE(4096);
  return Buffer.concat([salt, size, [ours.length], ours, cipher.update(text), cipher.update(Buffer.from([2])), cipher.final(), cipher.getAuthTag()].map((x) => Buffer.from(x)));
}

export function signIn(endpoint, { jwk, publicKey }, contact) {
  const head = b64('{"typ":"JWT","alg":"ES256"}'), body = b64(JSON.stringify({ aud: new URL(endpoint).origin, exp: Math.floor(Date.now() / 1000) + 12 * 3600, sub: contact }));
  const mark = sign('sha256', Buffer.from(`${head}.${body}`), { key: createPrivateKey({ key: jwk, format: 'jwk' }), dsaEncoding: 'ieee-p1363' });
  return `vapid t=${head}.${body}.${b64(mark)}, k=${publicKey}`;
}

// Resolves to the push service's status code. 404 and 410 mean the device has turned alerts off.
export async function sendPush(device, payload, keys, contact) {
  const res = await fetch(device.endpoint, {
    method: 'POST', body: encrypt(JSON.stringify(payload), device.p256dh, device.auth), signal: AbortSignal.timeout(10_000), redirect: 'error',
    headers: { authorization: signIn(device.endpoint, keys, contact), 'content-encoding': 'aes128gcm', 'content-type': 'application/octet-stream', ttl: '86400', urgency: 'high' },
  });
  await res.body?.cancel();
  return res.status;
}
