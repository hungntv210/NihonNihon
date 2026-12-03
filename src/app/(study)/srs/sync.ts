import type { ReviewEvent } from './model.ts';
import { acknowledge, pendingReviews } from './outbox.ts';
export async function syncReviews(events: ReviewEvent[], send: (event: ReviewEvent) => Promise<Response>, ack: (id: string) => Promise<void>) {
  const blocked = new Set<string>(), conflicts: ReviewEvent[] = [];
  let stopped: 'auth' | 'temporary' | null = null;
  for (const event of events) {
    if (blocked.has(event.cardId)) continue;
    const response = await send(event);
    if (response.redirected || response.status === 401) { stopped = 'auth';break; }
    if ([400,404,409].includes(response.status)) { blocked.add(event.cardId);conflicts.push(event);continue; }
    if (!response.ok) { stopped = 'temporary';break; }
    const receipt = await response.json();
    if (receipt.reviewId !== event.reviewId) throw Error('Receipt mismatch');
    await ack(event.reviewId);
  }
  return { conflicts, stopped };
}
let inFlight: Promise<{ conflicts: ReviewEvent[]; stopped: 'auth' | 'temporary' | null; pendingCount: number }> | null = null;
export function flushOutbox(send: (event: ReviewEvent) => Promise<Response> = event => fetch('/srs/review', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(event) })) {
  if (inFlight) return inFlight;
  inFlight = (async () => {
    try {
      const result = await syncReviews(await pendingReviews(), send, acknowledge);
      return { ...result, pendingCount: (await pendingReviews()).length };
    } finally { inFlight = null; }
  })();
  return inFlight;
}
