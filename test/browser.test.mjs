// Browser checks with Playwright. Skipped when Playwright is not installed.
import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { startServer, temporaryDatabase } from './helpers.mjs';

let playwright = null;
try {
  playwright = createRequire(import.meta.url)('playwright');
} catch {}
const PASSWORD = 'synthetic test password 42';
const screenshots = process.env.SCREENSHOT_DIR;
const expected = {
  nl: {
    button: 'Afspraak aanvragen via WhatsApp',
    treatment: 'PRX-T33 Gezicht + Hals',
    message: 'Hallo Olena, ik wil graag een afspraak aanvragen voor PRX-T33 Gezicht + Hals. Mijn voorkeursdag is: […]. Mijn voorkeurstijd is: […]. Ik begrijp dat de afspraak pas vaststaat na jouw persoonlijke bevestiging.',
    response: 'Ik reageer op berichten tussen 09.00 en 21.00 uur, meestal binnen 4 uur.',
  },
  en: {
    button: 'Request an appointment via WhatsApp',
    treatment: 'PRX-T33 Face + Neck',
    message: 'Hello Olena, I would like to request an appointment for PRX-T33 Face + Neck. My preferred day is: […]. My preferred time is: […]. I understand that the appointment is only confirmed after your personal confirmation.',
    response: 'I reply to messages between 09:00 and 21:00, usually within 4 hours.',
  },
  uk: {
    button: 'Надіслати запит на запис у WhatsApp',
    treatment: 'PRX-T33 обличчя + шия',
    message: 'Вітаю, Олено! Хочу записатися на процедуру «PRX-T33 обличчя + шия». Бажаний день: […]. Бажаний час: […]. Розумію, що запис буде остаточним лише після вашого особистого підтвердження.',
    response: 'Я відповідаю на повідомлення з 09:00 до 21:00, зазвичай протягом 4 годин.',
  },
};
const messageOf = href => {
  const url = new URL(href);
  assert.equal(url.origin + url.pathname, 'https://wa.me/31647238444');
  return url.searchParams.get('text');
};

describe('in the browser', { skip: !playwright && 'Playwright is not installed' }, () => {
  const database = temporaryDatabase();
  let server;
  let browser;
  before(async () => {
    server = await startServer({ ADMIN_PASSWORD: PASSWORD }, database.path);
    browser = await playwright.chromium.launch();
  });
  after(async () => {
    await browser?.close();
    await server?.stop();
    database.remove();
  });
  async function page(options = {}) {
    const context = await browser.newContext(options);
    // WhatsApp itself is never contacted during tests.
    await context.route('https://wa.me/**', route => route.fulfill({ status: 200, body: 'WhatsApp' }));
    await context.route('https://api.whatsapp.com/**', route => route.fulfill({ status: 200, body: 'WhatsApp' }));
    return context.newPage();
  }

  for (const [language, text] of Object.entries(expected)) {
    test('WhatsApp requests in ' + language + ' never create an appointment', async () => {
      const tab = await page();
      const writes = [];
      tab.context().on('request', request => { if (request.method() !== 'GET') writes.push(request.method() + ' ' + request.url()); });
      await tab.goto(server.url + '/?lang=' + language);
      const prx = tab.locator('#services article').filter({ has: tab.getByRole('heading', { name: text.treatment, exact: true }) });
      await prx.waitFor();
      const link = prx.locator('a.treatment-request');
      assert.equal((await link.textContent()).trim(), text.button);
      assert.equal(messageOf(await link.getAttribute('href')), text.message);
      assert.equal(await link.getAttribute('target'), '_blank');

      // The request panel: a general message first, then the selected treatment.
      assert.match(messageOf(await tab.locator('#request-link').getAttribute('href')), /\[…\]/);
      await tab.selectOption('#request-service', 'treatment-28');
      assert.equal(messageOf(await tab.locator('#request-link').getAttribute('href')), text.message);
      assert.equal(await tab.locator('#afspraak .response-time').textContent(), text.response);
      assert.equal(await tab.locator('#contact .response-time').textContent(), text.response);
      assert.equal(await tab.locator('#afspraak a[href="tel:+31647238444"]').count(), 1);

      const [popup] = await Promise.all([tab.waitForEvent('popup'), link.click()]);
      assert.match(popup.url(), /^https:\/\/wa\.me\/31647238444\?text=/);
      await tab.waitForTimeout(300);
      assert.deepEqual(writes, [], 'opening WhatsApp sends nothing to the website');
      await tab.context().close();
    });
  }

  test('treatment names with special characters are encoded safely', async () => {
    const tab = await page();
    await tab.goto(server.url + '/?lang=en');
    const card = tab.locator('#services article', { hasText: 'Anti-Ageing Facial & Massage' });
    assert.match(messageOf(await card.locator('a.treatment-request').getAttribute('href')), /for Anti-Ageing Facial & Massage\./);
    for (const href of await tab.locator('a.treatment-request').evaluateAll(links => links.map(link => link.href))) {
      assert.doesNotThrow(() => messageOf(href));
      assert.ok(!/[\s&]/.test(new URL(href).search.slice(6)), 'text parameter is fully encoded');
    }
    await tab.context().close();
  });

  for (const [label, options] of [['desktop', { viewport: { width: 1280, height: 900 } }], ['phone', { ...(playwright?.devices['iPhone 13'] || {}) }]]) {
    test(label + ' layout has no horizontal scrolling and shows the full PRX-T33 description', async () => {
      const tab = await page(options);
      for (const path of ['/?lang=en', '/?lang=uk', '/', '/privacy?lang=en', '/admin?lang=uk']) {
        await tab.goto(server.url + path);
        await tab.waitForTimeout(300);
        assert.equal(await tab.evaluate(() => document.documentElement.scrollWidth > window.innerWidth), false, path);
      }
      await tab.goto(server.url + '/?lang=en');
      const description = tab.locator('#services article').filter({ has: tab.getByRole('heading', { name: 'PRX-T33 Face', exact: true }) }).locator('.treatment-description');
      await description.waitFor();
      assert.equal(await description.textContent(), 'No-needle biorevitalizing peel for instant glow, smoother fine lines, and long-lasting lift.');
      assert.equal(await description.evaluate(element => element.scrollHeight <= element.clientHeight + 1 && element.scrollWidth <= element.clientWidth + 1), true);
      if (screenshots) {
        await description.locator('xpath=..').screenshot({ path: screenshots + '/prx-' + label + '.png' });
        await tab.locator('#afspraak').screenshot({ path: screenshots + '/request-' + label + '.png' });
      }
      await tab.context().close();
    });
  }

  test('FT-27 and FT-26: online booking on a phone, in every language', async () => {
    const texts = {
      nl: { button: 'Online boeken', submit: 'Afspraak boeken', confirmed: 'Je afspraak is bevestigd' },
      en: { button: 'Book online', submit: 'Book appointment', confirmed: 'Your appointment is confirmed' },
      uk: { button: 'Забронювати онлайн', submit: 'Забронювати', confirmed: 'Ваш запис підтверджено' },
    };
    let phone = 612340000;
    for (const [language, text] of Object.entries(texts)) {
      const tab = await page({ ...playwright.devices['iPhone 13'] });
      await tab.goto(server.url + '/?lang=' + language);
      await tab.locator('#services article').first().waitFor();
      // A WhatsApp-only treatment shows the WhatsApp request and no booking form.
      await tab.selectOption('#request-service', 'treatment-24');
      assert.equal(await tab.locator('#online-booking').isVisible(), false);
      assert.equal(await tab.locator('#request-link').isVisible(), true);
      // A 120-minute treatment is booked online from its card.
      const card = tab.locator('#services article').filter({ has: tab.locator('button.treatment-book') }).first();
      assert.equal((await card.locator('button.treatment-book').textContent()).trim(), text.button);
      await tab.locator('#services article button.treatment-book').nth(0).click();
      await tab.selectOption('#request-service', 'treatment-2');
      await tab.waitForFunction(() => document.querySelector('#online-booking select[name=time]').options.length > 0);
      assert.equal(await tab.locator('#whatsapp-request').isVisible(), false);
      assert.equal((await tab.locator('#online-booking button').textContent()).trim(), text.submit);
      // The form shows the two-month horizon that the server enforces, in the page's language.
      const lastDay = await tab.evaluate(async () => (await (await fetch('/api/availability?service=treatment-2')).json()).lastDay);
      const days = await tab.locator('#online-booking select[name=day] option').evaluateAll(options => options.map(option => option.value));
      assert.ok(days.at(-1) <= lastDay && days.at(-1) >= new Date(Date.parse(lastDay) - 4 * 864e5).toISOString().slice(0, 10), 'last offered date ' + days.at(-1) + ' near ' + lastDay);
      assert.match(await tab.locator('#booking-horizon').textContent(), { nl: /^Online boeken kan tot en met /, en: /^You can book online up to and including /, uk: /^Онлайн-запис доступний до .* включно\.$/ }[language]);
      await tab.fill('#online-booking input[name=name]', 'Synthetic ' + language);
      await tab.fill('#online-booking input[name=phone]', '0' + phone++);
      await tab.click('#online-booking button');
      await tab.waitForFunction(expected => document.querySelector('#status').textContent.includes(expected), text.confirmed);
      assert.equal(await tab.evaluate(() => document.documentElement.scrollWidth > window.innerWidth), false, language + ' has no horizontal scrolling');
      if (screenshots && language === 'nl') await tab.locator('#afspraak').screenshot({ path: screenshots + '/booking-phone.png' });
      await tab.context().close();
    }
  });

  test('desktop: booking route per treatment and the introduction treatment first, in every language', async () => {
    const first = { nl: 'Kennismakingsbehandeling & Huidadvies', en: 'First Visit Facial & Skin Care Procedure', uk: null };
    for (const language of ['nl', 'en', 'uk']) {
      const tab = await page({ viewport: { width: 1280, height: 900 } });
      await tab.goto(server.url + '/?lang=' + language);
      await tab.locator('#services article').first().waitFor();
      const firstCard = tab.locator('#services article').first();
      if (first[language]) assert.equal((await firstCard.locator('h3').textContent()).trim(), first[language]);
      assert.match(await firstCard.locator('strong').textContent(), /€75 · 60 (min|хв)/, 'introduction treatment unchanged and first');
      // 60 minutes: only WhatsApp, on the card and in the central booking module.
      assert.equal(await firstCard.locator('a.treatment-request[href^="https://wa.me/"]').count(), 1);
      assert.equal(await firstCard.locator('button.treatment-book').count(), 0);
      await tab.selectOption('#request-service', 'treatment-27');
      assert.equal(await tab.locator('#online-booking').isVisible(), false);
      assert.equal(await tab.locator('#request-link').isVisible(), true);
      // 90 and 120 minutes: direct online booking with start times on the hour and half hour.
      for (const id of ['treatment-1', 'treatment-2']) {
        await tab.selectOption('#request-service', id);
        await tab.waitForFunction(() => document.querySelector('#online-booking select[name=time]').options.length > 0);
        assert.equal(await tab.locator('#request-link').isVisible(), false);
        const offered = await tab.locator('#online-booking select[name=time] option').evaluateAll(options => options.map(option => option.value));
        assert.ok(offered.every(time => /:(00|30)$/.test(time)), id + ' ' + offered.join(','));
      }
      assert.ok(await tab.locator('#services button.treatment-book').count() >= 6, 'six treatments of 90 or 120 minutes are booked online');
      assert.equal(await tab.evaluate(() => document.documentElement.scrollWidth > window.innerWidth), false);
      if (screenshots && language === 'en') await tab.locator('#behandelingen').screenshot({ path: screenshots + '/cards-desktop-en.png' });
      await tab.context().close();
    }
  });

  test('planner: preparation time, online bookings, treatment settings and rescheduling', async () => {
    const tab = await page({ viewport: { width: 1280, height: 900 } });
    await tab.goto(server.url + '/admin?lang=nl');
    await tab.fill('input[name=username]', 'olena');
    await tab.fill('input[name=password]', PASSWORD);
    await tab.click('#login-form button');
    await tab.waitForSelector('#calendar .calendar-column');
    // The online bookings from the previous test are in the calendar with their preparation time.
    const response = await tab.evaluate(async () => (await fetch('/api/admin/bookings')).json());
    const online = response.find(booking => booking.source === 'online');
    await tab.fill('#planning-day', online.day);
    await tab.dispatchEvent('#planning-day', 'change');
    await tab.waitForSelector('.calendar-event.source-online');
    const card = tab.locator('#bookings article', { hasText: online.name });
    assert.match(await card.locator('.booking-reservation').textContent(), /Behandeling \d\d:\d\d–\d\d:\d\d \(120 min\) · Geen voorbereidingstijd/);
    assert.match(await card.textContent(), /Online geboekt/);
    // Without e-mail settings the notifications panel says so, in Dutch, and the test button is off.
    await tab.click('#notification-panel summary');
    await tab.waitForFunction(() => document.querySelector('#notification-state').textContent !== '');
    assert.match(await tab.locator('#notification-panel summary').textContent(), /^Meldingen bij online boekingen$/);
    assert.match(await tab.locator('#notification-state').textContent(), /^Meldingen zijn nog niet ingesteld\./);
    assert.equal(await tab.locator('#notification-test').isDisabled(), true);
    // Treatment settings show the treatments to review and save a change.
    await tab.click('#treatment-settings-panel summary');
    assert.equal(await tab.locator('#treatment-review').isVisible(), true);
    assert.ok(await tab.locator('.treatment-setting.needs-review').count() >= 1);
    const toReview = await tab.locator('.treatment-setting.needs-review').count();
    await tab.locator('.treatment-setting.needs-review button').first().click();
    await tab.waitForFunction(() => document.querySelector('#treatment-status').textContent.includes('opgeslagen'));
    await tab.waitForFunction(expected => document.querySelectorAll('.treatment-setting.needs-review').length === expected, toReview - 1);
    // Reschedule the online booking to another free time.
    await card.locator('.reschedule-booking').click();
    const form = card.locator('.reschedule-form');
    await tab.waitForFunction(() => document.querySelector('.reschedule-form select').options.length > 1);
    const target = await form.locator('select option').evaluateAll((options, current) => options.map(option => option.value).find(value => value !== current), online.time);
    await form.locator('select').selectOption(target);
    await form.locator('button[type=submit]').click();
    await tab.waitForFunction(() => document.querySelector('#status').textContent.includes('Afspraak verzet'));
    const moved = (await tab.evaluate(async () => (await fetch('/api/admin/bookings')).json())).find(booking => booking.id === online.id);
    assert.equal(moved.time, target);
    if (screenshots) {
      await tab.locator('.calendar-layout').screenshot({ path: screenshots + '/planner-week.png' });
      await tab.locator('#treatment-settings-panel').screenshot({ path: screenshots + '/treatment-settings.png' });
    }
    await tab.context().close();
  });

  test('hero: the text never covers the photo, at 360, 390, 768 and 1440 pixels in every language', async () => {
    const overlap = (a, b) => a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
    for (const width of [360, 390, 768, 1440]) {
      const tab = await page({ viewport: { width, height: width < 768 ? 800 : 900 } });
      for (const language of ['nl', 'en', 'uk']) {
        await tab.goto(server.url + '/?lang=' + language);
        const photo = await tab.locator('.hero-photo img').boundingBox();
        const label = await tab.locator('.hero .location').boundingBox();
        const title = await tab.locator('.hero h1').boundingBox();
        const copy = await tab.locator('.hero-copy').boundingBox();
        for (const [name, box] of [['label', label], ['title', title], ['text and buttons', copy]]) {
          assert.ok(!overlap(box, photo), width + 'px ' + language + ': ' + name + ' overlaps the photo');
        }
        assert.ok(label.y < title.y, 'the label is above the title');
        if (width < 768) {
          assert.ok(title.y + title.height <= photo.y && photo.y + photo.height <= copy.y, width + 'px: title, photo, text from top to bottom');
        } else {
          assert.ok(title.x + title.width <= photo.x, width + 'px: text beside the photo');
        }
        assert.equal(await tab.locator('.hero-photo figcaption').isVisible(), true, 'illustrative image label kept');
        assert.equal(await tab.locator('.hero .actions a').count(), 2, 'both buttons kept');
        assert.equal(await tab.evaluate(() => document.documentElement.scrollWidth > window.innerWidth), false);
      }
      await tab.context().close();
    }
  });

  test('gallery: the first photo is captioned as an introduction, not as her current room', async () => {
    const tab = await page();
    for (const [language, caption, intro] of [['nl', 'Maak kennis met Olena', /^Een kijkje bij Olena, de apparatuur/], ['en', 'Meet Olena', /^A look at Olena, the equipment/], ['uk', 'Знайомтеся, це Олена', /^Погляд на Олену, обладнання/]]) {
      await tab.goto(server.url + '/?lang=' + language);
      assert.equal(await tab.locator('#olena figcaption').first().textContent(), caption);
      assert.match(await tab.locator('#olena > p').textContent(), intro);
      assert.doesNotMatch(await tab.locator('#olena').innerHTML(), /behandelkamer|behandeltafel|treatment room|treatment table|кабінеті|кушетки/);
    }
    await tab.context().close();
  });

  test('the photo section shows six photos of Olena in every language', async () => {
    const tab = await page({ viewport: { width: 1280, height: 900 } });
    for (const language of ['nl', 'en', 'uk']) {
      await tab.goto(server.url + '/?lang=' + language);
      const photos = tab.locator('#olena .photo-grid img');
      assert.equal(await photos.count(), 6);
      await tab.locator('#olena').scrollIntoViewIfNeeded();
      await tab.waitForFunction(() => [...document.querySelectorAll('#olena img')].every(image => image.complete && image.naturalWidth > 0));
      for (const alt of await photos.evaluateAll(images => images.map(image => image.alt))) assert.ok(alt.length > 20, alt);
      assert.equal(await tab.locator('#olena figcaption').count(), 6);
    }
    if (screenshots) await tab.locator('#olena').screenshot({ path: screenshots + '/gallery-desktop.png' });
    await tab.context().close();
  });

  test('login, planner, logout and expired sessions in the interface', async () => {
    const tab = await page({ viewport: { width: 1280, height: 900 } });
    await tab.goto(server.url + '/admin?lang=nl');
    assert.equal(await tab.locator('h1').textContent(), 'Inloggen planner');
    await tab.fill('input[name=username]', 'olena');
    await tab.fill('input[name=password]', 'not the password!');
    await tab.click('#login-form button');
    await tab.waitForFunction(() => document.querySelector('#login-status').textContent.includes('onjuist'));
    if (screenshots) await tab.screenshot({ path: screenshots + '/login-nl.png' });
    await tab.fill('input[name=password]', PASSWORD);
    await tab.click('#login-form button');
    await tab.waitForSelector('#calendar .calendar-column');
    const cookies = await tab.context().cookies();
    assert.equal(cookies.length, 1);
    assert.equal(cookies[0].httpOnly, true);
    assert.deepEqual(await tab.evaluate(() => [localStorage.length, sessionStorage.length, document.cookie]), [0, 0, '']);
    await tab.click('#logout');
    await tab.waitForSelector('[data-message="logged-out"]:not([hidden])');
    assert.equal(await tab.locator('#bookings').count(), 0);

    // A session the server no longer knows is reported as expired.
    await tab.setExtraHTTPHeaders({ cookie: '__Host-olena_admin=' + 'x'.repeat(43) });
    await tab.goto(server.url + '/admin?lang=en');
    assert.equal(await tab.locator('[data-message="expired"]').isVisible(), true);
    await tab.context().close();
  });

  test('missing admin configuration shows a helpful message', async () => {
    const other = temporaryDatabase();
    const unconfigured = await startServer({}, other.path);
    try {
      const tab = await page();
      await tab.goto(unconfigured.url + '/admin?lang=uk');
      assert.equal(await tab.locator('[data-message="not-configured"]').isVisible(), true);
      assert.match(await tab.locator('[data-message="not-configured"]').textContent(), /не налаштовано/);
      assert.equal(await tab.locator('#login-form button').isDisabled(), true);
      await tab.context().close();
    } finally {
      await unconfigured.stop();
      other.remove();
    }
  });
});
