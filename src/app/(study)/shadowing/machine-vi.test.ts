import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { handleMachineVi } from './machine-vi-handler.ts';
import { syntheticClip } from './clip-model.ts';
import { applyLibraryTranslations, dialogueFingerprint } from './machine-vi-library.ts';

test('library keeps English and existing Vietnamese and ignores stale machine translations', (t) => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'shadowing-vi-'));
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
  const file = path.join(directory, 'translations.json');
  const clip = {
    ...syntheticClip,
    segments: [
      { ...syntheticClip.segments[0]!, en: 'Context', vi: null },
      { ...syntheticClip.segments[1]!, en: 'More context', vi: 'Bản dịch sẵn có' },
    ],
  };
  const fingerprint = dialogueFingerprint(clip);
  const machine = { vi: 'Bản dịch mẫu', method: 'machine' };
  fs.writeFileSync(file, JSON.stringify({ [fingerprint + ':0']: machine, [fingerprint + ':1']: machine }));
  const [translated] = applyLibraryTranslations([clip], file);
  assert.deepEqual(translated!.segments[0], { ...clip.segments[0], ...machine });
  assert.equal(translated!.segments[1], clip.segments[1]);
  const changed = { ...clip, segments: [{ ...clip.segments[0]!, ja: 'Changed' }, clip.segments[1]!] };
  assert.equal(applyLibraryTranslations([changed], file)[0]!.segments[0]!.vi, null);
});

const lines = [{ ja: 'A', en: 'Context' }, { ja: 'B', vi: 'Bản dịch sẵn có' }, { ja: 'C', speaker: 'C' }];
const request = () => new Request('http://localhost/shadowing/machine-vi', {
  method: 'POST', headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify(lines.map((line) => ({ ...line, audio: 'excluded' }))),
});
const dependencies = {
  isAuthenticated: async () => true,
  sameOriginCheck: () => true,
  key: 'mock-key',
};
const unusedFetch: typeof fetch = async () => assert.fail('Provider must never be called');
const reply = (rows: unknown) => Response.json({
  candidates: [{ finishReason: 'STOP', content: { parts: [{ text: JSON.stringify(rows) }] } }],
});

test('missing key disables machine translation without calling Gemini', async () => {
  const response = await handleMachineVi(request(), {
    ...dependencies, ledgerFile: '', key: ' ', fetcher: unusedFetch,
  });
  assert.equal(response.status, 503);
  assert.match((await response.json()).error, /chưa cấu hình khóa Gemini/);
});

test('machine translation requires authentication and the configured origin', async () => {
  const deps = { ...dependencies, ledgerFile: '', fetcher: unusedFetch };
  assert.equal((await handleMachineVi(request(), { ...deps, isAuthenticated: async () => false })).status, 401);
  assert.equal((await handleMachineVi(request(), { ...deps, sameOriginCheck: () => false })).status, 403);
});

test('translation rejects both a short response and duplicate indices without returning any rows', async (t) => {
  for (const [index, rows] of [[{ index: 0, vi: 'A' }], [{ index: 0, vi: 'A' }, { index: 0, vi: 'C' }]].entries()) {
    const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'shadowing-vi-'));
    t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
    const response = await handleMachineVi(request(), {
      ...dependencies, ledgerFile: path.join(directory, `quota-${index}.json`),
      fetcher: async () => reply(rows),
    });
    assert.equal(response.status, 502);
    assert.deepEqual(await response.json(), { error: 'Số lượng hoặc chỉ số bản dịch không khớp với hội thoại.' });
  }
});

test('one text-only request uses the whole dialogue and keeps existing Vietnamese untouched', async (t) => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'shadowing-vi-'));
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
  let calls = 0;
  const response = await handleMachineVi(request(), {
    ...dependencies, ledgerFile: path.join(directory, 'quota.json'),
    fetcher: async (_url, options) => {
      calls++;
      const body = JSON.parse(String(options?.body));
      assert.deepEqual(body.contents[0].parts, [{ text: JSON.stringify({ lines, targets: [0, 2] }) }]);
      return reply([{ index: 2, vi: 'C' }, { index: 0, vi: 'A' }]);
    },
  });
  assert.equal(calls, 1);
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), {
    translations: [{ index: 0, vi: 'A', method: 'machine' }, { index: 2, vi: 'C', method: 'machine' }],
  });
});
