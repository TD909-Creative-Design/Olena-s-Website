// E-mail to Olena for every new online booking, sent through the studio's own mailbox (SMTP with TLS). Configured
// with environment variables; without them no mail is sent and the planner says so. A failed mail never affects the
// booking itself, and logs contain no client details.
import net from 'node:net';
import tls from 'node:tls';
import { randomUUID } from 'node:crypto';

const TEXT = {
  nl: {
    subject: (treatment, date, time) => `Nieuwe online afspraak: ${treatment}, ${date} om ${time}`,
    intro: 'Er is een nieuwe online afspraak geboekt. Hij staat al in je planner; je hoeft niets te bevestigen.',
    treatment: 'Behandeling', date: 'Datum', time: 'Tijd', name: 'Naam', phone: 'Telefoon', reference: 'Boekingsnummer',
    preparation: minutes => `voorbereiding tot ${minutes}`, noPreparation: 'geen voorbereidingstijd',
    planner: 'Bekijk de afspraak in de planner:',
    outro: 'Kan de afspraak niet doorgaan? Neem dan zelf contact op met de klant en annuleer of verzet hem in de planner.',
    testSubject: 'Testmelding van de website van Olena Skin Care Studio',
    testBody: 'Dit is een testmelding. Meldingen over nieuwe online afspraken komen op dit adres binnen.',
  },
  en: {
    subject: (treatment, date, time) => `New online booking: ${treatment}, ${date} at ${time}`,
    intro: 'A new appointment has been booked online. It is already in your planner; there is nothing to confirm.',
    treatment: 'Treatment', date: 'Date', time: 'Time', name: 'Name', phone: 'Phone', reference: 'Booking reference',
    preparation: minutes => `preparation until ${minutes}`, noPreparation: 'no preparation time',
    planner: 'See the appointment in the planner:',
    outro: 'If the appointment cannot go ahead, contact the client yourself and cancel or reschedule it in the planner.',
    testSubject: 'Test notification from the Olena Skin Care Studio website',
    testBody: 'This is a test notification. Notifications of new online bookings will arrive at this address.',
  },
  uk: {
    subject: (treatment, date, time) => `Новий онлайн-запис: ${treatment}, ${date} о ${time}`,
    intro: 'Клієнт записався онлайн. Запис уже є у вашому планувальнику; підтверджувати нічого не потрібно.',
    treatment: 'Процедура', date: 'Дата', time: 'Час', name: 'Ім’я', phone: 'Телефон', reference: 'Номер запису',
    preparation: minutes => `підготовка до ${minutes}`, noPreparation: 'без часу на підготовку',
    planner: 'Переглянути запис у планувальнику:',
    outro: 'Якщо запис не може відбутися, зв’яжіться з клієнтом самостійно та скасуйте або перенесіть його в планувальнику.',
    testSubject: 'Тестове сповіщення із сайту Olena Skin Care Studio',
    testBody: 'Це тестове сповіщення. Сповіщення про нові онлайн-записи надходитимуть на цю адресу.',
  },
};
const LOCALES = { nl: 'nl-NL', en: 'en-GB', uk: 'uk-UA' };
const EMAIL = /^[^\s@<>,;"]+@[^\s@<>,;"]+\.[^\s@<>,;"]+$/;
const clock = total => String(Math.floor(total / 60)).padStart(2, '0') + ':' + String(total % 60).padStart(2, '0');
// Header text outside plain ASCII is sent as RFC 2047 encoded words of at most 45 bytes each (under 76 characters),
// split on whole characters and folded onto continuation lines.
function encodeHeader(value) {
  if (/^[\x20-\x7e]*$/.test(value)) return value;
  const words = [];
  let part = '';
  for (const character of value) {
    if (Buffer.byteLength(part + character) > 45) { words.push(part); part = ''; }
    part += character;
  }
  words.push(part);
  return words.map(word => '=?UTF-8?B?' + Buffer.from(word).toString('base64') + '?=').join('\r\n ');
}

export function createNotifications({ env = process.env, log = console, publicUrl = null, send = sendMail, retryDelayMs = 5000 } = {}) {
  const to = String(env.NOTIFY_EMAIL_TO || '').split(',').map(address => address.trim()).filter(Boolean);
  const config = {
    host: String(env.SMTP_HOST || '').trim(),
    port: Number(env.SMTP_PORT || 465),
    user: String(env.SMTP_USER || '').trim(),
    password: env.SMTP_PASSWORD || '',
    from: String(env.NOTIFY_EMAIL_FROM || env.SMTP_USER || '').trim(),
  };
  const language = ['nl', 'en', 'uk'].includes(env.NOTIFY_LANGUAGE) ? env.NOTIFY_LANGUAGE : 'nl';
  let problem = null;
  if (!to.length) problem = 'NOTIFY_EMAIL_TO is not set';
  else if (!to.every(address => EMAIL.test(address))) problem = 'NOTIFY_EMAIL_TO contains an invalid address';
  else if (!config.host || !config.user || !config.password) problem = 'SMTP_HOST, SMTP_USER and SMTP_PASSWORD are required';
  else if (!EMAIL.test(config.from)) problem = 'NOTIFY_EMAIL_FROM (or SMTP_USER) is not an e-mail address';
  else if (!Number.isInteger(config.port) || config.port < 1 || config.port > 65535) problem = 'SMTP_PORT is not a port number';
  if (problem) log.warn('Booking notifications are off: ' + problem + '.');

  async function deliver(subject, body, attempts = 3) {
    for (let attempt = 1; attempt <= attempts; attempt++) {
      try {
        await send({ ...config, to, subject, body });
        return true;
      } catch (error) {
        // The error says what failed (connection, login, refusal) but never includes the message or client details.
        log.error('Booking notification attempt ' + attempt + ' of ' + attempts + ' failed: ' + (error.code || error.message || 'unknown error'));
        if (attempt < attempts) await new Promise(resolve => setTimeout(resolve, attempt * retryDelayMs));
      }
    }
    return false;
  }

  return {
    configured: !problem,
    problem,
    // The recipients shown in the planner, partly hidden: o****@cosmetolena.nl.
    recipients: () => to.map(address => address.replace(/^(.)[^@]*/, (_, first) => first + '****')),
    // Builds the message for a new online booking (exported for tests).
    message(booking) {
      const text = TEXT[language];
      // The treatment name in the notification language ({ nl, en, uk }), or as given.
      const treatment = typeof booking.treatment === 'object' ? booking.treatment[language] || booking.treatment.nl : booking.treatment;
      const date = new Intl.DateTimeFormat(LOCALES[language], { dateStyle: 'full', timeZone: 'UTC' }).format(new Date(booking.day + 'T12:00:00Z'));
      const start = Number(booking.time.slice(0, 2)) * 60 + Number(booking.time.slice(3, 5));
      const end = start + booking.duration;
      const time = booking.time + '–' + clock(end) + ' (' + (booking.preparation ? text.preparation(clock(end + booking.preparation)) : text.noPreparation) + ')';
      const lines = [text.intro, '', text.treatment + ': ' + treatment, text.date + ': ' + date, text.time + ': ' + time,
        text.name + ': ' + booking.name, text.phone + ': ' + booking.phone, text.reference + ': ' + booking.id, ''];
      if (publicUrl) lines.push(text.planner, new URL('/admin?lang=' + language + '&day=' + booking.day, publicUrl).href, '');
      lines.push(text.outro);
      return { subject: text.subject(treatment, date, booking.time), body: lines.join('\n') };
    },
    // Sends the notification in the background; resolves to true when it was delivered.
    bookingCreated(booking) {
      if (problem) return Promise.resolve(false);
      const { subject, body } = this.message(booking);
      return deliver(subject, body);
    },
    test() {
      if (problem) return Promise.resolve(false);
      return deliver(TEXT[language].testSubject, TEXT[language].testBody, 1);
    },
  };
}

// Minimal SMTP client: implicit TLS (`secure`, the default on port 465), otherwise STARTTLS is required. It never logs in
// or sends without encryption, and it checks the server certificate.
export { encodeHeader };
export async function sendMail({ host, port, user, password, from, to, subject, body, timeout = 20000, tlsOptions = {}, secure = port === 465 }) {
  let socket = secure
    ? tls.connect({ host, port, servername: host, ...tlsOptions })
    : net.connect({ host, port });
  socket.setTimeout(timeout);
  let buffer = '';
  let waiting = null;
  // Takes one complete reply from the buffer: lines up to the first whose code is followed by a space, not a hyphen.
  const takeReply = () => {
    for (let start = 0, end; (end = buffer.indexOf('\r\n', start)) >= 0; start = end + 2) {
      const line = buffer.slice(start, end);
      if (/^\d{3}(?: |$)/.test(line)) {
        const text = buffer.slice(0, end + 2);
        buffer = buffer.slice(end + 2);
        return { code: Number(line.slice(0, 3)), text };
      }
    }
    return null;
  };
  const attach = stream => {
    stream.setEncoding('utf8');
    stream.on('data', chunk => {
      buffer += chunk;
      const reply = waiting && takeReply();
      if (reply) {
        const resolve = waiting.resolve;
        waiting = null;
        resolve(reply);
      }
    });
    stream.on('timeout', () => stream.destroy(Object.assign(new Error('SMTP timeout'), { code: 'SMTP_TIMEOUT' })));
    stream.on('error', error => { if (waiting) { waiting.reject(error); waiting = null; } });
    stream.on('close', () => { if (waiting) { waiting.reject(Object.assign(new Error('SMTP connection closed'), { code: 'SMTP_CLOSED' })); waiting = null; } });
  };
  const read = () => new Promise((resolve, reject) => {
    const ready = takeReply();
    if (ready) resolve(ready); else waiting = { resolve, reject };
  });
  const command = async (line, expected) => {
    const reply = read();
    if (line !== null) socket.write(line + '\r\n');
    const { code, text } = await reply;
    if (!expected.includes(code)) throw Object.assign(new Error('SMTP ' + code + ' after ' + (line === null ? 'greeting' : line.split(' ')[0])), { code: 'SMTP_' + code, smtpText: text });
    return text;
  };
  attach(socket);
  if (secure) await new Promise((resolve, reject) => { socket.once('secureConnect', resolve); socket.once('error', reject); });
  try {
    await command(null, [220]);
    let features = await command('EHLO cosmetolena.local', [250]);
    if (!secure) {
      if (!/STARTTLS/i.test(features)) throw Object.assign(new Error('Server offers no STARTTLS'), { code: 'SMTP_NO_TLS' });
      await command('STARTTLS', [220]);
      socket.removeAllListeners('data');
      socket = tls.connect({ socket, servername: host, ...tlsOptions });
      attach(socket);
      await new Promise((resolve, reject) => { socket.once('secureConnect', resolve); socket.once('error', reject); });
      features = await command('EHLO cosmetolena.local', [250]);
    }
    if (/AUTH[ =][^\r\n]*PLAIN/i.test(features)) {
      await command('AUTH PLAIN ' + Buffer.from('\0' + user + '\0' + password).toString('base64'), [235]);
    } else {
      await command('AUTH LOGIN', [334]);
      await command(Buffer.from(user).toString('base64'), [334]);
      await command(Buffer.from(password).toString('base64'), [235]);
    }
    await command('MAIL FROM:<' + from + '>', [250]);
    for (const address of to) await command('RCPT TO:<' + address + '>', [250, 251]);
    await command('DATA', [354]);
    const domain = from.split('@')[1];
    const content = Buffer.from(body.replace(/\r?\n/g, '\r\n')).toString('base64').replace(/.{76}/g, '$&\r\n');
    const message = [
      'From: ' + encodeHeader('Olena Skin Care Studio') + ' <' + from + '>',
      'To: ' + to.join(', '),
      'Subject: ' + encodeHeader(subject),
      'Date: ' + new Date().toUTCString().replace('GMT', '+0000'),
      'Message-ID: <' + randomUUID() + '@' + domain + '>',
      'MIME-Version: 1.0',
      'Content-Type: text/plain; charset=utf-8',
      'Content-Transfer-Encoding: base64',
      '', content, '.',
    ].join('\r\n');
    await command(message, [250]);
    await command('QUIT', [221]).catch(() => {});
  } finally {
    socket.destroy();
  }
}
