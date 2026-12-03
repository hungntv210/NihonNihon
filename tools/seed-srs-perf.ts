import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { seedDemo } from './seed-demo.ts';
import { scheduler, VERSION } from '../src/app/(study)/srs/model.ts';

const root = fileURLToPath(new URL('../', import.meta.url));
export const perfRoot = path.join(root, 'data', 'perf');
const within = (parent: string, file: string) => {
  const relative = path.relative(parent, file);
  return relative === '' || (!relative.startsWith('..') && !path.isAbsolute(relative));
};
function physicalDirectory(directory: string): string {
  try { return fs.realpathSync(directory); }
  catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
    const parent = path.dirname(directory);
    if (parent === directory) throw error;
    return path.join(physicalDirectory(parent), path.basename(directory));
  }
}

type SeedEnvironment = { NIHON_DB_PATH?: string; NIHON_BACKUP_DIR?: string };
function checkDestination(file: string, env: SeedEnvironment) {
  if (!file?.trim()) throw Error('Destination required: data/perf/srs-100.sqlite');
  const target = path.resolve(file);
  // Confine all output, including staging, to this checkout's disposable perf area.
  if (!within(perfRoot, target) || target === perfRoot || !/\.sqlite$/i.test(target))
    throw Error('Destination must be a .sqlite file inside data/perf');
  if (path.relative(perfRoot, target).split(path.sep).some(p => /^(private|backups?|production)$/i.test(p)))
    throw Error('Protected database/backup directory');
  const protectedDirectories = [
    env.NIHON_DB_PATH && path.dirname(path.resolve(env.NIHON_DB_PATH)),
    env.NIHON_BACKUP_DIR && path.resolve(env.NIHON_BACKUP_DIR),
  ];
  for (const directory of protectedDirectories) {
    if (directory && (within(directory, target) || within(physicalDirectory(directory), target)))
      throw Error('Destination overlaps configured database/backup directory');
  }
  // Reject junctions/symlinks, even dangling ones; never follow them into real data.
  for (let current = target; within(root, current); current = path.dirname(current)) {
    try {
      if (fs.lstatSync(current).isSymbolicLink()) throw Error('Destination must not traverse links');
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
    }
    if (current === root) break;
  }
  if (fs.existsSync(target)) throw Error('Database already exists; refusing to overwrite it');
  return target;
}

export async function seedSrsPerf(file: string, now = new Date(), env: SeedEnvironment = process.env) {
  const target = checkDestination(file, env);
  const engine = await scheduler();
  fs.mkdirSync(path.dirname(target), { recursive: true });
  const staging = fs.mkdtempSync(path.join(path.dirname(target), '.srs-seed-'));
  const stagedFile = path.join(staging, 'fixture.sqlite');
  try {
    seedDemo(stagedFile);
    const db = new DatabaseSync(stagedFile);
    let count = 0;
    const kinds: Record<string, number> = {};
    try {
      db.exec('PRAGMA foreign_keys=ON; BEGIN IMMEDIATE');
      const items = db.prepare("SELECT * FROM content_items WHERE kind IN ('vocab','kanji','grammar') ORDER BY item_id").all();
      if (!items.some(item => item.kind === 'vocab' || item.kind === 'grammar')) throw Error('Public fixture needs vocab/grammar items');
      for (let copy = 0; count < 100; copy++) {
        for (const item of items) {
          const original = String(item.item_id), kind = String(item.kind);
          if (count >= 100) break;
          // kanji.character is unique in the shared schema; repeat only vocab/grammar.
          if (copy > 0 && kind === 'kanji') continue;
          const id = copy === 0 ? original : `perf:${copy}:${original}`;
          if (copy > 0) {
            db.prepare(`INSERT INTO content_items(item_id,kind,source_id,source_key,release_id,source_hash)
              VALUES(?,?,?,?,?,?)`).run(id, kind, String(item.source_id), `${item.source_key}:perf:${copy}`, String(item.release_id), String(item.source_hash));
            // Copy public fields verbatim; these extra item IDs are synthetic fixture copies.
            const columns = db.prepare(`PRAGMA table_info(${kind})`).all().map(c => String(c.name)).filter(c => c !== 'item_id');
            db.prepare(`INSERT INTO ${kind}(item_id,${columns.join(',')}) SELECT ?,${columns.join(',')} FROM ${kind} WHERE item_id=?`).run(id, original);
            db.prepare(`INSERT INTO item_sentences(item_id,sentence_id,position,source_id,release_id)
              SELECT ?,sentence_id,position,source_id,release_id FROM item_sentences WHERE item_id=?`).run(id, original);
          }
          const cardId = randomUUID();
          const lastReview = new Date(now.getTime() - 14 * 86400000);
          const memory = engine.review({ card: engine.newCard({ cardId, now: lastReview }), grade: 4, now: lastReview }).card;
          // All cards are overdue reviews, so the daily NEW-card cap cannot hide them.
          memory.dueAt = new Date(now.getTime() - 3600000 + count * 1000);
          db.prepare(`INSERT INTO srs_cards(card_id,item_id,card_type,state_json,scheduler_version,due_at,updated_at)
            VALUES(?,?,'recognition',?,?,?,?)`).run(cardId, id, JSON.stringify(memory), VERSION, memory.dueAt.toISOString(), lastReview.toISOString());
          count++;
          kinds[kind] = (kinds[kind] ?? 0) + 1;
        }
      }
      db.exec('COMMIT');
      if (db.prepare('PRAGMA foreign_key_check').all().length) throw Error('Fixture foreign-key violation');
    } finally {
      db.close();
    }
    // Recheck immediately before exclusive publication; concurrent seeders cannot overwrite.
    checkDestination(target, env);
    fs.copyFileSync(stagedFile, target, fs.constants.COPYFILE_EXCL);
    return { cards: count, kinds, dueBefore: now.toISOString() };
  } finally {
    fs.rmSync(staging, { recursive: true, force: true });
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    if (process.argv.length !== 3) throw Error('Usage: npm run data:srs-perf -- data/perf/srs-100.sqlite');
    console.log('Created synthetic OpenJLPT SRS perf fixture:', await seedSrsPerf(process.argv[2]));
  } catch (error) {
    console.error(error instanceof Error ? error.message : 'Could not create SRS perf fixture');
    process.exitCode = 1;
  }
}
