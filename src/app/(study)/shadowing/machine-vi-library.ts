import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import type { Clip } from './clip-model.ts';

export const translationPath = (dbFile: string) =>
  path.join(path.dirname(path.resolve(dbFile)), 'private', 'shadowing-vi', 'translations.json');

export function readLibraryTranslations(file: string): Record<string, { vi: string; method: 'machine' }> {
  if (!fs.existsSync(file)) return {};
  return JSON.parse(fs.readFileSync(file, 'utf8'));
}

export function dialogueFingerprint(clip: Clip): string {
  return createHash('sha256').update(JSON.stringify([clip.id,
    clip.segments.map(({ id, ja, en, speaker }) => [id, ja, en, speaker]),
  ])).digest('hex');
}

export function applyLibraryTranslations(clips: Clip[], file: string): Clip[] {
  const translations = readLibraryTranslations(file);
  if (!Object.keys(translations).length) return clips;
  return clips.map((clip) => {
    const fingerprint = dialogueFingerprint(clip);
    return {
      ...clip,
      segments: clip.segments.map((segment, index) => {
        const row = translations[`${fingerprint}:${index}`];
        return !segment.vi?.trim() && segment.en?.trim() && row?.method === 'machine' &&
          typeof row.vi === 'string' && row.vi.trim()
          ? { ...segment, vi: row.vi, method: row.method }
          : segment;
      }),
    };
  });
}
