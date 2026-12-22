// Outlook / Hotmail / Microsoft 365 provider, via Microsoft Graph.
// Same interface as the provider section of gmail.js. Auth: OAuth code flow with PKCE through
// platform.js (extension popup or web redirect), using the user's own Azure app ("Single-page application" redirect).
import { parseUnsub, KEEP_WORDS, KEEP_RE } from './group.js';
import * as P from './platform.js';

const GRAPH = 'https://graph.microsoft.com/v1.0';
const AUTH = 'https://login.microsoftonline.com/common/oauth2/v2.0';
const SCOPE = 'offline_access openid profile User.Read Mail.ReadWrite Mail.Send MailboxSettings.ReadWrite';
const IMMUTABLE = 'IdType="ImmutableId"'; // keeps message ids stable when mail is moved
const sleep = ms => new Promise(r => setTimeout(r, ms));
const b64u = buf => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

export const ID = 'outlook', NAME = 'Outlook';
export let HOME = 'https://outlook.live.com/mail/0/';
export const BIN_NOTE = 'Binned emails go to Deleted Items, where you can restore them.';
export const SCAN_NOTE = 'Outlook scans your whole Inbox folder.';
const setHome = email => { HOME = /@(outlook|hotmail|live|msn|passport)\./i.test(email || '') ? 'https://outlook.live.com/mail/0/' : 'https://outlook.office.com/mail/'; };

/* ---------- auth ---------- */
let token = null, expires = 0;
async function config() { return (await P.store.get('config')).config || {}; }

async function tokenRequest(params) {
  const cfg = await config();
  const r = await fetch(AUTH + '/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ client_id: cfg.clientId, scope: SCOPE, ...params }),
  });
  const j = await r.json();
  if (!r.ok) throw new Error('Microsoft sign-in: ' + String(j.error_description || j.error).split(/\r?\n/)[0]);
  token = j.access_token;
  expires = Date.now() + (Number(j.expires_in || 3600) - 120) * 1000;
  if (j.refresh_token) await P.secret.set('msRefresh', j.refresh_token);
}

export async function signIn(interactive = true) {
  const cfg = await config();
  if (!cfg.clientId) throw new Error('No Microsoft application (client) ID set.');
  const verifier = b64u(crypto.getRandomValues(new Uint8Array(48)));
  const challenge = b64u(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier)));
  const state = b64u(crypto.getRandomValues(new Uint8Array(16)));
  const redirect = P.redirectURL();
  const params = {
    client_id: cfg.clientId, response_type: 'code', redirect_uri: redirect, response_mode: 'query', scope: SCOPE,
    code_challenge: challenge, code_challenge_method: 'S256', state,
  };
  if (cfg.email) params.login_hint = cfg.email;
  if (!interactive) params.prompt = 'none';
  else if (!cfg.email) params.prompt = 'select_account';
  await P.pending.set({ verifier, state, redirect });
  const resp = await P.authFlow(AUTH + '/authorize?' + new URLSearchParams(params), interactive);
  return finishSignIn(resp);
}

// Completes sign-in from the address Microsoft sent us back to.
export async function finishSignIn(resp) {
  const { verifier, state, redirect } = await P.pending.take();
  const u = new URL(resp);
  if (u.searchParams.get('error')) throw new Error('Microsoft sign-in: ' + (u.searchParams.get('error_description') || u.searchParams.get('error')));
  if (!state || u.searchParams.get('state') !== state) throw new Error('Microsoft sign-in: something went wrong, please try again.');
  await tokenRequest({ grant_type: 'authorization_code', code: u.searchParams.get('code'), redirect_uri: redirect, code_verifier: verifier });
  const cfg = await config();
  if (!cfg.email) {
    const me = await api('?$select=mail,userPrincipalName');
    cfg.email = me.mail || me.userPrincipalName;
    await P.store.set({ config: cfg });
  }
  setHome(cfg.email);
  return token;
}

export const EXPIRED = 'Your Microsoft sign-in expired, so Inbox Swipe needs you to sign in again. Your progress is saved.';

async function ensureToken({ boot = false } = {}) {
  if (!token) setHome((await config()).email);
  if (token && Date.now() < expires) return token;
  const msRefresh = await P.secret.get('msRefresh');
  if (msRefresh) { try { await tokenRequest({ grant_type: 'refresh_token', refresh_token: msRefresh }); return token; } catch {} }
  // Web: only bounce to Microsoft when the page opens, never in the middle of a job.
  if (!P.EXT && !boot) throw new Error('Your Microsoft sign-in expired. Reload this page to reconnect; your progress is saved.');
  try { await signIn(false); return token; } catch (e) { if (boot) throw new Error(EXPIRED); }
  await signIn(true);
  return token;
}

// Called when the app opens: reconnects quietly if you're still signed in to Microsoft in this browser.
export const warmUp = () => ensureToken({ boot: true });

/* ---------- Graph requests ---------- */
// path: "/messages?..." (relative to /me) or an absolute URL (e.g. @odata.nextLink).
export async function api(path, { method = 'GET', body, prefer } = {}, attempt = 0) {
  const t = await ensureToken();
  const url = /^https:/.test(path) ? path : GRAPH + '/me' + path;
  const r = await fetch(url, {
    method,
    headers: { Authorization: 'Bearer ' + t, Prefer: [IMMUTABLE, prefer].filter(Boolean).join(', '), ...(body ? { 'Content-Type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await r.text();
  if (r.status === 401 && attempt < 1) { token = null; return api(path, { method, body, prefer }, attempt + 1); }
  if ((r.status === 429 || r.status === 503 || r.status === 504) && attempt < 7) {
    const wait = Number(r.headers.get('Retry-After')) || 2 ** attempt;
    await sleep(wait * 1000 + Math.random() * 400);
    return api(path, { method, body, prefer }, attempt + 1);
  }
  if (!r.ok) {
    let msg = text;
    try { msg = JSON.parse(text).error.message; } catch {}
    const e = new Error(`Outlook ${r.status}: ${msg}`);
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

// Runs many small requests through Graph's $batch endpoint, one batch at a time.
// Outlook only allows a few changes per mailbox at once, so throttled requests are queued again and
// retried after Outlook's suggested wait. It only gives up if Outlook refuses everything for ~5 minutes.
const BATCH = 10;
export const SEARCH_CAPPED = true; // Graph $search may return only part of a big sender's mail
async function batch(reqs) {
  let pending = reqs.map((r, i) => ({ ...r, id: String(i) }));
  let stalls = 0, backoff = 2, failed = 0, failMsg = '';
  while (pending.length) {
    const chunk = pending.slice(0, BATCH);
    const r = await api(GRAPH + '/$batch', {
      method: 'POST',
      body: { requests: chunk.map(x => ({ id: x.id, method: x.method, url: x.url, headers: { Prefer: IMMUTABLE, ...(x.body ? { 'Content-Type': 'application/json' } : {}) }, ...(x.body ? { body: x.body } : {}) })) },
    });
    const retry = [];
    let wait = 0;
    for (const res of r.responses || []) {
      if (res.status === 429 || res.status >= 500) {
        retry.push(chunk.find(x => x.id === res.id));
        const h = res.headers || {};
        wait = Math.max(wait, Number(h['Retry-After'] || h['retry-after']) || 0);
      } else if (res.status >= 400 && res.status !== 404) { // 404 = already moved or deleted
        failed++; failMsg ||= res.body?.error?.message || 'error ' + res.status;
      }
    }
    pending = [...pending.slice(BATCH), ...retry];
    if (retry.length === chunk.length) {
      if (++stalls > 15) throw new Error('Outlook is limiting changes right now. Everything up to here is done; try this brand again in a few minutes and it will pick up the rest.');
      await sleep(Math.max(wait, backoff) * 1000);
      backoff = Math.min(backoff * 2, 30);
    } else {
      stalls = 0; backoff = 2;
      await sleep(retry.length ? Math.max(wait, 1) * 1000 : 150); // a short pause keeps us under Outlook's limit
    }
  }
  if (failed) throw new Error(`${failed} email${failed > 1 ? 's' : ''} couldn't be changed (Outlook said: ${failMsg}). Everything else is done; try again to retry those.`);
}

/* ---------- messages ---------- */
let withUnsub = true; // unsubscribeData is a v1.0 field; if a tenant rejects it we carry on without
const sel = () => 'id,subject,from,receivedDateTime,isRead,bodyPreview,webLink,categories,inferenceClassification' + (withUnsub ? ',unsubscribeData,unsubscribeEnabled' : '');
const cats = new Map(); // message id -> categories, so adding one never wipes the others

async function get(url) {
  try { return await api(url); }
  catch (e) {
    if (withUnsub && e.status === 400 && /unsubscribe/i.test(e.message)) { withUnsub = false; return api(url.replace(/,unsubscribeData,unsubscribeEnabled/, '')); }
    throw e;
  }
}

export function normalize(m) {
  const a = m.from?.emailAddress || {};
  const data = (m.unsubscribeData || []).map(x => x.trim().startsWith('<') ? x : `<${x.trim()}>`).join(',');
  return {
    id: m.id, from: a.name ? `${a.name} <${a.address || ''}>` : (a.address || ''), subject: m.subject || '', snippet: m.bodyPreview || '',
    date: Date.parse(m.receivedDateTime) || 0, unread: m.isRead === false, unsub: parseUnsub(data, ''),
    list: !!(m.unsubscribeEnabled || m.unsubscribeData?.length), link: m.webLink, cls: m.inferenceClassification,
  };
}

const PROTECT_RE = KEEP_RE;
const DAY = 864e5;

// Turns a neutral query into a Graph URL plus checks done here (Graph can't combine $search with $filter).
function plan(q) {
  const base = q.folder === 'inbox' ? '/mailFolders/inbox/messages' : '/messages';
  const ge = q.newer ? new Date(Date.now() - q.newer * DAY) : null;
  const lt = q.older ? new Date(Date.now() - q.older * DAY) : null;
  const preds = [];
  let url;
  if (q.from || q.words) {
    const terms = q.from ? `from:${q.from}` : q.words.map(w => /\s/.test(w) ? `\\"${w}\\"` : w).join(' OR ');
    url = `${base}?$search=${encodeURIComponent(`"${terms}"`)}&$select=${sel()}&$top=100`;
    if (ge) preds.push(m => m.date >= +ge);
    if (lt) preds.push(m => m.date < +lt);
    if (q.unread) preds.push(m => m.unread);
    if (q.cat) preds.push(m => m.cls === q.cat);
  } else {
    const f = [];
    if (ge) f.push(`receivedDateTime ge ${ge.toISOString()}`);
    if (lt) f.push(`receivedDateTime lt ${lt.toISOString()}`);
    if (q.unread) f.push('isRead eq false');
    if (q.cat) f.push(`inferenceClassification eq '${q.cat}'`);
    url = `${base}?$select=${sel()}&$top=500` + (f.length ? `&$filter=${encodeURIComponent(f.join(' and '))}` : '');
  }
  if (q.promo) preds.push(m => m.list);
  if (q.protect) preds.push(m => !PROTECT_RE.test(m.subject + ' ' + m.snippet));
  return { url, preds, simple: !q.from && !q.words && !preds.length };
}

async function collect(q, cap = Infinity) {
  const { url, preds } = plan(q);
  const out = [];
  let next = url;
  while (next && out.length < cap) {
    const r = await get(next);
    for (const raw of r.value || []) {
      const m = normalize(raw);
      cats.set(m.id, raw.categories || []);
      if (preds.every(p => p(m))) out.push(m);
    }
    next = r['@odata.nextLink'];
  }
  return out;
}

export const find = async q => ({ ids: (await collect(q)).map(m => m.id) });
export async function count(q, cap = 500) {
  const p = plan(q);
  if (p.simple) {
    const r = await get(p.url.replace('$top=500', '$top=1') + '&$count=true');
    if (typeof r['@odata.count'] === 'number') return { n: Math.min(r['@odata.count'], cap), more: r['@odata.count'] > cap };
  }
  const ms = await collect(q, cap + 1);
  return { n: Math.min(ms.length, cap), more: ms.length > cap };
}
export async function search(q, limit) { return (await collect(q, limit)).sort((a, b) => b.date - a.date).slice(0, limit); }
export async function getText(id) {
  const m = await api(`/messages/${id}?$select=body`, { prefer: 'outlook.body-content-type="text"' });
  return (m.body?.content || '').replace(/\s+/g, ' ').slice(0, 20000);
}
export const unreadTotal = async () => (await api('/mailFolders/inbox?$select=unreadItemCount')).unreadItemCount || 0;

export async function scan(st, { onStatus, onMessages, stop }) {
  if (!st.started) {
    onStatus('Counting emails…');
    st.total = (await api('/mailFolders/inbox?$select=totalItemCount')).totalItemCount || 0;
    st.next = `/mailFolders/inbox/messages?$select=${sel()}&$top=500`;
    st.done = 0; st.started = true;
  }
  while (st.next && !stop()) {
    const r = await get(st.next);
    const msgs = (r.value || []).map(normalize);
    st.done += msgs.length;
    st.next = r['@odata.nextLink'] || null;
    onMessages(msgs);
  }
  st.finished = !st.next;
  if (st.finished) st.total = st.done;
}

/* ---------- actions ---------- */
const move = (ids, dest) => batch(ids.map(id => ({ method: 'POST', url: `/me/messages/${id}/move`, body: { destinationId: dest } })));
export const trash = ids => move(ids, 'deleteditems');
export const archive = ids => move(ids, 'archive');
export const markRead = ids => batch(ids.map(id => ({ method: 'PATCH', url: `/me/messages/${id}`, body: { isRead: true } })));
export async function markDone(ids) { await markRead(ids); await archive(ids); }
export const addLabel = (ids, name) => batch(ids.map(id => ({ method: 'PATCH', url: `/me/messages/${id}`, body: { categories: [...new Set([...(cats.get(id) || []), name])] } })));

// Reads the latest email's real headers so one-click unsubscribe can be used when offered.
export async function freshUnsub(g) {
  if (!g.unsubId) return g.unsub;
  try {
    const m = await api(`/messages/${g.unsubId}?$select=internetMessageHeaders`);
    const h = {};
    for (const x of m.internetMessageHeaders || []) h[x.name.toLowerCase()] = x.value;
    return parseUnsub(h['list-unsubscribe'], h['list-unsubscribe-post']) || g.unsub;
  } catch { return g.unsub; }
}

export async function sendUnsubEmail(mailto) {
  const u = new URL(mailto);
  await api('/sendMail', {
    method: 'POST',
    body: {
      message: {
        subject: u.searchParams.get('subject') || 'unsubscribe',
        body: { contentType: 'Text', content: u.searchParams.get('body') || 'Please unsubscribe me from this list.' },
        toRecipients: [{ emailAddress: { address: decodeURIComponent(u.pathname) } }],
      },
      saveToSentItems: false,
    },
  });
}

// Outlook "categories" play the part of Gmail labels: mail stays in the inbox, tagged.
const DEFAULT_CAT = /^(red|orange|yellow|green|blue|purple) category$/i;
export async function listLabels() {
  const r = await api('/outlook/masterCategories');
  return (r.value || []).map(c => ({ id: c.displayName, name: c.displayName, user: !DEFAULT_CAT.test(c.displayName) }));
}
export async function newLabel(name) {
  try { await api('/outlook/masterCategories', { method: 'POST', body: { displayName: name, color: 'preset1' } }); }
  catch (e) { if (e.status !== 409) throw e; }
  return { id: name, name, user: true };
}

export async function unsubDest() {
  const r = await api(`/mailFolders?$filter=${encodeURIComponent("displayName eq 'Unsubscribed'")}&$select=id`);
  if (r.value?.[0]) return r.value[0].id;
  return (await api('/mailFolders', { method: 'POST', body: { displayName: 'Unsubscribed' } })).id;
}

// Inbox rule. criteria: { from } | { words }, plus exceptKeep. action: { read, moveTo, labelId, bin }
export async function rule(criteria, a) {
  const actions = { stopProcessingRules: false };
  if (a.read) actions.markAsRead = true;
  if (a.bin) actions.delete = true;
  if (a.moveTo) actions.moveToFolder = a.moveTo;
  if (a.labelId) actions.assignCategories = [a.labelId];
  await api('/mailFolders/inbox/messageRules', {
    method: 'POST',
    body: {
      displayName: 'Inbox Swipe: ' + (criteria.from || criteria.words[0]).slice(0, 60),
      sequence: 100 + Math.floor(Math.random() * 900), isEnabled: true,
      conditions: criteria.from ? { senderContains: [criteria.from] } : { bodyOrSubjectContains: criteria.words },
      actions,
      ...(criteria.exceptKeep ? { exceptions: { bodyOrSubjectContains: KEEP_WORDS } } : {}),
    },
  });
}

export const senderUrl = () => null; // Outlook on the web has no stable search link
export const labelUrl = () => null;
export const UNSUB_URL = null;
export const PROMO_TILE = { name: 'Other inbox', desc: 'Outlook\'s "Other" tab', url: null };

/* ---------- what each tab looks at ---------- */
export const CATS = [
  { label: 'Focused', icon: '🎯', color: 'var(--violet)', q: { cat: 'focused' } },
  { label: 'Other', icon: '🛍️', color: 'var(--pink)', q: { cat: 'other' } },
];
export const CATS_HINT = 'Outlook splits your inbox into <b>Focused</b> (mail that looks important, mostly real people) and <b>Other</b> (newsletters, promotions and notifications). If Focused Inbox is switched off, everything counts as Focused.';
export const CLEAN = [
  { label: '📰 Old newsletters', color: 'var(--pink)', q: { folder: 'inbox', promo: true, older: 30 } },
  { label: '🛍️ Old "Other" mail', color: 'var(--amber)', q: { folder: 'inbox', cat: 'other', older: 60 } },
  { label: '🙈 Never-opened newsletters', color: 'var(--violet)', q: { folder: 'inbox', promo: true, unread: true, older: 14 } },
];
export const TODAY_Q = { folder: 'inbox', newer: 4 };
export const DEALS_Q = { folder: 'inbox', promo: true, newer: 7 };
