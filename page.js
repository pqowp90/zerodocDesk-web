'use strict';
(() => {
const SHELL = 'https://deskdoc-tool.zelodoc08.workers.dev/zd-shell';
const shellUrl = () => {
let u = '';
try { u = localStorage.getItem('zd-page-shell') || ''; } catch {}
return u.startsWith('http://localhost:8797/') ? u : SHELL;
};
let open = null;
function close() {
if (!open) return;
const o = open;
open = null;
o.end();
o.box.remove();
}
function show(port, title, channel) {
if (!Number.isInteger(port) || port < 1 || port > 65535) return;
const replacing = !!open;
close();
const url = shellUrl();
const origin = new URL(url).origin;
const nonce = [...crypto.getRandomValues(new Uint8Array(16))].map((b) => b.toString(16).padStart(2, '0')).join('');
const box = document.createElement('div');
box.id = 'local-page';
const bar = document.createElement('header');
const name = document.createElement('span');
name.textContent = String(title || '').slice(0, 80);
const x = document.createElement('button');
x.type = 'button';
x.textContent = '✕';
x.setAttribute('aria-label', '닫기');
x.onclick = () => history.back();
bar.append(name, x);
const f = document.createElement('iframe');
f.setAttribute('sandbox', 'allow-scripts allow-same-origin allow-forms allow-downloads');
f.setAttribute('allow', 'autoplay; fullscreen');
f.title = name.textContent;
f.src = `${url}#n=${nonce}`;
box.append(bar, f);
let mp = null;
let dc = null;
let timer = 0;
const tell = (m, t) => { if (mp) mp.postMessage(m, t || []); };
const drop = () => {
clearTimeout(timer);
const c = dc;
dc = null;
if (c) c.close();
};
const connect = () => {
if (!mp || dc) return;
const c = channel(`page:${port}`);
if (!c) { timer = setTimeout(connect, 1000); return; }
dc = c;
c.binaryType = 'arraybuffer';
c.onopen = () => tell({ zd: 'up' });
c.onmessage = (e) => tell(e.data, e.data instanceof ArrayBuffer ? [e.data] : []);
c.onclose = () => {
if (dc !== c) return;
dc = null;
tell({ zd: 'down' });
timer = setTimeout(connect, 1000);
};
};
const onShell = (e) => {
if (e.source !== f.contentWindow || e.origin !== origin || !e.data || e.data.zd !== 'shell' || e.data.n !== nonce) return;
const ch = new MessageChannel();
drop();
if (mp) mp.close();
mp = ch.port1;
mp.onmessage = (ev) => {
if (dc && dc.readyState === 'open' && (typeof ev.data === 'string' || ev.data instanceof ArrayBuffer)) dc.send(ev.data);
};
f.contentWindow.postMessage({ zd: 'init' }, origin, [ch.port2]);
connect();
};
addEventListener('message', onShell);
open = {
box,
end() {
removeEventListener('message', onShell);
drop();
if (mp) mp.close();
mp = null;
},
};
document.body.append(box);
if (!replacing) history.pushState({ zdPage: true }, '');
}
function popped() {
if (!open) return false;
close();
return true;
}
window.ZDPAGE = { show, popped };
})();
