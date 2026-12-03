'use client';
import { useEffect, useState, type FormEvent } from 'react';
import { usePathname } from 'next/navigation';
const clearLocal=()=>{for(const k of Object.keys(localStorage))if(k.startsWith('nihon:srs:session:'))localStorage.removeItem(k);};
async function swMsg(data:unknown){const t=navigator.serviceWorker?.controller??(await navigator.serviceWorker?.ready)?.active;if(!t)return null;return new Promise<any>(r=>{const c=new MessageChannel(),id=setTimeout(()=>{c.port1.close();r(null);},10000);c.port1.onmessage=e=>{clearTimeout(id);c.port1.close();r(e.data);};t.postMessage(data,[c.port2]);});}
export function OfflineManager(){const pathname=usePathname();const [message,setMessage]=useState(''),[password,setPassword]=useState(''),[online,setOnline]=useState(true),[pending,setPending]=useState(0);
useEffect(()=>{let alive=true;const ask=(type:string)=>{if(pathname==='/srs')return;void swMsg({type}).then(d=>{if(alive&&typeof d?.pendingCount==='number')setPending(d.pendingCount);}).catch(()=>{});};
const onOnline=()=>{setOnline(true);ask('SYNC_OUTBOX');},onOffline=()=>{setOnline(false);ask('OUTBOX_COUNT');};
setOnline(navigator.onLine);ask(navigator.onLine?'SYNC_OUTBOX':'OUTBOX_COUNT');
const navigate=(e:MouseEvent)=>{const a=(e.target as Element|null)?.closest?.('a');if(!navigator.onLine&&a&&a.origin===location.origin&&!a.target&&!a.download){e.preventDefault();location.href=a.href;}};
const logout=(e:Event)=>{if((e.target as HTMLFormElement).action?.endsWith('/api/logout')){navigator.serviceWorker?.controller?.postMessage({type:'LOGOUT'});clearLocal();try{indexedDB.deleteDatabase('nihon-srs-outbox');}catch{}}};
document.addEventListener('click',navigate,true);document.addEventListener('submit',logout,true);window.addEventListener('online',onOnline);window.addEventListener('offline',onOffline);
if('serviceWorker' in navigator)void navigator.serviceWorker.register('/sw.js').catch(()=>setMessage('Chưa hỗ trợ ngoại tuyến.'));
return ()=>{alive=false;document.removeEventListener('submit',logout,true);document.removeEventListener('click',navigate,true);window.removeEventListener('online',onOnline);window.removeEventListener('offline',onOffline);};},[pathname]);
async function enable(event:FormEvent){event.preventDefault();try{const response=await fetch('/api/offline',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({password})});if(!response.ok||!(await response.json()).ok)throw Error();const ok=Boolean((await swMsg({type:'ENABLE',password}))?.ok);setPassword('');setMessage(ok?'Đã bật bản sao mã hóa. Mở trang cần học khi có mạng để tải.':'Mật khẩu không khớp bản cũ. Xóa rồi bật lại.');}catch{setPassword('');setMessage('Chưa bật được. Kiểm tra mật khẩu và mạng.');}}
const bar=pathname!=='/srs'&&(!online||pending>0)?<p role="status">{online?'Có mạng':'Đang offline'} · {pending} lượt chờ đồng bộ</p>:null;
if(pathname!=='/settings')return bar;
return <>{bar}<details className="settings-form"><summary>Tải trang để học ngoại tuyến</summary><p>Trang đã mở được lưu mã hóa trên máy. Khi mở ngoại tuyến, nhập mật khẩu để mở khóa.</p><form onSubmit={enable}><label>Mật khẩu đăng nhập<input type="password" autoComplete="current-password" required value={password} onChange={e=>setPassword(e.target.value)}/></label><button className="button">Bật tải ngoại tuyến</button></form><button className="button" onClick={()=>{navigator.serviceWorker.controller?.postMessage({type:'CLEAR'});clearLocal();setMessage('Đã xóa bản trang đã tải. Hàng chờ đồng bộ vẫn giữ.');}}>Xóa trang đã tải</button><small>Phiên SRS tạm lưu cục bộ trên máy này; không tự xóa lượt chờ đồng bộ.</small><p role="status">{message}</p></details></>;
}
