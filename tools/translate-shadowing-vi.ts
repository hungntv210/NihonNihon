import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { parseArgs } from 'node:util';
import { databasePath } from '../src/core/config.ts';
import { listShadowingClips } from '../src/app/(study)/shadowing/clips.ts';
import { dialogueFingerprint, readLibraryTranslations, translationPath } from '../src/app/(study)/shadowing/machine-vi-library.ts';
import { machineTranslationAvailable, translateDialogue } from '../src/app/(study)/shadowing/machine-vi.ts';
import { withStoreLock } from '../src/app/(study)/jlpt-daily/repository.ts';

async function main() {
  const { values } = parseArgs({ options: { 'dry-run': { type: 'boolean' }, db: { type: 'string' }, 'max-clips': { type: 'string' } } });
  const db = values.db ?? databasePath();
  const file = translationPath(db);
  const candidates = listShadowingClips(db).flatMap((clip) => {
    const targets = clip.segments.flatMap((line, index) => line.en?.trim() && !line.vi?.trim() ? [index] : []);
    return targets.length ? [{ clip, targets }] : [];
  });
  const sentences = candidates.reduce((sum, entry) => sum + entry.targets.length, 0);
  if (values['dry-run']) {
    console.log(JSON.stringify({ dryRun: true, clips: candidates.length, sentences }));
    return;
  }
  if (!sentences) {
    console.log(JSON.stringify({ clips: 0, sentences: 0 }));
    return;
  }
  if (!machineTranslationAvailable()) throw new Error('MACHINE_VI_UNAVAILABLE');
  const maxClips = Number(values['max-clips'] ?? '20');
  if (!Number.isInteger(maxClips) || maxClips < 1 || maxClips > 20) throw new Error('INVALID_BATCH_SIZE');
  const batch = candidates.slice(0, maxClips);
  const additions: ReturnType<typeof readLibraryTranslations> = {};
  for (const { clip, targets } of batch) {
    const lines = clip.segments.map(({ ja, en, vi, speaker }) => ({ ja, en, vi, speaker }));
    const translated = await translateDialogue(lines, targets, path.join(path.dirname(file), 'quota.json'));
    const fingerprint = dialogueFingerprint(clip);
    for (const { index, vi, method } of translated) additions[`${fingerprint}:${index}`] = { vi, method };
  }

  withStoreLock(path.join(path.dirname(file), 'publish'), () => {
    const temporary = file + '.' + randomUUID() + '.tmp';
    try {
      fs.writeFileSync(temporary, JSON.stringify({ ...additions, ...readLibraryTranslations(file) }), { flag: 'wx', mode: 0o600 });
      fs.renameSync(temporary, file);
    } finally {
      if (fs.existsSync(temporary)) fs.unlinkSync(temporary);
    }
  });
  console.log(JSON.stringify({ clips: batch.length, sentences: Object.keys(additions).length }));
}

try {
  await main();
} catch (error) {
  console.error(error instanceof Error && /^[A-Z0-9_]+$/.test(error.message) ? error.message : 'SHADOWING_TRANSLATION_FAILED');
  process.exitCode = 1;
}
