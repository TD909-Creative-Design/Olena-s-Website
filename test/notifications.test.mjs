import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createNotifications, sendMail, encodeHeader } from '../notifications.js';
import { testCertificate, startSmtp, decode } from './smtp-fake.mjs';
import { startServer, temporaryDatabase, json, nextWorkingDay } from './helpers.mjs';

const certificate = testCertificate();
// Removed after all tests: the website server below reads the certificate file at start-up.
after(() => certificate?.remove());
const SMTP = { user: 'studio@example.test', password: 'synthetic smtp password' };
const booking = { id: 'synthetic-id-1', day: '2027-01-09', time: '10:00', duration: 90, preparation: 30, treatment: { nl: 'Dieptereiniging & Hydratatie', en: 'Deep Cleansing & Hydration Facial', uk: 'Глибоке очищення та зволоження' }, name: 'Synthetic Client', phone: '0600000000' };
const quiet = () => { const lines = []; return { lines, log: { warn: line => lines.push(line), error: line => lines.push(line), log: line => lines.push(line) } }; };

test('without settings no mail is sent and the reason is logged', async () => {
  const { lines, log } = quiet();
  let sent = 0;
  const notifications = createNotifications({ env: {}, log, send: async () => { sent++; } });
  assert.equal(notifications.configured, false);
  assert.match(lines[0], /Booking notifications are off: NOTIFY_EMAIL_TO is not set/);
  assert.equal(await notifications.bookingCreated(booking), false);
  assert.equal(sent, 0);
  const partial = createNotifications({ env: { NOTIFY_EMAIL_TO: 'olena@example.test' }, log });
  assert.equal(partial.configured, false);
  assert.ok(!createNotifications({ env: { NOTIFY_EMAIL_TO: 'not an address', SMTP_HOST: 'h', SMTP_USER: 'a@b.c', SMTP_PASSWORD: 'x' }, log }).configured);
});

test('the message names treatment, date, reserved time, client, phone and planner link in the chosen language', () => {
  const env = { NOTIFY_EMAIL_TO: 'olena@example.test', SMTP_HOST: 'mail.example.test', SMTP_USER: 'studio@example.test', SMTP_PASSWORD: 'x' };
  const publicUrl = new URL('https://cosmetolena.nl');
  const nl = createNotifications({ env, publicUrl, log: quiet().log }).message(booking);
  assert.equal(nl.subject, 'Nieuwe online afspraak: Dieptereiniging & Hydratatie, zaterdag 9 januari 2027 om 10:00');
  for (const part of ['Behandeling: Dieptereiniging & Hydratatie', 'Tijd: 10:00–11:30 (voorbereiding tot 12:00)', 'Naam: Synthetic Client', 'Telefoon: 0600000000', 'Boekingsnummer: synthetic-id-1', 'https://cosmetolena.nl/admin?lang=nl&day=2027-01-09']) {
    assert.ok(nl.body.includes(part), part);
  }
  const en = createNotifications({ env: { ...env, NOTIFY_LANGUAGE: 'en' }, log: quiet().log }).message({ ...booking, duration: 120, preparation: 0 });
  assert.match(en.subject, /^New online booking: Deep Cleansing & Hydration Facial, Saturday,? 9 January 2027 at 10:00$/);
  assert.ok(en.body.includes('Time: 10:00–12:00 (no preparation time)'));
  assert.ok(!en.body.includes('/admin'), 'no planner link without PUBLIC_URL');
  const uk = createNotifications({ env: { ...env, NOTIFY_LANGUAGE: 'uk' }, log: quiet().log }).message(booking);
  assert.match(uk.subject, /^Новий онлайн-запис: Глибоке очищення та зволоження, субота, 9 січня 2027 р\. о 10:00$/);
  assert.deepEqual(createNotifications({ env: { ...env, NOTIFY_EMAIL_TO: 'olena@example.test, roger@example.test' }, log: quiet().log }).recipients(), ['o****@example.test', 'r****@example.test']);
});

test('long subjects are folded into standard encoded words', () => {
  const encoded = encodeHeader('Новий онлайн-запис: Глибоке очищення та зволоження, субота, 9 січня 2027 р. о 10:00');
  for (const line of encoded.split('\r\n')) assert.ok(line.length <= 76, line.length + ': ' + line);
  assert.equal(encodeHeader('Plain subject'), 'Plain subject');
});

test('a failed mail is retried, then given up, without logging client details', async () => {
  const { lines, log } = quiet();
  let attempts = 0;
  const env = { NOTIFY_EMAIL_TO: 'olena@example.test', SMTP_HOST: 'mail.example.test', SMTP_USER: 'studio@example.test', SMTP_PASSWORD: 'secret-smtp-pass' };
  const notifications = createNotifications({ env, log, retryDelayMs: 0, send: async () => { attempts++; throw Object.assign(new Error('x'), { code: 'SMTP_535' }); } });
  assert.equal(await notifications.bookingCreated(booking), false);
  assert.equal(attempts, 3);
  const logged = lines.join('\n');
  assert.match(logged, /attempt 3 of 3 failed: SMTP_535/);
  for (const secret of ['Synthetic Client', '0600000000', 'secret-smtp-pass', 'olena@example.test']) assert.ok(!logged.includes(secret), secret);
});

describe('SMTP delivery', { skip: !certificate && 'openssl is not available' }, () => {
  test('implicit TLS (port 465 style): logs in and delivers the message', async () => {
    const smtp = await startSmtp({ ...certificate, implicitTls: true });
    try {
      await sendMail({ host: '127.0.0.1', port: smtp.port, secure: true, ...SMTP, from: 'studio@example.test', to: ['olena@example.test'], subject: 'Test', body: 'Hallo', tlsOptions: { ca: certificate.cert, servername: 'localhost' } });
      assert.deepEqual(smtp.logins, [{ user: SMTP.user, ok: true, secure: true }]);
      assert.equal(decode(smtp.messages[0]).body, 'Hallo');
    } finally {
      await smtp.stop();
    }
  });

  test('STARTTLS: encrypts before logging in and delivers the message intact', async () => {
    const smtp = await startSmtp({ ...certificate });
    try {
      await sendMail({ host: '127.0.0.1', port: smtp.port, ...SMTP, from: 'studio@example.test', to: ['olena@example.test', 'roger@example.test'], subject: 'Nieuwe online afspraak: één', body: 'Regel één\n.\nRegel twee', tlsOptions: { ca: certificate.cert, servername: 'localhost' } });
      assert.deepEqual(smtp.logins, [{ user: SMTP.user, ok: true, secure: true }], 'login only after TLS');
      const { headers, body } = decode(smtp.messages[0]);
      assert.equal(headers.subject, 'Nieuwe online afspraak: één');
      assert.equal(headers.to, 'olena@example.test, roger@example.test');
      assert.match(headers.from, /<studio@example\.test>$/);
      assert.equal(body, 'Regel één\r\n.\r\nRegel twee', 'a line with only a dot arrives unchanged');
    } finally {
      await smtp.stop();
    }
  });

  test('a server without STARTTLS gets no password, and a wrong password is reported', async () => {
    const plain = await startSmtp({ ...certificate, offerStartTls: false });
    try {
      await assert.rejects(sendMail({ host: '127.0.0.1', port: plain.port, ...SMTP, from: SMTP.user, to: ['olena@example.test'], subject: 's', body: 'b' }), { code: 'SMTP_NO_TLS' });
      assert.deepEqual(plain.logins, []);
    } finally {
      await plain.stop();
    }
    const smtp = await startSmtp({ ...certificate });
    try {
      await assert.rejects(sendMail({ host: '127.0.0.1', port: smtp.port, ...SMTP, password: 'wrong', from: SMTP.user, to: ['olena@example.test'], subject: 's', body: 'b', tlsOptions: { ca: certificate.cert, servername: 'localhost' } }), { code: 'SMTP_535' });
      assert.equal(smtp.messages.length, 0);
    } finally {
      await smtp.stop();
    }
  });

  test('an untrusted certificate is refused', async () => {
    const smtp = await startSmtp({ ...certificate });
    try {
      await assert.rejects(sendMail({ host: '127.0.0.1', port: smtp.port, ...SMTP, from: SMTP.user, to: ['olena@example.test'], subject: 's', body: 'b' }));
      assert.deepEqual(smtp.logins, []);
    } finally {
      await smtp.stop();
    }
  });
});

describe('notifications from the website', { skip: !certificate && 'openssl is not available' }, () => {
  const database = temporaryDatabase();
  let smtp;
  let server;
  let cookie;
  before(async () => {
    smtp = await startSmtp({ ...certificate });
    server = await startServer({
      ADMIN_PASSWORD: 'synthetic test password 42', PUBLIC_URL: 'http://127.0.0.1', COOKIE_SECURE: 'false',
      NOTIFY_EMAIL_TO: 'olena@example.test', SMTP_HOST: 'localhost', SMTP_PORT: String(smtp.port), SMTP_USER: SMTP.user, SMTP_PASSWORD: SMTP.password,
      NODE_EXTRA_CA_CERTS: certificate.certPath,
    }, database.path);
    const login = await fetch(server.url + '/api/auth/login', { method: 'POST', headers: json, body: JSON.stringify({ username: 'olena', password: 'synthetic test password 42' }) });
    cookie = login.headers.get('set-cookie').split(';')[0];
  });
  after(async () => {
    await server?.stop();
    await smtp?.stop();
    database.remove();
  });
  const waitForMail = async count => {
    for (let i = 0; i < 100 && smtp.messages.length < count; i++) await new Promise(resolve => setTimeout(resolve, 50));
    return smtp.messages.length;
  };

  test('an online booking sends Olena one e-mail with the details', async () => {
    const day = nextWorkingDay(5);
    const response = await fetch(server.url + '/api/bookings?lang=en', { method: 'POST', headers: json, body: JSON.stringify({ service: 'treatment-2', day, time: '10:00', name: 'Synthetic Online', phone: '0611112222' }) });
    assert.equal(response.status, 201);
    const created = await response.json();
    assert.equal(await waitForMail(1), 1, server.log);
    const { headers, body } = decode(smtp.messages[0]);
    assert.match(headers.subject, /^Nieuwe online afspraak: Dieptereiniging Gezicht, .* om 10:00$/);
    for (const part of ['Naam: Synthetic Online', 'Telefoon: 0611112222', 'Boekingsnummer: ' + created.id, 'Tijd: 10:00–12:00 (geen voorbereidingstijd)', '/admin?lang=nl&day=' + day]) assert.ok(body.includes(part), part);
  });

  test('WhatsApp requests, refused bookings and Olena’s own appointments send no e-mail', async () => {
    const before = smtp.messages.length;
    const day = nextWorkingDay(9);
    assert.equal((await fetch(server.url + '/api/bookings', { method: 'POST', headers: json, body: JSON.stringify({ service: 'treatment-24', day, time: '10:00', name: 'Synthetic', phone: '0611113333' }) })).status, 403);
    assert.equal((await fetch(server.url + '/api/bookings', { method: 'POST', headers: json, body: JSON.stringify({ service: 'treatment-2', day, time: '19:30', name: 'Synthetic', phone: '0611113333' }) })).status, 409);
    assert.equal((await fetch(server.url + '/api/admin/bookings', { method: 'POST', headers: { ...json, cookie }, body: JSON.stringify({ service: 'treatment-2', day, time: '14:00', name: 'Synthetic Manual', phone: '0611114444' }) })).status, 201);
    await new Promise(resolve => setTimeout(resolve, 500));
    assert.equal(smtp.messages.length, before);
  });

  test('the planner shows where notifications go and sends a test mail', async () => {
    const state = await (await fetch(server.url + '/api/admin/notifications', { headers: { cookie } })).json();
    assert.deepEqual(state, { configured: true, recipients: ['o****@example.test'] });
    assert.equal((await fetch(server.url + '/api/admin/notifications/test')).status, 401, 'login required');
    const before = smtp.messages.length;
    const response = await fetch(server.url + '/api/admin/notifications/test?lang=en', { method: 'POST', headers: { ...json, cookie }, body: '{}' });
    assert.equal(response.status, 200);
    assert.equal(smtp.messages.length, before + 1);
    assert.match(decode(smtp.messages.at(-1)).headers.subject, /^Testmelding/);
    assert.ok(!server.log.includes(SMTP.password) && !server.log.includes('0611112222'), 'no secrets or client details in the log');
  });

  test('when the mail server is down, the booking still succeeds', async () => {
    await smtp.stop();
    const response = await fetch(server.url + '/api/bookings', { method: 'POST', headers: json, body: JSON.stringify({ service: 'treatment-2', day: nextWorkingDay(12), time: '10:00', name: 'Synthetic', phone: '0611115555' }) });
    assert.equal(response.status, 201);
    smtp = await startSmtp({ ...certificate });
  });
});

test('without e-mail settings the planner explains it and the test button is refused', async () => {
  const database = temporaryDatabase();
  const server = await startServer({ ADMIN_PASSWORD: 'synthetic test password 42' }, database.path);
  try {
    assert.match(server.log, /Booking notifications are off: NOTIFY_EMAIL_TO is not set/);
    const login = await fetch(server.url + '/api/auth/login', { method: 'POST', headers: json, body: JSON.stringify({ username: 'olena', password: 'synthetic test password 42' }) });
    const cookie = login.headers.get('set-cookie').split(';')[0];
    assert.deepEqual(await (await fetch(server.url + '/api/admin/notifications', { headers: { cookie } })).json(), { configured: false, recipients: [] });
    const response = await fetch(server.url + '/api/admin/notifications/test?lang=en', { method: 'POST', headers: { ...json, cookie }, body: '{}' });
    assert.equal(response.status, 503);
    assert.match((await response.json()).error, /not set up/);
  } finally {
    await server.stop();
    database.remove();
  }
});
