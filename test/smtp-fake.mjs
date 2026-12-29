// A small fake mail server for tests: TLS (implicit, or STARTTLS on a plain connection), AUTH PLAIN/LOGIN, and it
// keeps every received message. The certificate is self-signed and created for each test run with openssl.
import net from 'node:net';
import tls from 'node:tls';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

export function testCertificate() {
  const directory = mkdtempSync(join(tmpdir(), 'olena-smtp-'));
  try {
    execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '1', '-subj', '/CN=localhost',
      '-addext', 'subjectAltName=DNS:localhost,IP:127.0.0.1', '-keyout', join(directory, 'key.pem'), '-out', join(directory, 'cert.pem')], { stdio: 'ignore' });
    return { key: readFileSync(join(directory, 'key.pem')), cert: readFileSync(join(directory, 'cert.pem')), certPath: join(directory, 'cert.pem'), remove: () => rmSync(directory, { recursive: true, force: true }) };
  } catch {
    rmSync(directory, { recursive: true, force: true });
    return null;
  }
}

// Decodes a received message: headers and the base64 text body.
export function decode(raw) {
  const [head, ...rest] = raw.split('\r\n\r\n');
  const headers = {};
  for (const line of head.replace(/\r\n /g, ' ').split('\r\n')) {
    const index = line.indexOf(':');
    headers[line.slice(0, index).toLowerCase()] = line.slice(index + 1).trim().replace(/=\?UTF-8\?B\?([^?]*)\?=\s*/g, (_, value) => Buffer.from(value, 'base64').toString('utf8'));
  }
  return { headers, body: Buffer.from(rest.join('\r\n\r\n').replace(/\r\n\.$/, ''), 'base64').toString('utf8') };
}

export function startSmtp({ key, cert, implicitTls = false, user = 'studio@example.test', password = 'synthetic smtp password', offerStartTls = true }) {
  const messages = [];
  const logins = [];
  const handle = (socket, secure, greet = true) => {
    let buffer = '';
    let data = null;
    let authStep = null;
    let authUser = null;
    const send = line => socket.write(line + '\r\n');
    socket.on('error', () => {});
    socket.on('data', chunk => {
      buffer += chunk.toString('utf8');
      let index;
      while ((index = buffer.indexOf('\r\n')) >= 0) {
        const line = buffer.slice(0, index);
        buffer = buffer.slice(index + 2);
        if (data !== null) {
          if (line === '.') { messages.push(data.join('\r\n')); data = null; send('250 queued'); } else data.push(line);
          continue;
        }
        if (authStep === 'user') { authUser = Buffer.from(line, 'base64').toString(); authStep = 'password'; send('334 UGFzc3dvcmQ6'); continue; }
        if (authStep === 'password') {
          authStep = null;
          const ok = authUser === user && Buffer.from(line, 'base64').toString() === password;
          logins.push({ user: authUser, ok, secure });
          send(ok ? '235 ok' : '535 authentication failed');
          continue;
        }
        const verb = line.split(' ')[0].toUpperCase();
        if (verb === 'EHLO') {
          send('250-fake.test');
          if (!secure && offerStartTls) send('250-STARTTLS');
          send('250 AUTH PLAIN LOGIN');
        } else if (verb === 'STARTTLS' && !secure) {
          send('220 go ahead');
          socket.removeAllListeners('data');
          handle(new tls.TLSSocket(socket, { isServer: true, key, cert }), true, false);
          return;
        } else if (verb === 'AUTH' && line.split(' ')[1] === 'PLAIN') {
          const [, name, pass] = Buffer.from(line.split(' ')[2], 'base64').toString().split('\0');
          const ok = name === user && pass === password;
          logins.push({ user: name, ok, secure });
          send(ok ? '235 ok' : '535 authentication failed');
        } else if (verb === 'AUTH') { authStep = 'user'; send('334 VXNlcm5hbWU6'); }
        else if (verb === 'MAIL' || verb === 'RCPT') send('250 ok');
        else if (verb === 'DATA') { data = []; send('354 go'); }
        else if (verb === 'QUIT') { send('221 bye'); socket.end(); }
        else send('500 unknown');
      }
    });
    if (greet) send('220 fake.test ESMTP');
  };
  const server = implicitTls
    ? tls.createServer({ key, cert }, socket => handle(socket, true))
    : net.createServer(socket => handle(socket, false));
  return new Promise(resolve => server.listen(0, '127.0.0.1', () => resolve({
    port: server.address().port, messages, logins,
    stop: () => new Promise(done => server.close(() => done())),
  })));
}
