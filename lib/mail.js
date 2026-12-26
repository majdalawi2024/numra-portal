// Sends plain-text email through any SMTP service, always over an encrypted connection.
import net from 'node:net';
import tls from 'node:tls';

export const EMAIL = /^[^\s@<>,;"]+@[^\s@<>,;"]+\.[^\s@<>,;"]+$/;
const b64 = (s) => Buffer.from(s).toString('base64');

export async function sendMail({ host, port, user, pass, from }, { to, subject, text }) {
  if (!EMAIL.test(to) || !EMAIL.test(from)) throw new Error('Bad email address');
  let socket, buffer = '', waiting;
  const listen = (s) => {
    socket = s;
    s.setTimeout(20_000, () => s.destroy(new Error('The mail server did not answer')));
    s.on('error', (e) => waiting?.no(e));
    s.on('close', () => waiting?.no(new Error('The mail server closed the connection')));
    s.on('data', (d) => { buffer += d; check(); });
  };
  const check = () => {
    const end = buffer.match(/^(?:\d{3}-.*\r?\n)*(\d{3}) .*\r?\n/);
    if (!end || !waiting) return;
    buffer = buffer.slice(end[0].length);
    const { ok, no, want } = waiting;
    waiting = null;
    if (end[1].startsWith(want)) ok(end[0]); else no(new Error(`Mail server: ${end[0].trim().slice(0, 200)}`));
  };
  const reply = (want) => new Promise((ok, no) => { waiting = { ok, no, want }; check(); });
  const say = (line, want) => { const r = reply(want); socket.write(`${line}\r\n`); return r; };
  const secure = (options) => new Promise((ok, no) => {
    const s = tls.connect({ servername: host, ...options }, () => { s.off('error', no); ok(s); });
    s.once('error', no);
  });

  try {
    if (port === 465) {
      listen(await secure({ host, port }));
      await reply('2');
    } else {
      listen(net.connect({ host, port }));
      await reply('2');
      await say('EHLO numra', '2');
      await say('STARTTLS', '2');
      const plain = socket;
      for (const e of ['data', 'close', 'error']) plain.removeAllListeners(e);
      buffer = '';
      listen(await secure({ socket: plain }));
    }
    await say('EHLO numra', '2');
    await say('AUTH LOGIN', '3');
    await say(b64(user), '3');
    await say(b64(pass), '2');
    await say(`MAIL FROM:<${from}>`, '2');
    await say(`RCPT TO:<${to}>`, '2');
    await say('DATA', '3');
    const head = [`From: Numra <${from}>`, `To: <${to}>`, `Subject: =?UTF-8?B?${b64(subject)}?=`, `Date: ${new Date().toUTCString()}`,
      `Message-ID: <${crypto.randomUUID()}@${from.split('@')[1]}>`, 'MIME-Version: 1.0', 'Content-Type: text/plain; charset=utf-8', 'Content-Transfer-Encoding: base64'];
    await say(`${head.join('\r\n')}\r\n\r\n${b64(text).replace(/.{76}/g, '$&\r\n')}\r\n.`, '2');
    socket.write('QUIT\r\n');
  } finally {
    waiting = null;
    socket?.end();
  }
}
