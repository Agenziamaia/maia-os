'use strict';
// MAIA OS · the page that signs orders for Giulio's Mac. It is published apart from the Maia server (GitHub Pages of the
// Agenziamaia account), so nobody who enters that server can change what it shows or what it signs. Face ID (a passkey bound
// to this site, approved on the Mac's own screen) certifies a key that lives 30 minutes; that key signs each order he
// confirms here; the Mac checks the site, the passkey, the key and the order before it runs anything. The server only carries.
const API = 'https://agenziamaia.com/app/api/os/s/';
const RP = 'agenziamaia.github.io';
const APP = 'https://agenziamaia.com/app/';
const S = {grant: null, priv: null, next: null};
const view = document.getElementById('view');
const b64u = buf => { let s = ''; const a = new Uint8Array(buf); for (let i = 0; i < a.length; i++) s += String.fromCharCode(a[i]); return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); };
const unb64u = s => Uint8Array.from(atob(String(s).replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((String(s).length + 3) % 4)), c => c.charCodeAt(0));
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]));
const cred = () => localStorage.getItem('maiaos.cred') || '';
const sleep = ms => new Promise(r => setTimeout(r, ms));
const CLOSED = 'Il collegamento è chiuso sul Mac, per ora: il Mac non accetta telefoni finché questa pagina non passa a un account che nessun server può toccare (oggi due accessi sul server di Maia potrebbero cambiarla). Serve un tuo accesso a GitHub: il link te lo dà il desk. Se vuoi collegarlo subito lo stesso, di\' al desk «collega comunque».';
const HIDDEN = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F​-‏‪-‮⁠-⁩﻿]/;

// ---------------------------------------------------------------- the server, as a carrier (no cookie: it cannot vouch for anything)
async function call(path, body) {
  const init = body === undefined ? {credentials: 'omit'} : {method: 'POST', credentials: 'omit', headers: {'Content-Type': 'text/plain'}, body: JSON.stringify(body)};
  const r = await fetch(API + path, init);
  const j = await r.json().catch(() => ({}));
  return {status: r.status, j};
}
async function waitResult(id, ms) {
  const until = Date.now() + ms;
  while (Date.now() < until) {
    let res;
    try { res = await call(`result?id=${id}&wait=20`); } catch (_) { await sleep(2000); continue; }
    if (res.j.state === 'done') return res.j;
    if (res.status === 404) await sleep(1000);
  }
  return null;
}

// ---------------------------------------------------------------- keys kept on this phone, for this site only
function idb() { return new Promise((res, rej) => { const r = indexedDB.open('maia-os-signer', 1); r.onupgradeneeded = () => r.result.createObjectStore('k'); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); }); }
async function idbGet(k) { try { const db = await idb(); return await new Promise(res => { const q = db.transaction('k').objectStore('k').get(k); q.onsuccess = () => res(q.result || null); q.onerror = () => res(null); }); } catch (_) { return null; } }
async function idbSet(k, v) { try { const db = await idb(); await new Promise(res => { const tx = db.transaction('k', 'readwrite'); tx.objectStore('k').put(v, k); tx.oncomplete = res; tx.onerror = res; }); } catch (_) {} }
async function restore() {
  const s = await idbGet('session');
  if (s && s.grant && s.priv && s.grant.exp - Date.now() > 20000 && s.grant.cred === cred()) { S.grant = s.grant; S.priv = s.priv; }
}
// the next key is made ahead, so a tap goes straight to Face ID (iOS asks for it only right after a tap)
async function prep() {
  if (S.next && Date.now() - S.next.made < 5 * 60000 && S.next.cred === cred()) return;
  const kp = await crypto.subtle.generateKey({name: 'ECDSA', namedCurve: 'P-256'}, false, ['sign']);
  const pub = b64u(await crypto.subtle.exportKey('spki', kp.publicKey)), exp = Date.now() + 30 * 60000, c = cred();
  const ch = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify({k: pub, exp, cred: c})));
  S.next = {priv: kp.privateKey, pub, exp, cred: c, ch, made: Date.now()};
}
const unlocked = () => !!(S.grant && S.grant.exp - Date.now() > 20000 && S.grant.cred === cred());
async function unlock() {
  const c = cred();
  if (!c) throw new Error('Questo telefono non è ancora collegato al Mac: dall\'app, MAIA OS › Collega.');
  if (!S.next || S.next.cred !== c) await prep();
  const n = S.next;
  let a;
  try {
    a = await navigator.credentials.get({publicKey: {challenge: n.ch, rpId: RP, allowCredentials: [{type: 'public-key', id: unb64u(c)}], userVerification: 'required', timeout: 60000}});
  } catch (e) { S.next = null; prep().catch(() => {}); throw new Error(e && e.name === 'NotAllowedError' ? 'Face ID annullato o scaduto: tocca di nuovo.' : 'Face ID non riuscito: ' + (e.message || e)); }
  S.grant = {cred: c, k: n.pub, exp: n.exp, ad: b64u(a.response.authenticatorData), cdj: b64u(a.response.clientDataJSON), sig: b64u(a.response.signature)};
  S.priv = n.priv; S.next = null;
  await idbSet('session', {priv: S.priv, grant: S.grant});
  prep().catch(() => {});
}
async function pairCode(spki) {
  const h = new Uint8Array(await crypto.subtle.digest('SHA-256', spki));
  return String((((h[0] << 24) >>> 0) + (h[1] << 16) + (h[2] << 8) + h[3]) % 10000).padStart(4, '0');
}

// ---------------------------------------------------------------- what an order says, in words (identifiers shown as they are)
function describe(o) {
  const a = o.args || {}, say = o.say ? ` · ${o.say}` : '';
  switch (o.op) {
    case 'session.send': return {title: 'Scrivi a una sessione', rows: [['Sessione', `${a.name}${say}`], ['Testo', a.text, 'text']]};
    case 'session.answer': return {title: 'Rispondi a una sessione', rows: [['Sessione', `${a.name}`], ['Risposta', a.option != null ? `${a.option}${o.say ? ' · ' + o.say : ''}` : `tasto ${a.key}`, 'text']]};
    case 'session.new': return {title: 'Apri una nuova sessione', rows: [['Progetto', `${a.world}${say}`]].concat(a.prompt ? [['Primo messaggio', a.prompt, 'text']] : [])};
    case 'session.read': return {title: 'Leggi lo schermo di una sessione', rows: [['Sessione', `${a.name}${say}`]]};
    case 'notes.add': return {title: 'Aggiungi una nota', rows: [['Progetto', `${a.world}${say}`], ['Nota', a.text, 'text']]};
    case 'maia.ask': return {title: 'Chiedi a Maia sul Mac', rows: [['Messaggio', a.text, 'text']]};
    case 'shot': return {title: 'Una foto della finestra di MAIA OS', rows: []};
    case 'unpair': return {title: 'Scollega un telefono dal Mac', rows: [['Chiave', String(a.cred || '').slice(0, 16) + '…']]};
    default: return null;
  }
}
const backUrl = h => { const b = h.get('back') || ''; return b.startsWith(APP) ? b : APP + '#os'; };
function goBack(url) { try { window.close(); } catch (_) {} setTimeout(() => { location.href = url; }, 300); }

// ---------------------------------------------------------------- pairing
async function pairView(token, device) {
  view.innerHTML = `<h1>Collega questo telefono al Mac</h1>
    <div class="card m">Face ID crea una chiave che resta in questo telefono. Il Mac la accetta solo se premi «Allow once» sul suo schermo, e solo se il codice che vedrai qui è lo stesso.</div>
    <button id="go" disabled>Crea la chiave con Face ID</button><div id="out" class="m"></div>`;
  const go = document.getElementById('go'), out = document.getElementById('out');
  let st = null;
  try { st = (await call('pair/start', {token})).j; } catch (_) {}
  if (st && st.closed) { go.hidden = true; out.innerHTML = `<span class="err">${esc(CLOSED)}</span>`; return; }
  if (!st || !st.challenge) { out.innerHTML = '<span class="err">Questo invito è scaduto o già usato: torna all\'app e tocca di nuovo «Collega».</span>'; return; }
  go.disabled = false;
  go.onclick = async () => {
    go.disabled = true; out.textContent = 'Face ID…';
    try {
      const c = await navigator.credentials.create({publicKey: {
        challenge: unb64u(st.challenge), rp: {id: RP, name: 'MAIA OS'},
        user: {id: unb64u(st.user_id), name: 'giulio', displayName: 'Giulio'},
        pubKeyCredParams: [{type: 'public-key', alg: -7}],
        authenticatorSelection: {authenticatorAttachment: 'platform', residentKey: 'preferred', userVerification: 'required'},
        timeout: 60000, attestation: 'none'}});
      if (!c.response.getPublicKey) throw new Error('questo telefono è troppo vecchio per i passkey (serve iOS 16 o più)');
      const spki = c.response.getPublicKey(), id = b64u(c.rawId), code = await pairCode(spki);
      const {status, j} = await call('pair/finish', {token, cred: id, spki: b64u(spki), cdj: b64u(c.response.clientDataJSON), device});
      if (status !== 200) throw new Error(j.error || 'non collegato');
      if (j.code !== code) throw new Error('il server ha passato al Mac un codice diverso da quello di questa chiave: non premere Allow sul Mac.');
      out.innerHTML = `<div class="code">${esc(code)}</div><div>Sul Mac compare «Pair a phone». Premi <b>Allow once</b> solo se mostra questo stesso codice. Aspetto…</div>`;
      const r = await waitResult(j.id, 130000);
      if (!r) throw new Error('il Mac non ha risposto in 2 minuti (MAIA OS è aperto e acceso?)');
      if (!r.ok) throw new Error(/pairing is closed/i.test(r.error || '') ? CLOSED : (r.error || 'il Mac ha detto no'));
      localStorage.setItem('maiaos.cred', id); S.grant = null; S.next = null; await idbSet('session', null);
      history.replaceState(null, '', location.pathname);
      go.hidden = true;
      out.innerHTML = `<div class="ok">Collegato.</div><div class="code">${esc(code)}</div><div>Il Mac ha accettato la chiave con questo codice. Da ora ogni ordine dall'app si conferma qui, con Face ID ogni 30 minuti.</div>`;
      const b = document.createElement('button'); b.className = 'ghost'; b.textContent = 'Torna all\'app'; b.onclick = () => goBack(APP + '#os'); out.appendChild(b);
    } catch (e) { out.innerHTML = `<span class="err">${esc(e.message || e)}</span>`; go.disabled = false; }
  };
}

// ---------------------------------------------------------------- one order
async function orderView(o, back) {
  const d = describe(o);
  if (!d || !/^[a-f0-9]{16,40}$/.test(String(o.id || ''))) { view.innerHTML = '<p class="err">Questo ordine non è leggibile: non lo firmo.</p>'; return; }
  const odd = d.rows.some(r => HIDDEN.test(String(r[1] == null ? '' : r[1])));
  const age = o.at ? Math.round((Date.now() - o.at) / 60000) : 0;
  view.innerHTML = `<h1>${esc(d.title)}</h1>
    ${d.rows.map(r => `<div class="card"><div class="k">${esc(r[0])}</div><div class="${r[2] === 'text' ? 'text' : 'mono'}">${esc(r[1])}</div></div>`).join('')}
    ${odd ? '<div class="warn">Il testo contiene caratteri invisibili: controlla che sia tuo prima di confermare.</div>' : ''}
    ${age > 15 ? `<div class="warn">Ordine preparato ${age} minuti fa.</div>` : ''}
    <details><summary>L'ordine esatto</summary><div class="mono">${esc(JSON.stringify({op: o.op, args: o.args}))}</div></details>
    <button id="ok">${unlocked() ? 'Conferma' : 'Conferma con Face ID'}</button>
    <button id="no" class="ghost">Annulla</button><div id="out" class="m"></div>`;
  const ok = document.getElementById('ok'), out = document.getElementById('out');
  document.getElementById('no').onclick = () => goBack(back);
  ok.onclick = async () => {
    ok.disabled = true; out.textContent = '';
    try {
      if (!unlocked()) { out.textContent = 'Face ID…'; await unlock(); }
      const payload = JSON.stringify({id: o.id, op: o.op, args: o.args || {}, t: Date.now()});
      const sig = b64u(await crypto.subtle.sign({name: 'ECDSA', hash: {name: 'SHA-256'}}, S.priv, new TextEncoder().encode(payload)));
      out.textContent = 'Inviato al Mac…';
      const {status, j} = await call('cmd', {payload, sig, grant: S.grant});
      if (status === 401 && j.unlock) { S.grant = null; await idbSet('session', null); throw new Error('Lo sblocco è scaduto: tocca di nuovo.'); }
      if (status !== 200) throw new Error(j.error || 'non inviato');
      history.replaceState(null, '', location.pathname);
      document.getElementById('no').hidden = true;
      const r = await waitResult(o.id, o.op === 'maia.ask' ? 240000 : 60000);
      if (!r) { out.innerHTML = '<div>Il Mac non ha ancora risposto: il risultato arriva nell\'app.</div>'; }
      else if (!r.ok) { if (/grant|unlock|sblocc|key|passkey/i.test(r.error || '')) { S.grant = null; await idbSet('session', null); } throw new Error(r.error || 'il Mac ha rifiutato'); }
      else {
        const txt = r.out && (r.out.text || r.out.label || r.out.name || r.out.pressed);
        ok.hidden = true;   // done: nothing left to tap twice
        out.innerHTML = `<div class="ok">Fatto.</div>${txt && o.op !== 'session.send' ? `<div class="card text">${esc(String(txt).slice(0, 4000))}</div>` : ''}${r.shot ? `<img class="shot" src="${API}shot?id=${esc(o.id)}" alt="La finestra del Mac">` : ''}`;
      }
      const b = document.createElement('button'); b.className = 'ghost'; b.textContent = 'Torna all\'app'; b.onclick = () => goBack(back); out.appendChild(b);
    } catch (e) { out.innerHTML = `<span class="err">${esc(e.message || e)}</span>`; ok.disabled = false; ok.textContent = unlocked() ? 'Conferma' : 'Conferma con Face ID'; }
  };
}

// ---------------------------------------------------------------- start
// A new order or invitation can arrive in a tab already open (a reused tab): start again from it, with nothing of the last one.
window.addEventListener('hashchange', () => { if (location.hash.length > 1) location.reload(); });
(async () => {
  await restore(); prep().catch(() => {});
  const h = new URLSearchParams(location.hash.slice(1));
  if (h.get('pair')) return pairView(h.get('pair'), (h.get('d') || 'telefono').slice(0, 40));
  if (h.get('o')) {
    let o = null;
    try { o = JSON.parse(new TextDecoder().decode(unb64u(h.get('o')))); } catch (_) {}
    if (!o) { view.innerHTML = '<p class="err">Questo ordine non è leggibile: non lo firmo.</p>'; return; }
    if (!cred()) { view.innerHTML = '<p>Questo telefono non è ancora collegato al Mac.</p><p class="m">Nell\'app: MAIA OS › Collega questo telefono.</p>'; return; }
    return orderView(o, backUrl(h));
  }
  view.innerHTML = cred() ? `<p class="ok">Questo telefono è collegato al Mac.</p><p class="m">Gli ordini arrivano qui dall'app MAIA OS.</p><a class="back" href="${APP}#os">Apri l'app</a>`
    : `<p>Questo telefono non è ancora collegato al Mac.</p><a class="back" href="${APP}#os">Apri l'app per collegarlo</a>`;
})();
