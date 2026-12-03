'use client';
import { useEffect, useState, type FormEvent } from 'react';
import { usePathname } from 'next/navigation';
const clearLocal = () => { for (const k of Object.keys(localStorage)) if (k.startsWith('nihon:srs:session:')) localStorage.removeItem(k); };
async function swMsg(data: unknown) {
  const t = navigator.serviceWorker?.controller ?? (await navigator.serviceWorker?.ready)?.active;
  if (!t) return null;
  return new Promise<{ ok?: boolean; pendingCount?: number } | null>(r => {
    const c = new MessageChannel(), id = setTimeout(() => { c.port1.close(); r(null); }, 10000);
    c.port1.onmessage = e => { clearTimeout(id); c.port1.close(); r(e.data); };
    t.postMessage(data, [c.port2]);
  });
}
export async function runLogout(
  mode: 'start' | 'sync' | 'discard',
  current: number,
  send: (data: { type: string; dropOutbox?: boolean }) => Promise<{ ok?: boolean; pendingCount?: number } | null>,
  done: (dropOutbox: boolean) => void,
) {
  if (mode === 'start') {
    const n = (await send({ type: 'OUTBOX_COUNT' }).catch(() => null))?.pendingCount ?? 0;
    if (n > 0) return { pending: n, submitted: false, error: '' };
  } else if (mode === 'sync') {
    const r = await send({ type: 'SYNC_OUTBOX' }).catch(() => null), n = r?.pendingCount ?? current;
    if (!r?.ok || n > 0) return { pending: n, submitted: false, error: 'Chưa đồng bộ được.' };
  }
  const drop = mode === 'discard';
  await send({ type: 'LOGOUT', dropOutbox: drop }).catch(() => null);
  done(drop);
  return { pending: 0, submitted: true, error: '' };
}
export function OfflineManager() {
  const pathname = usePathname();
  const [message, setMessage] = useState(''), [password, setPassword] = useState(''), [online, setOnline] = useState(true), [pending, setPending] = useState(0);
  const [logoutForm, setLogoutForm] = useState<HTMLFormElement | null>(null), [busy, setBusy] = useState(false), [logoutErr, setLogoutErr] = useState('');
  const finish = (form: HTMLFormElement, drop: boolean) => { clearLocal(); if (drop) try { indexedDB.deleteDatabase('nihon-srs-outbox'); } catch {} form.submit(); };
  useEffect(() => {
    let alive = true;
    const ask = (type: string) => { if (pathname === '/srs') return; void swMsg({ type }).then(d => { if (alive && typeof d?.pendingCount === 'number') setPending(d.pendingCount); }).catch(() => {}); };
    const onOnline = () => { setOnline(true); ask('SYNC_OUTBOX'); }, onOffline = () => { setOnline(false); ask('OUTBOX_COUNT'); };
    setOnline(navigator.onLine); ask(navigator.onLine ? 'SYNC_OUTBOX' : 'OUTBOX_COUNT');
    const navigate = (e: MouseEvent) => { const a = (e.target as Element | null)?.closest?.('a'); if (!navigator.onLine && a && a.origin === location.origin && !a.target && !a.download) { e.preventDefault(); location.href = a.href; } };
    const logout = (e: Event) => {
      const form = e.target as HTMLFormElement;
      if (!form.action?.endsWith('/api/logout')) return;
      e.preventDefault();
      void runLogout('start', 0, swMsg, drop => finish(form, drop)).then(r => { if (alive && !r.submitted) { setPending(r.pending); setLogoutForm(form); setLogoutErr(''); } });
    };
    document.addEventListener('click', navigate, true); document.addEventListener('submit', logout, true); addEventListener('online', onOnline); addEventListener('offline', onOffline);
    if ('serviceWorker' in navigator) void navigator.serviceWorker.register('/sw.js').catch(() => setMessage('Không hỗ trợ offline.'));
    return () => { alive = false; document.removeEventListener('submit', logout, true); document.removeEventListener('click', navigate, true); removeEventListener('online', onOnline); removeEventListener('offline', onOffline); };
  }, [pathname]);
  async function resolveLogout(mode: 'sync' | 'discard') {
    if (!logoutForm || busy) return;
    setBusy(true); setLogoutErr('');
    const r = await runLogout(mode, pending, swMsg, drop => finish(logoutForm, drop));
    setPending(r.pending); setBusy(false);
    if (r.submitted) setLogoutForm(null); else setLogoutErr(r.error);
  }
  async function enable(event: FormEvent) {
    event.preventDefault();
    try {
      const response = await fetch('/api/offline', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ password }) });
      if (!response.ok || !(await response.json()).ok) throw Error();
      const ok = Boolean((await swMsg({ type: 'ENABLE', password }))?.ok);
      setPassword(''); setMessage(ok ? 'Đã bật bản sao mã hóa.' : 'Sai mật khẩu.');
    } catch { setPassword(''); setMessage('Chưa bật được.'); }
  }
  return <>{pathname !== '/srs' && (!online || pending > 0) && <p role="status">{online ? 'Có mạng' : 'Đang offline'} · {pending} lượt chờ đồng bộ</p>}{logoutForm && <div role="alert" className="settings-form"><p>Còn {pending} lượt ôn chưa đồng bộ</p>{logoutErr && <p>{logoutErr}</p>}<button className="button button-primary" type="button" disabled={busy} onClick={() => void resolveLogout('sync')}>Đồng bộ rồi đăng xuất</button><button className="button" type="button" disabled={busy} onClick={() => void resolveLogout('discard')}>Vẫn đăng xuất (bỏ {pending} lượt)</button></div>}{pathname === '/settings' && <details className="settings-form"><summary>Tải trang để học ngoại tuyến</summary><p>Trang đã mở được mã hóa trên máy.</p><form onSubmit={enable}><label>Mật khẩu đăng nhập<input type="password" autoComplete="current-password" required value={password} onChange={e => setPassword(e.target.value)} /></label><button className="button">Bật tải ngoại tuyến</button></form><button className="button" onClick={() => { void swMsg({ type: 'CLEAR' }); clearLocal(); setMessage('Đã xóa bản đã tải.'); }}>Xóa trang đã tải</button><small>Không tự xóa lượt chờ đồng bộ.</small><p role="status">{message}</p></details>}</>;
}
