import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { randomUUID } from 'node:crypto';
import { NextRequest } from 'next/server';
import { fixture } from './helpers.ts';
import { enqueueCard } from '../src/core/review.ts';
import { recordReview } from '../src/app/(study)/srs/repository.ts';
import { pendingReviews, queueReview, acknowledge, clearOutbox } from '../src/app/(study)/srs/outbox.ts';
import { flushOutbox } from '../src/app/(study)/srs/sync.ts';
import type { ReviewEvent } from '../src/app/(study)/srs/model.ts';
import { proxy } from '../src/proxy.ts';
import { hashPassword } from '../src/core/session.ts';
import { runLogout } from '../src/components/offline-manager.tsx';

function createMemoryIndexedDB() {
  const databases = new Map<string, Map<string, Map<string, unknown>>>();

  function open(name: string) {
    const req: Record<string, unknown> = { result: null, error: null, onupgradeneeded: null, onsuccess: null, onerror: null };
    queueMicrotask(() => {
      const existed = databases.has(name);
      if (!existed) databases.set(name, new Map());
      const stores = databases.get(name)!;
      const db = {
        createObjectStore(storeName: string) {
          if (!stores.has(storeName)) stores.set(storeName, new Map());
          return {};
        },
        transaction(storeName: string) {
          const store = stores.get(storeName);
          if (!store) throw new Error(`Missing object store: ${storeName}`);
          let aborted = false;
          const tx: Record<string, unknown> = {
            error: null,
            oncomplete: null,
            onabort: null,
            onerror: null,
            abort() {
              aborted = true;
              queueMicrotask(() => (tx.onabort as (() => void) | null)?.());
            },
            objectStore() {
              return {
                getAll() {
                  const r: Record<string, unknown> = { result: null, error: null, onsuccess: null, onerror: null };
                  queueMicrotask(() => {
                    r.result = [...store.values()].map(v => structuredClone(v));
                    (r.onsuccess as (() => void) | null)?.();
                    if (!aborted) (tx.oncomplete as (() => void) | null)?.();
                  });
                  return r;
                },
                get(key: string) {
                  const r: Record<string, unknown> = { result: undefined, error: null, onsuccess: null, onerror: null };
                  queueMicrotask(() => {
                    const hit = store.get(key);
                    r.result = hit === undefined ? undefined : structuredClone(hit);
                    (r.onsuccess as (() => void) | null)?.();
                    if (!aborted) queueMicrotask(() => { if (!aborted) (tx.oncomplete as (() => void) | null)?.(); });
                  });
                  return r;
                },
                add(value: { reviewId: string }) {
                  store.set(value.reviewId, structuredClone(value));
                },
                delete(key: string) {
                  store.delete(key);
                  queueMicrotask(() => { if (!aborted) (tx.oncomplete as (() => void) | null)?.(); });
                },
              };
            },
          };
          return tx;
        },
        close() {},
      };
      req.result = db;
      if (!existed) (req.onupgradeneeded as (() => void) | null)?.();
      (req.onsuccess as (() => void) | null)?.();
    });
    return req;
  }

  function deleteDatabase(name: string) {
    const req: Record<string, unknown> = { onsuccess: null, onerror: null, onblocked: null };
    queueMicrotask(() => {
      databases.delete(name);
      (req.onsuccess as (() => void) | null)?.();
    });
    return req;
  }

  return {
    factory: { open, deleteDatabase } as unknown as IDBFactory,
    hasDatabase: (name: string) => databases.has(name),
    databases,
  };
}

function createMemoryCaches() {
  const buckets = new Map<string, Map<string, Response>>();
  const keyOf = (input: RequestInfo | URL) =>
    typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;

  const caches = {
    async open(name: string) {
      if (!buckets.has(name)) buckets.set(name, new Map());
      const map = buckets.get(name)!;
      return {
        async match(input: RequestInfo | URL) {
          const hit = map.get(keyOf(input));
          return hit ? hit.clone() : undefined;
        },
        async put(input: RequestInfo | URL, response: Response) {
          map.set(keyOf(input), response.clone());
        },
        async addAll(urls: string[]) {
          for (const url of urls) map.set(url, new Response(`static:${url}`, { status: 200 }));
        },
        async keys() {
          return [...map.keys()].map(url => new Request(url.startsWith('http') ? url : `https://app.test${url}`));
        },
      };
    },
    async delete(name: string) {
      return buckets.delete(name);
    },
    async has(name: string) {
      return buckets.has(name);
    },
  };

  return { caches, buckets };
}

function loadServiceWorker(fetchImpl: (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>) {
  const origin = 'https://app.test';
  const listeners = new Map<string, Array<(event: any) => void>>();
  const { caches, buckets } = createMemoryCaches();
  const idb = createMemoryIndexedDB();
  const swSource = fs.readFileSync(path.resolve('public/sw.js'), 'utf8');

  const selfObj: Record<string, unknown> = {
    location: new URL(`${origin}/sw.js`),
    caches,
    indexedDB: idb.factory,
    crypto: globalThis.crypto,
    fetch: fetchImpl,
    Response,
    Request,
    Headers,
    Blob,
    URL,
    TextEncoder,
    Uint8Array,
    skipWaiting: async () => {},
    clients: { claim: async () => {}, matchAll: async () => [] },
    registration: { showNotification: async () => {} },
    addEventListener(type: string, fn: (event: any) => void) {
      const list = listeners.get(type) ?? [];
      list.push(fn);
      listeners.set(type, list);
    },
  };
  selfObj.self = selfObj;
  const context = vm.createContext(selfObj);
  vm.runInContext(swSource, context, { filename: 'public/sw.js' });

  async function sendMessage(data: unknown): Promise<any> {
    const replies: unknown[] = [];
    const promises: Promise<unknown>[] = [];
    for (const fn of listeners.get('message') ?? []) {
      fn({
        data,
        ports: [{ postMessage: (v: unknown) => replies.push(structuredClone(v)) }],
        waitUntil: (p: Promise<unknown>) => promises.push(p),
      });
    }
    await Promise.all(promises);
    return replies[0];
  }

  async function dispatchFetch(
    rawUrl: string,
    opts: { method?: string; mode?: string; headers?: Record<string, string> } = {},
  ): Promise<Response | undefined> {
    const fullUrl = rawUrl.startsWith('http') ? rawUrl : `${origin}${rawUrl}`;
    const headers = new Headers(opts.headers ?? {});
    const request = {
      url: fullUrl,
      method: opts.method ?? 'GET',
      mode: opts.mode ?? 'cors',
      headers,
    };
    const box: { response: Promise<Response> | null } = { response: null };
    const waitPromises: Promise<unknown>[] = [];
    for (const fn of listeners.get('fetch') ?? []) {
      fn({
        request,
        respondWith(p: Promise<Response>) { box.response = Promise.resolve(p); },
        waitUntil(p: Promise<unknown>) { waitPromises.push(Promise.resolve(p)); },
      });
    }
    const response = box.response ? await box.response : undefined;
    await Promise.all(waitPromises);
    return response;
  }

  async function install() {
    const promises: Promise<unknown>[] = [];
    for (const fn of listeners.get('install') ?? []) {
      fn({ waitUntil: (p: Promise<unknown>) => promises.push(p) });
    }
    await Promise.all(promises);
  }

  return { origin, caches, buckets, idb, sendMessage, dispatchFetch, install };
}

test('outbox queues 3 reviews in order, rejects reused ID with different payload, acknowledges, clears, and flushes single-flight', async (t) => {
  const prevIdb = (globalThis as { indexedDB?: IDBFactory }).indexedDB;
  const mem = createMemoryIndexedDB();
  (globalThis as { indexedDB?: IDBFactory }).indexedDB = mem.factory;
  t.after(() => {
    if (prevIdb === undefined) delete (globalThis as { indexedDB?: IDBFactory }).indexedDB;
    else (globalThis as { indexedDB?: IDBFactory }).indexedDB = prevIdb;
  });

  const makeEvent = (cardId: string, reviewedAt: string, rating = 3): ReviewEvent => ({
    reviewId: randomUUID(),
    cardId,
    rating,
    reviewedAt,
    baseUpdatedAt: '2026-12-03T01:00:00.000Z',
    elapsedMs: 900,
  });

  const e2 = makeEvent('card-2', '2026-12-03T02:02:00.000Z', 4);
  const e1 = makeEvent('card-1', '2026-12-03T02:01:00.000Z', 3);
  const e3 = makeEvent('card-3', '2026-12-03T02:03:00.000Z', 2);

  await queueReview(e2);
  await queueReview(e1);
  await queueReview(e3);
  // Identical replay is idempotent.
  await queueReview(e1);
  // Same reviewId with altered rating is rejected.
  await assert.rejects(() => queueReview({ ...e1, rating: 1 }), /REVIEW_ID_REUSED/);

  const queued = await pendingReviews();
  assert.deepEqual(queued.map(e => e.reviewId), [e1.reviewId, e2.reviewId, e3.reviewId]);

  // Concurrent flushOutbox calls share a single in-flight sync and never double-send.
  const sentIds: string[] = [];
  let releaseFirst!: () => void;
  const firstGate = new Promise<void>(resolve => { releaseFirst = resolve; });
  const send = async (event: ReviewEvent) => {
    sentIds.push(event.reviewId);
    if (sentIds.length === 1) await firstGate;
    return Response.json({ reviewId: event.reviewId, duplicate: false });
  };
  const p1 = flushOutbox(send);
  const p2 = flushOutbox(send);
  assert.equal(p1, p2);
  releaseFirst();
  const res = await p1;
  assert.equal(res.stopped, null);
  assert.equal(res.conflicts.length, 0);
  assert.equal(res.pendingCount, 0);
  assert.deepEqual(sentIds, [e1.reviewId, e2.reviewId, e3.reviewId]);
  assert.deepEqual(await pendingReviews(), []);

  // Transient 503 preserves remaining outbox events; clearOutbox wipes them.
  const e4 = makeEvent('card-4', '2026-12-03T02:04:00.000Z', 3);
  await queueReview(e4);
  const temp = await flushOutbox(async () => new Response('{}', { status: 503 }));
  assert.equal(temp.stopped, 'temporary');
  assert.equal(temp.pendingCount, 1);
  await acknowledge(e4.reviewId);
  assert.equal((await pendingReviews()).length, 0);

  await queueReview(e4);
  assert.equal((await pendingReviews()).length, 1);
  await clearOutbox();
  assert.equal(mem.hasDatabase('nihon-srs-outbox'), false);
  assert.equal((await pendingReviews()).length, 0);
});

test('server recordReview syncs 3 offline reviews once and ignores exact duplicate replays without double-writing', async (t) => {
  const { db, file } = fixture(t);
  const created = new Date('2026-12-03T01:00:00.000Z');
  const baseNow = new Date('2026-12-03T02:00:00.000Z');
  const items = db
    .prepare("SELECT item_id FROM content_items WHERE kind IN ('vocab','kanji','grammar') ORDER BY item_id LIMIT 3")
    .all()
    .map(r => String(r.item_id));
  assert.equal(items.length, 3);

  const cards = items.map(id => enqueueCard(file, id, 'recognition', created));
  const events: ReviewEvent[] = cards.map((card, index) => ({
    reviewId: randomUUID(),
    cardId: card.cardId,
    rating: [3, 4, 2][index],
    reviewedAt: new Date(baseNow.getTime() + index * 1000).toISOString(),
    baseUpdatedAt: created.toISOString(),
    elapsedMs: 1000 + index * 250,
  }));

  for (const event of events) {
    const first = await recordReview(file, event, new Date(baseNow.getTime() + 10000));
    assert.equal(first.reviewId, event.reviewId);
    assert.equal(first.duplicate, false);
  }
  assert.equal(Number(db.prepare('SELECT count(*) n FROM srs_reviews').get()?.n), 3);

  // Replaying all 3 exact reviews must return duplicate: true and keep exact count 3.
  for (const event of events) {
    const replay = await recordReview(file, event, new Date(baseNow.getTime() + 20000));
    assert.equal(replay.reviewId, event.reviewId);
    assert.equal(replay.duplicate, true);
  }
  assert.equal(Number(db.prepare('SELECT count(*) n FROM srs_reviews').get()?.n), 3);

  // Reusing an existing reviewId with different rating must fail with REVIEW_ID_REUSED.
  await assert.rejects(
    () => recordReview(file, { ...events[0], rating: 1 }, new Date(baseNow.getTime() + 20000)),
    /REVIEW_ID_REUSED/,
  );
  assert.equal(Number(db.prepare('SELECT count(*) n FROM srs_reviews').get()?.n), 3);
});

test('service worker encrypts cached study/card/lesson pages with AES-GCM, syncs outbox, preserves outbox on /login redirect and /api/logout fetch, and never caches /api/*, /jlpt-daily, or Set-Cookie responses', async () => {
  let offline = false;
  const syncedOnServer: string[] = [];
  const pages = new Map<string, { body: string; headers?: Record<string, string> }>([
    ['/srs?mode=quick', { body: '<!doctype html><html><body>SRS_SECRET_学生</body></html>' }],
    ['/vocab/item-1', { body: '<!doctype html><html><body>VOCAB_CARD_学生</body></html>' }],
    ['/vocab/item-2', { body: '<!doctype html><html><body>VOCAB_SOFT_NAV_先生</body></html>' }],
    ['/kanji/%E5%AD%A6', { body: '<!doctype html><html><body>KANJI_CARD_学</body></html>' }],
    ['/grammar/wa', { body: '<!doctype html><html><body>GRAMMAR_CARD_は</body></html>' }],
    ['/vocab/lesson', { body: '<!doctype html><html><body>LESSON_PAGE_Gặp những từ mới</body></html>' }],
    ['/jlpt-daily', { body: '<!doctype html><html><body>JLPT_DAILY_SECRET</body></html>' }],
    ['/jlpt-daily/official', { body: '<!doctype html><html><body>JLPT_OFFICIAL_SECRET</body></html>' }],
    ['/api/offline', { body: '<!doctype html><html><body>API_HTML_SHOULD_NOT_CACHE</body></html>' }],
    ['/api', { body: '<!doctype html><html><body>API_ROOT_SHOULD_NOT_CACHE</body></html>' }],
    ['/vocab/with-cookie', {
      body: '<!doctype html><html><body>COOKIE_RESPONSE_SHOULD_NOT_CACHE</body></html>',
      headers: { 'set-cookie': 'nihon_session=synthetic; HttpOnly; SameSite=Strict' },
    }],
    ['/login', { body: '<!doctype html><html><body>LOGIN_PAGE</body></html>' }],
  ]);

  const sw = loadServiceWorker(async (input, init) => {
    if (offline) throw new TypeError('Failed to fetch');
    const raw = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    const url = new URL(raw, 'https://app.test');
    const key = url.pathname + url.search;
    if (url.pathname === '/srs/review' && init?.method === 'POST') {
      const ev = JSON.parse(String(init.body));
      syncedOnServer.push(ev.reviewId);
      return Response.json({ reviewId: ev.reviewId, duplicate: false });
    }
    if (url.pathname === '/api/logout') {
      return new Response(null, { status: 303, headers: { location: '/login' } });
    }
    if (url.pathname === '/_next/static/cookie.js') {
      return new Response('console.log(1)', {
        status: 200,
        headers: { 'content-type': 'application/javascript', 'set-cookie': 's=1' },
      });
    }
    if (url.pathname === '/mascots/tanuki.svg' || url.pathname === '/icons/icon-192.png') {
      return new Response('asset-bytes', { status: 200, headers: { 'content-type': 'image/png' } });
    }
    if (url.pathname === '/redirected-to-login') {
      const r = new Response('<html>login</html>', { status: 200, headers: { 'content-type': 'text/html' } });
      Object.defineProperty(r, 'redirected', { value: true });
      Object.defineProperty(r, 'url', { value: `${sw.origin}/login` });
      return r;
    }
    const hit = pages.get(key);
    if (!hit) return new Response('not found', { status: 404 });
    return new Response(hit.body, {
      status: 200,
      headers: { 'content-type': 'text/html; charset=utf-8', ...(hit.headers ?? {}) },
    });
  });

  await sw.install();
  const enabled = await sw.sendMessage({ type: 'ENABLE', password: 'synthetic-offline-pass' });
  assert.deepEqual(enabled, { ok: true });

  // Cache study, card, and lesson pages via navigate + soft navigation (RSC).
  for (const route of ['/srs?mode=quick', '/vocab/item-1', '/kanji/%E5%AD%A6', '/grammar/wa', '/vocab/lesson']) {
    const res = await sw.dispatchFetch(route, { mode: 'navigate' });
    assert.equal(res?.status, 200, route);
  }
  await sw.dispatchFetch('/vocab/item-2?_rsc=xyz', { mode: 'cors', headers: { rsc: '1' } });
  // Prefetch RSC must NOT cache.
  await sw.dispatchFetch('/vocab/item-2?_rsc=pf', { mode: 'cors', headers: { rsc: '1', 'next-router-prefetch': '1' } });
  // Excluded routes (navigate and RSC) and Set-Cookie responses must NEVER be cached.
  for (const excluded of ['/jlpt-daily', '/jlpt-daily/official', '/api/offline', '/api', '/vocab/with-cookie', '/login']) {
    await sw.dispatchFetch(excluded, { mode: 'navigate' });
  }
  await sw.dispatchFetch('/jlpt-daily?_rsc=abc', { mode: 'cors', headers: { rsc: '1' } });
  await sw.dispatchFetch('/_next/static/cookie.js', { mode: 'cors' });
  await sw.dispatchFetch('/mascots/tanuki.svg', { mode: 'no-cors' });
  await sw.dispatchFetch('/icons/icon-192.png', { mode: 'no-cors' });

  const privateBucket = sw.buckets.get('nihon-private-v1')!;
  const staticBucket = sw.buckets.get('nihon-static-v1')!;

  // Excluded routes & Set-Cookie responses are strictly absent from both caches.
  for (const forbidden of [
    `${sw.origin}/jlpt-daily`,
    `${sw.origin}/jlpt-daily/official`,
    `${sw.origin}/api/offline`,
    `${sw.origin}/api`,
    `${sw.origin}/vocab/with-cookie`,
    `${sw.origin}/login`,
  ]) {
    assert.equal(privateBucket.has(forbidden), false, `must not cache ${forbidden} in PRIVATE`);
    assert.equal(staticBucket.has(forbidden), false, `must not cache ${forbidden} in STATIC`);
  }
  assert.equal(staticBucket.has(`${sw.origin}/_next/static/cookie.js`), false, 'must not cache static asset with Set-Cookie');
  assert.equal(staticBucket.has(`${sw.origin}/mascots/tanuki.svg`), true, 'caches public mascot asset');
  assert.equal(staticBucket.has(`${sw.origin}/icons/icon-192.png`), true, 'caches public icon asset');

  // Verify stored PRIVATE bytes are AES-GCM encrypted (no plaintext leakage).
  for (const route of ['/srs?mode=quick', '/vocab/item-1', '/vocab/item-2', '/kanji/%E5%AD%A6', '/grammar/wa', '/vocab/lesson']) {
    const raw = privateBucket.get(`${sw.origin}${route}`);
    assert.ok(raw, `cached ${route}`);
    const rawText = await raw.clone().text();
    assert.equal(rawText.includes('<!doctype'), false, `raw cache for ${route} must be encrypted`);
    assert.equal(rawText.includes('学生'), false, `raw cache for ${route} must not leak Japanese text`);
    assert.equal(rawText.includes('Gặp những từ mới'), false, `raw cache for ${route} must not leak Vietnamese text`);
  }

  // Simulate cold offline restart (LOCK -> wrong password fails -> right password unlocks).
  offline = true;
  await sw.sendMessage({ type: 'LOCK' });
  const lockedFallback = await sw.dispatchFetch('/srs?mode=quick', { mode: 'navigate' });
  assert.equal(await lockedFallback?.text(), 'static:/offline.html');

  assert.deepEqual(await sw.sendMessage({ type: 'UNLOCK', password: 'wrong-password' }), { ok: false, reason: 'wrong_password' });
  assert.deepEqual(await sw.sendMessage({ type: 'UNLOCK', password: 'synthetic-offline-pass' }), { ok: true });

  // Unlocked offline reads decrypt all cached study/card/lesson pages with Cache-Control: no-store.
  for (const [route, expected] of [
    ['/srs?mode=quick', 'SRS_SECRET_学生'],
    ['/vocab/item-1', 'VOCAB_CARD_学生'],
    ['/vocab/item-2', 'VOCAB_SOFT_NAV_先生'],
    ['/kanji/%E5%AD%A6', 'KANJI_CARD_学'],
    ['/grammar/wa', 'GRAMMAR_CARD_は'],
    ['/vocab/lesson', 'LESSON_PAGE_Gặp những từ mới'],
  ] as const) {
    const res = await sw.dispatchFetch(route, { mode: 'navigate' });
    assert.equal(res?.headers.get('cache-control'), 'no-store');
    assert.ok((await res?.text())?.includes(expected), `offline decrypt ${route}`);
  }

  // Excluded routes fall back to /offline.html when offline.
  const jlptOffline = await sw.dispatchFetch('/jlpt-daily', { mode: 'navigate' });
  assert.equal(await jlptOffline?.text(), 'static:/offline.html');

  // Test OUTBOX_COUNT offline and SYNC_OUTBOX when network returns.
  sw.idb.databases.set('nihon-srs-outbox', new Map([['reviews', new Map([
    ['r2', { reviewId: 'r2', cardId: 'c2', rating: 3, reviewedAt: '2026-12-03T02:02:00.000Z', baseUpdatedAt: '', elapsedMs: 500 }],
    ['r1', { reviewId: 'r1', cardId: 'c1', rating: 4, reviewedAt: '2026-12-03T02:01:00.000Z', baseUpdatedAt: '', elapsedMs: 400 }],
    ['r3', { reviewId: 'r3', cardId: 'c3', rating: 2, reviewedAt: '2026-12-03T02:03:00.000Z', baseUpdatedAt: '', elapsedMs: 600 }],
  ])]]));
  assert.deepEqual(await sw.sendMessage({ type: 'OUTBOX_COUNT' }), { ok: true, pendingCount: 3 });

  offline = false;
  const syncRes = await sw.sendMessage({ type: 'SYNC_OUTBOX' });
  assert.deepEqual(syncRes, { ok: true, stopped: null, pendingCount: 0 });
  assert.deepEqual(syncedOnServer, ['r1', 'r2', 'r3']);

  // Settings CLEAR wipes PRIVATE cache while keeping unsynced outbox.
  sw.idb.databases.set('nihon-srs-outbox', new Map([['reviews', new Map([['r4', { reviewId: 'r4' }]])]]));
  await sw.sendMessage({ type: 'CLEAR' });
  assert.equal(sw.buckets.has('nihon-private-v1'), false);
  assert.equal(sw.idb.hasDatabase('nihon-srs-outbox'), true, 'settings CLEAR preserves unsynced outbox');

  // POST /api/logout fetch wipes PRIVATE cache & key, never wipes outbox behind user's back.
  assert.deepEqual(await sw.sendMessage({ type: 'ENABLE', password: 'synthetic-offline-pass' }), { ok: true });
  await sw.dispatchFetch('/vocab/item-1', { mode: 'navigate' });
  assert.equal(sw.buckets.has('nihon-private-v1'), true);
  assert.equal(sw.idb.hasDatabase('nihon-srs-outbox'), true);

  const logoutRes = await sw.dispatchFetch('/api/logout', { method: 'POST', mode: 'navigate' });
  assert.equal(logoutRes?.status, 303);
  assert.equal(sw.buckets.has('nihon-private-v1'), false, '/api/logout fetch removes private cache');
  assert.equal(sw.idb.hasDatabase('nihon-srs-outbox'), true, '/api/logout fetch preserves outbox unless explicitly discarded');

  // LOGOUT message without dropOutbox wipes PRIVATE only; dropOutbox: true deletes outbox too.
  sw.idb.databases.set('nihon-srs-outbox', new Map([['reviews', new Map([['r5', { reviewId: 'r5' }]])]]));
  assert.deepEqual(await sw.sendMessage({ type: 'ENABLE', password: 'synthetic-offline-pass' }), { ok: true });
  await sw.sendMessage({ type: 'LOGOUT' });
  assert.equal(sw.buckets.has('nihon-private-v1'), false);
  assert.equal(sw.idb.hasDatabase('nihon-srs-outbox'), true);

  assert.deepEqual(await sw.sendMessage({ type: 'ENABLE', password: 'synthetic-offline-pass' }), { ok: true });
  await sw.sendMessage({ type: 'LOGOUT', dropOutbox: true });
  assert.equal(sw.buckets.has('nihon-private-v1'), false);
  assert.equal(sw.idb.hasDatabase('nihon-srs-outbox'), false);

  // Session expiry redirect to /login wipes PRIVATE cache & key, KEEPS nihon-srs-outbox so it syncs on re-login.
  sw.idb.databases.set('nihon-srs-outbox', new Map([['reviews', new Map([
    ['r6', { reviewId: 'r6', cardId: 'c6', rating: 3, reviewedAt: '2026-12-03T02:06:00.000Z', baseUpdatedAt: '', elapsedMs: 300 }],
  ])]]));
  assert.deepEqual(await sw.sendMessage({ type: 'ENABLE', password: 'synthetic-offline-pass' }), { ok: true });
  await sw.dispatchFetch('/srs?mode=quick', { mode: 'navigate' });
  await sw.dispatchFetch('/redirected-to-login', { mode: 'navigate' });
  assert.equal(sw.buckets.has('nihon-private-v1'), false, '/login redirect removes private cache');
  assert.equal(sw.idb.hasDatabase('nihon-srs-outbox'), true, '/login redirect preserves unsynced outbox');

  offline = true;
  const expiredOffline = await sw.dispatchFetch('/srs?mode=quick', { mode: 'navigate' });
  assert.equal(await expiredOffline?.text(), 'static:/offline.html', '/login redirect clears in-memory key');

  offline = false;
  const afterRelogin = await sw.sendMessage({ type: 'SYNC_OUTBOX' });
  assert.deepEqual(afterRelogin, { ok: true, stopped: null, pendingCount: 0 });
  assert.deepEqual(syncedOnServer, ['r1', 'r2', 'r3', 'r6']);
});

test('logout guard blocks /api/logout when outbox has pending items, syncs-then-logs-out or discards only on user choice, and logs out immediately when empty', async () => {
  async function exec(
    mode: 'start' | 'sync' | 'discard',
    current: number,
    respond: (msg: { type: string; dropOutbox?: boolean }) => Promise<{ ok?: boolean; pendingCount?: number } | null>,
  ) {
    const sent: Array<{ type: string; dropOutbox?: boolean }> = [];
    const submits: boolean[] = [];
    const result = await runLogout(
      mode,
      current,
      async (msg) => {
        sent.push(msg);
        return respond(msg);
      },
      (drop) => submits.push(drop),
    );
    return { result, sent, submits };
  }

  // 1) Outbox has 2 pending reviews: start blocks submit and does NOT send LOGOUT or delete outbox.
  const blocked = await exec('start', 0, async () => ({ ok: true, pendingCount: 2 }));
  assert.deepEqual(blocked.result, { pending: 2, submitted: false, error: '' });
  assert.deepEqual(blocked.sent, [{ type: 'OUTBOX_COUNT' }]);
  assert.deepEqual(blocked.submits, []);

  // 2) User picks "Đồng bộ rồi đăng xuất" when sync fails or leaves items: reports error, stays logged in.
  const failedSync = await exec('sync', 2, async () => ({ ok: false, pendingCount: 2 }));
  assert.equal(failedSync.result.submitted, false);
  assert.equal(failedSync.result.pending, 2);
  assert.ok(failedSync.result.error.length > 0);
  assert.deepEqual(failedSync.sent, [{ type: 'SYNC_OUTBOX' }]);
  assert.deepEqual(failedSync.submits, []);

  const partialSync = await exec('sync', 2, async () => ({ ok: true, pendingCount: 1 }));
  assert.equal(partialSync.result.submitted, false);
  assert.equal(partialSync.result.pending, 1);
  assert.ok(partialSync.result.error.length > 0);
  assert.deepEqual(partialSync.sent, [{ type: 'SYNC_OUTBOX' }]);
  assert.deepEqual(partialSync.submits, []);

  // 3) User picks "Đồng bộ rồi đăng xuất" and sync reaches 0: clears PRIVATE and submits logout.
  const syncedLogout = await exec('sync', 1, async (msg) =>
    msg.type === 'SYNC_OUTBOX' ? { ok: true, pendingCount: 0 } : { ok: true },
  );
  assert.deepEqual(syncedLogout.result, { pending: 0, submitted: true, error: '' });
  assert.deepEqual(syncedLogout.sent, [{ type: 'SYNC_OUTBOX' }, { type: 'LOGOUT', dropOutbox: false }]);
  assert.deepEqual(syncedLogout.submits, [false]);

  // 4) User picks "Vẫn đăng xuất (bỏ N lượt)": deletes outbox, clears PRIVATE, and submits logout.
  const discardLogout = await exec('discard', 2, async () => ({ ok: true }));
  assert.deepEqual(discardLogout.result, { pending: 0, submitted: true, error: '' });
  assert.deepEqual(discardLogout.sent, [{ type: 'LOGOUT', dropOutbox: true }]);
  assert.deepEqual(discardLogout.submits, [true]);

  // 5) Outbox is empty (0): logs out immediately without prompt and clears PRIVATE cache.
  const emptyLogout = await exec('start', 0, async (msg) =>
    msg.type === 'OUTBOX_COUNT' ? { ok: true, pendingCount: 0 } : { ok: true },
  );
  assert.deepEqual(emptyLogout.result, { pending: 0, submitted: true, error: '' });
  assert.deepEqual(emptyLogout.sent, [{ type: 'OUTBOX_COUNT' }, { type: 'LOGOUT', dropOutbox: false }]);
  assert.deepEqual(emptyLogout.submits, [false]);
});

test('proxy keeps only /icons/*.png public and blocks study/API/JLPT paths without session', (t) => {
  const prevSecret = process.env.SESSION_SECRET;
  const prevHash = process.env.NIHON_PASSWORD_HASH;
  process.env.SESSION_SECRET = 'synthetic-offline-proxy-secret-'.repeat(2);
  process.env.NIHON_PASSWORD_HASH = hashPassword('synthetic-offline-proxy-password');
  t.after(() => {
    if (prevSecret === undefined) delete process.env.SESSION_SECRET;
    else process.env.SESSION_SECRET = prevSecret;
    if (prevHash === undefined) delete process.env.NIHON_PASSWORD_HASH;
    else process.env.NIHON_PASSWORD_HASH = prevHash;
  });

  assert.equal(proxy(new NextRequest('http://127.0.0.1:3000/icons/icon-192.png')).status, 200);
  for (const apiPath of ['/api/offline', '/api/review/cards', '/api/settings', '/api/logout']) {
    assert.equal(proxy(new NextRequest(`http://127.0.0.1:3000${apiPath}`)).status, 401, apiPath);
  }
  for (const pagePath of ['/srs', '/srs/review', '/vocab', '/vocab/lesson', '/kanji', '/grammar', '/jlpt-daily', '/icons/evil.html']) {
    const res = proxy(new NextRequest(`http://127.0.0.1:3000${pagePath}`));
    assert.equal(res.status, 307, pagePath);
    assert.ok(res.headers.get('location')?.endsWith('/login'), pagePath);
  }
});

test('service worker ignores cross-origin YouTube requests and shadowing browser-check isolates mocked routes from SW', async () => {
  let fetched = 0;
  const sw = loadServiceWorker(async () => {
    fetched++;
    return new Response('should-not-be-fetched', { status: 200 });
  });
  await sw.install();
  await sw.sendMessage({ type: 'ENABLE', password: 'synthetic-offline-pass' });

  for (const url of [
    'https://www.youtube.com/iframe_api',
    'https://www.youtube-nocookie.com/embed/testVideo01?enablejsapi=1',
  ]) {
    const res = await sw.dispatchFetch(url, { mode: 'no-cors' });
    assert.equal(res, undefined, `SW must pass through cross-origin ${url}`);
  }
  assert.equal(fetched, 0, 'SW must not call fetch() for cross-origin requests');
  assert.equal(sw.buckets.get('nihon-static-v1')?.has('https://www.youtube.com/iframe_api'), false);
  assert.equal(sw.buckets.get('nihon-private-v1')?.has('https://www.youtube.com/iframe_api'), false);

  const checkSource = fs.readFileSync(path.resolve('src/app/(study)/shadowing/browser-check.ts'), 'utf8');
  assert.match(checkSource, /serviceWorkers:\s*'block'/, 'shadowing browser-check must block SW so page.route cannot race with clients.claim');
  const routeIndex = checkSource.indexOf("page.route('https://www.youtube.com/iframe_api'");
  const gotoIndex = checkSource.indexOf("page.goto(origin + '/shadowing')");
  assert.ok(routeIndex > 0 && gotoIndex > routeIndex, 'YouTube route mocks must be registered before navigating to /shadowing');
});

function mountOfflinePage(sw: ReturnType<typeof loadServiceWorker>) {
  const html = fs.readFileSync(path.resolve('public/offline.html'), 'utf8');
  const scriptMatch = html.match(/<script>([\s\S]*?)<\/script>/);
  assert.ok(scriptMatch, 'public/offline.html must contain inline script');

  const hasInitialHidden = (id: string) => new RegExp(`<[^>]+id="${id}"[^>]*\\bhidden\\b`).test(html);
  const titleEl = { textContent: 'Không kết nối được máy chủ' };
  const noCachePanel = { hidden: hasInitialHidden('no-cache-panel') };
  const unlockPanel = { hidden: hasInitialHidden('unlock-panel') };
  const passwordInput = { value: '' };
  const unlockForm: {
    hidden: boolean;
    onsubmit: ((e: { preventDefault: () => void }) => Promise<void> | void) | null;
    querySelector: (sel: string) => typeof passwordInput | null;
  } = {
    hidden: hasInitialHidden('unlock-form'),
    onsubmit: null,
    querySelector: (sel: string) => (sel === 'input' ? passwordInput : null),
  };
  const statusEl = { textContent: '' };
  const retryOfflineBtn: { onclick: (() => void) | null } = { onclick: null };
  const retryConnectBtn: { onclick: (() => void) | null } = { onclick: null };

  const byId = new Map<string, unknown>([
    ['page-title', titleEl],
    ['no-cache-panel', noCachePanel],
    ['unlock-panel', unlockPanel],
    ['unlock-form', unlockForm],
    ['retry-offline', retryOfflineBtn],
    ['retry-connect', retryConnectBtn],
  ]);

  let reloads = 0;
  const documentObj = {
    title: '',
    getElementById: (id: string) => byId.get(id) ?? null,
    querySelector: (sel: string) => (sel === '[role=status]' ? statusEl : null),
  };

  class MockMessageChannel {
    port1: { onmessage: ((ev: { data: unknown }) => void) | null; close: () => void };
    port2: { postMessage: (data: unknown) => void };
    constructor() {
      this.port1 = { onmessage: null, close: () => {} };
      this.port2 = {
        postMessage: (data: unknown) => {
          queueMicrotask(() => this.port1.onmessage?.({ data }));
        },
      };
    }
  }

  const controller = {
    postMessage(payload: unknown, transfer?: Array<{ postMessage: (data: unknown) => void }>) {
      void sw.sendMessage(payload).then(reply => {
        transfer?.[0]?.postMessage(reply);
      });
    },
  };

  const sandbox = {
    document: documentObj,
    navigator: { serviceWorker: { controller, ready: Promise.resolve({ active: controller }) } },
    location: { reload: () => { reloads++; } },
    MessageChannel: MockMessageChannel,
    setTimeout,
    clearTimeout,
    Promise,
  };
  vm.runInContext(scriptMatch[1], vm.createContext(sandbox), { filename: 'public/offline.html' });

  const flush = async () => {
    for (let i = 0; i < 6; i++) await new Promise(resolve => setImmediate(resolve));
  };

  return {
    html,
    titleEl,
    noCachePanel,
    unlockPanel,
    unlockForm,
    passwordInput,
    statusEl,
    retryOfflineBtn,
    retryConnectBtn,
    get reloads() { return reloads; },
    flush,
    async submit(password: string) {
      passwordInput.value = password;
      let prevented = false;
      await unlockForm.onsubmit?.({ preventDefault: () => { prevented = true; } });
      assert.equal(prevented, true, 'unlock form must prevent default network submission');
      await flush();
    },
  };
}

test('offline.html hides password form without offline proof, shows form with proof, and distinguishes no-cache from wrong-password on UNLOCK', async () => {
  const sw = loadServiceWorker(async () => new Response('offline', { status: 503 }));
  await sw.install();

  // 1) Device without /__offline_proof: OFFLINE_STATUS is false without creating private cache;
  //    offline.html hides password form, shows connection/Tailscale guidance and reload button.
  assert.deepEqual(await sw.sendMessage({ type: 'OFFLINE_STATUS' }), { ok: true, hasProof: false });
  assert.equal(sw.buckets.has('nihon-private-v1'), false, 'OFFLINE_STATUS must not create empty PRIVATE cache');

  const noProofPage = mountOfflinePage(sw);
  await noProofPage.flush();

  assert.equal(noProofPage.unlockForm.hidden, true, 'password form must stay hidden when no proof exists');
  assert.equal(noProofPage.unlockPanel.hidden, true, 'unlock panel must stay hidden when no proof exists');
  assert.equal(noProofPage.noCachePanel.hidden, false, 'connection guidance panel must be visible without proof');
  assert.ok(noProofPage.html.includes('Không kết nối được máy chủ. Kiểm tra mạng hoặc bật Tailscale rồi tải lại.'));
  assert.ok(noProofPage.html.includes('Thiết bị này chưa bật tải ngoại tuyến (bật trong Cài đặt khi có mạng).'));
  assert.ok(noProofPage.html.includes('Thử lại'));
  assert.ok(noProofPage.html.includes('Mật khẩu đăng nhập (đã dùng khi bật tải ngoại tuyến)'));
  assert.ok(noProofPage.html.includes('Thử kết nối lại'));
  assert.equal(/\bfetch\s*\(|XMLHttpRequest|\baction\s*=/.test(noProofPage.html), false, 'offline.html must never send password over network');

  noProofPage.retryOfflineBtn.onclick?.();
  assert.equal(noProofPage.reloads, 1, 'Thử lại button calls location.reload()');

  // UNLOCK without proof reports no_cache and displays distinct no-cache message.
  assert.deepEqual(await sw.sendMessage({ type: 'UNLOCK', password: 'any-password' }), { ok: false, reason: 'no_cache' });
  await noProofPage.submit('any-password');
  const noCacheMsg = noProofPage.statusEl.textContent;
  assert.ok(noCacheMsg.includes('chưa có bản tải'), `expected no-cache message, got: ${noCacheMsg}`);
  assert.equal(noCacheMsg.includes('Mật khẩu không đúng'), false, 'no-cache error must not blame password');
  assert.equal(noProofPage.reloads, 1);

  // 2) Device with /__offline_proof (enabled then locked): OFFLINE_STATUS is true;
  //    offline.html shows password form, keeps guidance hidden, and allows retry-connect reload.
  assert.deepEqual(await sw.sendMessage({ type: 'ENABLE', password: 'synthetic-offline-pass' }), { ok: true });
  await sw.sendMessage({ type: 'LOCK' });
  assert.deepEqual(await sw.sendMessage({ type: 'OFFLINE_STATUS' }), { ok: true, hasProof: true });

  const withProofPage = mountOfflinePage(sw);
  await withProofPage.flush();

  assert.equal(withProofPage.unlockForm.hidden, false, 'password form must be visible when proof exists');
  assert.equal(withProofPage.unlockPanel.hidden, false, 'unlock panel must be visible when proof exists');
  assert.equal(withProofPage.noCachePanel.hidden, true, 'no-cache panel must be hidden when proof exists');
  assert.equal(withProofPage.titleEl.textContent, 'Mở khóa ngoại tuyến');

  withProofPage.retryConnectBtn.onclick?.();
  assert.equal(withProofPage.reloads, 1, 'Thử kết nối lại button calls location.reload()');

  // 3) Wrong password vs no-cache produce distinct status messages; right password reloads.
  await withProofPage.submit('wrong-password');
  const wrongPasswordMsg = withProofPage.statusEl.textContent;
  assert.ok(wrongPasswordMsg.includes('Mật khẩu không đúng'), `expected wrong-password message, got: ${wrongPasswordMsg}`);
  assert.equal(wrongPasswordMsg.includes('chưa có bản tải'), false, 'wrong-password error must not say no cache');
  assert.notEqual(wrongPasswordMsg, noCacheMsg, 'wrong-password and no-cache messages must differ');
  assert.equal(withProofPage.reloads, 1);

  await withProofPage.submit('synthetic-offline-pass');
  assert.equal(withProofPage.reloads, 2, 'valid password unlocks and reloads');

  // If private cache is cleared while offline.html is open, submitting UNLOCK reports no_cache instead of wrong password.
  await sw.sendMessage({ type: 'CLEAR' });
  await withProofPage.submit('synthetic-offline-pass');
  assert.ok(withProofPage.statusEl.textContent.includes('chưa có bản tải'));
  assert.notEqual(withProofPage.statusEl.textContent, wrongPasswordMsg);
});
