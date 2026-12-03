import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { createServer } from 'node:net';
import { randomBytes } from 'node:crypto';
import { chromium } from 'playwright';
import { seedDemo } from '../../../../tools/seed-demo.ts';
import { hashPassword } from '../../../core/session.ts';
import {updateProgress,readProgress} from '../today-roadmap/repository.ts';
import {localClock} from '../today-roadmap/model.ts';
import {practiceSessionKey} from './practice-store.ts';
import {SESSION_COOKIE} from '../../../core/session.ts';
import {youtubeFixture} from './youtube-fixture.ts';
import {seedPrivateClipFixture} from './private-fixture.ts';

const base = path.resolve(process.env.NIHON_BROWSER_FIXTURE_ROOT || '.tmp'); fs.mkdirSync(base, { recursive: true });
const directory = fs.mkdtempSync(path.join(base, 'shadowing-'));
const dbPath = path.join(directory, 'demo.sqlite'); seedDemo(dbPath);
const privateFixture=seedPrivateClipFixture(dbPath,directory);
const youtubeFile=path.join(directory,'youtube.json');fs.writeFileSync(youtubeFile,JSON.stringify(youtubeFixture));
const port = await new Promise<number>(resolve => {
  const server = createServer(); server.listen(0, '127.0.0.1', () => { const address = server.address(); assert.ok(address && typeof address !== 'string'); server.close(() => resolve(address.port)); });
});
const origin = `http://127.0.0.1:${port}`, password = randomBytes(24).toString('hex');
const child = spawn(process.execPath, ['node_modules/next/dist/bin/next', 'start', '--hostname', '127.0.0.1', '--port', String(port)], {
  env: { ...process.env, APP_ORIGIN: origin, NIHON_DB_PATH: dbPath, NIHON_YOUTUBE_CLIP_PATH: youtubeFile, NIHON_DB_ROLE: 'snapshot', NIHON_PASSWORD_HASH: hashPassword(password), SESSION_SECRET: randomBytes(32).toString('hex'), NIHON_SETTINGS_PATH: path.join(directory, 'settings.json'), NIHON_ROADMAP_PATH: path.join(directory, 'roadmap.json'), NIHON_LOOKUP_CONTEXT_PATH: path.join(directory, 'lookup-sentences.json'), NIHON_RECORDINGS_DIR: path.join(directory, 'recordings'), NIHON_BACKUP_DIR: path.join(directory, 'backups'), NODE_ENV: 'production', NEXT_TELEMETRY_DISABLED: '1', GEMINI_API_KEY: 'browser-fixture-key' }, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true,
});
let log = ''; child.stdout.on('data', data => log += data); child.stderr.on('data', data => log += data);
const chrome = process.env.CHROME_PATH ?? (process.platform === 'win32' ? 'C:/Program Files/Google/Chrome/Application/chrome.exe' : undefined);
let browser: Awaited<ReturnType<typeof chromium.launch>> | undefined;
let checks = 0;
try {
  let ready = false;
  for (let attempt = 0; attempt < 150; attempt++) {
    try { if ((await fetch(origin + '/robots.txt')).ok) { ready = true; break; } } catch { /* server booting */ }
    await new Promise(resolve => setTimeout(resolve, 200));
  }
  assert.ok(ready, log);
  console.log('shadowing: server ready; auth and media ranges');
  for (const route of ['/shadowing', '/shadowing/media']) assert.equal((await fetch(origin + route, { redirect: 'manual' })).status, 307);
  checks++;
  browser = await chromium.launch({ headless: true, ...(chrome && fs.existsSync(chrome) ? { executablePath: chrome } : { channel: 'chromium' }), args: ['--use-fake-device-for-media-stream', '--autoplay-policy=no-user-gesture-required'] });
  const context = await browser.newContext({ permissions: ['microphone'], viewport: { width: 1440, height: 1080 }, reducedMotion: 'reduce', serviceWorkers: 'block' });
  await context.addInitScript('globalThis.__name = (value) => value');
  const login = await context.request.post(origin + '/api/session', { headers: { origin }, form: { password }, maxRedirects: 0 });
  assert.equal(login.status(), 303);
  const partial = await context.request.get(origin + '/shadowing/media', { headers: { range: 'bytes=0-31' } });
  assert.equal(partial.headers()['content-length'],'32');assert.equal(partial.headers()['transfer-encoding'],undefined);
  assert.equal(partial.status(), 206); assert.equal((await partial.body()).length, 32); assert.match(partial.headers()['content-range'], /^bytes 0-31\//);
  assert.equal((await context.request.get(origin + '/shadowing/media', { headers: { range: 'bytes=999999999-' } })).status(), 416); checks++;
  const page = await context.newPage(), errors: string[] = [], outside: string[] = [];
  page.setDefaultTimeout(15000);
  page.on('pageerror', error => errors.push(error.message));
  page.on('request', request => { if (!request.url().startsWith(origin) && !request.url().startsWith('blob:')) outside.push(request.url()); });
  let embedReferer='';await page.route('https://www.youtube-nocookie.com/embed/**',route=>{embedReferer=route.request().headers()['referer'];return route.fulfill({contentType:'text/html',body:'<!doctype html><title>Synthetic player</title>'});});
  await page.route('https://www.youtube.com/iframe_api',route=>route.fulfill({contentType:'application/javascript',body:`window.YT={Player:function(element,options){let time=0,playing=false;const frame=element;const player={destroy(){frame.remove()},getCurrentTime(){if(playing)time+=.25;return time},pauseVideo(){playing=false;options.events.onStateChange({data:2})},playVideo(){playing=true;options.events.onStateChange({data:1})},seekTo(value){time=value},setPlaybackRate(){}};setTimeout(()=>options.events.onReady(),0);return player}};window.onYouTubeIframeAPIReady();`}));
  await page.goto(origin + '/shadowing');
  await page.getByRole('heading', { name: 'Shadowing', exact: true }).waitFor();
  await page.getByRole('button',{name:/YouTube tổng hợp/}).click();
  await page.getByText('Original synthetic fixture · Original synthetic fixture',{exact:true}).waitFor();
  assert.equal(await page.locator('iframe[src*="youtube"]').count(),0);assert.equal(outside.length,0);
  assert.match(await page.getByLabel('Phụ đề mẫu',{exact:true}).innerText(),/あいう。/);checks++;
  const embedded=page.waitForResponse(r=>r.url().startsWith('https://www.youtube-nocookie.com/embed/'));await page.getByRole('button',{name:'Mở trình phát YouTube',exact:true}).click();await embedded;
  try { await page.getByText('Trình phát YouTube đã sẵn sàng. Chọn câu hoặc phát cả clip.',{exact:true}).waitFor(); }
  catch(error) { console.error('YouTube player diagnostics:',await page.evaluate(()=>({hasController:Boolean(navigator.serviceWorker?.controller),ytDefined:Boolean((window as typeof window&{YT?:unknown}).YT),statuses:[...document.querySelectorAll('[role=status]')].map(x=>x.textContent),iframes:document.querySelectorAll('iframe').length,iframeSrc:document.querySelector('iframe')?.getAttribute('src')??null})),{outside,errors});throw error; }
  assert.equal(await page.locator('iframe').count(),1);assert.equal(await page.locator('iframe').getAttribute('referrerpolicy'),'strict-origin-when-cross-origin');assert.equal(embedReferer,origin+'/');
  assert.equal(outside.length,2);assert.ok(outside.includes('https://www.youtube.com/iframe_api'));assert.ok(outside.some(url=>url.startsWith('https://www.youtube-nocookie.com/embed/testVideo01?')));outside.length=0;
  await page.getByRole('button',{name:'Nghe lại đoạn',exact:true}).click();await page.getByText(/Đã phát 1 lượt/).waitFor();assert.equal(await page.locator('[aria-current="true"][data-active="true"]').count(),0);checks++;
  await page.getByLabel('Kho clip').getByRole('button').first().click();
  await page.getByText('Bản thử tương tác · không phải tư liệu luyện nói', { exact: true }).waitFor();
  await page.waitForFunction(() => document.querySelector('video')!.readyState >= 2);
  assert.ok(await page.locator('video').evaluate(media => (media as HTMLVideoElement).duration >= 8.9 && (media as HTMLVideoElement).duration <= 9.1)); checks++;
  const demoDuration=await page.locator('video').evaluate(media=>(media as HTMLVideoElement).duration);
  console.log('shadowing: native clip playback and loops');
  await page.getByLabel('Tốc độ', { exact: true }).selectOption('1.25');
  await page.getByRole('button', { name: 'Phát cả clip', exact: true }).click();
  await page.waitForFunction(() => document.querySelector('video')!.currentTime > 0.3);
  assert.equal(await page.locator('video').evaluate(media => (media as HTMLVideoElement).playbackRate), 1.25);
  await page.getByRole('button', { name: 'Tạm dừng', exact: true }).click();
  assert.ok(await page.locator('video').evaluate(media => (media as HTMLVideoElement).paused)); checks++;
  await page.getByRole('button', { name: /Câu 2.*3.0–6.0s/ }).click();
  await page.getByLabel('Lặp đoạn', { exact: true }).selectOption('3');
  await page.getByRole('button', { name: 'Nghe lại đoạn', exact: true }).click();
  await page.getByText(/Đã phát 3 lượt/).waitFor({ timeout: 20000 });
  assert.ok(await page.locator('video').evaluate(media => { const video = media as HTMLVideoElement; return video.paused && video.currentTime >= 5.9 && video.currentTime < 6.5; })); checks++;
  await page.getByLabel('Lặp đoạn', { exact: true }).selectOption('0');
  await page.getByRole('button', { name: 'Nghe lại đoạn', exact: true }).click();
  await page.getByText(/Đã phát 1 lượt/).waitFor();
  assert.ok(await page.locator('video').evaluate(media => !(media as HTMLVideoElement).paused));
  await page.getByRole('button', { name: 'Tạm dừng', exact: true }).click(); checks++;
  await page.getByLabel('Phụ đề', { exact: true }).selectOption('ja');
  assert.equal(await page.getByLabel('Phụ đề mẫu', { exact: true }).locator('[lang=vi]').count(), 0);
  await page.getByLabel('Phụ đề', { exact: true }).selectOption('vi');
  assert.equal(await page.getByLabel('Phụ đề mẫu', { exact: true }).locator('[lang=ja]').count(), 0);
  await page.getByLabel('Phụ đề', { exact: true }).selectOption('off');
  await page.getByText('Đã ẩn phụ đề', { exact: true }).waitFor(); checks++;
  console.log('shadowing: native microphone, replay, download, cleanup');
  // Inspect actual native tracks and blob revocations rather than mocking MediaRecorder.
  await page.evaluate(() => {
    const state = window as typeof window & { shadowTracks: MediaStreamTrack[]; shadowRevoked: string[] };
    state.shadowTracks = []; state.shadowRevoked = [];
    const get = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
    navigator.mediaDevices.getUserMedia = async constraints => { try { const stream = await get(constraints); state.shadowTracks.push(...stream.getTracks()); return stream; } catch(error) { (state as typeof state & { shadowMediaError:string }).shadowMediaError=String(error);throw error; } };
    const revoke = URL.revokeObjectURL.bind(URL);
    URL.revokeObjectURL = url => { state.shadowRevoked.push(url); revoke(url); };
  });
  await page.getByRole('button', { name: 'Ghi âm câu 2', exact: true }).click();
  try { await page.getByRole('button', { name: 'Dừng ghi âm', exact: true }).waitFor(); }
  catch(error) { console.error('Native microphone diagnostics:',await page.evaluate(()=>({status:[...document.querySelectorAll('[role=status]')].map(x=>x.textContent),captureError:(window as typeof window & {shadowMediaError?:string}).shadowMediaError,recorder:typeof MediaRecorder,formats:['audio/webm;codecs=opus','audio/mp4','audio/webm'].map(type=>({type,supported:typeof MediaRecorder!=='undefined'&&MediaRecorder.isTypeSupported(type)}))})));throw error; }
  await page.waitForTimeout(1100);
  await page.getByRole('button', { name: 'Dừng ghi âm', exact: true }).click();
  await page.getByRole('link', { name: 'Tải bản ghi', exact: true }).waitFor();
  assert.ok(await page.evaluate(() => (window as typeof window & { shadowTracks: MediaStreamTrack[] }).shadowTracks.every(track => track.readyState === 'ended')));
  const audio = page.getByLabel('Nghe lại giọng của bạn', { exact: true });
  await audio.evaluate(async media => { await (media as HTMLAudioElement).play(); });
  await page.waitForFunction(() => document.querySelector('audio')!.currentTime > 0.1);
  const downloadPromise = page.waitForEvent('download'); await page.getByRole('link', { name: 'Tải bản ghi' }).click(); const download = await downloadPromise;
  assert.match(download.suggestedFilename(), /^shadowing-demo-cau-2\.(webm|m4a)$/); checks++;
  await page.getByRole('button', { name: 'Ghi âm câu 2', exact: true }).click(); await page.getByRole('button', { name: 'Dừng ghi âm' }).waitFor(); await page.waitForTimeout(500); await page.getByRole('button', { name: 'Dừng ghi âm' }).click();
  await page.getByRole('link', { name: 'Tải bản ghi' }).waitFor();
  assert.equal(await page.evaluate(() => (window as typeof window & { shadowRevoked: string[] }).shadowRevoked.length), 1);
  await page.getByRole('button', { name: 'Xóa bản ghi', exact: true }).click();
  assert.equal(await page.evaluate(() => (window as typeof window & { shadowRevoked: string[] }).shadowRevoked.length), 2); checks++;
  const cdp = await context.newCDPSession(page);
  const { targetInfo: { browserContextId } } = await cdp.send('Target.getTargetInfo');
  await cdp.send('Browser.setPermission', { permission: { name: 'microphone' }, setting: 'denied', origin, browserContextId });
  await page.getByRole('button', { name: 'Ghi âm câu 2', exact: true }).click();
  await page.getByRole('status').filter({ hasText: 'Chưa có quyền micro' }).waitFor(); checks++;
  await cdp.send('Browser.setPermission', { permission: { name: 'microphone' }, setting: 'granted', origin, browserContextId });
  await page.setViewportSize({ width: 390, height: 844 }); await page.evaluate(() => document.fonts.ready);
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  fs.mkdirSync('data/reports', { recursive: true }); await page.screenshot({ path: 'data/reports/shadowing-mobile.png', fullPage: true });
  await page.setViewportSize({ width: 1440, height: 1080 }); await page.screenshot({ path: 'data/reports/shadowing-desktop.png', fullPage: true }); checks++;
  console.log('shadowing: synthetic private clip, kana, speaker and authenticated byte range');
  const clipUrl='/shadowing/media?clip='+encodeURIComponent(privateFixture.id);
  assert.equal((await fetch(origin+clipUrl,{redirect:'manual'})).status,307);
  const privateBytes=await context.request.get(origin+clipUrl,{headers:{range:'bytes=0-31'}});assert.equal(privateBytes.status(),206);assert.equal((await privateBytes.body()).length,32);assert.equal(privateBytes.headers()['content-length'],'32');assert.equal(privateBytes.headers()['transfer-encoding'],undefined);for(const range of ['bytes=0-1','bytes=0-']){const r=await context.request.get(origin+clipUrl,{headers:{range}});assert.equal(r.status(),206);assert.equal(Number(r.headers()['content-length']),(await r.body()).length);assert.match(r.headers()['content-range'],/^bytes 0-/);assert.equal(r.headers()['transfer-encoding'],undefined);}const full=await context.request.get(origin+clipUrl);assert.equal(full.status(),200);assert.equal(Number(full.headers()['content-length']),(await full.body()).length);assert.equal((await context.request.get(origin+clipUrl,{headers:{range:'bytes=999999999-'}})).status(),416);checks++;
  await page.getByRole('button',{name:/Clip riêng tổng hợp/}).click();
  await page.waitForFunction(()=>document.querySelector('video')!.readyState>=2);
  assert.equal(await page.getByLabel('Phụ đề',{exact:true}).inputValue(),'kana');assert.match(await page.getByLabel('Phụ đề mẫu',{exact:true}).innerText(),/先生.*あ。/s);checks++;
  const privateDuration=await page.locator('video').evaluate(m=>(m as HTMLVideoElement).duration);
  assert.ok(Math.abs(privateDuration-2*demoDuration)<0.001);assert.ok(privateDuration>=privateFixture.metadata.clip_end_ms/1000);
  await page.getByRole('button',{name:'Phát cả clip',exact:true}).click();
  await page.locator('video').evaluate(m=>{(m as HTMLVideoElement).currentTime=4.1;});
  await page.waitForFunction(()=>document.querySelector('video')!.currentTime>=10&&document.querySelector('video')!.currentTime<11);
  await page.locator('video').evaluate(m=>{(m as HTMLVideoElement).currentTime=17.8;});
  await page.waitForFunction(()=>document.querySelector('video')!.paused&&Math.abs(document.querySelector('video')!.currentTime-17.5)<0.05);
  await page.locator('video').evaluate(m=>{(m as HTMLVideoElement).currentTime=0;});await page.waitForFunction(()=>Math.abs(document.querySelector('video')!.currentTime-0.5)<0.05);checks++;
  await page.getByRole('button',{name:/Câu 2.*2.5–4.0s/}).click();await page.getByLabel('Tốc độ',{exact:true}).selectOption('1');await page.getByLabel('Lặp đoạn',{exact:true}).selectOption('1');await page.getByRole('button',{name:'Nghe lại đoạn',exact:true}).click();
  await page.waitForFunction(()=>Boolean(document.querySelector('[aria-current="true"][data-active="true"]')));await page.getByText(/Đã phát 1 lượt/).waitFor();assert.ok(await page.locator('video').evaluate(m=>(m as HTMLVideoElement).paused));checks++;
  await page.getByLabel('Tốc độ',{exact:true}).selectOption('0.75');assert.equal(await page.locator('video').evaluate(m=>(m as HTMLVideoElement).playbackRate),0.75);
  // Delay recorder onstop: the metadata must use stop time, not callback arrival.
  const recordingDurations:number[]=[];page.on('request',r=>{if(r.method()==='POST'&&r.url().endsWith('/shadowing/progress')){const b=r.postDataJSON();if(b.recording)recordingDurations.push(b.recording.duration_ms);}});
  await page.evaluate(()=>{const original=MediaRecorder.prototype.stop;MediaRecorder.prototype.stop=function(){const handler=this.onstop;if(handler)this.onstop=event=>{setTimeout(()=>handler.call(this,event),700);};original.call(this);};});
  for(const index of [0,1]){await page.getByRole('button',{name:new RegExp(`Câu ${index+1}.*${index?'2.5–4.0':'1.0–2.5'}s`)}).click();await page.getByRole('button',{name:`Ghi âm câu ${index+1}`,exact:true}).click();await page.getByRole('button',{name:'Dừng ghi âm',exact:true}).waitFor();await page.waitForTimeout(450);await page.getByRole('button',{name:'Dừng ghi âm',exact:true}).click();await page.getByRole('link',{name:'Tải bản ghi',exact:true}).waitFor();}
  await page.getByText(/Đã ghi 2\/6 câu/).waitFor();checks++;
  await page.waitForTimeout(5200);assert.ok(recordingDurations.length>=2);assert.ok(recordingDurations.every(ms=>ms<1050),'delayed onstop inflated short recordings');const shortStatus=await context.request.get(origin+'/shadowing/progress');assert.equal((await shortStatus.json()).clips[privateFixture.id].recorded,0);checks++;
  // React unmount while recording must release the actual microphone track.
  await page.getByRole('button', { name: 'Ghi âm câu 2' }).click(); await page.getByRole('button', { name: 'Dừng ghi âm' }).waitFor();
  await page.getByRole('link', { name: 'Hôm nay', exact: true }).first().click();
  await page.waitForURL(origin + '/today-roadmap');
  await page.waitForFunction(() => (window as typeof window & { shadowTracks: MediaStreamTrack[] }).shadowTracks.every(track => track.readyState === 'ended'));
  assert.ok(await page.evaluate(() => (window as typeof window & { shadowTracks: MediaStreamTrack[] }).shadowTracks.every(track => track.readyState === 'ended'))); checks++;
  // Original synthetic fixture + controllable Safari-like media, no private footage.
  await page.goto(origin+'/shadowing');await page.getByRole('button',{name:/Clip riêng tổng hợp/}).click();
  await page.locator('video').evaluate(media=>{const v=media as HTMLVideoElement;v.pause();const fake={time:16,pending:0,seeking:false,paused:true,writes:0,gesture:false};Object.defineProperties(v,{currentTime:{configurable:true,get:()=>fake.time,set:(n:number)=>{fake.writes++;if(fake.writes>15)throw Error('seek loop');fake.pending=n;fake.seeking=true;v.dispatchEvent(new Event('seeking'));v.dispatchEvent(new Event('timeupdate'));}},seeking:{configurable:true,get:()=>fake.seeking},paused:{configurable:true,get:()=>fake.paused}});v.play=()=>{fake.gesture=navigator.userActivation.isActive;fake.paused=false;v.dispatchEvent(new Event('play'));v.dispatchEvent(new Event('timeupdate'));return Promise.resolve();};v.pause=()=>{fake.paused=true;v.dispatchEvent(new Event('pause'));};Object.assign(window,{safariMedia:fake});});
  await page.getByRole('button',{name:'Phát cả clip',exact:true}).click();
  await page.evaluate(()=>{const f=(window as any).safariMedia,v=document.querySelector('video')!;if(!f.gesture||f.writes!==1)throw Error('play lost user gesture or sought during seeking');f.time=f.pending-.142;f.seeking=false;v.dispatchEvent(new Event('seeked'));for(let i=0;i<10;i++)v.dispatchEvent(new Event('timeupdate'));if(f.writes!==1||f.paused)throw Error('keyframe seek feedback loop');f.time=17.51;v.dispatchEvent(new Event('timeupdate'));if(!f.paused)throw Error('whole clip failed to stop');});checks++;
  await page.getByRole('button',{name:/Câu 1.*1.0–2.5s/}).click();
  await page.evaluate(()=>{const f=(window as any).safariMedia,v=document.querySelector('video')!;const writes=f.writes;v.dispatchEvent(new Event('loadedmetadata'));if(f.writes!==writes)throw Error('metadata overwrote pending sentence');f.time=f.pending-.142;f.seeking=false;v.dispatchEvent(new Event('seeked'));v.dispatchEvent(new Event('loadedmetadata'));if(f.writes!==writes)throw Error('metadata overwrote selected sentence');});
  await page.getByRole('button',{name:'Nghe lại đoạn',exact:true}).click();
  await page.evaluate(()=>{const f=(window as any).safariMedia,v=document.querySelector('video')!;f.time=16;for(let i=0;i<5;i++)v.dispatchEvent(new Event('timeupdate'));});await page.getByText(/Đã phát 0 lượt/).waitFor();
  await page.evaluate(()=>{const f=(window as any).safariMedia,v=document.querySelector('video')!;f.time=f.pending-.142;f.seeking=false;v.dispatchEvent(new Event('seeked'));f.time=1.2;v.dispatchEvent(new Event('timeupdate'));f.time=2.48;v.dispatchEvent(new Event('timeupdate'));});await page.getByText(/Đã phát 1 lượt/).waitFor();assert.equal(await page.locator('video').evaluate(v=>(v as HTMLVideoElement).paused),true);checks++;
  fs.rmSync(youtubeFile);await page.goto(origin+'/shadowing');assert.equal(await page.getByRole('button',{name:/YouTube tổng hợp/}).count(),0);await page.getByRole('heading',{name:'Shadowing',exact:true}).waitFor();checks++;
  // Seed only synthetic metadata at14m59s; production has no accelerated-clock or bypass endpoint.
  const authCookie=(await context.cookies()).find(c=>c.name===SESSION_COOKIE)!;const practiceKey=practiceSessionKey(authCookie.value),date=localClock(new Date()).date,progressFile=path.join(directory,'roadmap.json');
  await page.goto(origin+'/today-roadmap');
  updateProgress(progressFile,p=>{p.shadow=p.shadow.filter(s=>s.date!==date);p.shadowSessions??={};p.shadowSessions[practiceKey+':'+date]={practiceMs:899000,lastAt:Date.now(),clients:{},recordings:{[privateFixture.id]:Object.fromEntries(privateFixture.metadata.segments.map(s=>[s.id,Math.ceil((s.end_ms-s.start_ms)*.7)]))}};return p;});
  const bodies:Record<string,unknown>[]=[];page.on('request',r=>{if(r.method()==='POST'&&r.url().endsWith('/shadowing/progress'))bodies.push(r.postDataJSON());});
  const forbidden=await context.request.post(origin+'/shadowing/progress',{headers:{origin:'https://untrusted.invalid'},data:{client_id:randomBytes(18).toString('hex'),seq:0,active_ms:0}});assert.equal(forbidden.status(),403);
  const audioRejected=await context.request.post(origin+'/shadowing/progress',{headers:{origin},data:{client_id:'11111111-1111-4111-8111-111111111111',seq:0,active_ms:0,audio:'forbidden'}});assert.equal(audioRejected.status(),400);
  await page.goto(origin+'/shadowing');await page.getByRole('button',{name:/Clip riêng tổng hợp/}).click();await page.getByRole('button',{name:'Phát cả clip',exact:true}).click();await page.getByText('Đã ghi nhận buổi shadowing hôm nay.',{exact:true}).waitFor();
  const saved=readProgress(progressFile);assert.equal(saved.shadow.filter(s=>s.date===date).length,1);assert.equal(saved.shadow.find(s=>s.date===date)!.method,'automatic');assert.ok(bodies.length>0);for(const body of bodies)assert.ok(Object.keys(body).every(k=>['client_id','seq','active_ms','recording'].includes(k)));checks++;
  await page.reload();await page.getByRole('button',{name:/Clip riêng tổng hợp/}).click();await page.getByText('Đã ghi nhận buổi shadowing hôm nay.',{exact:true}).waitFor();assert.equal(readProgress(progressFile).shadow.filter(s=>s.date===date).length,1);
  const other=await browser.newContext();await other.request.post(origin+'/api/session',{headers:{origin},form:{password},maxRedirects:0});const separate=await other.request.get(origin+'/shadowing/progress');assert.equal((await separate.json()).practiceMs,0);await other.close();
  await page.goto(origin+'/today-roadmap');const count=new Set(saved.shadow.filter(s=>s.kind==='regular').map(s=>s.date)).size;await page.getByText('Shadowing tuần này · '+count+'/2',{exact:true}).waitFor();checks++;
  // Deep-link, 1.2x speed, desktop shortcuts and SRS card creation/deduplication.
  await page.goto(origin+'/shadowing?clip='+encodeURIComponent(privateFixture.id)+'&segment=2');
  await page.getByText(/Câu 2 · Đã phát 0 lượt/).waitFor();
  await page.getByLabel('Tốc độ',{exact:true}).selectOption('1.2');
  assert.equal(await page.locator('video').evaluate(m=>(m as HTMLVideoElement).playbackRate),1.2);
  await page.getByLabel('Tốc độ',{exact:true}).focus();
  await page.keyboard.press('l');
  assert.equal(await page.getByLabel('Lặp đoạn',{exact:true}).inputValue(),'1');
  await page.getByRole('heading',{name:'Shadowing',exact:true}).click();
  await page.keyboard.press('ArrowRight');await page.getByText(/Câu 3 · Đã phát 0 lượt/).waitFor();
  await page.keyboard.press('ArrowLeft');await page.getByText(/Câu 2 · Đã phát 0 lượt/).waitFor();
  await page.keyboard.press('l');assert.equal(await page.getByLabel('Lặp đoạn',{exact:true}).inputValue(),'0');
  await page.keyboard.press('L');assert.equal(await page.getByLabel('Lặp đoạn',{exact:true}).inputValue(),'1');
  await page.getByRole('button',{name:'Thêm câu vào SRS',exact:true}).click();
  await page.getByRole('status').filter({hasText:'Đã thêm câu vào thẻ ôn SRS.'}).waitFor();
  await page.getByRole('button',{name:'Thêm câu vào SRS',exact:true}).click();
  await page.getByRole('status').filter({hasText:'Câu này đã có trong thẻ ôn.'}).waitFor();
  await page.goto(origin+'/shadowing?clip=invalid-id&segment=999');
  await page.getByText(/Câu 1 · Đã phát 0 lượt/).waitFor();checks++;
  // In-place lookup popup: auth gate, click word in subtitle, focus trap, Esc close, save with original sentence only on click, mobile 390px no overflow.
  const unauthLookup = await fetch(origin + '/api/common-tools/lookup?q=' + encodeURIComponent('日'));
  assert.equal(unauthLookup.status, 401); assert.equal(unauthLookup.headers.get('set-cookie'), null);
  const lookupMiss = await context.request.get(origin + '/api/common-tools/lookup?q=' + encodeURIComponent('あいうえおかきく'));
  assert.equal(lookupMiss.status(), 200); assert.equal((await lookupMiss.json()).found, false);
  await page.goto(origin + '/shadowing?clip=demo&segment=2');
  await page.getByText(/Câu 2 · Đã phát 0 lượt/).waitFor();
  const wordButton = page.getByLabel('Phụ đề mẫu', { exact: true }).getByRole('button', { name: 'Tra từ 今日', exact: true });
  await wordButton.click();
  const dialog = page.getByRole('dialog');
  await dialog.waitFor();
  assert.equal(await dialog.getAttribute('aria-modal'), 'true');
  await dialog.getByText('Bản Anh · OpenJLPT', { exact: true }).waitFor();
  await dialog.getByText('今日はいい天気ですね。', { exact: true }).waitFor();
  assert.equal(fs.existsSync(path.join(directory, 'lookup-sentences.json')), false);
  for (let i = 0; i < 6; i++) {
    await page.keyboard.press('Tab');
    assert.equal(await page.evaluate(() => Boolean(document.querySelector('[role=dialog]')?.contains(document.activeElement))), true);
  }
  await dialog.getByRole('button', { name: 'Thêm vào ôn', exact: true }).click();
  await dialog.getByRole('status').filter({ hasText: 'Đã thêm vào ôn kèm câu gốc.' }).waitFor();
  assert.ok(fs.existsSync(path.join(directory, 'lookup-sentences.json')));
  assert.match(fs.readFileSync(path.join(directory, 'lookup-sentences.json'), 'utf8'), /今日はいい天気ですね。/);
  await page.setViewportSize({ width: 390, height: 844 });
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await page.setViewportSize({ width: 1440, height: 1080 });
  await page.keyboard.press('Escape');
  assert.equal(await page.getByRole('dialog').count(), 0);
  assert.equal(await wordButton.evaluate((el) => document.activeElement === el), true);
  await wordButton.click(); await dialog.waitFor();
  await page.locator('[data-lookup-backdrop]').click({ position: { x: 4, y: 4 } });
  assert.equal(await page.getByRole('dialog').count(), 0); checks++;
  // Practice history & pinned best recording: auth gate, record -> pin -> replay -> reload persistence -> unpin.
  const unauthHistory = await fetch(origin + '/api/shadowing/history');
  assert.equal(unauthHistory.status, 401);
  assert.equal(unauthHistory.headers.get('cache-control'), 'private, no-store');
  assert.equal(unauthHistory.headers.get('set-cookie'), null);
  await page.getByRole('button', { name: 'Ghi âm câu 2', exact: true }).click();
  await page.getByRole('button', { name: 'Dừng ghi âm', exact: true }).waitFor();
  await page.waitForTimeout(700);
  await page.getByRole('button', { name: 'Dừng ghi âm', exact: true }).click();
  await page.getByRole('button', { name: 'Ghim bản ghi tốt nhất', exact: true }).click();
  await page.getByRole('status').filter({ hasText: 'Đã ghim bản ghi tốt nhất cho câu 2.' }).waitFor();
  const pinnedAudio = page.getByLabel('Nghe lại bản ghi đã ghim', { exact: true });
  await pinnedAudio.waitFor();
  const pinnedSrc = await pinnedAudio.getAttribute('src');
  assert.ok(pinnedSrc && pinnedSrc.startsWith('/api/shadowing/history?audio='));
  const pinnedFetch = await context.request.get(origin + pinnedSrc);
  assert.equal(pinnedFetch.status(), 200);
  assert.equal(pinnedFetch.headers()['cache-control'], 'private, no-store');
  assert.ok((await pinnedFetch.body()).length > 0);
  await page.reload();
  await page.getByText('Bản ghi tốt nhất · Câu 2', { exact: true }).waitFor();
  await page.getByLabel('Các lượt luyện gần nhất', { exact: true }).waitFor();
  await page.getByRole('button', { name: 'Bỏ ghim', exact: true }).click();
  await page.getByRole('status').filter({ hasText: 'Đã bỏ ghim bản ghi câu 2.' }).waitFor();
  assert.equal(await page.getByLabel('Nghe lại bản ghi đã ghim', { exact: true }).count(), 0); checks++;
  // Whole-clip recording, overlaid waveform comparison, and alternating playback (original -> user -> next sentence).
  const consoleErrors: string[] = [];
  page.on('console', (msg) => { if (msg.type() === 'error') consoleErrors.push(msg.text()); });
  await page.getByLabel('Tốc độ', { exact: true }).selectOption('1.25');
  await page.getByRole('button', { name: 'Ghi âm cả clip', exact: true }).click();
  await page.getByRole('button', { name: 'Dừng ghi âm', exact: true }).waitFor();
  await page.waitForTimeout(650);
  await page.getByRole('button', { name: 'Dừng ghi âm', exact: true }).click();
  await page.getByLabel('Nghe lại bản ghi cả clip', { exact: true }).waitFor();
  await page.waitForFunction(() => {
    const boxes = [...document.querySelectorAll('[data-waveform-compare]')];
    return boxes.length === 1 && boxes.every((b) => b.querySelectorAll('[data-wave="original"]').length === 64 && b.querySelectorAll('[data-wave="user"]').length === 64);
  });
  const wholeDownloadPromise = page.waitForEvent('download');
  await page.getByRole('link', { name: 'Tải file cả clip', exact: true }).click();
  const wholeDownload = await wholeDownloadPromise;
  assert.match(wholeDownload.suggestedFilename(), /^shadowing-demo-ca-clip\.(webm|m4a)$/);
  await page.getByRole('button', { name: /Câu 1.*0.0–3.0s/ }).click();
  await page.getByRole('button', { name: 'Ghi âm câu 1', exact: true }).click();
  await page.getByRole('button', { name: 'Dừng ghi âm', exact: true }).waitFor();
  await page.waitForTimeout(650);
  await page.getByRole('button', { name: 'Dừng ghi âm', exact: true }).click();
  await page.getByRole('button', { name: /Câu 2.*3.0–6.0s/ }).click();
  await page.getByRole('button', { name: 'Ghi âm câu 2', exact: true }).click();
  await page.getByRole('button', { name: 'Dừng ghi âm', exact: true }).waitFor();
  await page.waitForTimeout(650);
  await page.getByRole('button', { name: 'Dừng ghi âm', exact: true }).click();
  await page.waitForFunction(() => {
    const boxes = [...document.querySelectorAll('[data-waveform-compare]')];
    return boxes.length === 2 && boxes.every((b) => b.querySelectorAll('[data-wave="original"]').length === 64 && b.querySelectorAll('[data-wave="user"]').length === 64);
  });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.evaluate(() => document.fonts.ready);
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await page.screenshot({ path: 'data/reports/shadowing-compare-mobile-390.png', fullPage: true });
  await page.setViewportSize({ width: 1440, height: 1080 });
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await page.screenshot({ path: 'data/reports/shadowing-compare-desktop-1440.png', fullPage: true });
  await page.getByRole('button', { name: 'Phát xen kẽ', exact: true }).click();
  await page.locator('[data-alternating-state="playing"]').filter({ hasText: 'Câu 1 — câu gốc' }).waitFor();
  await page.getByRole('button', { name: 'Tạm dừng xen kẽ', exact: true }).click();
  await page.locator('[data-alternating-state="paused"]').waitFor();
  await page.getByRole('button', { name: 'Tiếp tục xen kẽ', exact: true }).click();
  await page.locator('[data-alternating-state="playing"]').waitFor();
  await page.locator('[data-alternating-state="playing"]').filter({ hasText: 'Câu 1 — giọng của bạn' }).waitFor();
  await page.locator('[data-alternating-state="playing"]').filter({ hasText: 'Câu 2 — câu gốc' }).waitFor();
  await page.getByRole('status').filter({ hasText: 'Đã phát xong chuỗi xen kẽ: câu gốc → giọng của bạn.' }).waitFor();
  await page.getByRole('button', { name: 'Xóa ghi âm cả clip', exact: true }).click();
  assert.equal(await page.getByLabel('Nghe lại bản ghi cả clip', { exact: true }).count(), 0);
  // Clip maker + offline auto-meta: auth gates, file upload + waveform + SRT + offline furigana/tags/week + user edits + save/persist/reload, YouTube link + auto-split without download.
  const unauthClips = await fetch(origin + '/api/shadowing/clips');
  assert.equal(unauthClips.status, 401);
  assert.equal(unauthClips.headers.get('cache-control'), 'private, no-store');
  assert.equal(unauthClips.headers.get('set-cookie'), null);
  const unauthAnalyze = await fetch(origin + '/api/shadowing/clips/analyze', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ sentences: ['今日はいい天気ですね。'] }),
  });
  assert.equal(unauthAnalyze.status, 401);
  assert.equal(unauthAnalyze.headers.get('cache-control'), 'private, no-store');
  assert.equal(unauthAnalyze.headers.get('set-cookie'), null);
  await page.getByRole('button', { name: '+ Tạo clip mới', exact: true }).click();
  const maker = page.locator('[data-clip-maker]');
  await maker.waitFor();
  assert.equal(await maker.getByRole('button', { name: /Whisper/i }).count(), 0);
  await maker.getByLabel('Tiêu đề clip', { exact: true }).fill('Clip tải lên thử nghiệm');
  await maker.locator('input[type="file"]').first().setInputFiles(path.resolve('src/app/(study)/shadowing/demo.webm'));
  await page.waitForFunction(() => { const svg = document.querySelector('[data-maker-waveform][data-wave-decoded="true"]'); const v = document.querySelector<HTMLVideoElement>('[data-clip-maker] video'); return Boolean(svg && svg.querySelectorAll('[data-maker-wave-bar]').length === 96 && v && Number.isFinite(v.duration) && v.duration >= 5); });
  await maker.getByLabel('Hoặc dán nội dung .srt / .ass', { exact: true }).fill('1\n00:00:00,000 --> 00:00:04,000\n学生は本を見ます。\n\n2\n00:00:04,500 --> 00:00:08,500\n今日はいい天気ですね。');
  await maker.getByRole('button', { name: 'Áp dụng phụ đề .srt/.ass', exact: true }).click();
  await maker.locator('[data-maker-segment="1"]').waitFor();
  // Verify offline auto-meta and the separate, mocked machine translation action.
  await maker.locator('[data-maker-ruby-preview="0"] ruby rt').first().waitFor();
  assert.equal(await maker.getByLabel('Furigana câu 1', { exact: true }).inputValue(), '{学生|がくせい}は{本|ほん}を{見|み}ます。');
  assert.equal(await maker.getByLabel('Furigana câu 2', { exact: true }).inputValue(), '{今日|きょう}はいい{天気|てんき}ですね。');
  await maker.locator('[data-maker-tag="N5"]').waitFor();
  assert.ok(Number(await maker.getByLabel('Tuần lộ trình', { exact: true }).inputValue()) >= 1);
  assert.match(await maker.locator('[data-maker-auto-status]').innerText(), /xử lý offline/);
  let translationRequests = 0;
  await page.route('**/shadowing/machine-vi', async (route) => {
    translationRequests++;
    assert.equal(route.request().method(), 'POST');
    assert.deepEqual(route.request().postDataJSON().map((line: Record<string, unknown>) => Object.keys(line).sort()),
      [['ja', 'speaker', 'vi'], ['ja', 'speaker', 'vi']]);
    await route.fulfill({ json: { translations: [
      { index: 0, vi: 'Bản dịch mẫu 1', method: 'machine' },
      { index: 1, vi: 'Bản dịch mẫu 2', method: 'machine' },
    ] } });
  });
  const firstDraft = maker.locator('[data-maker-segment="0"]');
  const secondDraft = maker.locator('[data-maker-segment="1"]');
  await maker.getByRole('button', { name: 'Dịch máy tiếng Việt', exact: true }).click();
  await firstDraft.getByText('Dịch máy', { exact: true }).waitFor();
  await secondDraft.getByText('Dịch máy', { exact: true }).waitFor();
  assert.equal(translationRequests, 1);
  await secondDraft.getByLabel('Tiếng Việt (tùy chọn)', { exact: true }).fill('Bản dịch đã sửa');
  assert.equal(await secondDraft.getByText('Dịch máy', { exact: true }).count(), 0);
  assert.equal(await firstDraft.getByText('Dịch máy', { exact: true }).count(), 1);
  // User edits furigana, deletes an auto tag, adds custom tag, and changes roadmap week before saving
  await maker.getByLabel('Furigana câu 2', { exact: true }).fill('{今日|こんにち}はいい{天気|てんき}ですね。');
  assert.match(await maker.locator('[data-maker-ruby-preview="1"]').innerText(), /こんにち/);
  if (await maker.getByRole('button', { name: 'Xóa tag trợ từ', exact: true }).count() > 0) {
    await maker.getByRole('button', { name: 'Xóa tag trợ từ', exact: true }).click();
    assert.equal(await maker.locator('[data-maker-tag="trợ từ"]').count(), 0);
  }
  await maker.getByLabel('Thêm tag mới', { exact: true }).fill('tự gắn');
  await maker.getByRole('button', { name: '+ Thêm tag', exact: true }).click();
  await maker.locator('[data-maker-tag="tự gắn"]').waitFor();
  await maker.getByLabel('Tuần lộ trình', { exact: true }).selectOption('5');
  await maker.getByLabel('Mốc kết thúc câu 1', { exact: true }).fill('3.8');
  await maker.locator('[data-maker-segment="0"]').getByRole('button', { name: 'Nghe thử câu', exact: true }).click();
  await page.waitForTimeout(250);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.evaluate(() => document.fonts.ready);
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await page.screenshot({ path: 'data/reports/shadowing-clip-maker-mobile-390.png', fullPage: true });
  await firstDraft.screenshot({ path: 'data/reports/shadowing-machine-vi-390.png' });
  await page.setViewportSize({ width: 1440, height: 1080 });
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await page.screenshot({ path: 'data/reports/shadowing-clip-maker-desktop-1440.png', fullPage: true });
  await maker.getByRole('button', { name: 'Lưu clip vào kho', exact: true }).click();
  const savedCard = page.getByLabel('Kho clip').getByRole('button', { name: /Clip tải lên thử nghiệm/ });
  await savedCard.waitFor();
  assert.match(await savedCard.innerText(), /Tuần 5/);
  assert.match(await savedCard.innerText(), /tự gắn/);
  await page.getByLabel('Phụ đề mẫu', { exact: true }).locator('ruby rt').first().waitFor();
  assert.match(await page.getByLabel('Phụ đề mẫu', { exact: true }).innerText(), /がくせい/);
  const captions = page.getByLabel('Phụ đề mẫu', { exact: true });
  const subtitleMode = page.getByLabel('Phụ đề', { exact: true });
  await subtitleMode.selectOption('both');
  await captions.getByText('Dịch máy', { exact: true }).waitFor();
  await subtitleMode.selectOption('ja');
  assert.equal(await captions.getByText('Dịch máy', { exact: true }).count(), 0);
  assert.equal(await captions.locator('[lang=vi]').count(), 0);
  await subtitleMode.selectOption('off');
  await captions.getByText('Đã ẩn phụ đề', { exact: true }).waitFor();
  assert.equal(await captions.locator('[lang=vi]').count(), 0);
  await subtitleMode.selectOption('both');
  await page.waitForFunction(() => Boolean(document.querySelector('video')?.getAttribute('src')?.includes('user-clip%3A')));
  const uploadedSrc = await page.locator('video').getAttribute('src');
  assert.ok(uploadedSrc && uploadedSrc.startsWith('/shadowing/media?clip=user-clip%3A'));
  const uploadedRange = await context.request.get(origin + uploadedSrc, { headers: { range: 'bytes=0-31' } });
  assert.equal(uploadedRange.status(), 206);
  assert.equal((await uploadedRange.body()).length, 32);
  // Reload and verify edited furigana, tags, and roadmap week persisted
  await page.reload();
  const reloadedCard = page.getByLabel('Kho clip').getByRole('button', { name: /Clip tải lên thử nghiệm/ });
  await reloadedCard.waitFor();
  assert.match(await reloadedCard.innerText(), /Tuần 5/);
  assert.match(await reloadedCard.innerText(), /tự gắn/);
  await reloadedCard.click();
  await page.getByLabel('Phụ đề mẫu', { exact: true }).locator('ruby rt').first().waitFor();
  await captions.getByText('Dịch máy', { exact: true }).waitFor();
  await page.getByRole('button', { name: /Câu 2.*4.5–8.5s/ }).click();
  await captions.getByText('Bản dịch đã sửa', { exact: true }).waitFor();
  assert.equal(await captions.getByText('Dịch máy', { exact: true }).count(), 0);
  assert.match(await page.getByLabel('Phụ đề mẫu', { exact: true }).innerText(), /こんにち/);
  await page.getByRole('button', { name: '+ Tạo clip mới', exact: true }).click();
  await maker.waitFor();
  await maker.getByRole('tab', { name: 'Dán link YouTube', exact: true }).click();
  await maker.getByLabel('Tiêu đề clip', { exact: true }).fill('Clip YouTube thử nghiệm');
  await maker.getByLabel('Dán link YouTube hoặc ID 11 ký tự', { exact: true }).fill('https://www.youtube.com/watch?v=makerYt0001&t=5s');
  await maker.getByLabel('Hoặc dán văn bản tiếng Nhật để tự chia câu theo 。！？', { exact: true }).fill('はじめまして。よろしくおねがいします！');
  await maker.getByRole('button', { name: 'Chia câu tự động (。！？)', exact: true }).click();
  await maker.locator('[data-maker-segment="1"]').waitFor();
  await maker.getByRole('button', { name: 'Lưu clip vào kho', exact: true }).click();
  await page.getByLabel('Kho clip').getByRole('button', { name: /Clip YouTube thử nghiệm/ }).waitFor();
  assert.equal(await page.locator('iframe[src*="youtube"]').count(), 0);
  assert.equal(fs.readdirSync(path.join(directory, 'private', 'shadowing-media')).length, 1);
  checks++;
  assert.deepEqual(consoleErrors, []); checks++;
  assert.deepEqual(errors, []); assert.deepEqual(outside, []); checks++;
  const result = { status: 'PASS', passed: checks, total: checks, media: 'public synthetic canvas + tones only; six private-fixture kana/speakers, no Erin in CI', microphone: 'native MediaRecorder with Chrome fake device; real hardware not verified', noExternalRequests: true };
  fs.writeFileSync('data/reports/shadowing-check.json', JSON.stringify(result, null, 2)); console.log(JSON.stringify(result));
} finally {
  await browser?.close(); child.kill();
  await new Promise<void>(resolve => { if (child.exitCode !== null) resolve(); else child.once('exit', () => resolve()); });
  assert.equal(path.dirname(directory), base); fs.rmSync(directory, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 });
}
