import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createServer } from 'node:net';
import { randomBytes, randomUUID } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { chromium } from 'playwright';
import { seedDemo } from '../../../../tools/seed-demo.ts';
import { hashPassword } from '../../../core/session.ts';

const base = path.resolve(process.env.NIHON_BROWSER_FIXTURE_ROOT || '.tmp');
fs.mkdirSync(base, { recursive: true });
const directory = fs.mkdtempSync(path.join(base, 'app-')),
  dbPath = path.join(directory, 'app.sqlite');
seedDemo(dbPath);
const now = new Date();
const todayIso = now.toISOString().slice(0, 10);
const examIso = `${now.getUTCFullYear() + 2}-07-02`;
fs.writeFileSync(
  path.join(directory, 'settings.json'),
  JSON.stringify({ startDate: todayIso, examDate: examIso }),
);
const port = await new Promise<number>((resolve) => {
  const server = createServer();
  server.listen(0, '127.0.0.1', () => {
    const address = server.address();
    if (!address || typeof address === 'string') throw Error('No test port');
    const p = address.port;
    server.close(() => resolve(p));
  });
});
const origin = `http://127.0.0.1:${port}`,
  password = randomBytes(24).toString('base64url');
const child = spawn(
  process.execPath,
  ['node_modules/next/dist/bin/next', 'start', '--hostname', '127.0.0.1', '--port', String(port)],
  {
    env: {
      ...process.env,
      NODE_ENV: 'production',
      APP_ORIGIN: origin,
      NIHON_DB_PATH: dbPath,
      NIHON_PASSWORD_HASH: hashPassword(password),
      SESSION_SECRET: randomBytes(32).toString('hex'),
      NEXT_TELEMETRY_DISABLED: '1',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  },
);
let log = '';
child.stdout.on('data', (b) => {
  log += b;
});
child.stderr.on('data', (b) => {
  log += b;
});
let browser: Awaited<ReturnType<typeof chromium.launch>> | undefined;
const request = (url: string, options: RequestInit = {}) =>
  fetch(origin + url, { redirect: 'manual', ...options });
try {
  let ready = false;
  for (let i = 0; i < 150; i++) {
    if (child.exitCode !== null) throw Error('Test server exited: ' + log);
    try {
      if ((await request('/robots.txt')).ok) {
        ready = true;
        break;
      }
    } catch {}
    await new Promise((r) => setTimeout(r, 200));
  }
  assert.ok(ready, 'Server became ready');
  for (const url of [
    '/',
    '/vocab',
    '/kanji',
    '/grammar',
    '/srs',
    '/sources',
    '/missing',
    '/vocab.json',
    '/?_rsc=test',
  ]) {
    const r = await request(url);
    assert.equal(r.status, 307, url);
    assert.ok(r.headers.get('location')?.endsWith('/login'), url);
    assert.match(r.headers.get('cache-control') ?? '', /no-store/);
    assert.match(r.headers.get('x-robots-tag') ?? '', /noindex/);
  }
  assert.equal((await request('/api/review/cards')).status, 401);
  assert.equal(
    (
      await request('/sources', {
        headers: { 'x-middleware-subrequest': 'proxy:proxy:proxy:proxy:proxy' },
      })
    ).status,
    307,
  );
  assert.equal(
    (
      await request('/api/session', {
        method: 'POST',
        headers: { origin: 'https://untrusted.invalid' },
        body: new URLSearchParams({ password }),
      })
    ).status,
    403,
  );
  const wrong = await request('/api/session', {
    method: 'POST',
    headers: { origin },
    body: new URLSearchParams({ password: 'incorrect-synthetic-password' }),
  });
  assert.equal(wrong.status, 303);
  assert.equal(wrong.headers.get('set-cookie'), null);
  const login = await request('/api/session', {
    method: 'POST',
    headers: { origin },
    body: new URLSearchParams({ password }),
  });
  assert.equal(login.status, 303);
  const setCookie = login.headers.get('set-cookie')!;
  assert.match(setCookie, /HttpOnly/i);
  assert.match(setCookie, /SameSite=strict/i);
  const cookie = setCookie.split(';')[0];
  assert.equal((await request('/', { headers: { cookie } })).status, 200);
  assert.equal(
    (
      await request('/api/review/cards', {
        method: 'POST',
        headers: {
          cookie,
          origin: 'https://untrusted.invalid',
          'content-type': 'application/json',
        },
        body: '{}',
      })
    ).status,
    403,
  );
  assert.equal(
    (
      await request('/api/review/cards', {
        method: 'POST',
        headers: { cookie, origin, 'content-type': 'application/json' },
        body: '{',
      })
    ).status,
    400,
  );
  const db = new DatabaseSync(dbPath, { readOnly: true });
  const itemId = String(db.prepare("SELECT item_id FROM vocab WHERE word='学生'").get()!.item_id);
  const extraIds = db
    .prepare("SELECT item_id FROM content_items WHERE kind IN ('vocab','kanji') AND item_id<>? ORDER BY item_id LIMIT 2")
    .all(itemId)
    .map(r => String(r.item_id));
  db.close();
  assert.equal(extraIds.length, 2, 'demo DB has at least 3 vocab/kanji items for offline review');
  const options = {
    method: 'POST',
    headers: { cookie, origin, 'content-type': 'application/json' },
    body: JSON.stringify({ itemId, cardType: 'recognition' }),
  };
  const first = await request('/api/review/cards', options),
    second = await request('/api/review/cards', options);
  assert.equal(first.status, 201);
  assert.equal(second.status, 200);
  const a = await first.json(),
    b = await second.json();
  assert.equal(a.cardId, b.cardId);
  for (const extraId of extraIds) {
    const res = await request('/api/review/cards', {
      ...options,
      body: JSON.stringify({ itemId: extraId, cardType: 'recognition' }),
    });
    assert.equal(res.status, 201);
  }
  assert.equal(
    (
      await request('/api/review/cards', {
        ...options,
        body: JSON.stringify({ itemId: 'missing', cardType: 'recognition' }),
      })
    ).status,
    404,
  );
  const robots = await (await request('/robots.txt')).text();
  assert.match(robots, /Disallow: \//);
  const chrome =
    process.env.CHROME_PATH ??
    (process.platform === 'win32'
      ? 'C:/Program Files/Google/Chrome/Application/chrome.exe'
      : undefined);
  browser = await chromium.launch({
    headless: true,
    ...(chrome && fs.existsSync(chrome) ? { executablePath: chrome } : {}),
  });
  const context = await browser.newContext({
      viewport: { width: 1440, height: 1100 },
      reducedMotion: 'reduce',
    }),
    page = await context.newPage(),
    outside: string[] = [],
    errors: string[] = [];
  page.on('request', (r) => {
    if (new URL(r.url()).origin !== origin) outside.push(r.url());
  });
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(origin + '/');
  assert.ok(page.url().endsWith('/login'));
  await page.getByLabel('Mật khẩu', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Mở góc học tập' }).click();
  await page.waitForURL(origin + '/');
  await page.getByRole('heading', { name: 'Chào bạn, cùng học nhé.' }).waitFor();
  await page.evaluate(async () => {
    await document.fonts.load('16px "Be Vietnam Pro"', 'Ộ Ệ Ờ Ữ Ỹ Đ');
    await document.fonts.load('32px "Shippori Mincho"', '働 返 直 骨');
    await document.fonts.ready;
  });
  assert.ok(
    await page.evaluate(() => document.fonts.check('16px "Be Vietnam Pro"', 'Ộ Ệ Ờ Ữ Ỹ Đ')),
  );
  assert.ok(
    await page.evaluate(() => document.fonts.check('32px "Shippori Mincho"', '働 返 直 骨')),
  );
  const reports = 'data/reports';
  fs.mkdirSync(reports, { recursive: true });
  await page.screenshot({ path: path.join(reports, 'foundation-desktop.png'), fullPage: true });
  for (const url of ['/vocab', '/kanji', '/grammar', '/srs', '/sources']) {
    await page.goto(origin + url);
    assert.equal(await page.locator('main h1').count(), 1);
    assert.ok(!(await page.getByText('Chưa thể mở góc học tập.', { exact: true }).count()));
  }
  await page.goto(origin + '/vocab');
  await page.getByRole('button', { name: 'Thêm vào ôn' }).first().click();
  await page.getByRole('button', { name: 'Đã thêm ✓' }).waitFor();
  assert.ok(await page.getByRole('status').filter({ hasText: 'Thẻ đã ở trong hàng ôn.' }).count());
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(origin + '/');
  await page.evaluate(() => document.fonts.ready);
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
  await page.screenshot({ path: path.join(reports, 'foundation-mobile.png'), fullPage: true });

  // Enable encrypted PWA offline caching on /settings and preload SRS, cards, and lesson while online.
  await page.goto(origin + '/settings');
  await page.getByText('Tải trang để học ngoại tuyến', { exact: true }).click();
  await page.evaluate(async () => { await navigator.serviceWorker.ready; });
  await page.waitForFunction(() => Boolean(navigator.serviceWorker.controller), undefined, { timeout: 30000 });
  await page.getByLabel('Mật khẩu đăng nhập', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Bật tải ngoại tuyến', exact: true }).click();
  await page.getByRole('status').filter({ hasText: 'Đã bật bản sao mã hóa' }).waitFor();

  // Preload 1 vocab card (via link soft navigation), 1 kanji card, 1 grammar card, and 1 lesson page.
  await page.goto(origin + '/vocab');
  const vocabLink = page.locator('main article a[href^="/vocab/"]').first();
  const vocabHref = await vocabLink.getAttribute('href');
  assert.ok(vocabHref && vocabHref.startsWith('/vocab/'), 'vocab card href found');
  await vocabLink.click();
  await page.waitForURL(origin + vocabHref);
  await page.locator('main h1').waitFor();
  const vocabHeading = (await page.locator('main h1').innerText()).trim();
  await page.waitForFunction(
    async (u: string) => Boolean(await (await caches.open('nihon-private-v1')).match(u)),
    origin + vocabHref,
    { timeout: 15000 },
  );

  await page.goto(origin + '/kanji');
  const kanjiHref = await page.locator('main article a[href^="/kanji/"]').first().getAttribute('href');
  assert.ok(kanjiHref && kanjiHref.startsWith('/kanji/'), 'kanji card href found');
  await page.goto(origin + kanjiHref);
  const kanjiHeading = (await page.locator('main h1').innerText()).trim();

  await page.goto(origin + '/grammar');
  const grammarHref = await page.locator('main article a[href^="/grammar/"]').first().getAttribute('href');
  assert.ok(grammarHref && grammarHref.startsWith('/grammar/'), 'grammar card href found');
  await page.goto(origin + grammarHref);
  const grammarHeading = (await page.locator('main h1').innerText()).trim();

  await page.goto(origin + '/vocab/lesson');
  await page.getByRole('heading', { name: 'Gặp những từ mới' }).waitFor();

  // Visit /jlpt-daily and /api/offline while online to prove neither is ever cached.
  await page.goto(origin + '/jlpt-daily');
  await page.evaluate(async () => { await fetch('/api/offline', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' }).catch(() => {}); });

  await page.goto(origin + '/srs?mode=quick');
  await page.getByRole('button', { name: 'Hiện đáp án' }).waitFor();
  await page.waitForFunction(
    async (u: string) => Boolean(await (await caches.open('nihon-private-v1')).match(u)),
    origin + '/srs?mode=quick',
    { timeout: 15000 },
  );

  // Verify AES-GCM ciphertext in PRIVATE cache and strict exclusion of /api/* and /jlpt-daily.
  const cacheAudit = await page.evaluate(async (urls: string[]) => {
    const priv = await caches.open('nihon-private-v1');
    const stat = await caches.open('nihon-static-v1');
    const privKeys = (await priv.keys()).map(r => r.url);
    const statKeys = (await stat.keys()).map(r => r.url);
    const allKeys = [...privKeys, ...statKeys];
    const hasForbidden = allKeys.some(u => {
      const p = new URL(u).pathname;
      return p === '/api' || p.startsWith('/api/') || p === '/jlpt-daily' || p.startsWith('/jlpt-daily/');
    });
    const encrypted: Record<string, boolean> = {};
    for (const u of urls) {
      const hit = await priv.match(u);
      const raw = hit ? await hit.text() : '';
      encrypted[u] = Boolean(hit) && !raw.includes('<!doctype') && !raw.includes('<!DOCTYPE') && !raw.includes('学生') && !raw.includes('Gặp những từ mới');
    }
    return { hasForbidden, encrypted };
  }, [origin + '/srs?mode=quick', origin + vocabHref, origin + kanjiHref, origin + grammarHref, origin + '/vocab/lesson']);
  assert.equal(cacheAudit.hasForbidden, false, 'no /api/* or /jlpt-daily entry in SW caches');
  for (const [u, ok] of Object.entries(cacheAudit.encrypted)) {
    assert.ok(ok, `AES-GCM encrypted cache entry present for ${u}`);
  }

  // Go OFFLINE: review 3 SRS cards -> open vocab/kanji/grammar cards -> open downloaded lesson.
  const beforeDb = new DatabaseSync(dbPath, { readOnly: true });
  const beforeCount = Number(beforeDb.prepare('SELECT count(*) n FROM srs_reviews').get()!.n);
  beforeDb.close();
  assert.equal(beforeCount, 0, 'server has 0 reviews before offline session');

  await context.setOffline(true);
  await page.evaluate(() => window.dispatchEvent(new Event('offline')));
  await page.getByText(/Đang offline · 0 lượt chờ đồng bộ/).waitFor();

  const ratings = [/^Được/, /^Dễ/, /^Khó/];
  for (let i = 0; i < 3; i++) {
    await page.getByRole('button', { name: 'Hiện đáp án' }).click();
    await page.getByRole('button', { name: ratings[i] }).click();
    await page.getByText(new RegExp(`Đang offline · ${i + 1} lượt chờ đồng bộ`)).waitFor();
    if (i === 0) {
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), 'offline SRS 390px no horizontal overflow');
      await page.screenshot({ path: path.join(reports, 'srs-offline.png'), fullPage: true });
    }
  }

  // Server still has 0 reviews while offline; IndexedDB outbox holds 3 distinct reviewIds.
  const midDb = new DatabaseSync(dbPath, { readOnly: true });
  assert.equal(Number(midDb.prepare('SELECT count(*) n FROM srs_reviews').get()!.n), 0, 'server still has 0 reviews while offline');
  midDb.close();
  const queuedIds = await page.evaluate(async () => {
    return await new Promise<string[]>((resolve, reject) => {
      const req = indexedDB.open('nihon-srs-outbox', 1);
      req.onerror = () => reject(req.error);
      req.onsuccess = () => {
        const idb = req.result;
        const get = idb.transaction('reviews').objectStore('reviews').getAll();
        get.onsuccess = () => { const ids = get.result.map((e: any) => String(e.reviewId)); idb.close(); resolve(ids); };
        get.onerror = () => { idb.close(); reject(get.error); };
      };
    });
  });
  assert.equal(queuedIds.length, 3, '3 reviews queued in IndexedDB outbox');
  assert.equal(new Set(queuedIds).size, 3, 'all 3 queued reviews have unique reviewIds');

  // Open downloaded vocab card, kanji card, grammar card, and lesson while still offline.
  await page.goto(origin + vocabHref);
  assert.equal((await page.locator('main h1').innerText()).trim(), vocabHeading);
  await page.getByText(/Đang offline · 3 lượt chờ đồng bộ/).waitFor();

  await page.goto(origin + kanjiHref);
  assert.equal((await page.locator('main h1').innerText()).trim(), kanjiHeading);

  await page.goto(origin + grammarHref);
  assert.equal((await page.locator('main h1').innerText()).trim(), grammarHeading);

  await page.goto(origin + '/vocab/lesson');
  await page.getByRole('heading', { name: 'Gặp những từ mới' }).waitFor();
  await page.getByText(/Đang offline · 3 lượt chờ đồng bộ/).waitFor();

  // /jlpt-daily must NOT open from cache offline (falls back to /offline.html).
  await page.goto(origin + '/jlpt-daily');
  await page.getByRole('heading', { name: 'Mở khóa ngoại tuyến', exact: true }).waitFor();

  // Return to downloaded lesson offline, then restore network and verify auto-sync from non-SRS page.
  await page.goto(origin + '/vocab/lesson');
  await page.getByText(/Đang offline · 3 lượt chờ đồng bộ/).waitFor();
  await context.setOffline(false);
  await page.evaluate(() => window.dispatchEvent(new Event('online')));
  await page.waitForFunction(() => !document.body.textContent?.includes('lượt chờ đồng bộ'), undefined, { timeout: 30000 });

  const history = new DatabaseSync(dbPath, { readOnly: true });
  const syncedRows = history.prepare('SELECT * FROM srs_reviews ORDER BY reviewed_at').all() as Array<Record<string, unknown>>;
  assert.equal(syncedRows.length, 3, 'server synchronized exactly 3 offline reviews');
  assert.deepEqual(syncedRows.map(r => String(r.review_id)).sort(), [...queuedIds].sort());

  // Replaying all 3 reviews must be ignored by server without creating duplicates.
  for (const row of syncedRows) {
    const replay = {
      reviewId: row.review_id,
      cardId: row.card_id,
      rating: row.rating,
      reviewedAt: row.reviewed_at,
      elapsedMs: row.elapsed_ms,
      baseUpdatedAt: '',
    };
    const receipt = await request('/srs/review', {
      method: 'POST',
      headers: { cookie, origin, 'content-type': 'application/json' },
      body: JSON.stringify(replay),
    });
    assert.equal(receipt.status, 200);
    assert.equal((await receipt.json()).duplicate, true);
  }
  assert.equal(Number(history.prepare('SELECT count(*) n FROM srs_reviews').get()!.n), 3, 'replays do not duplicate server reviews');
  history.close();

  await page.goto(origin + '/');
  await page.keyboard.press('Tab');
  await page.keyboard.press('Enter');
  assert.equal(await page.evaluate(() => document.activeElement?.id), 'main');

  const seedPendingReview = async (reviewId: string, cardId: string, baseUpdatedAt = '') => {
    await page.evaluate(async ({ rid, cid, updated }: { rid: string; cid: string; updated: string }) => {
      await new Promise<void>((resolve, reject) => {
        const req = indexedDB.open('nihon-srs-outbox', 1);
        req.onupgradeneeded = () => req.result.createObjectStore('reviews', { keyPath: 'reviewId' });
        req.onerror = () => reject(req.error);
        req.onsuccess = () => {
          const idb = req.result;
          const tx = idb.transaction('reviews', 'readwrite');
          tx.objectStore('reviews').add({ reviewId: rid, cardId: cid, rating: 3, reviewedAt: new Date().toISOString(), baseUpdatedAt: updated, elapsedMs: 100 });
          tx.oncomplete = () => { idb.close(); resolve(); };
          tx.onerror = tx.onabort = () => { idb.close(); reject(tx.error); };
        };
      });
    }, { rid: reviewId, cid: cardId, updated: baseUpdatedAt });
  };

  const readCacheAndOutbox = async () => page.evaluate(async () => {
    const privKeys = (await caches.has('nihon-private-v1')) ? (await (await caches.open('nihon-private-v1')).keys()).length : 0;
    const outboxCount = await new Promise<number>((resolve) => {
      const req = indexedDB.open('nihon-srs-outbox', 1);
      req.onupgradeneeded = () => req.result.createObjectStore('reviews', { keyPath: 'reviewId' });
      req.onerror = () => resolve(-1);
      req.onsuccess = () => {
        const idb = req.result;
        const get = idb.transaction('reviews').objectStore('reviews').getAll();
        get.onsuccess = () => { const n = get.result.length; idb.close(); resolve(n); };
        get.onerror = () => { idb.close(); resolve(-1); };
      };
    });
    return { privKeys, outboxCount };
  });

  // Logout with 1 unsynced outbox item blocks submit, warns user, refuses sync-logout when sync fails, and clears both only on explicit discard.
  await page.goto(origin + '/sources');
  await page.locator('main h1').waitFor();
  await page.evaluate(async () => { await navigator.serviceWorker.ready; });
  await seedPendingReview(randomUUID(), 'logout-discard-check');

  await page.getByRole('button', { name: 'Đăng xuất' }).filter({ visible: true }).click();
  await page.waitForFunction(
    () => document.body.textContent?.includes('Còn 1 lượt ôn chưa đồng bộ') ?? false,
    undefined,
    { timeout: 15000 },
  );
  assert.ok(page.url().endsWith('/sources'), 'logout with pending outbox stays on page until user chooses');
  await page.getByRole('button', { name: 'Đồng bộ rồi đăng xuất', exact: true }).waitFor();
  await page.getByRole('button', { name: 'Vẫn đăng xuất (bỏ 1 lượt)', exact: true }).waitFor();

  // Trying "Đồng bộ rồi đăng xuất" when review cannot sync reports error and keeps user logged in with outbox intact.
  await page.getByRole('button', { name: 'Đồng bộ rồi đăng xuất', exact: true }).click();
  await page.waitForFunction(
    () => document.body.textContent?.includes('Chưa đồng bộ được.') ?? false,
    undefined,
    { timeout: 15000 },
  );
  assert.ok(page.url().endsWith('/sources'), 'failed sync-then-logout does not log out');
  assert.equal((await readCacheAndOutbox()).outboxCount, 1, 'failed sync-then-logout preserves outbox');

  // Choosing "Vẫn đăng xuất (bỏ 1 lượt)" deletes outbox, wipes private cache, and logs out.
  await page.getByRole('button', { name: 'Vẫn đăng xuất (bỏ 1 lượt)', exact: true }).click();
  await page.waitForURL(origin + '/login');
  await page.goto(origin + '/sources');
  assert.ok(page.url().endsWith('/login'));
  const postDiscardLogout = await readCacheAndOutbox();
  assert.equal(postDiscardLogout.privKeys, 0, 'discard logout removes private offline cache');
  assert.equal(postDiscardLogout.outboxCount, 0, 'discard logout removes SRS outbox queue');

  // Log back in and verify "Đồng bộ rồi đăng xuất" syncs a valid pending review before logging out.
  await page.getByLabel('Mật khẩu', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Mở góc học tập' }).click();
  await page.waitForURL(origin + '/');
  const freshDb = new DatabaseSync(dbPath, { readOnly: true });
  const freshItemId = String(
    freshDb
      .prepare("SELECT item_id FROM content_items WHERE kind IN ('vocab','kanji') AND item_id NOT IN (SELECT item_id FROM srs_cards) ORDER BY item_id LIMIT 1")
      .get()!.item_id,
  );
  freshDb.close();
  const createdCard = await page.evaluate(async (id: string) => {
    const r = await fetch('/api/review/cards', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ itemId: id, cardType: 'recognition' }),
    });
    return { status: r.status, body: await r.json() };
  }, freshItemId);
  assert.equal(createdCard.status, 201);
  const cardDb = new DatabaseSync(dbPath, { readOnly: true });
  const freshCardRow = cardDb
    .prepare('SELECT card_id, updated_at FROM srs_cards WHERE card_id=?')
    .get(createdCard.body.cardId) as { card_id: string; updated_at: string };
  cardDb.close();

  await page.goto(origin + '/sources');
  await page.locator('main h1').waitFor();
  await page.evaluate(async () => { await navigator.serviceWorker.ready; });
  const syncLogoutId = randomUUID();
  await seedPendingReview(syncLogoutId, freshCardRow.card_id, freshCardRow.updated_at);

  await page.getByRole('button', { name: 'Đăng xuất' }).filter({ visible: true }).click();
  await page.waitForFunction(
    () => document.body.textContent?.includes('Còn 1 lượt ôn chưa đồng bộ') ?? false,
    undefined,
    { timeout: 15000 },
  );
  assert.ok(page.url().endsWith('/sources'), 'logout with valid pending item prompts before submitting');
  await page.getByRole('button', { name: 'Đồng bộ rồi đăng xuất', exact: true }).click();
  await page.waitForURL(origin + '/login');

  const postSyncLogout = await readCacheAndOutbox();
  assert.equal(postSyncLogout.privKeys, 0, 'sync-then-logout clears private offline cache');
  assert.equal(postSyncLogout.outboxCount, 0, 'sync-then-logout empties outbox after syncing');
  const finalDb = new DatabaseSync(dbPath, { readOnly: true });
  assert.equal(Number(finalDb.prepare('SELECT count(*) n FROM srs_reviews').get()!.n), 4, 'sync-then-logout persisted pending review before logout');
  assert.ok(finalDb.prepare('SELECT review_id FROM srs_reviews WHERE review_id=?').get(syncLogoutId), 'synced reviewId present in server DB');
  finalDb.close();

  assert.deepEqual(outside, []);
  assert.deepEqual(errors, []);
  const result = {
    status: 'PASS',
    checks: [
      'all pages require login',
      'DAL-backed content',
      'CSRF',
      'signed cookie',
      'robots/noindex',
      'idempotent queue',
      'local fonts',
      'desktop/mobile',
      'offline 3 SRS reviews + vocab/kanji/grammar cards + downloaded lesson + exact 3-review deduped sync',
      'AES-GCM private cache + /api & /jlpt-daily excluded + logout guard warns/syncs/discards safely',
      'no browser errors',
    ],
    offlineSync: { beforeSync: beforeCount, queuedOffline: 3, afterSync: 3, afterReplay: 3, afterSyncLogout: 4 },
    demo: 'OpenJLPT only',
    screenshots: ['foundation-desktop.png', 'foundation-mobile.png', 'srs-offline.png'],
  };
  fs.writeFileSync(path.join(reports, 'foundation-check.json'), JSON.stringify(result, null, 2));
  console.log(JSON.stringify(result));
} finally {
  await browser?.close();
  child.kill();
  await new Promise<void>((resolve) => {
    if (child.exitCode !== null) resolve();
    else child.once('exit', () => resolve());
  });
  assert.equal(path.dirname(directory), base);
  fs.rmSync(directory, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 });
}
