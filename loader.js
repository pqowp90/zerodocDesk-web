'use strict';
(() => {
const $ = (s) => document.querySelector(s);
const load = (k) => { try { return localStorage.getItem(k); } catch { return null; } };
const store = (k, v) => { try { v == null ? localStorage.removeItem(k) : localStorage.setItem(k, v); } catch {} };
const HEX = /^[0-9a-f]{64}$/;
const CACHE = 'zd-webui';
const standalone = matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
const iOS = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const ACCOUNTS = (load('zd-accounts') || 'https://accounts.zerodoc.kr').replace(/\/+$/, '');
const boot = {
hash: '',
desk: null,
installPrompt: null,
sock: null,
pending: [],
forget(pub) {
saveDesks(desks().filter((d) => d.pub !== pub));
try { if (JSON.parse(load('zd-desk') || 'null')?.pub === pub) store('zd-desk', null); } catch {}
},
onWebui: null,
openTab: null,
};
addEventListener('beforeinstallprompt', (e) => {
e.preventDefault();
boot.installPrompt = e;
toFrame({ zd: 'install', on: true });
});
addEventListener('appinstalled', () => { boot.installPrompt = null; toFrame({ zd: 'install', on: false }); });
if ('serviceWorker' in navigator && isSecureContext) {
navigator.serviceWorker.register('sw.js').catch(() => {});
navigator.serviceWorker.addEventListener('message', (e) => {
const m = e.data;
if (m && m.t === 'zd-open' && typeof m.desk === 'string') openFrom(m.desk, Number.isInteger(m.tab) ? m.tab : null);
});
navigator.serviceWorker.startMessages();
}
function desks() {
let list = [];
try { list = JSON.parse(load('zd-desks') || '[]'); } catch {}
if (!Array.isArray(list)) list = [];
if (!list.length) {
try {
const d = JSON.parse(load('zd-desk') || 'null');
if (d && d.pub) list = [{ pub: d.pub, url: d.url, name: 'DeskDoc' }];
} catch {}
}
return list.filter((d) => d && HEX.test(d.pub) && typeof d.url === 'string');
}
function saveDesks(list) { store('zd-desks', JSON.stringify(list)); }
function useDesk(d) {
saveDesks([d, ...desks().filter((x) => x.pub !== d.pub)]);
store('zd-desk', JSON.stringify({ pub: d.pub, url: d.url }));
try { sessionStorage.setItem('zd-picked', d.pub); } catch {}
}
function screen({ msg, pick = false, paste = false, retry = false, other = false, ask = false }) {
$('#msg').textContent = msg;
$('#pick').hidden = !pick;
$('#acct').hidden = !pick || !$('#acct').childElementCount;
$('#ask').hidden = !ask;
$('#paste').hidden = !paste;
$('#retry').hidden = !retry;
$('#other').hidden = !other;
$('#acts').hidden = !(retry || other);
}
function unpaired(err) {
const help = '데스크탑 앱의 [설정] → [리모트] → "새 기기 연결 QR"을 이 기기로 찍거나, 아래에서 제로독 계정의 PC를 골라 주세요';
if (!standalone) { pick([], err ? `${err}\n\n${help}` : help); return; }
const how = iOS
? 'Safari에서 짝을 맺었다면 Safari의 [설정] → [화면] → "홈 화면 앱으로 연결 옮기기"로 복사한 링크를 붙여넣어 주세요.\n처음이라면 데스크탑 QR을 카메라로 찍어 Safari에서 먼저 짝을 맺거나, 아래에서 제로독 계정의 PC를 골라 주세요.'
: '데스크탑 QR을 카메라로 찍거나, 복사한 연결 링크를 붙여넣거나, 아래에서 제로독 계정의 PC를 골라 주세요.';
pick([], err ? `${err}\n\n${how}` : how, true);
}
let acct;
async function fetchAccount() {
try {
const r = await fetch(`${ACCOUNTS}/api/desks`, { credentials: 'include', cache: 'no-store' });
if (r.status === 401) return (acct = null);
if (!r.ok) return (acct = undefined);
const v = await r.json();
if (!Array.isArray(v.desks) || typeof v.rv !== 'string' || typeof v.token !== 'string') return (acct = undefined);
acct = { ...v, at: Date.now() };
const named = desks().map((d) => {
const a = v.desks.find((x) => x.room === d.pub);
return a ? { ...d, name: a.name } : d;
});
saveDesks(named);
return acct;
} catch {
return (acct = undefined);
}
}
function button(label, sub, onclick) {
const b = Object.assign(document.createElement('button'), { type: 'button' });
b.append(label);
if (sub) b.append(Object.assign(document.createElement('small'), { textContent: sub }));
b.onclick = onclick;
return b;
}
function pick(list, msg, paste = false) {
const box = $('#pick');
const draw = () => {
box.textContent = '';
for (const d of list) box.append(button(d.name, d.pub.slice(0, 8), () => go(d)));
const more = $('#acct');
more.textContent = '';
if (acct) {
for (const a of acct.desks.filter((a) => !list.some((d) => d.pub === a.room))) {
more.append(button(a.name, `${a.app} · 처음 한 번 허용받고 연결`, () => askScreen(a)));
}
more.append(Object.assign(document.createElement('small'), { textContent: `제로독 계정: ${acct.email}` }));
} else if (acct === null) {
more.append(button('제로독 계정으로 내 PC 찾기', '같은 계정으로 로그인한 PC가 목록에 나와요', () => { location.href = `${ACCOUNTS}/desks/login`; }));
}
more.hidden = !more.childElementCount;
};
draw();
screen({ msg: msg || '어느 PC에 연결할까요?', pick: true, paste });
const shown = ++picking;
fetchAccount().then(() => { if (shown === picking && !$('#pick').hidden) draw(); });
}
let picking = 0;
async function freshAccount() {
if (!acct || Date.now() - acct.at > 10 * 60 * 1000) await fetchAccount();
if (!acct) throw new Error('제로독 계정 로그인이 끝났어요. 다시 로그인해 주세요.');
return acct;
}
function askScreen(a) {
const gen = ++attempt;
const ctl = new AbortController();
const show = (msg, code, failed = false) => {
if (gen !== attempt) return;
screen({ msg, ask: true });
$('#code').textContent = code;
$('#ask-again').hidden = !failed;
};
$('#ask-again').onclick = () => askScreen(a);
$('#ask-cancel').onclick = () => { ctl.abort(); attempt++; pick(desks()); };
show(`${a.name}에 연결 요청을 보내는 중…`, '');
(async () => {
let rv;
try {
const proof = await freshAccount();
rv = proof.rv;
await ZDP2P.askPair(a.room, rv, proof.token, (code) => show(`${a.name} 화면이나 이미 연결된 기기에서 허용을 눌러 주세요.\n그 화면에 이 번호가 보이는지 확인하세요.`, code), ctl.signal);
} catch (err) {
show(`${a.name}: ${err.message}`, '', true);
return;
}
if (gen !== attempt) return;
useDesk({ pub: a.room, url: rv, name: a.name });
go(desks()[0]);
})();
}
$('#other').onclick = () => { attempt++; boot.sock?.close(); pick(desks()); };
$('#paste').onsubmit = async (e) => {
e.preventDefault();
let p;
try { p = new URLSearchParams(new URL($('#paste input').value.trim()).hash.slice(1)); } catch { p = new URLSearchParams(); }
const err = await pairWith(p);
if (err) unpaired(err);
else go(desks()[0]);
};
async function pairWith(p) {
const d = p.get('d');
const s = p.get('s');
const k = p.get('k');
const url = p.get('u') || '';
if (!d || !HEX.test(d) || !(s || k) || (k && !HEX.test(k)) || !/^wss?:\/\/./.test(url)) return '링크가 올바르지 않아요';
const name = p.get('n') || desks().find((x) => x.pub === d)?.name || 'DeskDoc';
if (k) {
store('zd-sk', k);
} else {
screen({ msg: `${name}와 짝을 맺는 중…` });
try {
if (!(await ZDP2P.pair(d, url, s))) return 'QR이 만료됐거나 이미 사용됐어요. 데스크탑에서 새 QR을 만들어 주세요.';
} catch (e) {
return e.message;
}
}
useDesk({ pub: d, url, name });
return '';
}
async function readCache(pub, hash) {
if (!hash) return null;
try {
const r = await (await caches.open(CACHE)).match(`__webui/${pub}/${hash}`);
return r ? await r.json() : null;
} catch {
return null;
}
}
async function writeCache(pub, hash, files) {
try {
const c = await caches.open(CACHE);
await c.put(`__webui/${pub}/${hash}`, new Response(JSON.stringify(files), { headers: { 'content-type': 'application/json' } }));
const keep = new Set(desks().map((d) => `${d.pub}/${load(`zd-webui-${d.pub}`)}`).concat(`${pub}/${hash}`));
for (const r of await c.keys()) if (!keep.has(r.url.split('/__webui/')[1])) await c.delete(r);
} catch {}
}
const UI = 'zdui:';
const mine = (k) => /^(zd-sk|zd-desks?|zd-accounts|zd-token|zd-webui-.*|zd-ice-.*|zdui.*)$/.test(k);
function screenStore() {
const out = {};
try {
if (!localStorage.getItem('zdui-moved')) {
for (let i = 0; i < localStorage.length; i++) {
const k = localStorage.key(i);
if (k && !mine(k) && localStorage.getItem(UI + k) === null) localStorage.setItem(UI + k, localStorage.getItem(k));
}
localStorage.setItem('zdui-moved', '1');
}
for (let i = 0; i < localStorage.length; i++) {
const k = localStorage.key(i);
if (k && k.startsWith(UI)) out[k.slice(UI.length)] = localStorage.getItem(k);
}
} catch {}
return out;
}
function screenWrite(k, v) {
if (typeof k !== 'string' || !k || k.length > 200 || (v !== null && typeof v !== 'string')) return;
if (k === 'zd-desk' || k === 'zd-sk') return;
store(UI + k, v);
if (k === 'zd-theme') store('zd-theme', v);
}
function receiver(done) {
const parts = new Map();
return (m) => {
if (typeof m.hash !== 'string') return;
if (m.same) return done(m.hash, null);
if (m.done) {
const files = Object.create(null);
for (const [p, a] of parts) files[p] = a.join('');
return done(m.hash, files);
}
if (typeof m.path !== 'string' || typeof m.d !== 'string') return;
if (!parts.has(m.path)) parts.set(m.path, []);
parts.get(m.path).push(m.d);
};
}
const hex = (u) => Array.from(u, (b) => b.toString(16).padStart(2, '0')).join('');
let port = null;
let toPort = [];
const socks = new Map();
function toFrame(m, transfer) {
if (port) port.postMessage(m, transfer || []);
else if (toPort) toPort.push([m, transfer]);
}
function adopt(id, s, d) {
const c = { s, acked: 0, timer: 0 };
socks.set(id, c);
const at = () => performance.timeOrigin + performance.now();
const out = (m) => toFrame(Object.assign(m, { zd: 's', id }), m.d instanceof ArrayBuffer ? [m.d] : null);
s.onopen = () => out({ e: 'open' });
s.onstatus = (st) => out({ e: 'status', s: st });
s.onmessage = (ev) => out({ e: 'msg', d: ev.data, at: at() });
s.onclose = (ev) => {
clearTimeout(c.timer);
socks.delete(id);
const err = s.lastError ? { message: s.lastError.message, denied: !!s.lastError.denied, final: !!s.lastError.final } : null;
if (err && err.denied) boot.forget(d.pub);
out({ e: 'close', reason: (ev && ev.reason) || '', err });
};
return c;
}
function reportBuffered(id, c) {
if (c.timer) return;
c.timer = setTimeout(() => {
c.timer = 0;
const n = c.s.bufferedAmount || 0;
toFrame({ zd: 's', id, e: 'buf', n, acked: c.acked });
if (n > 0) reportBuffered(id, c);
}, 30);
}
function startScreen(files, d, sock) {
return new Promise((resolve, reject) => {
const nonce = hex(crypto.getRandomValues(new Uint8Array(16)));
const f = document.createElement('iframe');
f.id = 'screen';
f.setAttribute('sandbox', 'allow-scripts allow-forms allow-popups allow-popups-to-escape-sandbox allow-downloads');
f.setAttribute('allow', 'clipboard-read; clipboard-write; fullscreen; autoplay');
f.title = d.name;
f.src = `frame.html#n=${nonce}`;
let loads = 0;
f.addEventListener('load', () => {
if (++loads > 1 && !leaving) reloadForFrame();
});
const first = sock && sock.readyState === 1 ? sock : null;
if (first) {
adopt(0, first, d);
for (const ev of boot.pending.splice(0)) toFrame({ zd: 's', id: 0, e: 'msg', d: ev.data, at: performance.timeOrigin + performance.now() });
}
boot.sock = null;
const onReady = (e) => {
if (e.source !== f.contentWindow || !e.data) return;
if (e.data.zd === 'pick') return pickAgain();
if (e.data.zd !== 'ready' || e.data.n !== nonce || port) return;
const ch = new MessageChannel();
port = ch.port1;
port.onmessage = (ev) => fromFrame(ev.data, d, { resolve, reject });
f.contentWindow.postMessage({
zd: 'init',
files,
store: screenStore(),
desk: { pub: d.pub, url: d.url, name: d.name },
hash: boot.hash,
openTab: boot.openTab,
open: !!first,
perm: typeof Notification === 'undefined' ? '' : Notification.permission,
push: canPush(),
install: !!boot.installPrompt,
standalone,
hist: frameState(),
}, '*', [ch.port2]);
boot.openTab = null;
for (const [m, t] of toPort.splice(0)) port.postMessage(m.at ? Object.assign(m, { at: 0 }) : m, t || []);
toPort = null;
};
addEventListener('message', onReady);
document.body.classList.add('running');
document.querySelector('meta[name=viewport]')?.setAttribute('content',
'width=device-width, initial-scale=1, maximum-scale=1, viewport-fit=cover, interactive-widget=resizes-content');
document.body.append(f);
fit();
});
}
const frameState = () => (history.state && typeof history.state === 'object' && 'zdFrame' in history.state ? history.state.zdFrame : null);
addEventListener('popstate', () => { if (!window.ZDPAGE.popped() && port) toFrame({ zd: 'pop', state: frameState() }); });
function reloadForFrame() {
const KEY = 'zd-frame-reloads';
const now = Date.now();
let times = [];
try { times = JSON.parse(sessionStorage.getItem(KEY) || '[]').filter((t) => Number.isFinite(t) && now - t < 60000); } catch {}
if (times.length >= 2) {
try { sessionStorage.removeItem(KEY); } catch {}
for (const c of socks.values()) { try { c.s.close(); } catch {} }
$('#screen')?.remove();
document.body.classList.remove('running');
const again = Object.assign(document.createElement('button'), { type: 'button', textContent: '다시 불러오기' });
again.onclick = () => location.reload();
$('#boot').replaceChildren(Object.assign(document.createElement('p'), { textContent: '화면이 자꾸 다시 열려서 멈췄어요.' }), again);
return;
}
times.push(now);
try { sessionStorage.setItem(KEY, JSON.stringify(times)); } catch {}
location.reload();
}
let leaving = false;
function pickAgain() {
leaving = true;
location.replace(`${location.pathname}?pick`);
}
let frameInsets = null;
let frameKb = false;
function fit() {
const f = $('#screen');
if (!f) return;
const probe = Object.assign(document.createElement('div'), { style: 'position:fixed;visibility:hidden;pointer-events:none;padding:env(safe-area-inset-top,0px) env(safe-area-inset-right,0px) env(safe-area-inset-bottom,0px) env(safe-area-inset-left,0px)' });
document.body.append(probe);
const cs = getComputedStyle(probe);
const own = { t: parseFloat(cs.paddingTop) || 0, r: parseFloat(cs.paddingRight) || 0, b: parseFloat(cs.paddingBottom) || 0, l: parseFloat(cs.paddingLeft) || 0 };
probe.remove();
const got = frameInsets || own;
const t = Math.max(0, own.t - got.t), r = Math.max(0, own.r - got.r), b = frameKb ? 0 : Math.max(0, own.b - got.b), l = Math.max(0, own.l - got.l);
const vh = window.visualViewport ? `${visualViewport.height}px` : '100%';
Object.assign(f.style, { top: `${t}px`, left: `${l}px`, width: `calc(100% - ${l + r}px)`, height: `calc(${vh} - ${t + b}px)` });
}
addEventListener('resize', fit);
addEventListener('orientationchange', fit);
function settleScroll() {
if (!document.body.classList.contains('running')) return;
const s = document.scrollingElement;
if (s && (s.scrollTop || s.scrollLeft)) s.scrollTo(0, 0);
}
window.visualViewport?.addEventListener('resize', () => { fit(); settleScroll(); });
window.visualViewport?.addEventListener('scroll', settleScroll);
addEventListener('scroll', settleScroll);
const canPush = () => isSecureContext && 'serviceWorker' in navigator && 'PushManager' in window && typeof Notification !== 'undefined';
const gestureNow = () => !navigator.userActivation || navigator.userActivation.isActive;
async function withTap(msg, yes, fn) {
if (gestureNow()) {
try { return await fn(); } catch (e) { if (e && e.name !== 'NotAllowedError') throw e; }
}
return new Promise((resolve, reject) => {
sheet({ msg, yes, no: '취소', onYes: () => fn().then(resolve, reject), onNo: () => reject(Object.assign(new Error('취소했어요'), { code: 'cancel' })) });
});
}
function sheet({ msg, field = null, yes, no, onYes, onNo, keep = false }) {
const box = $('#sheet');
$('#sheet-msg').textContent = msg;
const input = $('#sheet-field');
input.hidden = field === null;
input.value = field || '';
const y = $('#sheet-yes');
const n = $('#sheet-no');
y.textContent = yes;
n.textContent = no;
y.onclick = () => { if (!keep) box.hidden = true; onYes && onYes(); };
n.onclick = () => { box.hidden = true; onNo && onNo(); };
box.hidden = false;
}
async function pushRegistration(pub) {
const reg = await navigator.serviceWorker.register('sw.js', { scope: `push/${pub}/` });
const w = reg.installing || reg.waiting;
if (!reg.active && w) {
await new Promise((res, rej) => {
const t = setTimeout(() => rej(new Error('service worker')), 10000);
w.addEventListener('statechange', () => { if (w.state === 'activated') { clearTimeout(t); res(); } });
});
}
return reg;
}
async function pushSub(pub) {
try {
const reg = await navigator.serviceWorker.getRegistration(`push/${pub}/`);
return (reg && (await reg.pushManager.getSubscription())) || null;
} catch { return null; }
}
const b64urlBytes = (s) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
const sameBytes = (a, b) => a && b && a.byteLength === b.byteLength && new Uint8Array(a).every((x, i) => x === b[i]);
const subInfo = (sub) => (sub ? { endpoint: sub.endpoint, json: sub.toJSON() } : null);
async function push(m, d) {
if (!canPush()) throw new Error('이 브라우저는 알림을 받을 수 없어요.');
if (m.what === 'state') return subInfo(await pushSub(d.pub));
if (m.what === 'off') {
const sub = await pushSub(d.pub);
if (sub) await sub.unsubscribe();
return null;
}
if (m.what !== 'on' || typeof m.key !== 'string' || !/^[A-Za-z0-9_-]{20,200}$/.test(m.key)) throw new Error('잘못된 요청이에요');
const key = b64urlBytes(m.key);
return withTap('이 기기로 알림을 받으려면 아래 버튼을 눌러 주세요.', '알림 켜기', async () => {
const p = await Notification.requestPermission();
if (p === 'default') throw Object.assign(new Error('알림 허용을 받지 못했어요'), { name: 'NotAllowedError' });
if (p !== 'granted') throw Object.assign(new Error('denied'), { code: 'denied' });
const reg = await pushRegistration(d.pub);
let sub = await reg.pushManager.getSubscription();
if (sub && !sameBytes(sub.options.applicationServerKey, key)) { await sub.unsubscribe(); sub = null; }
sub ||= await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key });
toFrame({ zd: 'perm', perm: Notification.permission });
return subInfo(sub);
});
}
const notes = new Map();
async function fromFrame(m, d, started) {
if (!m || typeof m !== 'object') return;
const id = Number.isInteger(m.id) ? m.id : -1;
switch (m.zd) {
case 'send': {
const c = socks.get(id);
if (!c || !(typeof m.d === 'string' || m.d instanceof ArrayBuffer || ArrayBuffer.isView(m.d))) return;
c.s.send(m.d);
c.acked++;
reportBuffered(id, c);
return;
}
case 'connect':
if (id > 0 && !socks.has(id)) adopt(id, ZDP2P.connect(d.pub, d.url), d);
return;
case 'close': socks.get(id)?.s.close(); return;
case 'check': socks.get(id)?.s.check?.(!!m.moved); return;
case 'store': screenWrite(m.k, m.v); return;
case 'webui': if (m.m && typeof m.m === 'object') boot.onWebui(m.m); return;
case 'pick': pickAgain(); return;
case 'page': window.ZDPAGE.show(m.port, m.title, (label) => {
const c = [...socks.values()].find((x) => x.s.readyState === 1 && x.s.channel);
return c ? c.s.channel(label) : null;
}); return;
case 'hist':
if (m.op === 'push') history.pushState({ zdFrame: m.state ?? null }, '');
else if (m.op === 'replace') history.replaceState({ zdFrame: m.state ?? null }, '');
else if (m.op === 'go' && Number.isInteger(m.n) && m.n !== 0) history.go(m.n);
return;
case 'move': {
const sk = load('zd-sk');
if (!sk) return;
const link = `${location.origin}${location.pathname}#k=${sk}&d=${d.pub}&u=${d.url}`;
sheet({
msg: '이 링크를 복사해서 홈 화면 앱에 붙여넣어 주세요. 이 기기의 연결 열쇠가 들어 있으니 다른 곳에 보내지 마세요.',
field: link, yes: '복사', no: '닫기', keep: true,
onYes: async () => {
let ok = true;
try { await navigator.clipboard.writeText(link); } catch {
const f = $('#sheet-field');
f.select();
try { ok = document.execCommand('copy'); } catch { ok = false; }
}
$('#sheet-msg').textContent = ok ? '복사했어요. 홈 화면의 DeskDoc을 열어 붙여넣어 주세요.' : '복사하지 못했어요. 아래 링크를 길게 눌러 복사해 주세요.';
},
});
return;
}
case 'notify': {
if (typeof Notification === 'undefined' || Notification.permission !== 'granted') return;
try {
const n = new Notification(String(m.title).slice(0, 200), { body: String(m.body).slice(0, 1000), tag: String(m.tag).slice(0, 100) || undefined, icon: 'icons/icon-192.png' });
notes.set(m.nid, n);
if (notes.size > 50) notes.delete(notes.keys().next().value);
n.onclick = () => { focus(); notes.delete(m.nid); toFrame({ zd: 'notify_click', nid: m.nid }); n.close(); };
} catch {}
return;
}
case 'notify_close': notes.get(m.nid)?.close(); notes.delete(m.nid); return;
case 'insets':
frameInsets = { t: +m.t || 0, r: +m.r || 0, b: +m.b || 0, l: +m.l || 0 };
fit();
return;
case 'kb':
frameKb = !!m.on;
fit();
return;
case 'color':
if (typeof m.c === 'string' && /^#[0-9a-fA-F]{3,8}$|^rgb/.test(m.c)) {
document.querySelector('meta[name="theme-color"]')?.setAttribute('content', m.c);
document.body.style.background = m.c;
}
return;
case 'started': started.resolve(); return;
case 'failed': started.reject(new Error(String(m.msg || ''))); return;
case 'ask': {
const rid = m.rid;
const reply = (ok, v, err) => toFrame({ zd: 're', rid, ok, v, err: err && err.message, code: err && err.code });
try {
if (m.op === 'perm') {
if (typeof Notification === 'undefined') return reply(true, 'denied');
const p = gestureNow() ? await Notification.requestPermission() : Notification.permission;
return reply(true, p);
}
if (m.op === 'install') {
const p = boot.installPrompt;
boot.installPrompt = null;
if (!p) return reply(true, { outcome: 'dismissed' });
await p.prompt();
return reply(true, await p.userChoice);
}
if (m.op === 'push') return reply(true, await push(m, d));
reply(false, null, new Error('unknown'));
} catch (e) {
reply(false, null, e);
}
return;
}
}
}
function openFrom(pub, tab) {
const d = desks().find((x) => x.pub === pub);
if (!d) return;
if (boot.desk && boot.desk.pub === pub && boot.hash) {
if (tab !== null) toFrame({ zd: 'open', tab });
return;
}
if (boot.hash) {
const q = new URLSearchParams({ open: pub });
if (tab !== null) q.set('tab', String(tab));
location.replace(`${location.pathname}?${q}`);
return;
}
boot.openTab = tab;
go(d);
}
let attempt = 0;
function go(d, tries = 0) {
const gen = ++attempt;
const others = desks().length > 1;
useDesk(d);
screen({ msg: `${d.name}에 연결하는 중…`, other: others });
const sock = ZDP2P.connect(d.pub, d.url);
boot.sock = sock;
boot.pending = [];
let started = false;
let asked = false;
const receive = receiver(async (hash, got) => {
if (gen !== attempt) return;
const files = got || (await readCache(d.pub, hash));
if (!files || !files['index.html']) {
if (!got && !asked) { asked = true; sock.send(JSON.stringify({ t: 'webui', have: '' })); return; }
screen({ msg: `${d.name}에서 화면을 받지 못했어요`, retry: true, other: others });
$('#retry').onclick = () => go(d);
sock.close();
return;
}
if (got) {
store(`zd-webui-${d.pub}`, hash);
await writeCache(d.pub, hash, got);
}
if (gen !== attempt) return;
started = true;
boot.hash = hash;
boot.desk = d;
try {
await startScreen(files, d, sock);
} catch (e) {
store(`zd-webui-${d.pub}`, null);
const again = Object.assign(document.createElement('button'), { type: 'button', textContent: '다시 불러오기' });
again.onclick = () => location.reload();
$('#screen')?.remove();
document.body.classList.remove('running');
$('#boot').replaceChildren(Object.assign(document.createElement('p'), { textContent: `화면을 띄우지 못했어요: ${e.message}` }), again);
}
});
sock.onstatus = (s) => { if (gen === attempt && !started) screen({ msg: `${d.name}에 연결하는 중…\n\n${s}`, other: others }); };
sock.onopen = async () => {
if (gen !== attempt) return;
screen({ msg: `${d.name}: 화면 받는 중…` });
const have = load(`zd-webui-${d.pub}`) || '';
sock.send(JSON.stringify({ t: 'webui', have: (await readCache(d.pub, have)) ? have : '' }));
};
sock.onmessage = (ev) => {
if (!started && typeof ev.data === 'string') {
let m = null;
try { m = JSON.parse(ev.data); } catch {}
if (m && m.t === 'webui') return receive(m);
if (m && m.t === 'error' && /variant `webui`/.test(m.msg)) {
started = true;
sock.close();
screen({ msg: `${d.name}의 DeskDoc이 너무 오래된 버전이에요.\n데스크탑에서 DeskDoc을 업데이트한 뒤 다시 연결해 주세요.`, retry: true, other: others });
$('#retry').onclick = () => go(d);
return;
}
}
boot.pending.push(ev);
};
sock.onclose = (ev) => {
if (gen !== attempt || started) return;
boot.sock = null;
if (sock.lastError && sock.lastError.denied) {
boot.forget(d.pub);
const msg = `${d.name}: 이 기기는 짝 맺기가 해제됐어요. 데스크탑에서 QR로 다시 연결하세요.`;
const left = desks();
if (left.length) pick(left, msg);
else unpaired(msg);
return;
}
if (tries < 2 && !(sock.lastError && sock.lastError.final)) {
screen({ msg: `${d.name}에 다시 연결하는 중…\n\n${ev.reason || ''}`, other: others });
setTimeout(() => { if (gen === attempt) go(d, tries + 1); }, 1500 * (tries + 1));
return;
}
screen({ msg: `${d.name}에 연결하지 못했어요\n\n${ev.reason || ''}`, retry: true, other: others });
$('#retry').onclick = () => go(d);
};
}
let again = null;
boot.onWebui = (m) => {
again ||= receiver(async (hash, got) => {
again = null;
if (!got || hash === boot.hash || !boot.desk) return;
store(`zd-webui-${boot.desk.pub}`, hash);
await writeCache(boot.desk.pub, hash, got);
location.reload();
});
again(m);
};
(async () => {
const h = new URLSearchParams(location.hash.slice(1));
if (h.get('d')) {
history.replaceState(null, '', location.pathname + location.search);
const err = await pairWith(h);
if (!err) return go(desks()[0]);
const list = desks();
return list.length ? pick(list, err) : unpaired(err);
}
const q = new URLSearchParams(location.search);
if (q.has('pick')) {
history.replaceState(null, '', location.pathname);
try { sessionStorage.removeItem('zd-picked'); } catch {}
const list = desks();
return list.length ? pick(list) : unpaired('');
}
const open = q.get('open');
if (open) {
history.replaceState(null, '', location.pathname);
const d = desks().find((x) => x.pub === open);
const tab = Number(q.get('tab'));
if (d) {
boot.openTab = q.has('tab') && Number.isInteger(tab) ? tab : null;
return go(d);
}
if (HEX.test(open)) {
const a = (await fetchAccount())?.desks.find((x) => x.room === open);
if (a) return askScreen(a);
const list = desks();
return list.length ? pick(list) : unpaired('');
}
}
const list = desks();
if (!list.length) return unpaired('');
let picked = null;
try { picked = sessionStorage.getItem('zd-picked'); } catch {}
const same = list.find((d) => d.pub === picked) || (list.length === 1 && list[0]);
if (same) return go(same);
pick(list);
})();
})();
