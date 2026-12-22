// Shared state, helpers and the Gmail actions every tab uses.
import { displayName } from './group.js';
export { displayName };

import * as P from './platform.js';

// DEMO: made-up data (local testing). Otherwise the extension or the hosted phone version.
export const DEMO = P.DEMO;
let cfg = DEMO ? {} : (await P.store.get('config')).config || {};
// Which mailbox: 'gmail' or 'outlook'. Chosen on the setup screen (demo: ?provider=outlook).
export const PROVIDER = DEMO ? (new URLSearchParams(location.search).get('provider') || 'gmail') : (cfg.provider || 'gmail');
export const G = DEMO ? (await import('./demo.js')).demoProvider(PROVIDER)
  : PROVIDER === 'outlook' ? await import('./outlook.js') : await import('./gmail.js');

// Phone version: finish a sign-in that just came back from Google/Microsoft.
export let AUTH_ERROR = '';
const resp = P.authResponse();
if (resp) {
  try { await G.finishSignIn(resp); } catch (e) {
    // A quiet reconnect that Microsoft turned down just means "sign in again", not a real error.
    AUTH_ERROR = /login_required|interaction_required|consent_required|AADSTS50058|AADSTS65001/.test(e.message) && G.EXPIRED ? G.EXPIRED : e.message;
  }
  P.clearAuthResponse();
  cfg = (await P.store.get('config')).config || {};
} else if (!DEMO && cfg.clientId && G.warmUp) {
  try { await G.warmUp(); } catch (e) { AUTH_ERROR = e.message; }
}
export const CONFIGURED = DEMO || (!AUTH_ERROR && !!cfg.clientId);
export const CLIENT_ID = cfg.clientId || '';

export const $ = s => document.querySelector(s);
export const fmt = n => Number(n).toLocaleString();
export const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export const S = {
  query: 'in:inbox', scan: {}, groups: {}, decisions: {},
  stats: { unsub: 0, cleared: 0, kept: 0 }, manual: [], done: [],
  opts: { trash: true, filter: true, personal: false, min: 2 },
};

const store = P.store;
addEventListener('beforeauthredirect', () => save(true)); // don't lose progress when sign-in leaves the page
const KEY = 'state_' + PROVIDER;
export async function loadSaved() {
  const d = await store.get([KEY, 'state']);
  let st = d[KEY] || (PROVIDER === 'gmail' ? d.state : null); // 'state' = saves from the Gmail-only version
  if (st && st.ids && !st.scan) st.scan = { query: st.query, ids: st.ids, next: st.next, done: st.next, total: st.ids.length, finished: st.next >= st.ids.length };
  if (st) { delete st.ids; delete st.next; }
  return st;
}
let saveTimer = null;
export function save(now = false) {
  clearTimeout(saveTimer);
  dispatchEvent(new Event('statechange'));
  const go = () => store.set({ [KEY]: S });
  if (now) return go();
  saveTimer = setTimeout(go, 3000);
}

let toastTimer, toastUndo = null;
export function toast(msg, undo = null) {
  toastUndo = undo;
  $('#toastMsg').textContent = msg;
  $('#toastUndo').hidden = !undo;
  $('#toast').hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => ($('#toast').hidden = true), undo ? 4500 : 6000);
}
export const runToastUndo = () => { $('#toast').hidden = true; toastUndo?.(); };

// Wraps a button click: disables it, shows progress text, reports errors.
export async function busy(btn, label, fn) {
  const old = btn.innerHTML;
  btn.disabled = true; btn.textContent = label;
  try { return await fn(); }
  catch (e) { toast(e.message); }
  finally { btn.disabled = false; btn.innerHTML = old; }
}

export const fromOf = g => g.personal ? g.key : g.domain;

let labelCache = null;
export async function ensureLabel(name) {
  labelCache ||= await G.listLabels();
  let l = labelCache.find(x => x.name.toLowerCase() === name.toLowerCase());
  if (!l) { l = await G.newLabel(name); labelCache.push(l); }
  return l;
}
export async function allLabels(fresh = false) {
  if (fresh || !labelCache) labelCache = await G.listLabels();
  return labelCache;
}

// Every email from this brand that should go, leaving receipts/orders/bookings and anything you ticked "keep".
async function senderIds(g, useScan = true) {
  const keep = new Set([...(g.keepIds || []), ...(g.userKeep || [])]);
  // Outlook's search can stop short on big senders, so the scan's own list is used too (receipts already left out).
  const fromScan = G.SEARCH_CAPPED && useScan ? (g.ids || []).filter(id => !keep.has(id)) : [];
  const { ids } = await G.find({ folder: 'inbox', from: fromOf(g), protect: true });
  return [...new Set([...fromScan, ...ids.filter(id => !keep.has(id)), ...(g.userBin || [])])];
}
export const keptCount = g => (g.keepIds?.length || 0) + (g.userKeep?.length || 0) - (g.userBin?.length || 0);

async function unsubscribe(g) {
  const u = await G.freshUnsub(g);
  let done = false;
  if (u?.oneClick && DEMO) done = true;
  else if (u?.oneClick) {
    try {
      // RFC 8058 one-click: a plain form POST; no-cors sends it without extra permissions.
      await fetch(u.http, { method: 'POST', mode: 'no-cors', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: 'List-Unsubscribe=One-Click' });
      done = true;
    } catch {}
  }
  if (!done && u?.mailto) { await G.sendUnsubEmail(u.mailto); done = true; }
  if (!done && u?.http && !S.manual.some(m => m.url === u.http)) S.manual.push({ name: displayName(g), domain: g.domain, url: u.http });
  // Without a confirmed unsubscribe, a filter is the only thing that keeps them out of the inbox.
  if (S.opts.filter || !done) {
    await G.rule({ from: fromOf(g), exceptKeep: true }, { read: true, moveTo: await G.unsubDest() });
  }
}

// action: unsub | archive (clear only) | autoread | autobin | keep | sweep (clear what's left, no new rules). Returns emails affected.
// Brand actions run one after another (never in parallel) so the mail provider isn't flooded.
let queue = Promise.resolve();
export function brandAction(g, action) {
  const run = queue.then(() => doBrandAction(g, action));
  queue = run.catch(() => {});
  return run;
}
async function doBrandAction(g, action) {
  if (action === 'keep') { S.stats.kept++; return 0; }
  if (action === 'unsub') await unsubscribe(g);
  if (action === 'autoread') await G.rule({ from: fromOf(g) }, { read: true });
  if (action === 'autobin') await G.rule({ from: fromOf(g), exceptKeep: true }, { bin: true });
  const toBin = action === 'autobin' || (action === 'sweep' && S.decisions[g.key] === 'autobin') || S.opts.trash;
  const act = action === 'autoread' ? G.markRead : toBin ? G.trash : G.archive;
  const keep = new Set([...(g.keepIds || []), ...(g.userKeep || [])]);
  const seen = new Set();
  let ids = await senderIds(g, action !== 'sweep');
  // Keep sweeping until the inbox has nothing left from this brand (search results can come in pieces).
  for (let round = 0; round < 8 && ids.length; round++) {
    ids.forEach(id => seen.add(id));
    await act(ids);
    if (DEMO || action === 'autoread') break;
    const { ids: more } = await G.find({ folder: 'inbox', from: fromOf(g), protect: true });
    ids = more.filter(id => !seen.has(id) && !keep.has(id));
  }
  const n = DEMO ? g.count : seen.size;
  if (action !== 'autoread') S.stats.cleared += n;
  if (action === 'unsub') S.stats.unsub++;
  return n;
}
