'use strict';
(() => {
if (new URLSearchParams(location.search).has('pick')) { parent.postMessage({ zd: 'pick' }, '*'); return; }
const nonce = new URLSearchParams(location.hash.slice(1)).get('n') || '';
let port = null;
const post = (m, transfer) => port.postMessage(m, transfer || []);
const define = (o, k, value) => { try { Object.defineProperty(o, k, { value, configurable: true, writable: true }); } catch {} };
addEventListener('message', function first(e) {
if (e.source !== parent || !e.data || e.data.zd !== 'init' || !e.ports[0]) return;
removeEventListener('message', first);
port = e.ports[0];
port.onmessage = (ev) => fromLoader(ev.data);
start(e.data);
});
parent.postMessage({ zd: 'ready', n: nonce }, '*');
let rids = 0;
const waiting = new Map();
function ask(op, args) {
return new Promise((resolve, reject) => {
const rid = ++rids;
waiting.set(rid, { resolve, reject });
post({ zd: 'ask', rid, op, ...args });
});
}
function memStorage(map, save) {
const s = {
get length() { return map.size; },
key(i) { return [...map.keys()][i] ?? null; },
getItem(k) { k = String(k); return map.has(k) ? map.get(k) : null; },
setItem(k, v) { k = String(k); v = String(v); map.set(k, v); if (save) save(k, v); },
removeItem(k) { k = String(k); if (map.delete(k) && save) save(k, null); },
clear() { for (const k of [...map.keys()]) s.removeItem(k); },
};
return s;
}
const socks = new Map();
let nextId = 1;
let onPop = null;
const lag = new Float64Array(4096);
let lagN = 0;
const now = () => performance.timeOrigin + performance.now();
function proxy(id) {
const s = { readyState: 0, onopen: null, onmessage: null, onclose: null, onerror: null, onstatus: null, status: '', started: Date.now() };
let buffered = 0;
let seq = 0;
let sent = [];
s.send = (d) => {
if (s.readyState !== 1) return;
seq++;
sent.push([seq, typeof d === 'string' ? d.length : d.byteLength || 0]);
post({ zd: 'send', id, d });
};
Object.defineProperty(s, 'bufferedAmount', { get: () => buffered + sent.reduce((a, x) => a + x[1], 0) });
s.close = () => post({ zd: 'close', id });
s.check = (moved) => post({ zd: 'check', id, moved: !!moved });
s.apply = (m, held) => {
if (m.e === 'msg') {
if (m.at && !held) lag[lagN++ % lag.length] = now() - m.at;
if (s.onmessage) s.onmessage({ data: m.d });
} else if (m.e === 'open') {
s.readyState = 1;
if (s.onopen) s.onopen();
} else if (m.e === 'status') {
s.status = m.s;
if (s.onstatus) s.onstatus(m.s);
} else if (m.e === 'buf') {
buffered = m.n;
sent = sent.filter((x) => x[0] > m.acked);
} else if (m.e === 'close') {
s.readyState = 3;
socks.delete(id);
if (m.err) s.lastError = Object.assign(new Error(m.err.message), { denied: !!m.err.denied, final: !!m.err.final });
if (s.onclose) s.onclose({ reason: m.reason || '' });
}
};
socks.set(id, s);
return s;
}
function fromLoader(m) {
if (!m || typeof m !== 'object') return;
if (m.zd === 's') {
const s = socks.get(m.id);
if (!s) return;
if (s.held) s.held.push(m);
else s.apply(m);
} else if (m.zd === 're') {
const w = waiting.get(m.rid);
if (!w) return;
waiting.delete(m.rid);
if (m.ok) w.resolve(m.v);
else w.reject(Object.assign(new Error(m.err || 'failed'), { code: m.code || '' }));
} else if (m.zd === 'open') {
if (window.ZDBOOT.onOpen && Number.isInteger(m.tab)) window.ZDBOOT.onOpen(m.tab);
} else if (m.zd === 'pop') {
if (onPop) onPop(m.state);
} else if (m.zd === 'perm') {
perm = m.perm;
} else if (m.zd === 'notify_click') {
const n = notes.get(m.nid);
notes.delete(m.nid);
if (n && n.onclick) n.onclick();
} else if (m.zd === 'install') {
if (m.on) {
const e = new Event('beforeinstallprompt', { cancelable: true });
Object.assign(e, installOffer());
dispatchEvent(e);
} else dispatchEvent(new Event('appinstalled'));
}
}
let perm = '';
const notes = new Map();
let noteId = 0;
class Note {
constructor(title, o = {}) {
this.onclick = null;
this.id = ++noteId;
notes.set(this.id, this);
if (notes.size > 50) notes.delete(notes.keys().next().value);
post({ zd: 'notify', nid: this.id, title: String(title), body: String(o.body || ''), tag: String(o.tag || '') });
}
close() { notes.delete(this.id); post({ zd: 'notify_close', nid: this.id }); }
static get permission() { return perm; }
static async requestPermission() { perm = await ask('perm'); return perm; }
}
function installOffer() {
let choice = null;
const prompt = () => (choice ||= ask('install'));
return { prompt, get userChoice() { return prompt(); }, preventDefault() {} };
}
function start(init) {
const local = new Map(Object.entries(init.store || {}));
local.set('zd-desk', JSON.stringify({ pub: init.desk.pub, url: init.desk.url }));
define(window, 'localStorage', memStorage(local, (k, v) => post({ zd: 'store', k, v })));
define(window, 'sessionStorage', memStorage(new Map()));
const no = () => Promise.reject(new Error('service worker'));
define(navigator, 'serviceWorker', { register: no, getRegistration: async () => undefined, addEventListener() {}, removeEventListener() {}, startMessages() {} });
perm = init.perm || '';
define(window, 'Notification', perm ? Note : undefined);
const mm = window.matchMedia.bind(window);
define(window, 'matchMedia', (q) => (/display-mode:\s*standalone/.test(q)
? { matches: !!init.standalone, media: q, onchange: null, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} }
: mm(q)));
if (init.standalone) define(navigator, 'standalone', true);
const H = window.history;
let hstate = init.hist === undefined ? null : init.hist;
const copy = (v) => (v == null ? null : typeof structuredClone === 'function' ? structuredClone(v) : JSON.parse(JSON.stringify(v)));
define(H, 'pushState', (state) => { hstate = copy(state); post({ zd: 'hist', op: 'push', state: hstate }); });
define(H, 'replaceState', (state) => { hstate = copy(state); post({ zd: 'hist', op: 'replace', state: hstate }); });
define(H, 'back', () => post({ zd: 'hist', op: 'go', n: -1 }));
define(H, 'forward', () => post({ zd: 'hist', op: 'go', n: 1 }));
define(H, 'go', (n) => post({ zd: 'hist', op: 'go', n: Math.trunc(Number(n) || 0) }));
try { Object.defineProperty(H, 'state', { get: () => hstate, configurable: true }); } catch {}
onPop = (state) => {
hstate = state === undefined ? null : state;
dispatchEvent(new PopStateEvent('popstate', { state: hstate }));
};
addEventListener('click', (e) => {
const a = e.target instanceof Element ? e.target.closest('a[href]') : null;
if (!a || e.defaultPrevented || a.hasAttribute('download')) return;
const target = (a.getAttribute('target') || '').toLowerCase();
if (target && target !== '_self' && target !== '_top' && target !== '_parent') return;
const href = a.getAttribute('href');
if (href.startsWith('#')) {
e.preventDefault();
let id = href.slice(1);
try { id = decodeURIComponent(id); } catch {}
if (id) (document.getElementById(id) || document.getElementsByName(id)[0])?.scrollIntoView();
return;
}
let url;
try { url = new URL(href, location.href); } catch { return; }
if (!/^(https?|blob|data):$/.test(url.protocol)) return;
e.preventDefault();
if (url.href.split('#')[0] !== location.href.split('#')[0]) open(url.href, '_blank', 'noopener');
});
addEventListener('submit', (e) => { e.preventDefault(); });
if (matchMedia('(pointer: coarse)').matches) {
const field = (e) => !!e && (e.isContentEditable || e.tagName === 'TEXTAREA'
|| (e.tagName === 'INPUT' && !/^(button|checkbox|radio|range|color|file|image|reset|submit|hidden)$/i.test(e.type)));
let kb = false;
const sync = () => {
const on = field(document.activeElement);
if (on !== kb) { kb = on; post({ zd: 'kb', on }); }
};
addEventListener('focusin', sync);
addEventListener('focusout', () => setTimeout(sync));
}
let first = null;
if (init.open) {
first = proxy(0);
first.readyState = 1;
first.held = [];
}
window.ZDP2P = {
connect: () => { const id = nextId++; const s = proxy(id); post({ zd: 'connect', id }); return s; },
pair: () => Promise.reject(new Error('pairing is the loader\'s')),
askPair: () => Promise.reject(new Error('pairing is the loader\'s')),
};
window.ZDBOOT = {
hash: init.hash,
desk: init.desk,
installPrompt: init.install ? installOffer() : null,
push: !!init.push,
openTab: Number.isInteger(init.openTab) ? init.openTab : null,
onOpen: null,
take() {
const s = first;
first = null;
if (!s || s.readyState !== 1) return null;
s.taken = true;
s.replay = () => { const h = s.held || []; s.held = null; for (const m of h) s.apply(m, true); };
return s;
},
forget() {},
onWebui: (m) => post({ zd: 'webui', m }),
pick: () => post({ zd: 'pick' }),
move: () => post({ zd: 'move' }),
page: (port, title) => post({ zd: 'page', port, title }),
pushApi: init.push ? {
state: () => ask('push', { what: 'state' }),
on: (key) => ask('push', { what: 'on', key }),
off: () => ask('push', { what: 'off' }),
} : null,
relayStats() {
const k = Math.min(lagN, lag.length);
if (!k) return { n: 0, p50: 0, p95: 0, max: 0 };
const v = Array.from(lag.subarray(0, k)).sort((a, b) => a - b);
return { n: lagN, p50: v[Math.floor(k * 0.5)], p95: v[Math.min(k - 1, Math.floor(k * 0.95))], max: v[k - 1] };
},
};
run(init.files).then(() => { post({ zd: 'started' }); report(); }, (e) => post({ zd: 'failed', msg: e.message }));
}
const bytes = (b64) => Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
const text = (b64) => new TextDecoder().decode(bytes(b64));
async function run(files) {
const doc = new DOMParser().parseFromString(text(files['index.html']), 'text/html');
const type = (p) => (p.endsWith('.css') ? 'text/css' : p.endsWith('.js') ? 'text/javascript' : 'application/octet-stream');
const scripts = [...doc.querySelectorAll('script')].map((s) => { s.remove(); return s.getAttribute('src'); });
const styles = [...doc.querySelectorAll('link[rel=stylesheet]')].map((l) => l.getAttribute('href'));
for (const p of styles) if (files[p]) document.head.append(Object.assign(document.createElement('style'), { textContent: text(files[p]) }));
document.head.append(Object.assign(document.createElement('meta'), { name: 'theme-color', content: '' }));
document.body.replaceWith(document.importNode(doc.body, true));
for (const p of scripts) {
if (!p || !files[p]) continue;
await new Promise((res, rej) => {
const s = document.createElement('script');
s.src = URL.createObjectURL(new Blob([bytes(files[p])], { type: type(p) }));
s.async = false;
s.onload = res;
s.onerror = () => rej(new Error(`${p}을(를) 실행하지 못했어요`));
document.body.append(s);
});
}
}
function report() {
const probe = Object.assign(document.createElement('div'), { style: 'position:fixed;visibility:hidden;pointer-events:none;padding:env(safe-area-inset-top,0px) env(safe-area-inset-right,0px) env(safe-area-inset-bottom,0px) env(safe-area-inset-left,0px)' });
document.body.append(probe);
const cs = getComputedStyle(probe);
post({ zd: 'insets', t: parseFloat(cs.paddingTop) || 0, r: parseFloat(cs.paddingRight) || 0, b: parseFloat(cs.paddingBottom) || 0, l: parseFloat(cs.paddingLeft) || 0 });
probe.remove();
const meta = document.querySelector('meta[name="theme-color"]');
const color = () => post({ zd: 'color', c: meta.getAttribute('content') || '' });
color();
new MutationObserver(color).observe(meta, { attributes: true });
}
})();
