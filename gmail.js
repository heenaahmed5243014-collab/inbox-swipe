import { parseUnsub, KEEP_WORDS } from './group.js';
import * as P from './platform.js';

// Minimal Gmail REST client. Auth: Google OAuth (implicit flow) with the user's own
// "Web application" client ID, through platform.js (extension popup or web redirect).

const BASE = 'https://gmail.googleapis.com/gmail/v1/users/me';
export const SCOPES = [
  'https://www.googleapis.com/auth/gmail.modify',        // read headers, archive, trash
  'https://www.googleapis.com/auth/gmail.send',          // send "unsubscribe" emails
  'https://www.googleapis.com/auth/gmail.settings.basic' // create "skip inbox" filters
];

let token = null, expires = 0;
const sleep = ms => new Promise(r => setTimeout(r, ms));

async function config() { return (await P.store.get('config')).config || {}; }

export async function signIn(interactive = true) {
  const cfg = await config();
  if (!cfg.clientId) throw new Error('No OAuth client ID set.');
  const state = Math.random().toString(36).slice(2);
  const params = {
    client_id: cfg.clientId,
    response_type: 'token',
    redirect_uri: P.redirectURL(),
    scope: SCOPES.join(' '),
    include_granted_scopes: 'true',
    state,
  };
  if (cfg.email) params.login_hint = cfg.email;
  else if (interactive) params.prompt = 'select_account consent';
  await P.pending.set({ state });
  const resp = await P.authFlow('https://accounts.google.com/o/oauth2/v2/auth?' + new URLSearchParams(params), interactive);
  return finishSignIn(resp);
}

// Completes sign-in from the address Google sent us back to.
export async function finishSignIn(resp) {
  const { state } = await P.pending.take();
  const h = new URLSearchParams(new URL(resp).hash.slice(1));
  if (h.get('error')) throw new Error('Google sign-in: ' + h.get('error'));
  if (state && h.get('state') !== state) throw new Error('Google sign-in: something went wrong, please try again.');
  const granted = (h.get('scope') || '').split(' ');
  const missing = SCOPES.filter(s => !granted.includes(s));
  if (missing.length) throw new Error('Please tick every permission box on the Google screen. Missing: ' + missing.map(s => s.split('/').pop()).join(', '));
  token = h.get('access_token');
  expires = Date.now() + (Number(h.get('expires_in') || 3600) - 120) * 1000;
  await P.secret.set('gToken', { token, expires });
  const cfg = await config();
  if (!cfg.email) {
    const p = await api('/profile');
    await P.store.set({ config: { ...cfg, email: p.emailAddress } });
  }
  return token;
}

async function ensureToken() {
  if (token && Date.now() < expires) return token;
  const saved = await P.secret.get('gToken');
  if (saved && Date.now() < saved.expires) { ({ token, expires } = saved); return token; }
  try { return await signIn(false); } catch { return await signIn(true); }
}

// query: object or array of [key, value] pairs (for repeated keys).
export async function api(path, { method = 'GET', body, query } = {}, attempt = 0) {
  const t = await ensureToken();
  const url = BASE + path + (query ? '?' + new URLSearchParams(query) : '');
  const r = await fetch(url, {
    method,
    headers: { Authorization: 'Bearer ' + t, ...(body ? { 'Content-Type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await r.text();
  if (r.status === 401 && attempt < 1) { token = null; return api(path, { method, body, query }, attempt + 1); }
  const rateLimited = r.status === 429 || (r.status === 403 && /rate ?limit/i.test(text));
  if ((rateLimited || r.status >= 500) && attempt < 7) {
    await sleep(2 ** attempt * 500 + Math.random() * 500);
    return api(path, { method, body, query }, attempt + 1);
  }
  if (!r.ok) {
    let msg = text;
    try { msg = JSON.parse(text).error.message; } catch {}
    const e = new Error(`Gmail ${r.status}: ${msg}`);
    e.status = r.status;
    throw e;
  }
  return text ? JSON.parse(text) : null;
}

export async function pool(items, n, fn) {
  const out = new Array(items.length);
  let i = 0;
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => {
    while (i < items.length) { const k = i++; out[k] = await fn(items[k], k); }
  }));
  return out;
}

export async function listIds(q, onProgress) {
  const ids = [];
  let pageToken;
  do {
    const query = { q, maxResults: 500, fields: 'messages/id,nextPageToken' };
    if (pageToken) query.pageToken = pageToken;
    const r = await api('/messages', { query });
    for (const m of r.messages || []) ids.push(m.id);
    pageToken = r.nextPageToken;
    onProgress?.(ids.length);
  } while (pageToken);
  return ids;
}

const META = [['format', 'metadata'], ['fields', 'id,labelIds,internalDate,snippet,payload/headers'],
  ...['From', 'Subject', 'List-Unsubscribe', 'List-Unsubscribe-Post'].map(h => ['metadataHeaders', h])];

export function getMeta(id) { return api('/messages/' + id, { query: META }); }

async function batchModify(ids, addLabelIds = [], removeLabelIds = []) {
  for (let i = 0; i < ids.length; i += 1000) {
    await api('/messages/batchModify', { method: 'POST', body: { ids: ids.slice(i, i + 1000), addLabelIds, removeLabelIds } });
  }
}

export const archive = ids => batchModify(ids, [], ['INBOX']);

export async function trash(ids) {
  try { await batchModify(ids, ['TRASH'], ['INBOX']); }
  catch { await pool(ids, 8, id => api(`/messages/${id}/trash`, { method: 'POST' }).catch(() => {})); }
}

function b64url(str) {
  const bytes = new TextEncoder().encode(str);
  let bin = '';
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export async function sendUnsubEmail(mailto) {
  const u = new URL(mailto);
  const to = decodeURIComponent(u.pathname);
  const subject = u.searchParams.get('subject') || 'unsubscribe';
  const body = u.searchParams.get('body') || 'Please unsubscribe me from this list.';
  const raw = `To: ${to}\r\nSubject: ${subject}\r\nContent-Type: text/plain; charset=UTF-8\r\n\r\n${body}`;
  await api('/messages/send', { method: 'POST', body: { raw: b64url(raw) } });
}

// criteria: { from } or { query }. action: { addLabelIds, removeLabelIds }.
export async function createFilter(criteria, action = { removeLabelIds: ['INBOX', 'UNREAD'] }) {
  if (typeof criteria === 'string') criteria = { from: criteria };
  try {
    await api('/settings/filters', { method: 'POST', body: { criteria, action } });
  } catch (e) {
    if (!/exists/i.test(e.message)) throw e;
  }
}

export const markRead = ids => batchModify(ids, [], ['UNREAD']);
export const markDone = ids => batchModify(ids, [], ['UNREAD', 'INBOX']);
export const addLabel = (ids, labelId) => batchModify(ids, [labelId], []);

// Counts up to `cap` matches with one or a few list calls.
export async function countIds(q, cap = 500) {
  const ids = [];
  let pageToken;
  do {
    const query = { q, maxResults: Math.min(500, cap + 1 - ids.length), fields: 'messages/id,nextPageToken' };
    if (pageToken) query.pageToken = pageToken;
    const r = await api('/messages', { query });
    for (const m of r.messages || []) ids.push(m.id);
    pageToken = r.nextPageToken;
  } while (pageToken && ids.length <= cap);
  return { n: Math.min(ids.length, cap), more: ids.length > cap || !!pageToken };
}

export async function labels() { return (await api('/labels')).labels || []; }
export const getLabel = id => api('/labels/' + encodeURIComponent(id));
export const createLabel = name => api('/labels', { method: 'POST', body: { name, labelListVisibility: 'labelShow', messageListVisibility: 'show' } });

// Full message with its readable text (used for deal codes).
export async function getFull(id) {
  const m = await api('/messages/' + id, { query: { format: 'full', fields: 'id,internalDate,snippet,payload' } });
  const parts = [];
  (function walk(p) { if (!p) return; if (p.body?.data && /^text\/(plain|html)/.test(p.mimeType)) parts.push(p); (p.parts || []).forEach(walk); })(m.payload);
  const part = parts.find(p => p.mimeType === 'text/plain') || parts[0];
  let text = '';
  if (part) {
    const bin = atob(part.body.data.replace(/-/g, '+').replace(/_/g, '/'));
    text = new TextDecoder().decode(Uint8Array.from(bin, c => c.charCodeAt(0)));
    if (part.mimeType === 'text/html') text = text.replace(/<style[\s\S]*?<\/style>/gi, ' ').replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&');
  }
  return { ...m, text: text.replace(/\s+/g, ' ').slice(0, 20000) };
}

/* ================= Provider interface (shared with outlook.js) ================= */
export const ID = 'gmail', NAME = 'Gmail';
export const HOME = 'https://mail.google.com/mail/u/0/';
export const BIN_NOTE = "Binned emails stay in Gmail's Bin for 30 days.";
export const SCAN_NOTE = 'Gmail search syntax. Try <code>category:promotions</code> to start with the obvious junk.';
const KEEP_Q = '{' + KEEP_WORDS.map(w => `"${w}"`).join(' ') + '}';
const PROTECT = '-' + KEEP_Q;

// Neutral query: { folder:'inbox', unread, cat, promo, newer, older (days), from, words:[], protect }
export function toQuery(q) {
  const p = [];
  if (q.folder === 'inbox') p.push('in:inbox');
  if (q.unread) p.push('is:unread');
  if (q.cat) p.push(q.cat);
  if (q.promo) p.push('category:promotions');
  if (q.newer) p.push(`newer_than:${q.newer}d`);
  if (q.older) p.push(`older_than:${q.older}d`);
  if (q.from) p.push(`from:(${q.from})`);
  if (q.words) p.push('{' + q.words.map(w => `"${w}"`).join(' ') + '}');
  if (q.protect) p.push(PROTECT);
  return p.join(' ');
}

export const CATS = [
  { label: 'Promos', icon: '🛍️', color: 'var(--pink)', q: { cat: 'category:promotions' } },
  { label: 'Updates', icon: '🔔', color: 'var(--amber)', q: { cat: 'category:updates' } },
  { label: 'Social', icon: '💬', color: 'var(--teal)', q: { cat: 'category:social' } },
  { label: 'Everything else', icon: '📥', color: 'var(--violet)', q: { cat: '-category:promotions -category:updates -category:social' } },
];
export const CATS_HINT = 'Gmail sorts mail into tabs. <b>Promos</b> are marketing and offers. <b>Updates</b> are notifications, receipts and statements. <b>Social</b> is social networks. <b>Everything else</b> is your Primary tab, mostly real people.';
export const CLEAN = [
  { label: '🛍️ Old promos', color: 'var(--pink)', q: { cat: 'category:promotions', older: 30 } },
  { label: '🔔 Old notifications', color: 'var(--amber)', q: { cat: 'category:updates', older: 90 } },
  { label: '💬 Old social', color: 'var(--teal)', q: { cat: 'category:social', older: 30 } },
  { label: '🙈 Never opened', color: 'var(--violet)', q: { cat: '-category:primary', unread: true, older: 180 } },
];
export const TODAY_Q = { folder: 'inbox', newer: 4, cat: '-category:promotions -category:social' };
export const DEALS_Q = { promo: true, newer: 7 };

export function normalize(m) {
  const h = {};
  for (const x of m.payload?.headers || []) h[x.name.toLowerCase()] = x.value;
  return {
    id: m.id, from: h.from || '', subject: h.subject || '', snippet: m.snippet || '', date: Number(m.internalDate) || 0,
    unread: !!m.labelIds?.includes('UNREAD'), unsub: parseUnsub(h['list-unsubscribe'], h['list-unsubscribe-post']),
    link: HOME + '#inbox/' + m.id,
  };
}
export const find = async q => ({ ids: await listIds(toQuery(q)) });
export const count = (q, cap) => countIds(toQuery(q), cap);
export async function search(q, limit) {
  const ids = (await listIds(toQuery(q))).slice(0, limit);
  return (await pool(ids, 10, id => getMeta(id).catch(() => null))).filter(Boolean).map(normalize);
}
export const getText = async id => (await getFull(id)).text;
export const unreadTotal = async () => (await getLabel('INBOX')).messagesUnread || 0;

// Resumable scan. st is saved between sessions by the app.
export async function scan(st, { onStatus, onMessages, stop }) {
  if (!st.ids) {
    onStatus('Listing emails…');
    st.ids = await listIds(st.query || 'in:inbox', n => onStatus(`Listing emails… ${n.toLocaleString()} found`));
    st.next = 0; st.done = 0; st.total = st.ids.length;
  }
  while (st.next < st.ids.length && !stop()) {
    const chunk = st.ids.slice(st.next, st.next + 100);
    const metas = await pool(chunk, 10, id => getMeta(id).catch(e => { if (e.status === 404) return null; throw e; }));
    st.next += chunk.length; st.done = st.next;
    onMessages(metas.filter(Boolean).map(normalize));
  }
  st.finished = st.next >= st.ids.length;
}

export const freshUnsub = async g => g.unsub;
export async function listLabels() { return (await labels()).map(l => ({ id: l.id, name: l.name, user: l.type === 'user' })); }
export async function newLabel(name) { const l = await createLabel(name); return { id: l.id, name: l.name, user: true }; }
export async function unsubDest() {
  const l = (await listLabels()).find(x => x.name === 'Unsubscribed') || await newLabel('Unsubscribed');
  return l.id;
}
// criteria: { from } | { words }, plus exceptKeep. action: { read, moveTo, labelId, bin }
export async function rule(criteria, a) {
  const c = criteria.from ? { from: criteria.from } : { query: '{' + criteria.words.map(w => `"${w}"`).join(' ') + '}' };
  if (criteria.exceptKeep) c.negatedQuery = KEEP_Q; // future receipts still reach the inbox
  const add = [], rem = [];
  if (a.bin) {
    try { return await createFilter(c, { addLabelIds: ['TRASH'] }); }
    catch { rem.push('INBOX', 'UNREAD'); }
  }
  if (a.read) rem.push('UNREAD');
  if (a.moveTo) { add.push(a.moveTo); rem.push('INBOX'); }
  if (a.labelId) add.push(a.labelId);
  await createFilter(c, { addLabelIds: add, removeLabelIds: [...new Set(rem)] });
}
export const senderUrl = from => HOME + '#search/' + encodeURIComponent('from:' + from);
export const labelUrl = name => HOME + '#label/' + encodeURIComponent(name);
export const UNSUB_URL = HOME + '#label/Unsubscribed';
export const PROMO_TILE = { name: 'Deals &amp; promos', desc: "Gmail's Promotions tab", url: HOME + '#category/promotions' };
