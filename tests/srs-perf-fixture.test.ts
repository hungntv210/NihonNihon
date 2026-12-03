import test, { type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { DatabaseSync } from 'node:sqlite';
import { perfRoot, seedSrsPerf } from '../tools/seed-srs-perf.ts';
import { recordReview, session } from '../src/app/(study)/srs/repository.ts';
import { scheduler } from '../src/app/(study)/srs/model.ts';

function destination(t: TestContext) {
  fs.mkdirSync(perfRoot, { recursive: true });
  const directory = fs.mkdtempSync(path.join(perfRoot, 'test-'));
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
  return path.join(directory, 'srs.sqlite');
}

test('perf fixture supplies 100 overdue review cards and can finish 100 reviews in real 20-card sessions', async t => {
  const file = destination(t), now = new Date();
  const result = await seedSrsPerf(file, now, {});
  assert.equal(result.cards, 100);
  assert.deepEqual(result.kinds, { grammar: 27, kanji: 4, vocab: 69 });
  const engine = await scheduler();
  const db = new DatabaseSync(file);
  try {
    assert.equal(db.prepare('SELECT count(*) n FROM srs_cards WHERE due_at<=?').get(now.toISOString())?.n, 100);
    assert.equal(db.prepare('SELECT count(DISTINCT item_id) n FROM srs_cards').get()?.n, 100);
    assert.equal(db.prepare('SELECT count(*) n FROM srs_reviews').get()?.n, 0);
    assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(), []);
    assert.equal(session(db, engine, 'quick', now, { newCardsPerDay: 0 }).due, 73);
    const seen = new Set();
    for (let batch = 0; batch < 5; batch++) {
      const current = session(db, engine, 'full', now, { newCardsPerDay: 0 });
      assert.equal(current.due, 100 - batch * 20);
      assert.equal(current.unsupported, 0);
      assert.equal(current.cards.length, 20);
      for (const card of current.cards) {
        assert.ok(card.title && card.english);
        assert.ok(!seen.has(card.cardId));
        seen.add(card.cardId);
        await recordReview(file, { reviewId: randomUUID(), cardId: card.cardId, rating: 3, reviewedAt: now.toISOString(), baseUpdatedAt: card.updatedAt, elapsedMs: 500 }, now);
      }
    }
    assert.equal(seen.size, 100);
    assert.equal(session(db, engine, 'full', now, { newCardsPerDay: 0 }).due, 0);
  } finally { db.close(); }
});

test('perf seed refuses overwrite and concurrent publication leaves one complete fixture', async t => {
  const file = destination(t);
  const results = await Promise.allSettled([seedSrsPerf(file, new Date(), {}), seedSrsPerf(file, new Date(), {})]);
  assert.equal(results.filter(r => r.status === 'fulfilled').length, 1);
  const before = fs.readFileSync(file);
  await assert.rejects(seedSrsPerf(file, new Date(), {}), /already exists/);
  assert.deepEqual(fs.readFileSync(file), before);
});

test('perf seed refuses configured production DB, its directory, backups and paths outside perf', async t => {
  const file = destination(t);
  const env = { NIHON_DB_PATH: file, NIHON_BACKUP_DIR: path.join(perfRoot, 'configured-archive') };
  for (const target of [file, path.join(path.dirname(file), 'other.sqlite'), path.join(env.NIHON_BACKUP_DIR, 'new.sqlite')]) {
    await assert.rejects(seedSrsPerf(target, new Date(), env), /configured database\/backup/);
    assert.equal(fs.existsSync(target), false);
  }
  for (const target of ['', 'data/demo.sqlite', 'data/private/new.sqlite', 'data/backups/new.sqlite', path.join(perfRoot, '../escape.sqlite'), path.join(perfRoot, 'backups/new.sqlite')])
    await assert.rejects(seedSrsPerf(target, new Date(), {}), /Destination|Protected/);
  fs.writeFileSync(file, 'synthetic production sentinel');
  await assert.rejects(seedSrsPerf(file, new Date(), env), /configured database\/backup/);
  assert.equal(fs.readFileSync(file, 'utf8'), 'synthetic production sentinel');
});

test('perf seed rejects directory links before accessing their contents', async t => {
  const file = destination(t), directory = path.dirname(file);
  fs.mkdirSync('.tmp', { recursive: true });
  const outside = fs.mkdtempSync(path.resolve('.tmp/srs-perf-outside-'));
  t.after(() => fs.rmSync(outside, { recursive: true, force: true }));
  const link = path.join(directory, 'linked');
  fs.symlinkSync(outside, link, process.platform === 'win32' ? 'junction' : 'dir');
  await assert.rejects(seedSrsPerf(path.join(link, 'no.sqlite'), new Date(), {}), /traverse links/);
  assert.deepEqual(fs.readdirSync(outside), []);
  const alias = path.join(outside, 'production-alias');
  fs.symlinkSync(directory, alias, process.platform === 'win32' ? 'junction' : 'dir');
  await assert.rejects(seedSrsPerf(file, new Date(), { NIHON_DB_PATH: path.join(alias, 'production.sqlite') }), /configured database\/backup/);
  assert.equal(fs.existsSync(file), false);
});

test('perf output is gitignored and CLI requires an explicit destination', () => {
  assert.match(execFileSync('git', ['check-ignore', 'data/perf/srs-100.sqlite'], { encoding: 'utf8' }), /data\/perf\/srs-100.sqlite/);
  assert.throws(() => execFileSync(process.execPath, ['--import', 'tsx', 'tools/seed-srs-perf.ts'], { stdio: 'pipe' }),
    (error: unknown) => String((error as { stderr: Buffer }).stderr).includes('Usage: npm run data:srs-perf'));
});
