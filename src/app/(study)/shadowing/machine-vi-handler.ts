import { MAX_CLIP_SEGMENTS } from './clip-maker-model.ts';
import { machineTranslationAvailable, translateDialogue, type DialogueLine } from './machine-vi.ts';

const reply = (body: unknown, status = 200) =>
  Response.json(body, { status, headers: { 'Cache-Control': 'private, no-store' } });

export async function handleMachineVi(request: Request, deps: {
  isAuthenticated: () => Promise<boolean>;
  sameOriginCheck: (request: Request) => boolean;
  ledgerFile: string;
  key?: string;
  fetcher?: typeof fetch;
}) {
  if (!(await deps.isAuthenticated())) return reply({ error: 'Cần đăng nhập.' }, 401);
  if (!deps.sameOriginCheck(request)) return reply({ error: 'Nguồn yêu cầu không hợp lệ.' }, 403);
  if (!(deps.key === undefined ? machineTranslationAvailable() : deps.key.trim())) {
    return reply({ error: 'Máy chủ chưa cấu hình khóa Gemini.' }, 503);
  }

  let lines: DialogueLine[];
  try {
    if (request.headers.get('content-type')?.split(';')[0] !== 'application/json') throw new Error();
    const reader = request.body?.getReader();
    if (!reader) throw new Error();
    const chunks: Uint8Array[] = [];
    let size = 0;
    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        size += value.byteLength;
        if (size > 192 * 1024) {
          await reader.cancel();
          return reply({ error: 'Nội dung hội thoại quá lớn.' }, 413);
        }
        chunks.push(value);
      }
    } finally {
      reader.releaseLock();
    }
    const raw = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    if (!Array.isArray(raw) || !raw.length || raw.length > MAX_CLIP_SEGMENTS) throw new Error();
    lines = raw.map((line) => {
      if (!line || typeof line !== 'object') throw new Error();
      const { ja, en, vi, speaker } = line;
      if (typeof ja !== 'string' || !ja.trim() ||
        [ja, en, vi, speaker].some((value) => value != null && (typeof value !== 'string' || value.length > 400))) {
        throw new Error();
      }
      return { ja: ja.trim(), en: en?.trim(), vi: vi?.trim(), speaker: speaker?.trim() };
    });
  } catch {
    return reply({ error: 'Dữ liệu hội thoại không hợp lệ.' }, 400);
  }

  try {
    const targets = lines.flatMap((line, index) => line.vi ? [] : [index]);
    const translations = await translateDialogue(lines, targets, deps.ledgerFile, deps.fetcher, deps.key?.trim());
    return reply({ translations });
  } catch (error) {
    const mismatch = error instanceof Error && error.message === 'MACHINE_VI_MISMATCH';
    return reply({ error: mismatch ? 'Số lượng hoặc chỉ số bản dịch không khớp với hội thoại.' : 'Chưa thể dịch máy lúc này. Thử lại sau.' }, 502);
  }
}
