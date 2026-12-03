import type { ReviewEvent } from './model.ts';
const DB_NAME = 'nihon-srs-outbox';
async function withDb<T>(fn: (db: IDBDatabase) => Promise<T>): Promise<T> {
  const db = await new Promise<IDBDatabase>((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => req.result.createObjectStore('reviews', { keyPath: 'reviewId' });
    req.onsuccess = () => resolve(req.result);req.onerror = () => reject(req.error);
  });
  try { return await fn(db); } finally { db.close(); }
}
export const pendingReviews = (): Promise<ReviewEvent[]> => withDb(db => new Promise((resolve, reject) => {
  const req = db.transaction('reviews').objectStore('reviews').getAll();
  req.onsuccess = () => resolve(req.result.sort((a: ReviewEvent, b: ReviewEvent) => a.reviewedAt.localeCompare(b.reviewedAt)));
  req.onerror = () => reject(req.error);
}));
export const queueReview = (event: ReviewEvent) => withDb(db => new Promise<void>((resolve, reject) => {
  const tx = db.transaction('reviews', 'readwrite'), store = tx.objectStore('reviews'), req = store.get(event.reviewId);
  req.onsuccess = () => { if (!req.result) store.add(event);else if (JSON.stringify(req.result) !== JSON.stringify(event)) tx.abort(); };
  tx.oncomplete = () => resolve();tx.onabort = () => reject(tx.error ?? new Error('REVIEW_ID_REUSED'));tx.onerror = () => reject(tx.error);
}));
export const acknowledge = (reviewId: string) => withDb(db => new Promise<void>((resolve, reject) => {
  const tx = db.transaction('reviews', 'readwrite');
  tx.objectStore('reviews').delete(reviewId);
  tx.oncomplete = () => resolve();tx.onerror = tx.onabort = () => reject(tx.error);
}));
export function clearOutbox(): Promise<void> {
  if (typeof indexedDB === 'undefined') return Promise.resolve();
  return new Promise(resolve => { try { const req = indexedDB.deleteDatabase(DB_NAME);req.onsuccess = req.onerror = req.onblocked = () => resolve(); } catch { resolve(); } });
}
