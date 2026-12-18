'use strict';
/* Cassa di viaggio – gestione cassa comune per viaggi di gruppo.
   Dati salvati sul telefono (IndexedDB). Nessun server. */

// ---------- utilità ----------
const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
const p2 = n => String(n).padStart(2, '0');
let NF; try { NF = new Intl.NumberFormat('it-IT', {minimumFractionDigits: 2, maximumFractionDigits: 2, useGrouping: 'always'}); NF.format(1000); } catch (e) { NF = new Intl.NumberFormat('it-IT', {minimumFractionDigits: 2, maximumFractionDigits: 2}); }
const fmt = (v, c) => NF.format(Math.abs(v) < 0.005 ? 0 : (v || 0)) + (c ? ' ' + c : '');
const r2 = v => Math.round((v + Number.EPSILON) * 100) / 100;
function parseNum(s) {
  s = String(s ?? '').trim().replace(/\s/g, '').replace(/€/g, '');
  if (!s) return NaN;
  if (s.includes(',')) s = s.replace(/\./g, '').replace(',', '.');
  else if (/^\d{1,3}(\.\d{3})+$/.test(s)) s = s.replace(/\./g, '');
  return parseFloat(s);
}
const numIn = v => (v === undefined || v === null || isNaN(v)) ? '' : String(r2(v)).replace('.', ',');
const todayISO = () => { const d = new Date(); return d.getFullYear() + '-' + p2(d.getMonth() + 1) + '-' + p2(d.getDate()); };
const nowTime = () => { const d = new Date(); return p2(d.getHours()) + ':' + p2(d.getMinutes()); };
const addDays = (iso, n) => { const d = new Date(iso + 'T12:00:00'); d.setDate(d.getDate() + n); return d.getFullYear() + '-' + p2(d.getMonth() + 1) + '-' + p2(d.getDate()); };
const dmy = iso => { if (!iso) return ''; const [y, m, d] = iso.split('-'); return d + '/' + m + '/' + y; };
const WD = ['dom', 'lun', 'mar', 'mer', 'gio', 'ven', 'sab'];
const longDate = iso => WD[new Date(iso + 'T12:00:00').getDay()] + ' ' + dmy(iso);
const dayNum = (t, iso) => Math.round((Date.parse(iso + 'T12:00:00') - Date.parse(t.start + 'T12:00:00')) / 864e5) + 1;
const sortKey = m => m.date + ' ' + (m.time || '00:00') + ' ' + p2(m.seq || 0).padStart(9, '0');
const byTime = (a, b) => sortKey(a) < sortKey(b) ? -1 : sortKey(a) > sortKey(b) ? 1 : 0;

const DEFAULT_CATS = ['Trasporti', 'Alloggi', 'Ingressi', 'Guide', 'Mance', 'Pasti', 'Varie'];   // viaggi creati prima del vocabolario VIA-VOC
// Vocabolario comune delle spese di viaggio (specifica VIA-VOC rev. 0 del 18/12/2026).
// Chiave di una voce: "Categoria › Voce"; per le categorie a voce unica la chiave è solo "Categoria".
const SEP = ' › ';
const VOC = [
  ['Quota viaggio', []],
  ['Trasporti', ['Voli', 'Traghetti e barche', 'Auto', 'Trasporti pubblici', 'Taxi e transfer', 'Camper']],
  ['Alloggio', ['Hotel e B&B', 'Ostelli', 'Appartamenti', 'Campeggi e aree camper']],
  ['Pasti', ['Spesa', 'Bar e ristoranti']],
  ['Visite ed esperienze', ['Ingressi e musei', 'Escursioni e guide', 'Attività']],
  ['Documenti e salute', ['Visti e permessi', 'Assicurazione', 'Salute e farmacia']],
  ['Comunicazioni', ['SIM e dati']],
  ['Acquisti e regali', []], ['Mance', []], ['Varie', []],
];
const VOC_HINT = {'Quota viaggio': 'quota pagata al tour operator, non scorporabile', 'Trasporti › Auto': 'noleggio, carburante, parcheggi, pedaggi', 'Trasporti › Trasporti pubblici': 'bus, treni, metro', 'Trasporti › Camper': 'carburante, aree, pedaggi', 'Visite ed esperienze › Attività': 'immersioni, corsi e simili'};
const VOC_KEYS = VOC.flatMap(([c, v]) => v.length ? v.map(x => c + SEP + x) : [c]);
const UNJ = 'Contanti non giustificati';   // solo dal conteggio dei contanti, non si sceglie a mano
const vocDefault = () => VOC_KEYS.filter(k => !['Quota viaggio', 'Trasporti › Camper', 'Alloggio › Campeggi e aree camper'].includes(k));
const catShort = k => String(k || '').includes(SEP) ? k.split(SEP).slice(1).join(SEP) : k;
const sameName = (a, b) => !!a && !!b && a.trim().toLowerCase() === b.trim().toLowerCase();
const TYPE_LABEL = {exp: 'Spesa', dep: 'Versamento', fx: 'Cambio', ref: 'Rimborso', adj: 'Rettifica cassa', atm: 'Prelievo'};

const IC = {
  exp: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M6 3h12v18l-3-2-3 2-3-2-3 2z"/><path d="M9 8h6M9 12h6"/></svg>',
  dep: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M12 5v14M5 12h14"/></svg>',
  fx: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 8h13l-3-3M20 16H7l3 3"/></svg>',
  ref: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 14 4 9l5-5"/><path d="M4 9h11a5 5 0 0 1 0 10h-3"/></svg>',
  atm: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="5" width="18" height="12" rx="2"/><path d="M3 9h18M7 14h3"/></svg>',
  adj: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M4 12h16M12 4v4M12 16v4"/></svg>',
  cam: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"><path d="M4 8h3l2-3h6l2 3h3v11H4z"/><circle cx="12" cy="13" r="3.5"/></svg>',
  close: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M6 6l12 12M18 6 6 18"/></svg>',
  moon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"><path d="M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5z"/></svg>',
};

// ---------- archivio locale ----------
let DB = null, MEM = {trips: {}, photos: {}, meta: {}};
function idbOpen() {
  return new Promise((res, rej) => {
    const r = indexedDB.open('cassa-viaggio', 1);
    r.onupgradeneeded = () => { const d = r.result; d.createObjectStore('trips', {keyPath: 'id'}); d.createObjectStore('photos'); d.createObjectStore('meta'); };
    r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
  });
}
function tx(store, mode, fn) {
  if (!DB) { return Promise.resolve(fn(null)); }
  return new Promise((res, rej) => {
    const t = DB.transaction(store, mode), s = t.objectStore(store); let out;
    const q = fn(s); if (q) q.onsuccess = () => { out = q.result; };
    t.oncomplete = () => res(out); t.onerror = () => rej(t.error); t.onabort = () => rej(t.error);
  });
}
const store = {
  all: st => DB ? tx(st, 'readonly', s => s.getAll()) : Promise.resolve(Object.values(MEM[st])),
  get: (st, k) => DB ? tx(st, 'readonly', s => s.get(k)) : Promise.resolve(MEM[st][k]),
  put: (st, v, k) => DB ? tx(st, 'readwrite', s => k === undefined ? s.put(v) : s.put(v, k)) : Promise.resolve(MEM[st][k ?? v.id] = v),
  del: (st, k) => DB ? tx(st, 'readwrite', s => s.delete(k)) : Promise.resolve(delete MEM[st][k]),
};

// ---------- stato ----------
let TRIPS = [], T = null, VIEW = 'cassa';
// Impostazioni per l'esportazione verso il budget (valgono per tutti i viaggi): il mio nome e i conti Bunq
let SET = {me: '', accounts: []};
async function saveSet() { await store.put('meta', JSON.parse(JSON.stringify(SET)), 'settings'); }
const myName = () => (SET.me || (T && T.coordinator) || '').trim();
const isMe = n => !!n && !!myName() && n.trim().toLowerCase() === myName().toLowerCase();
const photoURL = {};   // cache id -> objectURL
async function getPhotoURL(id) {
  if (!id) return null;
  if (photoURL[id]) return photoURL[id];
  const b = await store.get('photos', id); if (!b) return null;
  return (photoURL[id] = URL.createObjectURL(b));
}
async function saveTrip() { T.updated = Date.now(); await store.put('trips', JSON.parse(JSON.stringify(T))); const i = TRIPS.findIndex(x => x.id === T.id); if (i >= 0) TRIPS[i] = T; else TRIPS.push(T); }
function nextSeq() { return (T.seqCounter = (T.seqCounter || 0) + 1); }

function newTrip(o = {}) {
  return Object.assign({
    id: uid(), name: 'Nuovo viaggio', code: '', coordinator: '', start: todayISO(), end: '', n: 12,
    currencies: ['EUR'], rates: {}, categories: vocDefault(), voc: 1, budget: {total: null, voci: {}}, people: [], movs: [], created: Date.now(), seqCounter: 0, lastCur: 'EUR',
  }, o);
}

// ---------- calcoli ----------
function rateInfo(t) {
  // tasso medio in EUR per unità, dai cambi registrati (o tasso impostato a mano)
  const acc = {}; const r = {EUR: 1};
  for (const m of [...t.movs].sort(byTime)) {
    if (m.type === 'atm') { if (m.eurAmt > 0 && m.cur !== 'EUR') { const a = acc[m.cur] || (acc[m.cur] = {eur: 0, amt: 0}); a.eur += m.eurAmt; a.amt += m.amount; } continue; }
    if (m.type !== 'fx') continue;
    const rf = m.fromCur === 'EUR' ? 1 : (t.rates[m.fromCur] || (acc[m.fromCur] ? acc[m.fromCur].eur / acc[m.fromCur].amt : null));
    if (rf && m.toCur !== 'EUR') { const a = acc[m.toCur] || (acc[m.toCur] = {eur: 0, amt: 0}); a.eur += m.fromAmt * rf; a.amt += m.toAmt; }
  }
  for (const c of t.currencies) {
    if (c === 'EUR') continue;
    if (t.rates[c]) r[c] = t.rates[c];
    else if (acc[c] && acc[c].amt) r[c] = acc[c].eur / acc[c].amt;
  }
  return r;
}
function expShare(t, m) { const k = (m.excluded || []).length; const part = t.n - k; return part > 0 ? r2(m.amount / part) : 0; }

function compute(t, untilDate) {
  const movs = t.movs.filter(m => !untilDate || m.date <= untilDate).sort(byTime);
  const add = (o, c, v) => { o[c] = (o[c] || 0) + v; };
  const cash = {}; t.currencies.forEach(c => cash[c] = 0);
  const spent = {}, deposits = {}, people = {};
  const P = n => people[n] || (people[n] = {name: n, credit: {}, items: []});
  const obligations = [], advances = [];
  let fullCostEUR = 0; const rates = rateInfo(t);
  const eur = (v, c) => rates[c] != null ? v * rates[c] : null;
  for (const m of movs) {
    if (m.type === 'dep') { add(cash, m.cur, m.amount); add(deposits, m.cur, m.amount); if (m.who) { add(P(m.who).credit, m.cur, m.amount); P(m.who).items.push({m, kind: 'dep', amount: m.amount, cur: m.cur}); } }
    else if (m.type === 'fx') { add(cash, m.fromCur, -m.fromAmt); add(cash, m.toCur, m.toAmt); }
    else if (m.type === 'adj') { add(cash, m.cur, m.amount); }
    else if (m.type === 'atm') { add(cash, m.cur, m.amount); if (!t.solo) { add(deposits, m.cur, m.amount); const me = myName() || 'Io'; add(P(me).credit, m.cur, m.amount); P(me).items.push({m, kind: 'dep', amount: m.amount, cur: m.cur}); } }
    else if (m.type === 'exp') {
      add(spent, m.cur, m.amount);
      if (m.paidBy) { add(P(m.paidBy).credit, m.cur, m.amount); const a = {m, person: m.paidBy, amount: m.amount, cur: m.cur, paid: 0}; advances.push(a); P(m.paidBy).items.push({m, kind: 'adv', ref: a}); }
      else if (m.method !== 'card') add(cash, m.cur, -m.amount);
      const k = (m.excluded || []).length, share = expShare(t, m);
      for (const p of (m.excluded || [])) { add(P(p).credit, m.cur, share); const o = {m, person: p, amount: share, cur: m.cur, paid: 0}; obligations.push(o); P(p).items.push({m, kind: 'obl', ref: o}); }
      const e = eur(m.amount + k * share, m.cur); if (e != null) fullCostEUR += e / t.n;
    }
  }
  for (const m of movs) {
    if (m.type !== 'ref') continue;
    add(cash, m.cur, -m.amount); add(P(m.person).credit, m.cur, -m.amount);
    const list = m.kind === 'adv' ? advances : obligations;
    const o = list.find(o => o.m.id === m.expId && o.person === m.person);
    if (o) o.paid += m.amount;
    P(m.person).items.push({m, kind: 'ref', amount: m.amount, cur: m.cur});
  }
  const sumEUR = o => { let s = 0, ok = true; for (const c in o) { const e = eur(o[c], c); if (e == null) { if (Math.abs(o[c]) > 0.004) ok = false; } else s += e; } return {s, ok}; };
  const cashEUR = sumEUR(cash), spentEUR = sumEUR(spent);
  let creditsEUR = 0; for (const n in people) { people[n].creditEUR = sumEUR(people[n].credit).s; creditsEUR += people[n].creditEUR; }
  const share = (cashEUR.s - creditsEUR) / t.n;
  return {movs, cash, spent, deposits, people, obligations, advances, rates, eur, cashEUR, spentEUR, fullCostEUR, creditsEUR, share};
}
// La mia parte di una spesa, nella valuta della spesa (da solo: tutta; in gruppo: la quota, zero se non ho partecipato)
function myQuota(t, m) { const ex = m.excluded || [], part = t.n - ex.length; return t.solo ? m.amount : ex.some(p => sameName(p, myName())) ? 0 : part > 0 ? m.amount / part : 0; }
// Speso per voce, in euro, per il budget del viaggio. Da solo conta anche la differenza negativa al conteggio dei contanti.
function tripSpend(t) {
  const R = rateInfo(t), out = {by: {}, total: 0, miss: new Set()};
  for (const m of t.movs) {
    let k, v;
    if (m.type === 'exp') { k = m.cat || 'Varie'; v = myQuota(t, m); }
    else if (m.type === 'adj' && t.solo && m.amount < 0) { k = UNJ; v = -m.amount; }
    else continue;
    if (!(v > 0)) continue;
    if (R[m.cur] == null) { out.miss.add(m.cur); continue; }
    const e = v * R[m.cur]; out.by[k] = (out.by[k] || 0) + e; out.total += e;
  }
  return out;
}
function budgetInfo(t) {
  const b = t.budget || {}, voci = b.voci || {};
  const hasVoci = Object.keys(voci).some(k => voci[k] > 0);
  if (!(b.total > 0) && !hasVoci) return null;
  const sp = tripSpend(t), today = todayISO();
  const totDays = t.end && t.end >= t.start ? dayNum(t, t.end) : null;
  const elapsed = Math.max(1, Math.min(dayNum(t, today), totDays || Infinity));
  const left = totDays ? Math.max(0, totDays - Math.max(0, dayNum(t, today))) : null;   // giorni ancora da vivere, oggi escluso
  const rows = Object.keys(voci).filter(k => voci[k] > 0).map(k => ({k, budget: voci[k], spent: sp.by[k] || 0}));
  rows.forEach(r => r.pct = r.spent / r.budget);
  const noBudget = Object.keys(sp.by).filter(k => !(voci[k] > 0) && sp.by[k] > 0.004).map(k => ({k, spent: sp.by[k]}));
  return {total: b.total > 0 ? b.total : null, spent: sp.total, miss: [...sp.miss], totDays, elapsed, left, rows,
    over: rows.filter(r => r.spent > r.budget + 0.004), near: rows.filter(r => r.pct >= 0.9 && r.spent <= r.budget + 0.004), noBudget};
}
function missingRates(c) { const s = new Set(); const chk = o => { for (const k in o) if (c.rates[k] == null && Math.abs(o[k]) > 0.004) s.add(k); }; chk(c.cash); chk(c.spent); for (const n in c.people) chk(c.people[n].credit); return [...s]; }
function sumOK(c, n) { const o = c.people[n].credit; for (const k in o) if (c.rates[k] == null && Math.abs(o[k]) > 0.004) return false; return true; }
function receiptNumbers(t) { const map = {}; let i = 0; [...t.movs].sort(byTime).forEach(m => { if (m.type === 'exp' && m.photo) map[m.id] = 'R' + p2(++i); }); return map; }
function tripDays(t) {
  let last = t.end || t.start; for (const m of t.movs) if (m.date > last) last = m.date;
  const first = t.movs.reduce((a, m) => m.date < a ? m.date : a, t.start);
  const out = []; for (let d = first; d <= last; d = addDays(d, 1)) out.push(d); return out;
}
const curList = (o, opts = {}) => Object.keys(o).filter(c => Math.abs(o[c]) > 0.004 || opts.all).sort((a, b) => a === 'EUR' ? -1 : b === 'EUR' ? 1 : a.localeCompare(b));
const multi = (o, sep = ' · ') => { const l = curList(o); return l.length ? l.map(c => fmt(o[c], c)).join(sep) : fmt(0, 'EUR'); };

// ---------- interfaccia generale ----------
function toast(msg, ms = 2600) { const d = document.createElement('div'); d.className = 'toast'; d.textContent = msg; document.body.appendChild(d); setTimeout(() => d.remove(), ms); }
function header() {
  $('#hTitle').textContent = T ? T.name : 'Cassa di viaggio';
  const sub = T ? [T.code && 'Pratica ' + T.code, T.n + ' partecipanti'].filter(Boolean).join(' · ') : '';
  $('#hSub').textContent = sub;
  const hd = $('#hDay');
  if (T) { const n = dayNum(T, todayISO()); hd.hidden = false; hd.textContent = n >= 1 ? 'Giorno ' + n : 'Parte tra ' + (1 - n) + ' gg'; } else hd.hidden = true;
}
function go(v) { VIEW = v; document.querySelectorAll('#tabs button').forEach(b => b.classList.toggle('on', b.dataset.v === v)); render(); window.scrollTo(0, 0); }
$('#hTitle').parentElement.addEventListener('click', () => { if (T) tripForm(T); });
$('#hTitle').parentElement.style.cursor = 'pointer';
document.querySelectorAll('#tabs button').forEach(b => b.addEventListener('click', () => { if (!T && b.dataset.v !== 'impost') return; go(b.dataset.v); }));

function render() {
  header();
  const main = $('#main');
  if (!T) { main.innerHTML = welcomeHTML(); bindWelcome(); return; }
  ({cassa: renderCassa, mov: renderMov, persone: renderPersone, stampa: renderStampa, impost: renderImpost})[VIEW]();
}

// ---------- sheet (finestra dal basso) ----------
function sheet(title, bodyHTML, buttons = []) {
  const ov = document.createElement('div'); ov.className = 'overlay';
  ov.innerHTML = `<div class="sheet" role="dialog" aria-modal="true" aria-label="${esc(title)}"><div class="sh"><h3>${esc(title)}</h3><button class="iconbtn" data-close aria-label="Chiudi">${IC.close}</button></div><div class="sb">${bodyHTML}</div>${buttons.length ? '<div class="sf"></div>' : ''}</div>`;
  const sf = ov.querySelector('.sf');
  buttons.forEach(b => { const el = document.createElement('button'); el.className = 'btn ' + (b.cls || ''); el.textContent = b.label; el.type = 'button'; el.addEventListener('click', () => b.onClick(close)); sf.appendChild(el); });
  function close() { ov.remove(); document.body.style.overflow = ''; }
  ov.addEventListener('click', e => { if (e.target === ov || e.target.closest('[data-close]')) close(); });
  document.body.appendChild(ov); document.body.style.overflow = 'hidden';
  return {el: ov, close, q: s => ov.querySelector(s)};
}
function confirmSheet(title, text, okLabel, onOk, danger = true) {
  sheet(title, `<p style="margin:0">${text}</p>`, [{label: 'Annulla', cls: 'ghost', onClick: c => c()}, {label: okLabel, cls: danger ? 'primary' : 'primary', onClick: c => { c(); onOk(); }}]);
}
function accountOptions(sel) { const l = SET.accounts.slice(); if (sel && !l.includes(sel)) l.push(sel); return (l.length ? '' : '<option value="">Carta (conto non indicato)</option>') + l.map(a => `<option${a === sel ? ' selected' : ''}>${esc(a)}</option>`).join(''); }
function curOptions(sel, list = T.currencies) { return list.map(c => `<option${c === sel ? ' selected' : ''}>${esc(c)}</option>`).join(''); }
function peopleDatalist() { return `<datalist id="dlPeople">${T.people.map(p => `<option value="${esc(p)}">`).join('')}</datalist>`; }
function rememberPerson(n) { n = (n || '').trim(); if (n && !T.people.includes(n)) T.people.push(n); return n; }

// ---------- benvenuto ----------
function welcomeHTML() {
  return `<div class="card"><h2>Benvenuto</h2><p class="muted" style="margin:0">Crea il primo viaggio: ti servono solo nome, data di partenza e numero di partecipanti. I nomi delle persone li inserisci solo quando serve un rimborso.</p>
  <button class="btn primary big" id="wNew">Crea un viaggio</button>
  <button class="btn" id="wSample">Prova con un viaggio di esempio</button>
  <button class="btn ghost" id="wRestore">Ripristina da un backup</button></div>`;
}
function bindWelcome() {
  $('#wNew').onclick = () => tripForm(null);
  $('#wSample').onclick = loadSample;
  $('#wRestore').onclick = () => $('#fileRestore').click();
}

// ---------- CASSA ----------
function renderCassa() {
  const c = compute(T), today = todayISO();
  const ct = compute(T, today); // fino a oggi (uguale salvo date future)
  const curs = curList(c.cash, {all: true}).filter(x => T.currencies.includes(x) || Math.abs(c.cash[x]) > 0.004);
  const todaySpent = {}; T.movs.filter(m => m.date === today && m.type === 'exp').forEach(m => todaySpent[m.cur] = (todaySpent[m.cur] || 0) + m.amount);
  const nToday = T.movs.filter(m => m.date === today).length;
  const pendingObl = c.obligations.filter(o => o.amount - o.paid > 0.004), pendingAdv = c.advances.filter(a => a.amount - a.paid > 0.004);
  const sample = T.sample ? `<div class="sample"><span>Viaggio di esempio, dati inventati.</span><button class="btn sm" id="sDel">Elimina</button></div>` : '';
  const lastBk = T.lastBackup ? Math.floor((Date.now() - T.lastBackup) / 864e5) : null;
  const bkWarn = T.movs.length && (lastBk === null || lastBk >= 2) ? `<div class="warnbox">${lastBk === null ? 'Non hai ancora fatto un backup di questo viaggio.' : 'Ultimo backup ' + lastBk + ' giorni fa.'} Se perdi il telefono perdi i dati. <button class="btn sm" id="bkNow" style="margin-top:8px">Fai il backup ora</button></div>` : '';
  $('#main').innerHTML = `${sample}
  <section class="balance" aria-label="Saldo di cassa">
    <div class="eyebrow">In cassa ora</div>
    <div class="bal-list">${curs.map(k => `<div class="bal-row"><span class="cur">${esc(k)}</span><strong class="${c.cash[k] < -0.004 ? 'neg' : ''}">${fmt(c.cash[k])}</strong><small>${k === 'EUR' ? '' : c.rates[k] ? '≈ ' + fmt(c.cash[k] * c.rates[k], '€') : 'tasso ?'}</small></div>`).join('')}</div>
    <div class="bal-total"><span>Valore totale${c.cashEUR.ok ? '' : ' (parziale)'}</span><b>≈ ${fmt(c.cashEUR.s, '€')}</b></div>
  </section>
  <div class="actions"${T.solo ? '' : ' style="grid-template-columns:repeat(5,1fr)"'}>
    <button class="btn primary big" id="aExp">${IC.exp} Registra una spesa</button>
    <button class="btn" id="aDep">${IC.dep}${T.solo ? 'Contanti' : 'Versamento'}</button>
    <button class="btn" id="aFx">${IC.fx}Cambio</button>
    <button class="btn" id="aAtm">${IC.atm}Prelievo</button>
    ${T.solo ? '' : `<button class="btn" id="aRef">${IC.ref}Rimborso</button>`}
    <button class="btn" id="aAdj">${IC.adj}Conta ${T.solo ? 'soldi' : 'cassa'}</button>
  </div>
  <section class="card">
    <div class="row between"><h2>Oggi · ${dayNum(T, today) >= 1 ? 'Giorno ' + dayNum(T, today) : longDate(today)}</h2><span class="muted small">${nToday} moviment${nToday === 1 ? 'o' : 'i'}</span></div>
    <dl class="kv"><dt>Spese di oggi</dt><dd>${multi(todaySpent)}</dd><dt>Progressivo spese</dt><dd>${multi(ct.spent)}</dd></dl>
    <button class="btn primary" id="aEve">${IC.moon} Resoconto serale</button>
  </section>
  <section class="card">
    <h2>Dall'inizio del viaggio</h2>
    <dl class="kv">
      <dt>Versato in cassa</dt><dd>${multi(c.deposits)}</dd>
      <dt>Spese totali${c.spentEUR.ok ? '' : ' (senza le valute prive di tasso)'}</dt><dd>≈ ${fmt(c.spentEUR.s, '€')}</dd>
      <dt>Costo a testa per chi ha partecipato a tutto</dt><dd>≈ ${fmt(c.fullCostEUR, '€')}</dd>
      <dt>Resterebbe a testa se chiudessi oggi</dt><dd>≈ ${fmt(c.share, '€')}</dd>
    </dl>
    ${c.cashEUR.ok && c.spentEUR.ok && Object.keys(c.people).every(n => sumOK(c, n)) ? '' : `<div class="warnbox">Manca il tasso di cambio di ${missingRates(c).join(', ')}: gli euro equivalenti sono incompleti. <button class="btn sm" id="goRates" style="margin-top:6px">Imposta il tasso</button></div>`}
  </section>
  ${budgetCardHTML()}
  ${pendingObl.length || pendingAdv.length ? `<section class="card"><h2>Da sistemare</h2>
    ${pendingObl.map(o => `<div class="row between small"><span><b>${esc(o.person)}</b> · quota di “${esc(o.m.desc)}”</span><b>${fmt(o.amount - o.paid, o.cur)}</b></div>`).join('')}
    ${pendingAdv.map(a => `<div class="row between small"><span><b>${esc(a.person)}</b> · ha anticipato “${esc(a.m.desc)}”</span><b>${fmt(a.amount - a.paid, a.cur)}</b></div>`).join('')}
    <div class="grid2"><button class="btn sm primary" id="goRef">Rimborsa</button><button class="btn sm" id="goPers">Vai a Persone</button></div></section>` : ''}
  ${bkWarn}`;
  $('#aExp').onclick = () => expForm(null); $('#aDep').onclick = () => depForm(null); $('#aFx').onclick = () => fxForm(null);
  if ($('#aRef')) $('#aRef').onclick = () => refundSheet(); $('#aAtm').onclick = () => atmForm(null); $('#aAdj').onclick = () => countForm(); $('#aEve').onclick = () => eveningSheet(today);
  if ($('#goPers')) $('#goPers').onclick = () => go('persone');
  if ($('#goRef')) $('#goRef').onclick = () => refundSheet();
  if ($('#goRates')) $('#goRates').onclick = () => go('impost');
  if ($('#bkNow')) $('#bkNow').onclick = exportBackup;
  if ($('#goBudget')) $('#goBudget').onclick = () => budgetForm();
  if ($('#sDel')) $('#sDel').onclick = () => confirmSheet('Eliminare l\'esempio?', 'Il viaggio di esempio verrà cancellato.', 'Elimina', () => deleteTrip(T.id));
}

function budgetCardHTML() {
  const b = budgetInfo(T);
  if (!b) return T.voc ? `<section class="card"><div class="row between"><h2>Budget del viaggio</h2><button class="btn sm" id="goBudget">Imposta</button></div><span class="muted small">Nessun budget impostato: indica il tetto e, se vuoi, quanto prevedi per ogni voce.</span></section>` : '';
  const pct = b.total ? b.spent / b.total : null;
  const bar = pct == null ? '' : `<div style="height:10px;border-radius:6px;background:var(--surface2);border:1px solid var(--line);overflow:hidden;margin:4px 0 8px"><div style="height:100%;width:${Math.min(100, pct * 100).toFixed(1)}%;background:${pct > 1 ? 'var(--neg)' : pct >= 0.9 ? 'var(--gold)' : 'var(--pos)'}"></div></div>`;
  const who = T.solo ? '' : '<span class="hint">Nei viaggi di gruppo conta la tua quota delle spese.</span>';
  const kv = [];
  kv.push(`<dt>Speso</dt><dd>≈ ${fmt(b.spent, '€')}${b.total ? ' di ' + fmt(b.total, '€') + ' (' + Math.round(pct * 100) + '%)' : ''}</dd>`);
  if (b.total) kv.push(`<dt>Residuo</dt><dd class="${b.total - b.spent < 0 ? 'neg' : ''}">≈ ${fmt(b.total - b.spent, '€')}</dd>`);
  kv.push(`<dt>Media al giorno (${b.elapsed} gg)</dt><dd>≈ ${fmt(b.spent / b.elapsed, '€')}${b.total && b.totDays ? ' · obiettivo ' + fmt(b.total / b.totDays, '€') : ''}</dd>`);
  if (b.total && b.left) kv.push(`<dt>Per restare nel budget, nei ${b.left} gg che restano</dt><dd>≈ ${fmt(Math.max(0, b.total - b.spent) / b.left, '€')} al giorno</dd>`);
  const warn = pct != null && pct > 1 ? `<div class="warnbox"><b>Budget superato</b> di ${fmt(b.spent - b.total, '€')}.</div>` : pct != null && pct >= 0.9 ? `<div class="warnbox"><b>Attenzione:</b> hai usato il ${Math.round(pct * 100)}% del budget.</div>` : '';
  const line = (r, extra) => `<div class="row between small"><span>${esc(r.k)}</span><b>${extra}</b></div>`;
  const over = b.over.length ? `<div class="warnbox"><b>Voci che hanno sforato</b>${b.over.map(r => line(r, '+' + fmt(r.spent - r.budget, '€') + ' <span class="muted">(' + fmt(r.spent) + ' su ' + fmt(r.budget) + ')</span>')).join('')}</div>` : '';
  const near = b.near.length ? `<div class="warnbox"><b>Voci oltre il 90%</b>${b.near.map(r => line(r, Math.round(r.pct * 100) + '% <span class="muted">(' + fmt(r.spent) + ' su ' + fmt(r.budget) + ')</span>')).join('')}</div>` : '';
  const nb = b.rows.length && b.noBudget.length ? `<details class="small"><summary class="muted">Spese in voci senza budget: ≈ ${fmt(b.noBudget.reduce((a, r) => a + r.spent, 0), '€')}</summary>${b.noBudget.map(r => line(r, fmt(r.spent, '€'))).join('')}</details>` : '';
  const miss = b.miss.length ? `<div class="warnbox">Manca il tasso di ${esc(b.miss.join(', '))}: quelle spese non sono contate.</div>` : '';
  return `<section class="card"><div class="row between"><h2>Budget del viaggio</h2><button class="btn sm" id="goBudget">Modifica</button></div>${bar}<dl class="kv">${kv.join('')}</dl>${who}${warn}${over}${near}${nb}${miss}</section>`;
}
function budgetForm() {
  const b = T.budget || (T.budget = {total: null, voci: {}}); b.voci = b.voci || {};
  const keys = T.categories.filter(k => k !== UNJ);
  if (T.solo && !keys.includes(UNJ)) keys.push(UNJ);
  const days = T.end && T.end >= T.start ? dayNum(T, T.end) : null;
  const s = sheet('Budget del viaggio', `<p class="muted small" style="margin:0">Importi in euro${T.solo ? '' : ', per la tua quota'}. Il tetto è il totale che non vuoi superare${days ? ' (' + days + ' giorni)' : ''}; le voci sono facoltative: lascia vuote quelle che non vuoi controllare.</p>
    <label class="f">Tetto totale del viaggio, €<input class="inp num" id="bTot" inputmode="decimal" placeholder="es. 3950" value="${numIn(b.total)}"></label>
    <div class="hint" id="bSum"></div>
    ${keys.map((k, i) => `<label class="f">${esc(k)}<input class="inp" data-bv="${i}" inputmode="decimal" placeholder="—" value="${numIn(b.voci[k])}"></label>`).join('')}`,
    [{label: 'Salva', cls: 'primary', onClick: async c => {
      const t = parseNum(s.q('#bTot').value); const voci = {};
      s.el.querySelectorAll('[data-bv]').forEach(inp => { const v = parseNum(inp.value); if (v > 0) voci[keys[+inp.dataset.bv]] = r2(v); });
      for (const k in b.voci) if (!keys.includes(k) && b.voci[k] > 0) voci[k] = b.voci[k];   // voci disattivate: il budget resta
      T.budget = {total: t > 0 ? r2(t) : null, voci};
      await saveTrip(); c(); render(); toast('Budget salvato');
    }}]);
  const sum = () => { let tot = 0; s.el.querySelectorAll('[data-bv]').forEach(inp => { const v = parseNum(inp.value); if (v > 0) tot += v; }); const t = parseNum(s.q('#bTot').value); s.q('#bSum').textContent = tot ? 'Somma delle voci: ' + fmt(tot, '€') + (t > 0 ? (Math.abs(tot - t) < 0.005 ? ', uguale al tetto' : tot > t ? ', supera il tetto di ' + fmt(tot - t, '€') : ', sotto il tetto di ' + fmt(t - tot, '€')) : '') : ''; };
  s.el.querySelectorAll('input').forEach(i => i.addEventListener('input', sum)); sum();
}

// ---------- MOVIMENTI ----------
function movLine(m, rec, c) {
  let ic = 'exp', cls = 'out', title = '', l2 = [], amt = '', sub = '';
  if (m.type === 'exp') {
    title = m.desc || m.cat; amt = '−' + fmt(m.amount, m.cur);
    l2.push(`<span>${esc(m.cat)}</span>`); if (m.place) l2.push(`<span>${esc(m.place)}</span>`);
    if (rec[m.id]) l2.push(`<span class="pill">${rec[m.id]}</span>`); else l2.push(`<span class="pill grey">senza ricevuta</span>`);
    if (m.paidBy) l2.push(`<span class="pill gold">pagato da ${esc(m.paidBy)}</span>`);
    if ((m.excluded || []).length) l2.push(`<span class="pill gold">${m.excluded.length} non partecipant${m.excluded.length === 1 ? 'e' : 'i'}</span>`);
    if (m.method === 'card') l2.push(`<span class="pill">carta${m.account ? ' ' + esc(m.account) : ''}</span>`);
    if (m.paidBy || m.method === 'card') { amt = fmt(m.amount, m.cur); sub = 'fuori cassa'; }
  }
  else if (m.type === 'atm') { ic = 'atm'; cls = 'in'; title = 'Prelievo' + (m.account ? ' da ' + m.account : ''); amt = '+' + fmt(m.amount, m.cur); if (m.eurAmt) sub = '−' + fmt(m.eurAmt, '€'); if (m.note) l2.push(`<span>${esc(m.note)}</span>`); } else if (m.type === 'dep') { ic = 'dep'; cls = 'in'; title = m.who ? 'Versamento di ' + m.who : 'Versamento del gruppo'; amt = '+' + fmt(m.amount, m.cur); if (m.perHead) sub = fmt(m.perHead, m.cur) + ' a testa'; if (m.note) l2.push(`<span>${esc(m.note)}</span>`); }
  else if (m.type === 'fx') { ic = 'fx'; cls = ''; title = 'Cambio ' + m.fromCur + ' → ' + m.toCur; amt = '+' + fmt(m.toAmt, m.toCur); sub = '−' + fmt(m.fromAmt, m.fromCur); l2.push(`<span>1 ${esc(m.fromCur)} = ${NF.format(m.toAmt / m.fromAmt)} ${esc(m.toCur)}</span>`); if (m.note) l2.push(`<span>${esc(m.note)}</span>`); }
  else if (m.type === 'ref') { ic = 'ref'; title = 'Rimborso a ' + m.person; amt = '−' + fmt(m.amount, m.cur); const e = T.movs.find(x => x.id === m.expId); l2.push(`<span>${m.kind === 'adv' ? 'anticipo' : 'quota'}${e ? ' di “' + esc(e.desc) + '”' : ''}</span>`); if (m.note) l2.push(`<span>${esc(m.note)}</span>`); }
  else if (m.type === 'adj') { ic = 'adj'; cls = m.amount >= 0 ? 'in' : 'out'; title = 'Rettifica dopo conteggio'; amt = (m.amount >= 0 ? '+' : '−') + fmt(Math.abs(m.amount), m.cur); if (m.note) l2.push(`<span>${esc(m.note)}</span>`); }
  return `<button class="mov" data-id="${m.id}"><span class="ic ${cls}">${IC[ic]}</span><span class="d"><div class="l1">${esc(title)}</div><div class="l2"><span>${esc(m.time || '')}</span>${l2.join('')}</div></span><span class="a ${m.type === 'dep' ? 'pos' : ''}">${amt}${sub ? `<small>${sub}</small>` : ''}</span></button>`;
}
let movFilter = 'tutti';
function renderMov() {
  const rec = receiptNumbers(T);
  const F = {tutti: () => true, spese: m => m.type === 'exp', cassa: m => m.type !== 'exp', senza: m => m.type === 'exp' && !m.photo};
  const ms = T.movs.filter(F[movFilter]).sort(byTime).reverse();
  const days = [...new Set(ms.map(m => m.date))];
  const filt = `<div class="seg" role="tablist">${[['tutti', 'Tutti'], ['spese', 'Spese'], ['cassa', 'Cassa'], ['senza', 'Senza ricevuta']].map(([k, l]) => `<button data-f="${k}" class="${movFilter === k ? 'on' : ''}">${l}</button>`).join('')}</div>`;
  $('#main').innerHTML = filt + (ms.length ? days.map(d => {
    const dm = ms.filter(m => m.date === d); const sp = {}; dm.filter(m => m.type === 'exp').forEach(m => sp[m.cur] = (sp[m.cur] || 0) + m.amount);
    const n = dayNum(T, d);
    return `<div class="dayhead"><b>${n >= 1 ? 'Giorno ' + n + ' · ' : ''}${longDate(d)}</b><span class="muted small">${Object.keys(sp).length ? 'spese ' + multi(sp) : ''}</span></div><div class="movlist">${dm.map(m => movLine(m, rec)).join('')}</div>`;
  }).join('') : `<div class="empty card"><span>Nessun movimento${movFilter !== 'tutti' ? ' con questo filtro' : ''}.</span>${movFilter === 'tutti' ? '<button class="btn primary" id="mFirst">Registra il primo versamento</button>' : ''}</div>`);
  document.querySelectorAll('.seg button').forEach(b => b.onclick = () => { movFilter = b.dataset.f; renderMov(); });
  document.querySelectorAll('.mov').forEach(b => b.onclick = () => editMov(b.dataset.id));
  if ($('#mFirst')) $('#mFirst').onclick = () => depForm(null);
}
function editMov(id) {
  const m = T.movs.find(x => x.id === id); if (!m) return;
  ({exp: expForm, dep: depForm, fx: fxForm, ref: refForm, adj: adjForm, atm: atmForm})[m.type](m);
}
async function removeMov(m) {
  T.movs = T.movs.filter(x => x.id !== m.id && !(m.type === 'exp' && x.type === 'ref' && x.expId === m.id && x.auto));
  if (m.photo) { await store.del('photos', m.photo); }
  await saveTrip(); render(); toast(TYPE_LABEL[m.type] + ' eliminato');
}
function deleteButton(m, s) {
  return {label: 'Elimina', cls: 'danger', onClick: c => {
    const linked = m.type === 'exp' ? T.movs.filter(x => x.type === 'ref' && x.expId === m.id && x.auto).length : 0;
    confirmSheet('Eliminare questo movimento?', linked ? `Verranno eliminati anche ${linked} rimborsi collegati.` : 'L\'operazione non si può annullare.', 'Elimina', () => { c(); removeMov(m); });
  }};
}
function stampFields(m) {
  return `<div class="grid2"><label class="f">Data<input class="inp" type="date" id="fDate" value="${esc(m?.date || todayISO())}"></label><label class="f">Ora<input class="inp" type="time" id="fTime" value="${esc(m?.time || nowTime())}"></label></div>`;
}

// ---------- form SPESA ----------
function expForm(m) {
  const isNew = !m; const d = m ? JSON.parse(JSON.stringify(m)) : {type: 'exp', cur: T.lastCur || T.currencies[0], cat: '', excluded: [], refundNow: T.lastRefundNow !== false, photo: null};
  let photoBlob = null, photoRemoved = false;
  const body = `
    <div class="amount"><input class="inp num" id="fAmt" inputmode="decimal" placeholder="0,00" value="${numIn(d.amount)}" aria-label="Importo"><select class="inp" id="fCur" aria-label="Valuta">${curOptions(d.cur)}</select></div>
    <label class="f">Motivo della spesa<input class="inp" id="fDesc" value="${esc(d.desc || '')}" placeholder="es. Pullman Kathmandu–Pokhara"></label>
    <label class="f">Luogo<input class="inp" id="fPlace" value="${esc(d.place || '')}" placeholder="es. Pokhara"></label>
    <div class="f" style="display:flex;flex-direction:column;gap:6px"><span class="f">Categoria</span><div class="chips" id="fCats"></div></div>
    <div class="f" style="display:flex;flex-direction:column;gap:8px"><span class="f">Ricevuta</span>
      <div class="photo" id="fPhoto"></div>
      <div class="row"><button class="btn sm" type="button" id="fCam">${IC.cam} Fotografa</button><button class="btn sm ghost" type="button" id="fGal">Dalla galleria</button></div>
      <input class="inp" id="fNoRec" placeholder="Se non c'è ricevuta: perché (es. mancia autisti concordata col referente)" value="${esc(d.noReceipt || '')}">
    </div>
    <div class="f" style="display:flex;flex-direction:column;gap:6px"><span class="f">${T.solo ? 'Pagato con' : 'Chi ha pagato'}</span>
      <div class="seg" id="fPay">${T.solo ? '<button type="button" data-p="cassa">Contanti</button><button type="button" data-p="card">Carta</button>' : '<button type="button" data-p="cassa">La cassa</button><button type="button" data-p="me">Io, con carta</button><button type="button" data-p="pers">Un altro</button>'}</div>
      <input class="inp" id="fPaidBy" list="dlPeople" placeholder="Nome di chi ha pagato con la sua carta" value="${esc(isMe(d.paidBy) && d.method === 'card' ? '' : d.paidBy || '')}">
      <select class="inp" id="fAcc" aria-label="Conto della carta">${accountOptions(d.account)}</select>
      <span class="hint" id="fPayHint"></span>
    </div>
    <div class="f" style="display:${T.solo ? 'none' : 'flex'};flex-direction:column;gap:6px"><span class="f">Chi ha partecipato</span>
      <div class="seg" id="fWho"><button type="button" data-w="all">Tutto il gruppo</button><button type="button" data-w="some">Qualcuno no</button></div>
      <div id="fExclBox" style="display:flex;flex-direction:column;gap:8px">
        <div class="chips" id="fExcl"></div>
        <div class="row"><input class="inp" id="fExclName" list="dlPeople" placeholder="Nome di chi NON ha partecipato"><button class="btn sm" type="button" id="fExclAdd">Aggiungi</button></div>
        <div class="calc" id="fCalc"></div>
        <label class="check"><input type="checkbox" id="fRefNow" ${d.refundNow !== false ? 'checked' : ''}> Rimborso dato subito in contanti dalla cassa</label>
        <span class="hint">Se non lo dai subito, resta tra i rimborsi in sospeso: lo paghi dopo con il pulsante Rimborso.</span>
      </div>
    </div>
    ${stampFields(d)}${peopleDatalist()}`;
  const s = sheet(isNew ? 'Nuova spesa' : 'Modifica spesa', body, [
    ...(isNew ? [] : [deleteButton(m)]),
    {label: 'Salva', cls: 'primary', onClick: async close => {
      const amt = parseNum(s.q('#fAmt').value);
      if (!(amt > 0)) { toast('Scrivi l\'importo della spesa'); s.q('#fAmt').focus(); return; }
      d.amount = r2(amt); d.cur = s.q('#fCur').value; d.desc = s.q('#fDesc').value.trim(); d.place = s.q('#fPlace').value.trim();
      if (!d.desc) { toast('Scrivi il motivo della spesa'); s.q('#fDesc').focus(); return; }
      if (!d.cat) { if (T.voc) { toast('Scegli la voce della spesa'); return; } d.cat = 'Varie'; }
      d.noReceipt = s.q('#fNoRec').value.trim();
      if (pay === 'me' && !myName()) { toast('Scrivi prima il tuo nome in Viaggio › Per il budget'); return; }
      d.method = pay === 'card' || pay === 'me' ? 'card' : ''; d.account = d.method ? s.q('#fAcc').value : '';
      d.paidBy = pay === 'pers' ? rememberPerson(s.q('#fPaidBy').value) : pay === 'me' ? rememberPerson(myName()) : '';
      if (pay === 'pers' && !d.paidBy) { toast('Scrivi chi ha pagato'); return; }
      if (pay === 'pers' && isMe(d.paidBy)) { toast('Se hai pagato tu, scegli “Io, con carta”'); return; }
      if (who === 'all') d.excluded = [];
      if (d.excluded.length >= T.n) { toast('I non partecipanti sono troppi rispetto al gruppo'); return; }
      d.excluded.forEach(rememberPerson);
      d.refundNow = s.q('#fRefNow').checked; if (d.excluded.length) T.lastRefundNow = d.refundNow;
      d.date = s.q('#fDate').value || todayISO(); d.time = s.q('#fTime').value || '';
      if (photoBlob) { if (d.photo) await store.del('photos', d.photo); d.photo = uid(); await store.put('photos', photoBlob, d.photo); }
      else if (photoRemoved && d.photo) { await store.del('photos', d.photo); d.photo = null; }
      if (isNew) { d.id = uid(); d.seq = nextSeq(); T.movs.push(d); }
      else { Object.assign(m, d); }
      const target = isNew ? d : m;
      // rimborsi automatici
      T.movs = T.movs.filter(x => !(x.type === 'ref' && x.expId === target.id && x.auto));
      if (target.refundNow && target.excluded.length) {
        const share = expShare(T, target);
        target.excluded.forEach(p => T.movs.push({id: uid(), seq: nextSeq(), type: 'ref', kind: 'obl', auto: true, person: p, amount: share, cur: target.cur, expId: target.id, date: target.date, time: target.time}));
      }
      T.lastCur = d.cur; if (!T.categories.includes(d.cat)) T.categories.push(d.cat);
      await saveTrip(); close(); render(); toast(isNew ? 'Spesa registrata' : 'Spesa aggiornata');
    }}]);
  // categorie
  const drawCats = () => {
    const chip = (c, label) => `<button type="button" class="chip${c === d.cat ? ' on' : ''}" data-c="${esc(c)}">${esc(label)}</button>`;
    if (T.voc) {
      const act = T.categories.filter(k => k !== UNJ); if (d.cat && !act.includes(d.cat)) act.push(d.cat);
      const groups = VOC.map(([cat]) => [cat, act.filter(k => k === cat || k.startsWith(cat + SEP))]).filter(g => g[1].length);
      const other = act.filter(k => !VOC_KEYS.includes(k));
      s.q('#fCats').innerHTML = groups.map(([cat, ks]) => ks.length === 1 && ks[0] === cat ? chip(cat, cat) : `<span class="hint" style="flex-basis:100%;margin-top:4px">${esc(cat)}</span>` + ks.map(k => chip(k, catShort(k))).join('')).join('')
        + (other.length ? `<span class="hint" style="flex-basis:100%;margin-top:4px">Altre voci</span>` + other.map(k => chip(k, k)).join('') : '')
        + `<button type="button" class="chip add" id="fCatNew">+ Altra voce</button>`;
    } else
    s.q('#fCats').innerHTML = T.categories.map(c => chip(c, c)).join('') + `<button type="button" class="chip add" id="fCatNew">+ Nuova</button>`;
    s.q('#fCats').querySelectorAll('[data-c]').forEach(b => b.onclick = () => { d.cat = b.dataset.c; drawCats(); });
    s.q('#fCatNew').onclick = () => {
      const box = document.createElement('div'); box.className = 'row'; box.innerHTML = `<input class="inp" id="fCatName" placeholder="${T.voc ? 'Solo se nessuna voce va bene' : 'Nome della categoria'}"><button class="btn sm primary" type="button">Crea</button>`;
      s.q('#fCats').replaceWith(box); const inp = box.querySelector('input'); inp.focus();
      box.querySelector('button').onclick = () => { const v = inp.value.trim(); if (v) { if (!T.categories.includes(v)) T.categories.push(v); d.cat = v; } const ch = document.createElement('div'); ch.className = 'chips'; ch.id = 'fCats'; box.replaceWith(ch); drawCats(); };
    };
  };
  drawCats();
  // foto
  const drawPhoto = async () => {
    const box = s.q('#fPhoto'); let url = null;
    if (photoBlob) url = URL.createObjectURL(photoBlob); else if (d.photo && !photoRemoved) url = await getPhotoURL(d.photo);
    box.innerHTML = url ? `<img src="${url}" alt="Scontrino"><div class="small"><div>Scontrino allegato</div><button class="btn sm ghost" type="button" id="fPhDel">Togli foto</button></div>` : `<span class="hint">Nessuna foto.</span>`;
    s.q('#fNoRec').hidden = !!url;
    if (s.q('#fPhDel')) s.q('#fPhDel').onclick = () => { photoBlob = null; photoRemoved = true; drawPhoto(); };
  };
  drawPhoto();
  const pick = inputSel => { const inp = $(inputSel); inp.value = ''; inp.onchange = async () => { const f = inp.files[0]; if (!f) return; try { photoBlob = await compressImage(f); photoRemoved = false; drawPhoto(); } catch (e) { toast('Non riesco a leggere la foto'); } }; inp.click(); };
  s.q('#fCam').onclick = () => pick('#fileCam'); s.q('#fGal').onclick = () => pick('#fileGal');
  // pagato da
  let pay = d.method === 'card' ? (T.solo ? 'card' : 'me') : d.paidBy ? 'pers' : 'cassa';
  const PAYHINT = {
    pers: 'La cassa non si muove: a questa persona spetta l\'importo, che puoi rimborsare in contanti o lasciare a credito fino alla chiusura.',
    me: 'La cassa non si muove: l\'importo ti spetta come anticipo, da rimborsare dalla cassa. Nel file per il budget risulta pagato con questa carta.',
    card: 'I contanti non si muovono: la spesa va sul conto scelto.'};
  const drawPay = () => {
    s.q('#fPay').querySelectorAll('button').forEach(b => b.classList.toggle('on', b.dataset.p === pay));
    s.q('#fPaidBy').hidden = pay !== 'pers'; s.q('#fAcc').hidden = !(pay === 'me' || pay === 'card');
    s.q('#fPayHint').hidden = !PAYHINT[pay]; s.q('#fPayHint').textContent = (PAYHINT[pay] || '') + ((pay === 'me' || pay === 'card') && !SET.accounts.length ? ' Puoi aggiungere i tuoi conti Bunq in Viaggio › Per il budget.' : '');
  };
  s.q('#fPay').querySelectorAll('button').forEach(b => b.onclick = () => { pay = b.dataset.p; drawPay(); if (pay === 'pers') s.q('#fPaidBy').focus(); });
  drawPay();
  // partecipanti
  let who = d.excluded.length ? 'some' : 'all';
  const drawWho = () => {
    s.q('#fWho').querySelectorAll('button').forEach(b => b.classList.toggle('on', b.dataset.w === who));
    s.q('#fExclBox').hidden = who !== 'some';
    s.q('#fExcl').innerHTML = d.excluded.map((p, i) => `<button type="button" class="chip on" data-i="${i}">${esc(p)}<span class="x" aria-label="togli">×</span></button>`).join('') || '<span class="hint">Aggiungi i nomi di chi non ha partecipato.</span>';
    s.q('#fExcl').querySelectorAll('[data-i]').forEach(b => b.onclick = () => { d.excluded.splice(+b.dataset.i, 1); drawWho(); });
    const amt = parseNum(s.q('#fAmt').value), k = d.excluded.length, part = T.n - k;
    s.q('#fCalc').innerHTML = k && amt > 0 && part > 0 ? `Importo = quanto ha pagato davvero la cassa per chi c'era. Hanno partecipato in <b>${part}</b> su ${T.n}. A ciascun non partecipante spettano <b>${fmt(r2(amt / part), s.q('#fCur').value)}</b> (costo diviso per chi ha partecipato).` : 'Come importo scrivi quanto ha pagato davvero la cassa per chi ha partecipato. La quota di rimborso si calcola da sola.';
  };
  s.q('#fWho').querySelectorAll('button').forEach(b => b.onclick = () => { who = b.dataset.w; drawWho(); });
  const addExcl = () => { const v = s.q('#fExclName').value.trim(); if (v && !d.excluded.includes(v)) d.excluded.push(v); s.q('#fExclName').value = ''; drawWho(); s.q('#fExclName').focus(); };
  s.q('#fExclAdd').onclick = addExcl; s.q('#fExclName').addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); addExcl(); } });
  s.q('#fAmt').addEventListener('input', drawWho); s.q('#fCur').addEventListener('change', drawWho);
  drawWho();
  if (isNew) setTimeout(() => s.q('#fAmt').focus(), 60);
}
function compressImage(file) {
  return new Promise((res, rej) => {
    const url = URL.createObjectURL(file); const img = new Image();
    img.onload = () => {
      const max = 1600; let {width: w, height: h} = img; const k = Math.min(1, max / Math.max(w, h)); w = Math.round(w * k); h = Math.round(h * k);
      const cv = document.createElement('canvas'); cv.width = w; cv.height = h; cv.getContext('2d').drawImage(img, 0, 0, w, h);
      URL.revokeObjectURL(url); cv.toBlob(b => b ? res(b) : rej(new Error('blob')), 'image/jpeg', 0.72);
    };
    img.onerror = () => { URL.revokeObjectURL(url); rej(new Error('img')); }; img.src = url;
  });
}

// ---------- form VERSAMENTO ----------
function depForm(m) {
  const isNew = !m; const d = m ? {...m} : {type: 'dep', cur: 'EUR', who: ''};
  let mode = d.who ? 'one' : 'group';
  const body = `<div class="seg" id="dMode"${T.solo ? ' hidden' : ''}><button type="button" data-m="group">Tutto il gruppo</button><button type="button" data-m="one">Una persona</button></div>
   <div id="dGroup" style="display:flex;flex-direction:column;gap:10px"><label class="f">${T.solo ? 'Contanti che hai con te' : 'Quota a testa'}<div class="amount"><input class="inp num" id="dPer" inputmode="decimal" placeholder="0,00" value="${numIn(d.perHead)}"><select class="inp" id="dCur">${curOptions(d.cur)}</select></div></label><div class="calc" id="dCalc"${T.solo ? ' hidden' : ''}></div>${T.solo ? '<span class="hint">I soldi che hai già in tasca alla partenza: non vanno nel file per il budget, perché sono già nel tuo portafoglio.</span>' : ''}</div>
   <div id="dOne" style="display:flex;flex-direction:column;gap:10px"><input class="inp" id="dWho" list="dlPeople" placeholder="Nome" value="${esc(d.who)}"><div class="amount"><input class="inp num" id="dAmt" inputmode="decimal" placeholder="0,00" value="${d.who ? numIn(d.amount) : ''}"><select class="inp" id="dCur2">${curOptions(d.cur)}</select></div><span class="hint">Per chi versa una cifra diversa dagli altri. Gli resta a credito e torna nella chiusura finale.</span></div>
   <label class="f">Nota<input class="inp" id="dNote" value="${esc(d.note || '')}" placeholder="es. Cassa iniziale, Ricarica a metà viaggio"></label>
   ${stampFields(d)}${peopleDatalist()}`;
  const s = sheet(T.solo ? 'Contanti con te' : isNew ? 'Versamento in cassa' : 'Modifica versamento', body, [...(isNew ? [] : [deleteButton(m)]), {label: 'Salva', cls: 'primary', onClick: async close => {
    if (mode === 'group') { const per = parseNum(s.q('#dPer').value); if (!(per > 0)) { toast('Scrivi la quota a testa'); return; } d.perHead = r2(per); d.amount = r2(per * T.n); d.cur = s.q('#dCur').value; d.who = ''; }
    else { const a = parseNum(s.q('#dAmt').value); d.who = rememberPerson(s.q('#dWho').value); if (!d.who || !(a > 0)) { toast('Scrivi nome e importo'); return; } d.amount = r2(a); d.cur = s.q('#dCur2').value; delete d.perHead; }
    d.note = s.q('#dNote').value.trim(); d.date = s.q('#fDate').value || todayISO(); d.time = s.q('#fTime').value;
    if (isNew) { d.id = uid(); d.seq = nextSeq(); T.movs.push(d); } else Object.assign(m, d);
    await saveTrip(); close(); render(); toast('Versamento registrato');
  }}]);
  const draw = () => { s.q('#dMode').querySelectorAll('button').forEach(b => b.classList.toggle('on', b.dataset.m === mode)); s.q('#dGroup').hidden = mode !== 'group'; s.q('#dOne').hidden = mode !== 'one'; const per = parseNum(s.q('#dPer').value); s.q('#dCalc').innerHTML = per > 0 ? `${T.n} partecipanti × ${fmt(per, s.q('#dCur').value)} = <b>${fmt(per * T.n, s.q('#dCur').value)}</b>` : `Verrà moltiplicata per ${T.n} partecipanti.`; };
  s.q('#dMode').querySelectorAll('button').forEach(b => b.onclick = () => { mode = b.dataset.m; draw(); });
  s.q('#dPer').addEventListener('input', draw); s.q('#dCur').addEventListener('change', draw); draw();
}

// ---------- form CAMBIO ----------
function fxForm(m) {
  const isNew = !m; const other = T.currencies.find(c => c !== 'EUR') || '';
  const d = m ? {...m} : {type: 'fx', fromCur: 'EUR', toCur: other};
  const body = `${T.currencies.length < 2 ? `<div class="warnbox">Aggiungi prima la valuta locale. <button class="btn sm" type="button" id="xAddCur" style="margin-top:6px">Aggiungi valuta</button></div>` : ''}
   <label class="f">Dai<div class="amount"><input class="inp num" id="xFrom" inputmode="decimal" placeholder="0,00" value="${numIn(d.fromAmt)}"><select class="inp" id="xFromCur">${curOptions(d.fromCur)}</select></div></label>
   <label class="f">Ricevi<div class="amount"><input class="inp num" id="xTo" inputmode="decimal" placeholder="0,00" value="${numIn(d.toAmt)}"><select class="inp" id="xToCur">${curOptions(d.toCur)}</select></div></label>
   <div class="calc" id="xCalc"></div>
   <label class="f">Dove / nota<input class="inp" id="xNote" value="${esc(d.note || '')}" placeholder="es. Money changer Thamel"></label>${stampFields(d)}`;
  const s = sheet(isNew ? 'Cambio valuta' : 'Modifica cambio', body, [...(isNew ? [] : [deleteButton(m)]), {label: 'Salva', cls: 'primary', onClick: async close => {
    const a = parseNum(s.q('#xFrom').value), b = parseNum(s.q('#xTo').value);
    if (!(a > 0 && b > 0)) { toast('Scrivi le due cifre del cambio'); return; }
    if (s.q('#xFromCur').value === s.q('#xToCur').value) { toast('Le due valute devono essere diverse'); return; }
    Object.assign(d, {fromAmt: r2(a), toAmt: r2(b), fromCur: s.q('#xFromCur').value, toCur: s.q('#xToCur').value, note: s.q('#xNote').value.trim(), date: s.q('#fDate').value || todayISO(), time: s.q('#fTime').value});
    if (isNew) { d.id = uid(); d.seq = nextSeq(); T.movs.push(d); } else Object.assign(m, d);
    T.lastCur = d.toCur; await saveTrip(); close(); render(); toast('Cambio registrato');
  }}]);
  const draw = () => { const a = parseNum(s.q('#xFrom').value), b = parseNum(s.q('#xTo').value); s.q('#xCalc').textContent = a > 0 && b > 0 ? `Tasso ottenuto: 1 ${s.q('#xFromCur').value} = ${NF.format(b / a)} ${s.q('#xToCur').value}  ·  1 ${s.q('#xToCur').value} = ${(a / b).toFixed(5).replace('.', ',')} ${s.q('#xFromCur').value}` : 'Il tasso si calcola dalle due cifre.'; };
  ['#xFrom', '#xTo'].forEach(x => s.q(x).addEventListener('input', draw)); ['#xFromCur', '#xToCur'].forEach(x => s.q(x).addEventListener('change', draw)); draw();
  if (s.q('#xAddCur')) s.q('#xAddCur').onclick = () => { s.close(); addCurrency(() => fxForm(null)); };
}

// ---------- form PRELIEVO (bancomat con la carta di un conto Bunq) ----------
function atmForm(m) {
  const isNew = !m; const other = T.currencies.find(c => c !== 'EUR') || 'EUR';
  const d = m ? {...m} : {type: 'atm', cur: T.lastCur && T.lastCur !== 'EUR' ? T.lastCur : other, account: SET.accounts[0] || ''};
  const body = `<label class="f">Ricevi in contanti<div class="amount"><input class="inp num" id="aAmt" inputmode="decimal" placeholder="0,00" value="${numIn(d.amount)}"><select class="inp" id="aCur">${curOptions(d.cur)}</select></div></label>
   <label class="f">Dal conto<select class="inp" id="aAcc">${accountOptions(d.account)}</select></label>
   <label class="f">Addebito in euro, se lo conosci<input class="inp num" id="aEur" inputmode="decimal" placeholder="es. dall'app Bunq" value="${numIn(d.eurAmt)}"></label>
   <div class="calc" id="aCalc"></div>
   <label class="f">Dove / nota<input class="inp" id="aNote" value="${esc(d.note || '')}" placeholder="es. Bancomat aeroporto, commissione 4 €"></label>${stampFields(d)}
   <span class="hint">${T.solo ? 'I contanti entrano nel tuo portafoglio di viaggio.' : 'I contanti entrano nella cassa comune e ti restano a credito, come un tuo versamento.'} Nel file per il budget il prelievo è un trasferimento, non una spesa.</span>`;
  const s = sheet(isNew ? 'Prelievo al bancomat' : 'Modifica prelievo', body, [...(isNew ? [] : [deleteButton(m)]), {label: 'Salva', cls: 'primary', onClick: async close => {
    const a = parseNum(s.q('#aAmt').value), e = parseNum(s.q('#aEur').value);
    if (!(a > 0)) { toast('Scrivi quanto hai prelevato'); return; }
    if (!T.solo && !myName()) { toast('Scrivi prima il tuo nome in Viaggio › Per il budget'); return; }
    Object.assign(d, {amount: r2(a), cur: s.q('#aCur').value, account: s.q('#aAcc').value, eurAmt: e > 0 ? r2(e) : null, note: s.q('#aNote').value.trim(), date: s.q('#fDate').value || todayISO(), time: s.q('#fTime').value});
    if (d.cur === 'EUR') d.eurAmt = d.amount;
    if (isNew) { d.id = uid(); d.seq = nextSeq(); T.movs.push(d); } else Object.assign(m, d);
    T.lastCur = d.cur; await saveTrip(); close(); render(); toast('Prelievo registrato');
  }}]);
  const draw = () => { const a = parseNum(s.q('#aAmt').value), e = parseNum(s.q('#aEur').value), c = s.q('#aCur').value; s.q('#aCalc').textContent = a > 0 && e > 0 && c !== 'EUR' ? `Cambio del prelievo: 1 € = ${NF.format(a / e)} ${c}. Lo uso anche per il cambio medio.` : 'Se scrivi l\'addebito in euro, il prelievo conta anche per il cambio medio.'; };
  ['#aAmt', '#aEur'].forEach(x => s.q(x).addEventListener('input', draw)); s.q('#aCur').addEventListener('change', draw); draw();
}

// ---------- form RIMBORSO ----------
function refForm(m, preset) {
  const isNew = !m; const c = compute(T);
  const d = m ? {...m} : Object.assign({type: 'ref', kind: 'obl', person: '', cur: T.lastCur, expId: ''}, preset || {});
  const opts = () => {
    const all = [...c.obligations.map(o => ({...o, kind: 'obl'})), ...c.advances.map(a => ({...a, kind: 'adv'}))];
    return all.filter(o => o.person === s.q('#rWho').value.trim() && (o.amount - o.paid > 0.004 || (m && o.m.id === m.expId)));
  };
  const body = `<label class="f">A chi<input class="inp" id="rWho" list="dlPeople" value="${esc(d.person)}" placeholder="Nome"></label>
   <label class="f">Per quale evento<select class="inp" id="rEv"></select></label>
   <div class="amount"><input class="inp num" id="rAmt" inputmode="decimal" placeholder="0,00" value="${numIn(d.amount)}"><select class="inp" id="rCur">${curOptions(d.cur)}</select></div>
   <label class="f">Nota<input class="inp" id="rNote" value="${esc(d.note || '')}"></label>${stampFields(d)}${peopleDatalist()}
   <span class="hint">I soldi escono dalla cassa e vanno alla persona. Nel rendiconto resta il collegamento all'evento rimborsato.</span>`;
  const s = sheet(isNew ? 'Rimborso dalla cassa' : 'Modifica rimborso', body, [...(isNew ? [] : [deleteButton(m)]), {label: 'Salva', cls: 'primary', onClick: async close => {
    const a = parseNum(s.q('#rAmt').value); d.person = rememberPerson(s.q('#rWho').value);
    if (!d.person || !(a > 0)) { toast('Scrivi nome e importo'); return; }
    const ev = s.q('#rEv').value; const [kind, expId] = ev ? ev.split(':') : ['obl', ''];
    Object.assign(d, {amount: r2(a), cur: s.q('#rCur').value, kind, expId, note: s.q('#rNote').value.trim(), date: s.q('#fDate').value || todayISO(), time: s.q('#fTime').value, auto: false});
    if (isNew) { d.id = uid(); d.seq = nextSeq(); T.movs.push(d); } else Object.assign(m, d);
    await saveTrip(); close(); render(); toast('Rimborso registrato');
  }}]);
  const fill = (first) => {
    const list = opts(); const sel = s.q('#rEv');
    sel.innerHTML = list.map(o => `<option value="${o.kind}:${o.m.id}"${o.m.id === d.expId ? ' selected' : ''}>${o.kind === 'adv' ? 'Anticipo' : 'Quota'}: ${esc(o.m.desc)} (${dmy(o.m.date)}) · ${fmt(o.amount - o.paid, o.cur)}</option>`).join('') + `<option value="">Altro, senza evento collegato</option>`;
    if (!first || !d.expId) { const o = list.find(x => x.m.id === sel.value.split(':')[1]); if (o && isNew) { s.q('#rAmt').value = numIn(o.amount - o.paid); s.q('#rCur').value = o.cur; } }
  };
  s.q('#rWho').addEventListener('change', () => fill(false)); s.q('#rWho').addEventListener('input', () => fill(false));
  s.q('#rEv').addEventListener('change', () => { const list = opts(); const o = list.find(x => x.m.id === s.q('#rEv').value.split(':')[1]); if (o) { s.q('#rAmt').value = numIn(o.amount - o.paid); s.q('#rCur').value = o.cur; } });
  fill(true);
}

// ---------- RIMBORSI GUIDATI ----------
function pendingList(c) { return [...c.obligations.map(o => ({...o, kind: 'obl'})), ...c.advances.map(a => ({...a, kind: 'adv'}))]; }
function refundSheet(onlyPerson) {
  const s = sheet(onlyPerson ? 'Rimborsi a ' + onlyPerson : 'Rimborsi', '', [
    {label: 'Rimborso libero', cls: 'ghost', onClick: c => { c(); refForm(null, onlyPerson ? {person: onlyPerson} : null); }},
    {label: 'Chiudi', cls: 'primary', onClick: c => c()}]);
  const draw = () => {
    const c = compute(T);
    const all = pendingList(c).filter(o => !onlyPerson || o.person === onlyPerson);
    const pend = all.filter(o => o.amount - o.paid > 0.004), done = all.filter(o => o.amount - o.paid <= 0.004);
    const persons = [...new Set(pend.map(o => o.person))].sort((a, b) => a.localeCompare(b));
    let h = `<p class="muted small" style="margin:0">Tocca “Paga” quando consegni i contanti: l'importo esce dalla cassa e il rimborso resta registrato come pagato, collegato al suo evento.</p>`;
    h += persons.length ? persons.map((p, pi) => {
      const items = pend.filter(o => o.person === p); const tot = {}; items.forEach(o => tot[o.cur] = (tot[o.cur] || 0) + o.amount - o.paid);
      return `<div class="card"><div class="row between"><b>${esc(p)}</b><b>${multi(tot)}</b></div>${items.map(o => `<div class="row between small"><span style="min-width:0">${o.kind === 'adv' ? 'Ha anticipato' : 'Quota di'} “${esc(o.m.desc)}” <span class="muted">${dmy(o.m.date)}</span></span><button class="btn sm" data-k="${pend.indexOf(o)}">Paga ${fmt(o.amount - o.paid, o.cur)}</button></div>`).join('')}${items.length > 1 ? `<button class="btn primary sm" data-all="${pi}">Paga tutto a ${esc(p)}</button>` : ''}</div>`;
    }).join('') : '<div class="empty card"><span>Nessun rimborso in sospeso.</span></div>';
    if (done.length) h += `<div class="card"><div class="eyebrow">Già rimborsati</div>${done.map(o => { const refs = T.movs.filter(r => r.type === 'ref' && r.expId === o.m.id && r.person === o.person).sort(byTime); const last = refs[refs.length - 1]; return `<div class="row between small muted"><span>${esc(o.person)} · “${esc(o.m.desc)}”</span><span>${fmt(o.amount, o.cur)}${last ? ' · ' + dmy(last.date) + ' ' + (last.time || '') : ''}</span></div>`; }).join('')}</div>`;
    s.q('.sb').innerHTML = h;
    s.el.querySelectorAll('[data-k]').forEach(b => b.onclick = async () => { await payOut([pend[+b.dataset.k]]); draw(); });
    s.el.querySelectorAll('[data-all]').forEach(b => b.onclick = async () => { const p = persons[+b.dataset.all]; await payOut(pend.filter(o => o.person === p)); draw(); });
  };
  draw();
}
async function payOut(list) {
  const d = todayISO(), t = nowTime(); const tot = {};
  for (const o of list) { const a = r2(o.amount - o.paid); tot[o.cur] = (tot[o.cur] || 0) + a; T.movs.push({id: uid(), seq: nextSeq(), type: 'ref', kind: o.kind, auto: false, person: o.person, amount: a, cur: o.cur, expId: o.m.id, date: d, time: t}); }
  await saveTrip(); render(); toast('Pagati ' + multi(tot) + ' a ' + list[0].person + ' dalla cassa');
}

// ---------- RETTIFICA / CONTA CASSA ----------
function adjForm(m) {
  const d = {...m};
  const s = sheet('Rettifica cassa', `<div class="amount"><input class="inp num" id="jAmt" inputmode="decimal" value="${numIn(d.amount)}"><select class="inp" id="jCur">${curOptions(d.cur)}</select></div><span class="hint">Positivo se in cassa c'erano più soldi del previsto, negativo se meno.</span><label class="f">Nota<input class="inp" id="jNote" value="${esc(d.note || '')}"></label>${stampFields(d)}`,
    [deleteButton(m), {label: 'Salva', cls: 'primary', onClick: async close => { const a = parseNum(s.q('#jAmt').value); if (isNaN(a)) { toast('Scrivi la differenza'); return; } Object.assign(m, {amount: r2(a), cur: s.q('#jCur').value, note: s.q('#jNote').value.trim(), date: s.q('#fDate').value, time: s.q('#fTime').value}); await saveTrip(); close(); render(); }}]);
}
function countForm() {
  const c = compute(T); const curs = curList(c.cash, {all: true}).filter(k => T.currencies.includes(k));
  const s = sheet('Conta la cassa', `<p class="muted small" style="margin:0">Conta i contanti e scrivi quanto c'è davvero. Se c'è una differenza la registro come rettifica, così il conto torna.</p>
    ${curs.map(k => `<div class="row" style="align-items:flex-end"><label class="f" style="flex:1">Contati in ${esc(k)}<input class="inp" data-c="${esc(k)}" inputmode="decimal" placeholder="${fmt(c.cash[k])}"></label><div class="small" style="min-width:110px;text-align:right;padding-bottom:12px">atteso <b>${fmt(c.cash[k])}</b><br><span data-diff="${esc(k)}"></span></div></div>`).join('')}
    <label class="f">Nota<input class="inp" id="cNote" placeholder="es. Conteggio serale"></label>`,
    [{label: 'Chiudi', cls: 'ghost', onClick: cl => cl()}, {label: 'Registra differenze', cls: 'primary', onClick: async close => {
      let n = 0;
      s.el.querySelectorAll('[data-c]').forEach(inp => { const v = parseNum(inp.value); if (isNaN(v)) return; const k = inp.dataset.c; const diff = r2(v - c.cash[k]); if (Math.abs(diff) > 0.004) { T.movs.push({id: uid(), seq: nextSeq(), type: 'adj', amount: diff, cur: k, note: s.q('#cNote').value.trim() || 'Differenza al conteggio', date: todayISO(), time: nowTime()}); n++; } });
      if (n) await saveTrip(); close(); render(); toast(n ? 'Registrate ' + n + ' rettifiche' : 'Il conto torna');
    }}]);
  s.el.querySelectorAll('[data-c]').forEach(inp => inp.addEventListener('input', () => { const v = parseNum(inp.value), k = inp.dataset.c; const out = s.q(`[data-diff="${k}"]`); if (isNaN(v)) { out.textContent = ''; return; } const diff = v - c.cash[k]; out.innerHTML = Math.abs(diff) < 0.005 ? '<span class="pos">il conto torna</span>' : `<span class="${diff < 0 ? 'neg' : 'pos'}">${diff > 0 ? '+' : '−'}${fmt(Math.abs(diff))}</span>`; }));
}

// ---------- RESOCONTO SERALE ----------
function eveningSheet(date) {
  const draw = () => {
    const c = compute(T, date), rec = receiptNumbers(T);
    const dm = T.movs.filter(m => m.date === date).sort(byTime);
    const exps = dm.filter(m => m.type === 'exp'); const sp = {}; exps.forEach(m => sp[m.cur] = (sp[m.cur] || 0) + m.amount);
    const byCat = {}; exps.forEach(m => { const k = m.cat + '|' + m.cur; byCat[k] = (byCat[k] || 0) + m.amount; });
    const prevDay = addDays(date, -1);
    const n = dayNum(T, date);
    return `<div class="row between"><button class="btn sm" type="button" data-nav="-1">‹ Giorno prima</button><b>${n >= 1 ? 'Giorno ' + n : ''} ${longDate(date)}</b><button class="btn sm" type="button" data-nav="1">Dopo ›</button></div>
    <div class="card"><div class="eyebrow">Cassa a fine giornata</div>${curList(c.cash, {all: true}).filter(k => T.currencies.includes(k)).map(k => `<div class="row between"><span>${esc(k)}</span><b style="font-size:20px">${fmt(c.cash[k])}</b></div>`).join('')}<div class="row between small muted"><span>Valore totale</span><span>≈ ${fmt(c.cashEUR.s, '€')}</span></div></div>
    <div class="card"><div class="eyebrow">Spese del giorno</div>${exps.length ? `<div class="scroll"><table class="t"><tbody>${exps.map(m => `<tr><td>${esc(m.desc)}<div class="muted small">${esc(m.cat)}${m.paidBy ? ' · pagato da ' + esc(m.paidBy) : ''}${(m.excluded || []).length ? ' · senza ' + esc(m.excluded.join(', ')) : ''}${rec[m.id] ? ' · ' + rec[m.id] : ''}</div></td><td class="r"><b>${fmt(m.amount, m.cur)}</b></td></tr>`).join('')}</tbody></table></div>
      <dl class="kv"><dt>Totale del giorno</dt><dd>${multi(sp)}</dd>${Object.keys(byCat).map(k => { const [cat, cur] = k.split('|'); return `<dt>· ${esc(cat)}</dt><dd>${fmt(byCat[k], cur)}</dd>`; }).join('')}</dl>` : '<span class="muted">Nessuna spesa in questo giorno.</span>'}</div>
    <div class="card"><div class="eyebrow">Altri movimenti di cassa</div>${dm.filter(m => m.type !== 'exp').map(m => `<div class="row between small"><span>${esc(TYPE_LABEL[m.type])}${m.person ? ' a ' + esc(m.person) : ''}${m.type === 'fx' ? ' ' + fmt(m.fromAmt, m.fromCur) + ' → ' + fmt(m.toAmt, m.toCur) : ''}</span><b>${m.type === 'fx' ? '' : fmt(m.amount, m.cur)}</b></div>`).join('') || '<span class="muted small">Nessuno.</span>'}</div>
    ${(() => { const pend = pendingList(c).filter(o => o.amount - o.paid > 0.004); return `<div class="card"><div class="eyebrow">Rimborsi ancora da dare</div>${pend.length ? pend.map(o => `<div class="row between small"><span><b>${esc(o.person)}</b> · ${o.kind === 'adv' ? 'anticipo' : 'quota'} “${esc(o.m.desc)}” <span class="muted">${dmy(o.m.date)}</span></span><b>${fmt(o.amount - o.paid, o.cur)}</b></div>`).join('') + `<div class="row between small"><span>Totale da dare</span><b>${multi(pend.reduce((a, o) => (a[o.cur] = (a[o.cur] || 0) + o.amount - o.paid, a), {}))}</b></div>` : '<span class="muted small">Nessuno: tutti i rimborsi sono stati pagati.</span>'}</div>`; })()}
    <div class="card"><div class="eyebrow">Dall'inizio del viaggio</div><dl class="kv"><dt>Progressivo spese</dt><dd>${multi(c.spent, '<br>')}</dd><dt>Spese in euro</dt><dd>≈ ${fmt(c.spentEUR.s, '€')}</dd><dt>A testa (chi ha fatto tutto)</dt><dd>≈ ${fmt(c.fullCostEUR, '€')}</dd><dt>Resterebbe a testa</dt><dd>≈ ${fmt(c.share, '€')}</dd></dl></div>
    <button class="btn" type="button" id="eCopy">Copia il resoconto come testo</button>`;
  };
  const s = sheet('Resoconto serale', draw());
  const bind = () => {
    s.el.querySelectorAll('[data-nav]').forEach(b => b.onclick = () => { date = addDays(date, +b.dataset.nav); s.q('.sb').innerHTML = draw(); bind(); });
    s.q('#eCopy').onclick = () => { const txt = eveningText(date); navigator.clipboard?.writeText(txt).then(() => toast('Resoconto copiato: incollalo su WhatsApp'), () => toast('Copia non riuscita')); };
  };
  bind();
}
function eveningText(date) {
  const c = compute(T, date); const exps = T.movs.filter(m => m.date === date && m.type === 'exp').sort(byTime); const sp = {}; exps.forEach(m => sp[m.cur] = (sp[m.cur] || 0) + m.amount);
  const n = dayNum(T, date);
  return [`${T.name} – ${n >= 1 ? 'Giorno ' + n + ', ' : ''}${longDate(date)}`, '', 'Spese di oggi:', ...exps.map(m => `• ${m.desc}: ${fmt(m.amount, m.cur)}`), `Totale oggi: ${multi(sp)}`, '', `Progressivo spese: ${multi(c.spent)} (≈ ${fmt(c.spentEUR.s, '€')})`, `In cassa: ${multi(c.cash)} (≈ ${fmt(c.cashEUR.s, '€')})`, ...(() => { const pend = pendingList(c).filter(o => o.amount - o.paid > 0.004); return pend.length ? ['', 'Rimborsi ancora da dare:', ...pend.map(o => `• ${o.person}: ${fmt(o.amount - o.paid, o.cur)} (${o.m.desc})`)] : []; })()].join('\n');
}

// ---------- PERSONE ----------
function renderPersone() {
  const c = compute(T); const names = Object.keys(c.people).sort((a, b) => a.localeCompare(b));
  $('#main').innerHTML = `<div class="card"><h2>Persone con un conto aperto</h2><p class="muted small" style="margin:0">Il gruppo resta anonimo. Qui compare solo chi ha un rimborso, un anticipo o un versamento diverso dagli altri.</p>
  ${names.length ? names.map(n => {
    const p = c.people[n]; const cr = p.credit; const open = curList(cr).length;
    const lines = p.items.map(it => {
      if (it.kind === 'obl') return `<div class="row between small"><span>Quota di “${esc(it.ref.m.desc)}” <span class="muted">${dmy(it.ref.m.date)}</span></span><span>${fmt(it.ref.amount, it.ref.cur)}${it.ref.paid >= it.ref.amount - 0.004 ? ' <span class="pill">pagato</span>' : ''}</span></div>`;
      if (it.kind === 'adv') return `<div class="row between small"><span>Ha pagato “${esc(it.ref.m.desc)}” <span class="muted">${dmy(it.ref.m.date)}</span></span><span>${fmt(it.ref.amount, it.ref.cur)}${it.ref.paid >= it.ref.amount - 0.004 ? ' <span class="pill">restituito</span>' : ''}</span></div>`;
      if (it.kind === 'dep') return `<div class="row between small"><span>Versamento personale <span class="muted">${dmy(it.m.date)}</span></span><span>${fmt(it.amount, it.cur)}</span></div>`;
      return `<div class="row between small muted"><span>Rimborso ricevuto ${dmy(it.m.date)}</span><span>−${fmt(it.amount, it.cur)}</span></div>`;
    }).join('');
    return `<div class="person"><div class="row between"><b>${esc(n)}</b><span>${open ? 'gli spettano <b>' + multi(cr) + '</b>' : '<span class="pill">in pari</span>'}</span></div>${lines}${curList(cr).some(k => cr[k] > 0.004) ? `<button class="btn sm" data-pay="${esc(n)}">Rimborsa in contanti</button>` : ''}</div>`;
  }).join('') : '<div class="empty"><span>Nessuno per ora. I nomi compaiono quando registri una spesa con non partecipanti o pagata da qualcuno.</span></div>'}</div>
  <div class="card"><h2>Se chiudessi la cassa oggi</h2>
   <p class="muted small" style="margin:0">L'avanzo si divide in parti uguali tra ${T.n}. A chi ha un credito si aggiunge il suo credito.</p>
   <dl class="kv"><dt>Valore in cassa</dt><dd>≈ ${fmt(c.cashEUR.s, '€')}</dd><dt>Crediti delle persone</dt><dd>≈ ${fmt(c.creditsEUR, '€')}</dd><dt>Quota uguale a testa</dt><dd>≈ ${fmt(c.share, '€')}</dd>
   ${names.filter(n => Math.abs(c.people[n].creditEUR) > 0.004).map(n => `<dt>${esc(n)}</dt><dd>≈ ${fmt(c.share + c.people[n].creditEUR, '€')}</dd>`).join('')}</dl>
   ${c.cashEUR.ok ? '' : '<div class="warnbox">Manca il tasso di cambio di qualche valuta: aggiungilo in Viaggio.</div>'}</div>`;
  document.querySelectorAll('[data-pay]').forEach(b => b.onclick = () => refundSheet(b.dataset.pay));
}

// ---------- STAMPA ----------
function renderStampa() {
  const days = tripDays(T); const opt = sel => days.map(d => `<option value="${d}"${d === sel ? ' selected' : ''}>${dayNum(T, d) >= 1 ? 'Giorno ' + dayNum(T, d) + ' · ' : ''}${dmy(d)}</option>`).join('');
  $('#main').innerHTML = `<div class="card"><h2>Rendiconto per la pratica</h2>
   <div class="grid2"><label class="f">Dal<select class="inp" id="pFrom">${opt(days[0])}</select></label><label class="f">Al<select class="inp" id="pTo">${opt(days.includes(todayISO()) ? todayISO() : days[days.length - 1])}</select></label></div>
   <div class="chips"><button class="chip" type="button" id="pAll">Tutto il viaggio</button><button class="chip" type="button" id="pToday">Solo oggi</button><button class="chip" type="button" id="pUntil">Fino a oggi</button></div>
   <label class="check"><input type="checkbox" id="pCash" checked> Includi versamenti, cambi e rimborsi</label>
   <label class="check"><input type="checkbox" id="pCat" checked> Riepilogo per categoria</label>
   <label class="check"><input type="checkbox" id="pClose" checked> Nella chiusura, dettaglio per chi ha crediti</label>
   <label class="check"><input type="checkbox" id="pPhotos" checked> Allegato con le foto degli scontrini</label>
   <button class="btn primary big" id="pPdf">Salva o condividi il PDF</button>
   <span class="hint">Crea il file PDF: puoi salvarlo, mandarlo per email o WhatsApp, o metterlo su Drive.</span>
   <button class="btn" id="pPrint">Stampa</button>
   <span class="hint">Per stampare con una stampante collegata al telefono.</span></div>
   <div class="card"><h2>Foglio Excel</h2><p class="muted small" style="margin:0">Tutti i movimenti del periodo scelto, una riga ciascuno, da aprire con Excel.</p><button class="btn" id="pCsv">Esporta per Excel</button></div>
   <div class="card"><h2>File per il budget</h2><p class="muted small" style="margin:0">Tutto il viaggio, solo i movimenti che riguardano te, nel formato concordato col budget (BIL-EXP): spese con la tua quota, prelievi, cambi, versamenti e rimborsi ricevuti.</p>${T.solo || myName() ? '' : '<div class="warnbox">Scrivi il tuo nome in Viaggio › Per il budget: serve a riconoscere le tue quote e i tuoi rimborsi.</div>'}<button class="btn" id="pBud">Esporta per il budget</button></div>`;
  const setR = (a, b) => { $('#pFrom').value = a; $('#pTo').value = b; };
  const t = todayISO(); const clamp = d => d < days[0] ? days[0] : d > days[days.length - 1] ? days[days.length - 1] : d;
  $('#pAll').onclick = () => setR(days[0], days[days.length - 1]); $('#pToday').onclick = () => setR(clamp(t), clamp(t)); $('#pUntil').onclick = () => setR(days[0], clamp(t));
  const range = () => { let a = $('#pFrom').value, b = $('#pTo').value; if (a > b) [a, b] = [b, a]; return [a, b]; };
  const opts = () => ({cash: $('#pCash').checked, cat: $('#pCat').checked, close: $('#pClose').checked, photos: $('#pPhotos').checked});
  $('#pPrint').onclick = () => { const [a, b] = range(); printReport(a, b, opts()); };
  $('#pPdf').onclick = () => { const [a, b] = range(); pdfReport(a, b, opts()); };
  $('#pCsv').onclick = () => { const [a, b] = range(); exportCSV(a, b); };
  $('#pBud').onclick = () => { if (!T.solo && !myName()) { toast('Scrivi prima il tuo nome in Viaggio › Per il budget'); return; } exportBudget(T); };
}
// Il rendiconto è descritto una volta sola (reportModel) e poi disegnato come PDF (file) o come pagina da stampare.
function reportModel(from, to, o) {
  const rec = receiptNumbers(T), R = compute(T).rates;
  const eurS = (v, c) => R[c] != null ? fmt(v * R[c]) : '–';
  const sumE = obj => Object.keys(obj).reduce((s, c) => s + (R[c] != null ? obj[c] * R[c] : 0), 0);
  const accum = (list, f = m => m.amount) => list.reduce((a, m) => (a[m.cur] = (a[m.cur] || 0) + f(m), a), {});
  const ml = obj => curList(obj).map(k => fmt(obj[k], k)).join('\n') || fmt(0, 'EUR');
  const sp = (c, n) => ({c, span: n});
  const days = tripDays(T).filter(d => d >= from && d <= to);
  const inRange = T.movs.filter(m => m.date >= from && m.date <= to).sort(byTime);
  const q0 = T.movs.filter(m => m.type === 'dep' && !m.who && m.perHead).sort(byTime)[0];
  const descOf = id => { const e = T.movs.find(x => x.id === id); return e ? '“' + e.desc + '” del ' + dmy(e.date) : ''; };
  const M = {title: 'Rendiconto cassa comune', name: T.name, blocks: [], photos: []};
  M.meta = [['Viaggio / Destinazione', T.name], ['Periodo', dmy(T.start) + (T.end ? ' – ' + dmy(T.end) : '')], ['Pratica', T.code || '–'],
    ['Coordinatore', T.coordinator || '–'], ['Cassiere', T.cashier || T.coordinator || '–'], ['Estratto', dmy(from) + ' – ' + dmy(to)],
    ['Numero partecipanti', String(T.n)], ['Quota iniziale pro capite', q0 ? fmt(q0.perHead, q0.cur) : '–'], ['Stampato il', dmy(todayISO())]];
  M.note = 'Importi nella valuta in cui sono stati pagati. Controvalore in euro al cambio medio del viaggio: ' + (Object.keys(R).filter(k => k !== 'EUR').map(k => '1 ' + k + ' = ' + R[k].toFixed(5).replace('.', ',') + ' €').join('; ') || 'solo euro') + '. Rif. = numero dello scontrino in allegato.';
  const B = x => M.blocks.push(x);
  // 1. Versamenti
  const deps = inRange.filter(m => m.type === 'dep' || m.type === 'atm'); const depTot = accum(deps);
  B({h2: '1. Versamenti (entrate)'});
  B({head: ['Data', 'Partecipante / Causale', 'Importo', 'Val.', '€', 'Note'], right: [2, 4], widths: [18, 52, 24, 12, 20, null],
    rows: [...(deps.length ? deps.map(m => ({cells: [dmy(m.date), m.type === 'atm' ? (T.solo ? 'Prelievo bancomat' : (myName() || 'Coordinatore') + ' – prelievo bancomat') + (m.account ? ' (' + m.account + ')' : '') : m.who ? m.who : 'Tutti' + (m.perHead ? ' (quota ' + fmt(m.perHead) + ' × ' + T.n + ')' : ''), fmt(m.amount), m.cur, eurS(m.amount, m.cur), m.note || '']})) : [{cells: [sp('Nessun versamento nel periodo.', 6)]}]),
      {style: 'tot', cells: [sp('Totale entrate', 2), sp(ml(depTot), 2), fmt(sumE(depTot)), '']}]});
  const fxs = inRange.filter(m => m.type === 'fx');
  if (o.cash && fxs.length) { B({h3: 'Cambi valuta'}); B({head: ['Data', 'Dato', 'Ricevuto', 'Tasso', 'Note'], right: [1, 2], widths: [18, 30, 34, 42, null], rows: fxs.map(m => ({cells: [dmy(m.date), fmt(m.fromAmt, m.fromCur), fmt(m.toAmt, m.toCur), '1 ' + m.fromCur + ' = ' + NF.format(m.toAmt / m.fromAmt) + ' ' + m.toCur, m.note || '']}))}); }
  // 2. Registro spese
  B({h2: '2. Registro spese (uscite), giorno per giorno'});
  for (const d of days) {
    const dm = T.movs.filter(m => m.date === d && (m.type === 'exp' || (o.cash && (m.type === 'ref' || m.type === 'adj')))).sort(byTime);
    if (!dm.length) continue;
    const spd = accum(dm.filter(m => m.type === 'exp')); const cd = compute(T, d); const n = dayNum(T, d);
    const rows = dm.map(m => {
      if (m.type === 'exp') {
        const k = (m.excluded || []).length;
        const sub = [m.cat, !m.photo && 'senza ricevuta' + (m.noReceipt ? ': ' + m.noReceipt : '')].filter(Boolean).join(' · ');
        return {cells: [m.time || '', rec[m.id] || '–', m.desc + (m.place ? ' – ' + m.place : '') + '\n' + sub, m.paidBy ? m.paidBy + (m.method === 'card' ? ' con carta' : '') + '\n(fuori cassa)' : m.method === 'card' ? 'Carta' + (m.account ? '\n' + m.account : '') : T.solo ? 'Contanti' : 'Cassa', k ? 'Esclusi: ' + m.excluded.join(', ') : 'Tutti', fmt(m.amount), m.cur, eurS(m.amount, m.cur)]};
      }
      if (m.type === 'ref') return {cells: [m.time || '', '', 'Rimborso a ' + m.person + '\n' + (m.kind === 'adv' ? 'anticipo di ' : 'quota di ') + descOf(m.expId) + (m.note ? ' · ' + m.note : ''), 'Cassa', m.person, fmt(m.amount), m.cur, eurS(m.amount, m.cur)]};
      return {cells: [m.time || '', '', 'Rettifica dopo conteggio' + (m.note ? '\n' + m.note : ''), 'Cassa', '', (m.amount >= 0 ? '+' : '−') + fmt(Math.abs(m.amount)), m.cur, '']};
    });
    const pend = pendingList(cd).filter(x => x.amount - x.paid > 0.004);
    const curRows = (style, label, obj) => curList(obj).map((k, i) => ({style, cells: [sp(i ? '' : label, 5), fmt(obj[k]), k, eurS(obj[k], k)]}));
    rows.push(...(curList(spd).length ? curRows('tot', 'Totale uscite del giorno', spd) : [{style: 'tot', cells: [sp('Totale uscite del giorno', 5), fmt(0), '', '']}]));
    rows.push(...curRows('tot2', 'Progressivo spese al ' + dmy(d), cd.spent));
    const res = {}; curList(cd.cash, {all: true}).filter(k => T.currencies.includes(k) || Math.abs(cd.cash[k]) > 0.004).forEach(k => res[k] = cd.cash[k]);
    rows.push(...Object.keys(res).map((k, i) => ({style: 'tot', cells: [sp(i ? '' : 'Residuo in cassa a fine giornata', 5), fmt(res[k]), k, eurS(res[k], k)]})));
    if (pend.length) {
      rows.push(...pend.map((x, i) => ({style: 'tot2', cells: [sp((i ? '' : 'Debiti della cassa (rimborsi non ancora pagati):\n') + '  ' + x.person + ' – ' + (x.kind === 'adv' ? 'anticipo di “' : 'quota di “') + x.m.desc + '” del ' + dmy(x.m.date), 5), fmt(x.amount - x.paid), x.cur, eurS(x.amount - x.paid, x.cur)]})));
      const deb = accum(pend, x => x.amount - x.paid); const net = {...res}; for (const k in deb) net[k] = (net[k] || 0) - deb[k];
      rows.push(...curList(net, {all: true}).map((k, i) => ({style: 'tot', cells: [sp(i ? '' : 'Residuo al netto dei debiti', 5), fmt(net[k]), k, eurS(net[k], k)]})));
    } else rows.push({style: 'tot2', cells: [sp('Debiti della cassa: nessun rimborso da pagare', 5), '', '', '']});
    B({h3: (n >= 1 ? 'Giorno ' + n + ' – ' : '') + longDate(d)});
    B({head: ['Ora', 'Rif.', 'Descrizione / Voce', 'Pagato da', 'Partecipanti', 'Importo', 'Val.', '€'], right: [5, 7], widths: [10, 9, null, 22, 28, 22, 11, 18], rows});
  }
  const expsR = inRange.filter(m => m.type === 'exp'); const expTot = accum(expsR);
  B({head: null, right: [1, 2], widths: [null, 40, 28], rows: [{style: 'tot', cells: ['Totale uscite del periodo ' + dmy(from) + ' – ' + dmy(to), ml(expTot), fmt(sumE(expTot)) + ' €']}]});
  if (o.cat) {
    const cat = {}; expsR.forEach(m => { cat[m.cat] = cat[m.cat] || {}; cat[m.cat][m.cur] = (cat[m.cat][m.cur] || 0) + m.amount; });
    B({h2: 'Spese per categoria'}); B({head: ['Categoria', 'Importi', '€'], right: [1, 2], widths: [null, 40, 28], rows: Object.keys(cat).sort().map(k => ({cells: [k, ml(cat[k]), fmt(sumE(cat[k]))]}))});
  }
  // 3. Chiusura
  const c = compute(T, to);
  const adv = accum(c.movs.filter(m => m.type === 'exp' && m.paidBy)), refs = accum(c.movs.filter(m => m.type === 'ref')), adj = accum(c.movs.filter(m => m.type === 'adj'));
  const names = Object.keys(c.people).filter(nm => Math.abs(c.people[nm].creditEUR) > 0.004).sort();
  const rows = [{cells: ['Totale versato in cassa', ml(c.deposits), fmt(sumE(c.deposits)) + ' €']}, {cells: ['Totale spese comuni', ml(c.spent), fmt(c.spentEUR.s) + ' €']}];
  if (curList(adv).length) rows.push({cells: ['  di cui pagate da partecipanti con mezzi propri (fuori cassa)', ml(adv), fmt(sumE(adv)) + ' €']});
  if (curList(refs).length) rows.push({cells: ['Rimborsi pagati dalla cassa', ml(refs), fmt(sumE(refs)) + ' €']});
  if (curList(adj).length) rows.push({cells: ['Rettifiche dopo conteggio', ml(adj), fmt(sumE(adj)) + ' €']});
  rows.push({style: 'tot', cells: ['Saldo residuo in cassa', ml(c.cash), fmt(c.cashEUR.s) + ' €']});
  if (names.length) rows.push({cells: ['Crediti personali ancora aperti (rimborsi e anticipi da saldare, versamenti personali)', '', fmt(c.creditsEUR) + ' €']});
  rows.push({style: 'tot', cells: ['Resto pro capite a fine viaggio (' + (names.length ? 'saldo − crediti' : 'saldo') + ', diviso ' + T.n + ')', '', fmt(c.share) + ' €']});
  if (o.close) names.forEach(nm => rows.push({cells: [nm + ': resto pro capite + suo credito ' + multi(c.people[nm].credit), '', fmt(c.share + c.people[nm].creditEUR) + ' €']}));
  B({h2: '3. Riepilogo e chiusura cassa al ' + dmy(to)}); B({head: null, right: [1, 2], widths: [null, 40, 28], rows});
  const mr = missingRates(c);
  B({p: 'Saldo e resto in euro calcolati al cambio medio del viaggio; la valuta locale avanzata va convertita al cambio effettivo.' + (mr.length ? ' ATTENZIONE: manca il tasso di cambio di ' + mr.join(', ') + ', quindi i valori in euro sono incompleti.' : '')});
  B({sign: ['Il coordinatore', 'Il cassiere']});
  if (o.photos) M.photos = expsR.filter(m => m.photo).map(m => ({id: m.photo, caption: rec[m.id] + ' · Giorno ' + dayNum(T, m.date) + ' (' + dmy(m.date) + ') · ' + m.desc + ' · ' + fmt(m.amount, m.cur)}));
  return M;
}

function modelToHTML(M, urls) {
  const cell = (c, i, b, tag) => { const o = typeof c === 'object' && c ? c : {c}; const r = b.right.includes(i) ? ' class="r"' : ''; return `<${tag}${r}${o.span > 1 ? ` colspan="${o.span}"` : ''}>${esc(o.c).replace(/\n/g, '<br>')}</${tag}>`; };
  let h = `<div class="pr"><h1>${esc(M.title)}</h1><div class="meta">${M.meta.map(([k, v]) => `<span><b>${esc(k)}:</b> ${esc(v)}</span>`).join('')}</div><p class="note">${esc(M.note)}</p>`;
  for (const b of M.blocks) {
    if (b.h2) h += `<h2>${esc(b.h2)}</h2>`; else if (b.h3) h += `<h3>${esc(b.h3)}</h3>`; else if (b.p) h += `<p class="note">${esc(b.p)}</p>`;
    else if (b.sign) h += `<div class="sign">${b.sign.map(s => `<span>${esc(s)} ______________________</span>`).join('')}</div>`;
    else h += `<table>${b.head ? `<thead><tr>${b.head.map((c, i) => cell(c, i, b, 'th')).join('')}</tr></thead>` : ''}<tbody>${b.rows.map(r => { let i = 0; return `<tr class="${r.style || ''}">${r.cells.map(c => { const out = cell(c, i, b, 'td'); i += (c && c.span) || 1; return out; }).join('')}</tr>`; }).join('')}</tbody></table>`;
  }
  if (M.photos.length) h += `<div class="att"><h2>Allegato – Scontrini</h2><div class="recgrid">${M.photos.map((p, i) => `<div class="rec">${urls[i] ? `<img src="${urls[i]}" alt="">` : ''}${esc(p.caption)}</div>`).join('')}</div></div>`;
  return h + '</div>';
}

async function printReport(from, to, o) {
  const M = reportModel(from, to, o);
  const urls = await Promise.all(M.photos.map(p => getPhotoURL(p.id)));
  $('#print').innerHTML = modelToHTML(M, urls);
  await Promise.all([...$('#print').querySelectorAll('img')].map(i => i.decode ? i.decode().catch(() => {}) : null));
  const old = document.title; document.title = reportFileName(from, to).replace(/\.pdf$/, '');
  setTimeout(() => { try { window.print(); } catch (e) { toast('La stampa non è disponibile qui'); } document.title = old; }, 150);
}
const reportFileName = (from, to) => ('Rendiconto ' + T.name + ' ' + from + (to !== from ? '_' + to : '') + '.pdf').replace(/[\\/:*?"<>|]/g, '');
function loadScript(src) { return new Promise((res, rej) => { const s = document.createElement('script'); s.src = src; s.onload = res; s.onerror = () => rej(new Error(src)); document.head.appendChild(s); }); }
async function loadPdfLib() {
  if (!window.jspdf) await loadScript('lib/jspdf.umd.min.js');
  if (!window.jspdf.jsPDF.API.autoTable) await loadScript('lib/jspdf.plugin.autotable.min.js');
}
async function pdfReport(from, to, o) {
  toast('Preparo il PDF…', 1500);
  try { await loadPdfLib(); } catch (e) { toast('Non riesco a caricare il generatore di PDF: apri l\'app una volta con internet'); return; }
  const M = reportModel(from, to, o);
  const {jsPDF} = window.jspdf; const doc = new jsPDF({unit: 'mm', format: 'a4'});
  // i caratteri base del PDF non hanno €, frecce e virgolette tipografiche
  const S = t => String(t ?? '').replace(/€/g, 'EUR').replace(/[“”„]/g, '"').replace(/[‘’]/g, "'").replace(/[–—−]/g, '-').replace(/→/g, '->').replace(/≈/g, '~').replace(/[^\x00-\xFF\n]/g, '');
  const L = 12, W = 186, PH = 297, BOT = 285;
  let y = 15;
  const need = h => { if (y + h > BOT) { doc.addPage(); y = 15; } };
  doc.setFont('helvetica', 'bold'); doc.setFontSize(15); doc.text(S(M.title), L, y); y += 7;
  doc.setFontSize(8.5);
  for (let r = 0; r < Math.ceil(M.meta.length / 3); r++) {
    let hRow = 0;
    for (let col = 0; col < 3; col++) {
      const it = M.meta[r * 3 + col]; if (!it) continue;
      const x = L + col * 62; doc.setFont('helvetica', 'bold'); const k = S(it[0]) + ': '; doc.text(k, x, y);
      const kw = doc.getTextWidth(k); doc.setFont('helvetica', 'normal');
      const lines = doc.splitTextToSize(S(it[1]), 60 - kw); doc.text(lines, x + kw, y); hRow = Math.max(hRow, lines.length);
    }
    y += 4 * hRow + 0.5;
  }
  doc.setFontSize(7.5); doc.setTextColor(60); const nl = doc.splitTextToSize(S(M.note), W); doc.text(nl, L, y + 1); y += nl.length * 3.3 + 3; doc.setTextColor(0);
  for (const b of M.blocks) {
    if (b.h2) { need(14); y += 2; doc.setFont('helvetica', 'bold'); doc.setFontSize(11); doc.text(S(b.h2), L, y); doc.setLineWidth(0.5); doc.line(L, y + 1.5, L + W, y + 1.5); y += 6; continue; }
    if (b.h3) { need(14); doc.setFont('helvetica', 'bold'); doc.setFontSize(9.5); doc.text(S(b.h3), L, y + 1); y += 4; continue; }
    if (b.p) { doc.setFont('helvetica', 'normal'); doc.setFontSize(7.5); const pl = doc.splitTextToSize(S(b.p), W); need(pl.length * 3.3); doc.text(pl, L, y + 1); y += pl.length * 3.3 + 2; continue; }
    if (b.sign) { need(20); y += 12; doc.setFont('helvetica', 'normal'); doc.setFontSize(9); doc.text(S(b.sign[0]) + ' ______________________', L, y); doc.text(S(b.sign[1]) + ' ______________________', L + W, y, {align: 'right'}); y += 6; continue; }
    const columnStyles = {}; (b.widths || []).forEach((w, i) => { columnStyles[i] = Object.assign(columnStyles[i] || {}, w ? {cellWidth: w} : {}); }); b.right.forEach(i => { columnStyles[i] = Object.assign(columnStyles[i] || {}, {halign: 'right'}); });
    doc.autoTable({
      startY: y, margin: {left: L, right: L, bottom: 12}, theme: 'plain', tableWidth: W,
      head: b.head ? [b.head.map((c, i) => ({content: S(c), styles: {halign: b.right.includes(i) ? 'right' : 'left'}}))] : undefined,
      body: b.rows.map(r => r.cells.map(c => (c && typeof c === 'object') ? {content: S(c.c), colSpan: c.span || 1} : S(c))),
      styles: {fontSize: 7.6, cellPadding: {top: 1.1, bottom: 1.1, left: 1, right: 1}, overflow: 'linebreak', textColor: 0, lineColor: 190, lineWidth: {bottom: 0.1}, valign: 'top'},
      headStyles: {fontStyle: 'bold', fontSize: 7.2, lineColor: 0, lineWidth: {bottom: 0.35}},
      columnStyles,
      didParseCell: data => { if (data.section !== 'body') return; const r = b.rows[data.row.index]; if (r && r.style === 'tot') { data.cell.styles.fontStyle = 'bold'; data.cell.styles.fillColor = 241; data.cell.styles.lineWidth = 0; } if (r && r.style === 'tot2') { data.cell.styles.lineWidth = 0; } },
    });
    y = doc.lastAutoTable.finalY + 4;
  }
  if (M.photos.length) {
    doc.addPage(); y = 15; doc.setFont('helvetica', 'bold'); doc.setFontSize(11); doc.text('Allegato - Scontrini', L, y); doc.setLineWidth(0.5); doc.line(L, y + 1.5, L + W, y + 1.5); y += 6;
    const bw = 90, bh = 112; let i = 0;
    for (const p of M.photos) {
      const blob = await store.get('photos', p.id); if (!blob) continue;
      const url = await blobToDataURL(blob); const img = await new Promise(r => { const im = new Image(); im.onload = () => r(im); im.onerror = () => r(null); im.src = url; });
      if (!img) continue;
      const col = i % 2, row = Math.floor(i / 2) % 2;
      if (i > 0 && i % 4 === 0) { doc.addPage(); }
      const x0 = L + col * (bw + 6), y0 = (i < 4 ? y : 15) + row * (bh + 12);
      const k = Math.min(bw / img.width, bh / img.height); const w = img.width * k, h = img.height * k;
      doc.addImage(url, 'JPEG', x0 + (bw - w) / 2, y0, w, h);
      doc.setFont('helvetica', 'normal'); doc.setFontSize(7.5); doc.text(doc.splitTextToSize(S(p.caption), bw), x0, y0 + h + 4);
      i++;
    }
  }
  const pages = doc.getNumberOfPages();
  for (let pg = 1; pg <= pages; pg++) { doc.setPage(pg); doc.setFont('helvetica', 'normal'); doc.setFontSize(7); doc.setTextColor(110); doc.text(S(T.name + (T.code ? ' - pratica ' + T.code : '')), L, PH - 6); doc.text('Pagina ' + pg + ' di ' + pages, L + W, PH - 6, {align: 'right'}); doc.setTextColor(0); }
  const blob = doc.output('blob');
  await saveFile(new Blob([blob], {type: 'application/pdf'}), reportFileName(from, to));
}

function csvCell(v) { v = v == null ? '' : String(v); return /[";\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; }
function exportCSV(from, to) {
  const rec = receiptNumbers(T), R = compute(T).rates, nf = v => v === '' || v == null ? '' : String(r2(v)).replace('.', ',');
  const head = ['Data', 'Giorno', 'Ora', 'Tipo', 'Categoria', 'Descrizione', 'Luogo', 'Importo', 'Valuta', 'Controvalore EUR', 'Rif. scontrino', 'Senza ricevuta, motivo', 'Pagato da', 'Non partecipanti', 'Quota rimborso cad.', 'Persona', 'Note'];
  const rows = T.movs.filter(m => m.date >= from && m.date <= to).sort(byTime).map(m => {
    const e = m.expId ? T.movs.find(x => x.id === m.expId) : null;
    const amount = m.type === 'exp' ? m.amount : m.type === 'dep' ? m.amount : m.type === 'ref' ? -m.amount : m.type === 'adj' ? m.amount : m.toAmt;
    const cur = m.type === 'fx' ? m.toCur : m.cur;
    return [dmy(m.date), dayNum(T, m.date), m.time || '', TYPE_LABEL[m.type], m.cat || '', m.type === 'fx' ? `Cambio ${nf(m.fromAmt)} ${m.fromCur} in ${m.toCur}` : m.type === 'ref' && e ? 'Rimborso per ' + e.desc : (m.desc || ''), m.place || '', nf(amount), cur, m.type === 'exp' && R[cur] != null ? nf(amount * R[cur]) : '', rec[m.id] || '', m.type === 'exp' && !m.photo ? (m.noReceipt || 'sì') : '', m.paidBy || '', (m.excluded || []).join(', '), m.type === 'exp' && (m.excluded || []).length ? nf(expShare(T, m)) : '', m.person || m.who || '', m.note || ''];
  });
  const csv = '﻿' + [head, ...rows].map(r => r.map(csvCell).join(';')).join('\r\n');
  saveFile(new Blob([csv], {type: 'text/csv;charset=utf-8'}), `Cassa ${T.name} ${from}_${to}.csv`.replace(/[\\/:*?"<>|]/g, ''));
}

// ---------- file per il budget (specifica BIL-EXP R0 del 14/12/2026) ----------
// Una riga per movimento che tocca i soldi di Davide. CSV UTF-8, separatore ";", decimali con la virgola.
// Quota mia è nella stessa valuta di Importo: nei viaggi da solo è uguale all'importo.
const BUDGET_HEAD = ['Viaggio', 'Data', 'Tipo', 'Importo', 'Valuta', 'Importo in euro', 'Pagato con', 'Categoria', 'Descrizione', 'Quota mia'];
const BUDGET_CAT = {Alloggi: 'Alloggio', Pasti: 'Cibo'};   // solo per i viaggi creati prima di VIA-VOC
// Categoria per il budget: "Viaggi › Categoria › Voce" (VIA-VOC); le voci uniche escono "Viaggi › Categoria";
// una voce personalizzata (eccezione) esce sotto Varie: "Viaggi › Varie › nome".
function budgetCat(t, cat) {
  if (VOC_KEYS.includes(cat) || cat === UNJ) return 'Viaggi' + SEP + cat;
  if (t.voc) return 'Viaggi' + SEP + 'Varie' + (cat ? SEP + cat : '');
  return 'Viaggi' + SEP + (BUDGET_CAT[cat] || cat || 'Varie');
}
function budgetRows(t) {
  const R = rateInfo(t), me = myName(), same = sameName;
  const viaggio = t.name + ' (' + t.start + ' – ' + (t.end || '') + ')';
  const eurOf = (v, c) => R[c] != null ? v * R[c] : null;
  const card = a => 'Carta' + (a ? ' ' + a : '');
  const cashLabel = t.solo ? 'Contanti' : 'Contanti cassa comune';
  const out = [];
  const row = (m, tipo, amount, cur, eur, pagato, cat, desc, quota) => out.push({Viaggio: viaggio, Data: m.date, Tipo: tipo, Importo: amount, Valuta: cur, 'Importo in euro': eur, 'Pagato con': pagato, Categoria: cat, Descrizione: desc, 'Quota mia': quota});
  for (const m of [...t.movs].sort(byTime)) {
    if (m.type === 'exp') {
      const ex = m.excluded || [], quota = myQuota(t, m);
      const pagato = m.method === 'card' ? card(m.account) : m.paidBy ? 'Anticipato da ' + m.paidBy : cashLabel;
      const desc = [m.desc + (m.place ? ' – ' + m.place : ''), !m.photo && 'senza ricevuta' + (m.noReceipt ? ': ' + m.noReceipt : ''), !t.solo && ex.length && 'non hanno partecipato: ' + ex.join(', ')].filter(Boolean).join(' – ');
      row(m, 'Spesa', m.amount, m.cur, eurOf(m.amount, m.cur), pagato, budgetCat(t, m.cat), desc, quota);
    } else if (m.type === 'atm') {
      row(m, 'Prelievo', m.amount, m.cur, m.eurAmt || eurOf(m.amount, m.cur), card(m.account), '', [t.solo ? 'Prelievo bancomat' : 'Prelievo bancomat versato nella cassa comune', m.note].filter(Boolean).join(' – '), m.amount);
    } else if (m.type === 'fx' && t.solo) {
      row(m, 'Cambio', m.toAmt, m.toCur, eurOf(m.fromAmt, m.fromCur), 'Contanti', '', [`Cambio di ${r2(m.fromAmt).toFixed(2).replace('.', ',')} ${m.fromCur} in ${m.toCur}`, m.note].filter(Boolean).join(' – '), m.toAmt);
    } else if (m.type === 'dep' && !t.solo && (!m.who || same(m.who, me))) {
      const quota = m.who ? m.amount : m.perHead || m.amount / t.n;
      row(m, 'Versamento in cassa comune', m.amount, m.cur, eurOf(m.amount, m.cur), 'Contanti', '', m.who ? 'Mio versamento' + (m.note ? ' – ' + m.note : '') : (m.note || 'Quota cassa comune') + ' – ' + t.n + ' partecipanti', quota);
    } else if (m.type === 'ref' && !t.solo && same(m.person, me)) {
      const e = t.movs.find(x => x.id === m.expId);
      row(m, 'Rimborso ricevuto', m.amount, m.cur, eurOf(m.amount, m.cur), cashLabel, '', (e ? (m.kind === 'adv' ? 'Rimborso del mio anticipo: ' : 'Rimborso della mia quota: ') + e.desc : 'Rimborso dalla cassa') + (m.note ? ' – ' + m.note : ''), m.amount);
    } else if (m.type === 'adj' && t.solo && m.amount < 0) {
      row(m, 'Spesa', -m.amount, m.cur, eurOf(-m.amount, m.cur), 'Contanti', budgetCat(t, UNJ), 'Differenza di contanti dopo il conteggio' + (m.note ? ' – ' + m.note : ''), -m.amount);
    }
  }
  return out;
}
function budgetCSV(t) {
  const n = v => v == null || v === '' ? '' : typeof v === 'number' ? (Math.round((v + Number.EPSILON) * 100) / 100).toFixed(2).replace('.', ',') : v;
  return '\ufeff' + [BUDGET_HEAD, ...budgetRows(t).map(r => BUDGET_HEAD.map(h => n(r[h])))].map(r => r.map(csvCell).join(';')).join('\r\n') + '\r\n';
}
const budgetFileName = t => ('CassaViaggio_' + t.name + '_' + todayISO() + '.csv').replace(/[\\/:*?"<>|]/g, '');
function exportBudget(t) {
  const miss = missingRates(compute(t));
  saveFile(new Blob([budgetCSV(t)], {type: 'text/csv;charset=utf-8'}), budgetFileName(t));
  if (miss.length) setTimeout(() => toast('Manca il tasso di ' + miss.join(', ') + ': in quelle righe l\'importo in euro è vuoto', 4500), 300);
}

// ---------- salvataggio file / backup ----------
async function saveFile(blob, name) {
  const file = new File([blob], name, {type: blob.type});
  try { if (navigator.canShare && navigator.canShare({files: [file]})) { await navigator.share({files: [file], title: name}); return true; } } catch (e) { if (e.name === 'AbortError') return false; }
  try { const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 4000); toast('File salvato in Download'); return true; } catch (e) { toast('Non riesco a salvare il file qui'); return false; }
}
const blobToDataURL = b => new Promise(r => { const fr = new FileReader(); fr.onload = () => r(fr.result); fr.readAsDataURL(b); });
async function exportBackup() {
  const photos = {}; for (const m of T.movs) if (m.photo) { const b = await store.get('photos', m.photo); if (b) photos[m.photo] = await blobToDataURL(b); }
  const data = {app: 'cassa-viaggio', version: 1, saved: new Date().toISOString(), trip: T, photos, settings: SET};
  const ok = await saveFile(new Blob([JSON.stringify(data)], {type: 'application/json'}), `Backup cassa ${T.name} ${todayISO()}.json`.replace(/[\\/:*?"<>|]/g, ''));
  if (ok) { T.lastBackup = Date.now(); await saveTrip(); render(); }
}
$('#fileRestore').addEventListener('change', async e => {
  const f = e.target.files[0]; e.target.value = ''; if (!f) return;
  let data; try { data = JSON.parse(await f.text()); } catch (_) { toast('Questo file non è un backup valido'); return; }
  if (data.app !== 'cassa-viaggio' || !data.trip) { toast('Questo file non è un backup della cassa'); return; }
  const doIt = async () => {
    for (const id in data.photos || {}) { const b = await (await fetch(data.photos[id])).blob(); await store.put('photos', b, id); }
    if (data.settings && !SET.me && !SET.accounts.length) { SET = Object.assign({me: '', accounts: []}, data.settings); await saveSet(); }
    T = data.trip; T.lastBackup = Date.now(); await saveTrip(); await store.put('meta', T.id, 'current'); go('cassa'); toast('Viaggio ripristinato');
  };
  if (TRIPS.some(t => t.id === data.trip.id)) confirmSheet('Sostituire il viaggio?', `Sul telefono c'è già “${esc(data.trip.name)}”. I dati attuali verranno sostituiti con quelli del backup del ${esc((data.saved || '').slice(0, 10))}.`, 'Sostituisci', doIt);
  else doIt();
});

// ---------- VIAGGIO / IMPOSTAZIONI ----------
function renderImpost() {
  if (!T) { render(); return; }
  const R = rateInfo(T);
  $('#main').innerHTML = `<div class="card"><div class="row between"><h2>${esc(T.name)}</h2><button class="btn sm" id="iEdit">Modifica</button></div>
    <dl class="kv"><dt>Codice pratica</dt><dd>${esc(T.code || '–')}</dd><dt>Coordinatore</dt><dd>${esc(T.coordinator || '–')}</dd><dt>Cassiere</dt><dd>${esc(T.cashier || '–')}</dd><dt>Date</dt><dd>${dmy(T.start)}${T.end ? ' – ' + dmy(T.end) : ''}</dd><dt>Tipo</dt><dd>${T.solo ? 'Da solo' : 'Di gruppo, cassa comune'}</dd>${T.solo ? '' : `<dt>Partecipanti, te compreso</dt><dd>${T.n}</dd>`}</dl></div>
  <div class="card"><h2>Per il budget</h2><p class="muted small" style="margin:0">Valgono per tutti i viaggi. Il tuo nome serve a riconoscere le tue spese e i tuoi rimborsi nei viaggi di gruppo; i conti sono quelli Bunq delle carte che usi.</p>
    <label class="f">Il tuo nome<input class="inp" id="iMe" value="${esc(SET.me)}" placeholder="${esc(T.coordinator || 'es. Davide')}"></label>
    <span class="f">Conti Bunq</span><div class="chips">${SET.accounts.map((a, i) => `<button class="chip" data-acc="${i}">${esc(a)}<span class="x">×</span></button>`).join('')}<button class="chip add" id="iAcc">+ Conto</button></div></div>
  <div class="card"><h2>Valute e cambio medio</h2>
    ${T.currencies.map(c => `<div class="row between"><b>${esc(c)}</b>${c === 'EUR' ? '<span class="muted small">valuta base</span>' : `<span class="small">${R[c] ? '1 ' + esc(c) + ' = ' + R[c].toFixed(5).replace('.', ',') + ' €' + (T.rates[c] ? ' <span class="pill gold">a mano</span>' : '') : '<span class="pill gold">nessun cambio</span>'} <button class="btn sm ghost" data-rate="${esc(c)}">Tasso</button></span>`}</div>`).join('')}
    <span class="hint">Il cambio medio si calcola dai cambi registrati. Serve per il controvalore in euro.</span>
    <button class="btn sm" id="iCur">+ Aggiungi valuta</button></div>
  ${T.voc ? vocCardHTML() : `<div class="card"><h2>Categorie</h2><div class="chips">${T.categories.map((c, i) => `<button class="chip" data-cat="${i}">${esc(c)}<span class="x">×</span></button>`).join('')}<button class="chip add" id="iCat">+ Nuova</button></div>
    <span class="hint">Questo viaggio usa le vecchie categorie. Puoi passare al vocabolario comune VIA-VOC: le spese già registrate restano come sono.</span><button class="btn sm" id="iToVoc">Usa le voci VIA-VOC</button></div>`}
  <div class="card"><div class="row between"><h2>Budget del viaggio</h2><button class="btn sm" id="iBudget">${budgetInfo(T) ? 'Modifica' : 'Imposta'}</button></div><span class="muted small">${(() => { const b = budgetInfo(T); return b ? (b.total ? 'Tetto ' + fmt(b.total, '€') : 'Nessun tetto totale') + (b.rows.length ? ' · budget su ' + b.rows.length + ' voc' + (b.rows.length === 1 ? 'e' : 'i') : '') : 'Non impostato.'; })()}</span></div>
  <div class="card"><h2>Backup</h2><p class="muted small" style="margin:0">I dati sono solo su questo telefono. Il backup crea un file con tutto, foto comprese: salvalo su Google Drive o mandalo per email a te stesso.${T.lastBackup ? ' Ultimo: ' + new Date(T.lastBackup).toLocaleString('it-IT') + '.' : ''}</p>
    <div class="grid2"><button class="btn primary" id="iBk">Fai il backup</button><button class="btn" id="iRs">Ripristina</button></div></div>
  <div class="card"><h2>I miei viaggi</h2>${TRIPS.sort((a, b) => b.start.localeCompare(a.start)).map(t => `<div class="row between"><span>${t.id === T.id ? '<b>' + esc(t.name) + '</b>' : esc(t.name)}<span class="muted small"> · ${dmy(t.start)}</span></span>${t.id === T.id ? '<span class="pill">aperto</span>' : `<button class="btn sm" data-open="${t.id}">Apri</button>`}</div>`).join('')}
    <div class="grid2"><button class="btn" id="iNew">+ Nuovo viaggio</button><button class="btn danger" id="iDel">Elimina questo</button></div></div>
  <div class="card"><h2>Aspetto</h2><div class="seg" id="iTheme"><button data-t="">Automatico</button><button data-t="light">Chiaro</button><button data-t="dark">Scuro</button></div></div>
  <p class="muted small" style="text-align:center">Cassa di viaggio · i dati restano sul telefono</p>`;
  $('#iEdit').onclick = () => tripForm(T); $('#iCur').onclick = () => addCurrency(renderImpost);
  document.querySelectorAll('[data-rate]').forEach(b => b.onclick = () => rateForm(b.dataset.rate));
  document.querySelectorAll('[data-cat]').forEach(b => b.onclick = () => { const i = +b.dataset.cat, name = T.categories[i]; if (name === undefined) return; const used = T.movs.some(m => m.cat === name); if (used) { toast('Categoria usata in alcune spese: non la tolgo'); return; } T.categories.splice(i, 1); saveTrip().then(renderImpost); });
  $('#iBudget').onclick = () => budgetForm();
  if ($('#iToVoc')) $('#iToVoc').onclick = () => confirmSheet('Usare le voci VIA-VOC?', 'Le spese già registrate tengono la loro categoria (resta tra le “Altre voci”). Le nuove spese useranno il vocabolario comune.', 'Passa a VIA-VOC', async () => { const used = [...new Set(T.movs.filter(m => m.type === 'exp').map(m => m.cat).filter(Boolean))]; T.voc = 1; T.categories = [...vocDefault(), ...used.filter(k => !VOC_KEYS.includes(k))]; await saveTrip(); renderImpost(); }, false);
  document.querySelectorAll('[data-voc]').forEach(b => b.onclick = async () => { const k = b.dataset.voc; if (T.categories.includes(k)) { if (T.movs.some(m => m.cat === k)) { toast('Voce usata in alcune spese: resta attiva'); return; } T.categories = T.categories.filter(x => x !== k); } else T.categories = VOC_KEYS.filter(x => x === k || T.categories.includes(x)).concat(T.categories.filter(x => !VOC_KEYS.includes(x))); await saveTrip(); renderImpost(); });
  if (!$('#iCat')) { /* viaggio VIA-VOC: niente categorie libere da qui */ } else
  $('#iCat').onclick = () => { const s = sheet('Nuova categoria', `<input class="inp" id="nc" placeholder="es. Permessi trekking">`, [{label: 'Crea', cls: 'primary', onClick: async c => { const v = s.q('#nc').value.trim(); if (v && !T.categories.includes(v)) { T.categories.push(v); await saveTrip(); } c(); renderImpost(); }}]); s.q('#nc').focus(); };
  $('#iMe').onchange = async () => { SET.me = $('#iMe').value.trim(); await saveSet(); toast('Nome salvato'); };
  document.querySelectorAll('[data-acc]').forEach(b => b.onclick = async () => { SET.accounts.splice(+b.dataset.acc, 1); await saveSet(); renderImpost(); });
  $('#iAcc').onclick = () => { const s = sheet('Nuovo conto', `<input class="inp" id="na" placeholder="es. Bunq Viaggi">`, [{label: 'Aggiungi', cls: 'primary', onClick: async c => { const v = s.q('#na').value.trim(); if (v && !SET.accounts.includes(v)) { SET.accounts.push(v); await saveSet(); } c(); renderImpost(); }}]); s.q('#na').focus(); };
  $('#iBk').onclick = exportBackup; $('#iRs').onclick = () => $('#fileRestore').click();
  document.querySelectorAll('[data-open]').forEach(b => b.onclick = async () => { T = TRIPS.find(t => t.id === b.dataset.open); await store.put('meta', T.id, 'current'); go('cassa'); });
  $('#iNew').onclick = () => tripForm(null);
  $('#iDel').onclick = () => confirmSheet('Eliminare il viaggio?', `“${esc(T.name)}” e tutte le sue foto verranno cancellati da questo telefono. Fai prima un backup se ti serve.`, 'Elimina', () => deleteTrip(T.id));
  const th = (() => { try { return localStorage.getItem('theme') || ''; } catch (e) { return ''; } })();
  document.querySelectorAll('#iTheme button').forEach(b => { b.classList.toggle('on', b.dataset.t === th); b.onclick = () => { setTheme(b.dataset.t); renderImpost(); }; });
}
function vocCardHTML() {
  const on = k => T.categories.includes(k);
  const chip = (k, label) => `<button class="chip${on(k) ? ' on' : ''}" data-voc="${esc(k)}" aria-pressed="${on(k)}"${VOC_HINT[k] ? ` title="${esc(VOC_HINT[k])}"` : ''}>${esc(label)}</button>`;
  const other = T.categories.filter(k => !VOC_KEYS.includes(k) && k !== UNJ);
  return `<div class="card"><h2>Voci del viaggio</h2><p class="muted small" style="margin:0">Vocabolario comune VIA-VOC: tocca una voce per attivarla o spegnerla. Nella spesa compaiono solo le voci attive.</p>
    ${VOC.map(([cat, v]) => `<div style="display:flex;flex-direction:column;gap:5px"><span class="hint">${esc(cat)}</span><div class="chips">${v.length ? v.map(x => chip(cat + SEP + x, x)).join('') : chip(cat, cat)}</div></div>`).join('')}
    ${other.length ? `<div style="display:flex;flex-direction:column;gap:5px"><span class="hint">Altre voci (eccezioni, nel file per il budget escono sotto Varie)</span><div class="chips">${other.map(k => `<button class="chip" data-cat="${T.categories.indexOf(k)}">${esc(k)}<span class="x">×</span></button>`).join('')}</div></div>` : ''}
    ${T.solo ? `<span class="hint">“${UNJ}” si usa da sola quando, contando i contanti, ne mancano.</span>` : ''}</div>`;
}
function setTheme(t) { try { localStorage.setItem('theme', t); } catch (e) {} if (t) document.documentElement.dataset.theme = t; else delete document.documentElement.dataset.theme; }
function tripForm(t) {
  const isNew = !t; const d = t ? {...t} : newTrip();
  let kind = d.solo ? 'solo' : 'group';
  const s = sheet(isNew ? 'Nuovo viaggio' : 'Dati del viaggio', `<div class="seg" id="tKind"><button type="button" data-k="group">Di gruppo, cassa comune</button><button type="button" data-k="solo">Da solo</button></div>
    <label class="f">Nome del viaggio<input class="inp" id="tName" value="${isNew ? '' : esc(d.name)}" placeholder="es. Nepal – Trekking Annapurna"></label>
    <div class="grid2"><label class="f">Codice pratica<input class="inp" id="tCode" value="${esc(d.code)}"></label><label class="f">Coordinatore<input class="inp" id="tCoord" value="${esc(d.coordinator)}"></label></div>
    <label class="f">Cassiere (se diverso dal coordinatore)<input class="inp" id="tCash" value="${esc(d.cashier || '')}"></label>
    <div class="grid2"><label class="f">Partenza<input class="inp" type="date" id="tStart" value="${esc(d.start)}"></label><label class="f">Ritorno<input class="inp" type="date" id="tEnd" value="${esc(d.end)}"></label></div>
    <label class="f" id="tNBox">Partecipanti, te compreso<input class="inp" id="tN" type="number" inputmode="numeric" min="1" value="${d.n}"></label>
    ${isNew ? `<label class="f">Valuta locale (codice di 3 lettere, puoi aggiungerne altre dopo)<input class="inp" id="tCur" placeholder="es. NPR, USD, INR" maxlength="3" style="text-transform:uppercase"></label>` : '<span class="hint">Se cambi il numero di partecipanti, le quote già calcolate si aggiornano.</span>'}`,
    [{label: 'Salva', cls: 'primary', onClick: async close => {
      const name = s.q('#tName').value.trim(); const n = kind === 'solo' ? 1 : parseInt(s.q('#tN').value, 10);
      if (!name) { toast('Dai un nome al viaggio'); return; } if (!(n >= 1)) { toast('Indica quanti partecipanti'); return; }
      Object.assign(d, {name, code: s.q('#tCode').value.trim(), coordinator: s.q('#tCoord').value.trim(), cashier: s.q('#tCash').value.trim(), start: s.q('#tStart').value || todayISO(), end: s.q('#tEnd').value, n, solo: kind === 'solo'});
      if (isNew) { const c = (s.q('#tCur').value || '').trim().toUpperCase(); if (/^[A-Z]{3}$/.test(c) && c !== 'EUR') d.currencies.push(c); d.lastCur = d.currencies[d.currencies.length - 1]; }
      if (isNew) { T = d; } else Object.assign(T, d);
      await saveTrip(); await store.put('meta', T.id, 'current'); close(); go(isNew ? 'cassa' : VIEW); toast(isNew ? 'Viaggio creato: registra il primo versamento' : 'Dati salvati');
      try { navigator.storage?.persist?.(); } catch (e) {}
    }}]);
  const drawKind = () => { s.q('#tKind').querySelectorAll('button').forEach(b => b.classList.toggle('on', b.dataset.k === kind)); s.q('#tNBox').hidden = kind === 'solo'; };
  s.q('#tKind').querySelectorAll('button').forEach(b => b.onclick = () => { kind = b.dataset.k; drawKind(); }); drawKind();
  if (isNew) setTimeout(() => s.q('#tName').focus(), 60);
}
function addCurrency(after) {
  const s = sheet('Aggiungi valuta', `<label class="f">Codice di 3 lettere<input class="inp" id="nCur" maxlength="3" style="text-transform:uppercase" placeholder="es. USD"></label><div class="chips">${['USD', 'NPR', 'INR', 'THB', 'VND', 'IDR', 'PEN', 'BOB', 'CNY', 'LKR'].filter(c => !T.currencies.includes(c)).map(c => `<button class="chip" type="button" data-q="${c}">${c}</button>`).join('')}</div>`,
    [{label: 'Aggiungi', cls: 'primary', onClick: async c => { const v = s.q('#nCur').value.trim().toUpperCase(); if (!/^[A-Z]{3}$/.test(v)) { toast('Usa un codice di 3 lettere, es. USD'); return; } if (!T.currencies.includes(v)) T.currencies.push(v); await saveTrip(); c(); after && after(); }}]);
  s.el.querySelectorAll('[data-q]').forEach(b => b.onclick = () => { s.q('#nCur').value = b.dataset.q; });
}
function rateForm(cur) {
  const R = rateInfo(T);
  const s = sheet('Tasso per ' + cur, `<p class="muted small" style="margin:0">Di solito non serve: il tasso si calcola dai cambi. Impostalo a mano se paghi in ${esc(cur)} senza aver cambiato in cassa, per esempio con dollari portati da casa.</p>
    <label class="f">Quanti ${esc(cur)} per 1 €<input class="inp" id="rr" inputmode="decimal" value="${R[cur] ? numIn(1 / R[cur]) : ''}"></label>`,
    [{label: 'Usa i cambi', cls: 'ghost', onClick: async c => { delete T.rates[cur]; await saveTrip(); c(); renderImpost(); }}, {label: 'Salva', cls: 'primary', onClick: async c => { const v = parseNum(s.q('#rr').value); if (!(v > 0)) { toast('Scrivi un numero'); return; } T.rates[cur] = 1 / v; await saveTrip(); c(); renderImpost(); }}]);
}
async function deleteTrip(id) {
  const t = TRIPS.find(x => x.id === id); if (!t) return;
  for (const m of t.movs) if (m.photo) await store.del('photos', m.photo);
  await store.del('trips', id); TRIPS = TRIPS.filter(x => x.id !== id);
  T = TRIPS[0] || null; await store.put('meta', T ? T.id : '', 'current'); go(T ? 'cassa' : 'cassa'); toast('Viaggio eliminato');
}

// ---------- esempio ----------
async function loadSample() {
  const start = addDays(todayISO(), -3);
  const t = newTrip({name: 'Nepal – esempio', code: 'NP-0000', coordinator: '', start, end: addDays(start, 14), n: 12, currencies: ['EUR', 'NPR', 'USD'], sample: true, lastCur: 'NPR', budget: {total: 600, voci: {'Pasti › Bar e ristoranti': 60, 'Alloggio › Hotel e B&B': 80, 'Mance': 5}}});
  let seq = 0; const M = o => Object.assign({id: uid(), seq: ++seq}, o);
  const e1 = M({type: 'exp', date: addDays(start, 1), time: '13:10', amount: 7800, cur: 'NPR', cat: 'Pasti › Bar e ristoranti', desc: 'Pranzo di gruppo', place: 'Bhaktapur', excluded: ['Marta', 'Luca'], refundNow: true, noReceipt: ''});
  const e2 = M({type: 'exp', date: addDays(start, 2), time: '19:30', amount: 240, cur: 'USD', cat: 'Documenti e salute › Visti e permessi', desc: 'Permessi ACAP', place: 'Pokhara', paidBy: 'Giorgio', excluded: [], noReceipt: 'Ricevute nominative consegnate ai partecipanti'});
  t.movs = [
    M({type: 'dep', date: start, time: '09:00', amount: 12 * 350, perHead: 350, cur: 'EUR', note: 'Cassa iniziale'}),
    M({type: 'fx', date: start, time: '11:30', fromAmt: 3000, fromCur: 'EUR', toAmt: 435000, toCur: 'NPR', note: 'Money changer Thamel'}),
    M({type: 'exp', date: start, time: '16:00', amount: 36000, cur: 'NPR', cat: 'Trasporti › Taxi e transfer', desc: 'Pullmino aeroporto–hotel', place: 'Kathmandu', excluded: [], noReceipt: ''}),
    M({type: 'exp', date: start, time: '20:00', amount: 6000, cur: 'NPR', cat: 'Mance', desc: 'Mancia autisti', place: 'Kathmandu', excluded: [], noReceipt: 'Tariffa concordata con il referente locale'}),
    e1,
    ...e1.excluded.map(p => M({type: 'ref', kind: 'obl', auto: true, person: p, amount: r2(7800 / 10), cur: 'NPR', expId: e1.id, date: e1.date, time: e1.time})),
    M({type: 'exp', date: addDays(start, 1), time: '17:00', amount: 18000, cur: 'NPR', cat: 'Visite ed esperienze › Escursioni e guide', desc: 'Guida locale mezza giornata', place: 'Bhaktapur', excluded: [], noReceipt: ''}),
    e2,
    M({type: 'exp', date: addDays(start, 3), time: '08:00', amount: 54000, cur: 'NPR', cat: 'Alloggio › Hotel e B&B', desc: 'Guesthouse 2 notti', place: 'Pokhara', excluded: [], noReceipt: ''}),
  ];
  t.seqCounter = seq; t.people = ['Marta', 'Luca', 'Giorgio'];
  T = t; await saveTrip(); await store.put('meta', T.id, 'current'); go('cassa');
}

// ---------- avvio ----------
(async function init() {
  try { const th = localStorage.getItem('theme'); if (th) document.documentElement.dataset.theme = th; } catch (e) {}
  try { DB = await idbOpen(); } catch (e) { DB = null; setTimeout(() => toast('Attenzione: questo browser non salva i dati in modo permanente', 5000), 400); }
  try { TRIPS = await store.all('trips'); } catch (e) { TRIPS = []; }
  let cur = null; try { cur = await store.get('meta', 'current'); } catch (e) {}
  try { const st = await store.get('meta', 'settings'); if (st) SET = Object.assign(SET, st); } catch (e) {}
  T = TRIPS.find(t => t.id === cur) || TRIPS[0] || null;
  if (!T) VIEW = 'cassa';
  render();
  if ('serviceWorker' in navigator && location.protocol === 'https:') { navigator.serviceWorker.register('sw.js').catch(() => {}); }
})();
