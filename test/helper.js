import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createApp } from '../server.js';
import { setLogin } from '../lib/db.js';

export const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');

export async function start(t, options) {
  const dataDir = mkdtempSync(join(tmpdir(), 'noor-'));
  const { server, db } = createApp({ dataDir, ...options });
  setLogin(db, 'admin', 'correct-horse');
  await new Promise((r) => server.listen(0, r));
  t.after(() => { server.closeAllConnections(); server.close(); });
  const base = `http://localhost:${server.address().port}`;
  const client = () => {
    let jar = {};
    return async (method, path, body, headers = {}) => {
      const binary = Buffer.isBuffer(body);
      const res = await fetch(base + path, {
        method, body: body && (binary ? body : JSON.stringify(body)),
        headers: { cookie: Object.entries(jar).map(([k, v]) => `${k}=${v}`).join('; '), ...(body && !binary && { 'content-type': 'application/json' }), ...headers },
      });
      for (const c of res.headers.getSetCookie()) { const [k, v] = c.split(';')[0].split('='); jar[k] = v; }
      const type = res.headers.get('content-type') ?? '';
      const bytes = Buffer.from(await res.arrayBuffer());
      return { status: res.status, bytes, body: type.includes('json') ? JSON.parse(bytes) : bytes.toString() };
    };
  };
  const admin = client();
  assert.equal((await admin('POST', '/api/login', { username: 'admin', password: 'correct-horse' })).status, 200);
  return { admin, client, dataDir, db };
}
