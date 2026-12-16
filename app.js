import { parseFrom, groupKey, KEEP_RE } from './group.js';
import { SHARED } from './config.js';
import { DEMO, G, S, $, fmt, esc, toast, runToastUndo, save, loadSaved, displayName, brandAction, fromOf, PROVIDER, CONFIGURED, CLIENT_ID, AUTH_ERROR, keptCount } from './core.js';
import * as P from './platform.js';
import * as T from './tools.js';

/* ---------- navigation ---------- */
const TABS = {
  today: T.renderToday, unread: T.renderUnread, swipe: null, brands: T.renderBrands,
  clean: T.renderClean, folders: T.renderFolders, deals: T.renderDeals,
};
const VIEWS = ['setup', 'scan', 'done', ...Object.keys(TABS)];

function show(name) {
  if (!CONFIGURED) name = 'setup';
  for (const v of VIEWS) $('#view-' + v).hidden = v !== name;
  document.querySelectorAll('#tabs button').forEach(b => b.classList.toggle('on', b.dataset.go === name));
  document.querySelector('#tabs button.on')?.scrollIntoView({ block: 'nearest', inline: 'center', behavior: 'smooth' });
  $('#tabs').hidden = name === 'setup';
  if (name === 'swipe') render();
  else if (name === 'done') renderDone();
  else if (name === 'scan') scanUI();
  else if (TABS[name]) TABS[name]($('#view-' + name));
  renderStats();
}
document.addEventListener('click', e => {
  const b = e.target.closest('[data-go]');
  if (b) show(b.dataset.go);
  const r = e.target.closest('[data-review]');
  if (r && S.groups[r.dataset.review]) T.openReview(S.groups[r.dataset.review], () => { if (!$('#view-swipe').hidden) render(); });
});

function renderStats() {
  $('#stats').innerHTML = `<b>${fmt(S.stats.unsub)}</b> unsubscribed · <b>${fmt(S.stats.cleared)}</b> cleared`;
  $('#todoBtn').hidden = !S.manual.length;
  $('#todoCount').textContent = S.manual.length;
}

addEventListener('statechange', () => renderStats());

/* ---------- scanning ---------- */
let scanning = false, stopFlag = false;
const MONTH_AGO = Date.now() - 30 * 864e5;

// m is a normalized message from the provider (gmail.js / outlook.js).
function addMessage(m) {
  const { name, email } = parseFrom(m.from);
  if (!email) return;
  const { key, domain, personal } = groupKey(email);
  const date = m.date;
  const g = S.groups[key] ||= { key, domain, personal, names: {}, count: 0, unread: 0, recent: 0, ids: [], keepIds: [], senders: [], subjects: [], latest: 0, unsub: null, unsubDate: 0 };
  g.count++;
  g.ids.push(m.id);
  if (KEEP_RE.test(m.subject + ' ' + m.snippet)) (g.keepIds ||= []).push(m.id);
  if (date > MONTH_AGO) g.recent = (g.recent || 0) + 1;
  if (m.unread) g.unread++;
  if (name && (g.names[name] || Object.keys(g.names).length < 15)) g.names[name] = (g.names[name] || 0) + 1;
  if (g.senders.length < 10 && !g.senders.includes(email)) g.senders.push(email);
  if (date > g.latest) { g.latest = date; g.link = m.link; }
  if (m.subject && (g.subjects.length < 4 || date > g.subjects.at(-1).d)) {
    g.subjects.push({ s: m.subject.slice(0, 140), d: date });
    g.subjects.sort((a, b) => b.d - a.d);
    g.subjects.length = Math.min(g.subjects.length, 4);
  }
  if (m.unsub && date >= g.unsubDate) { g.unsub = m.unsub; g.unsubDate = date; g.unsubId = m.id; }
}

function scanUI() {
  const st = S.scan || {};
  const started = st.done > 0 || !!st.ids || !!st.started, finished = !!st.finished;
  $('#scanStart').hidden = scanning || finished;
  $('#scanStart').textContent = started ? 'Resume scan' : 'Start scan';
  $('#scanStop').hidden = !scanning;
  $('#scanFresh').hidden = scanning || !started;
  $('#goSwipe').hidden = !Object.keys(S.groups).length;
  $('#progWrap').hidden = !started;
  $('#progBar').style.width = (st.total ? Math.min(100, 100 * st.done / st.total) : 0) + '%';
  $('#query').disabled = scanning;
  if (!scanning && started) {
    $('#scanStatus').textContent = finished
      ? `Done: ${fmt(st.done)} emails from ${fmt(Object.keys(S.groups).length)} senders.`
      : `Paused at ${fmt(st.done || 0)} of ${fmt(st.total || 0)} emails.`;
  }
}

async function runScan(fresh) {
  if (scanning) return;
  scanning = true; stopFlag = false; $('#scanErr').textContent = '';
  try {
    const q = $('#query').value.trim() || 'in:inbox';
    if (fresh || !S.scan || (PROVIDER === 'gmail' && q !== S.query)) {
      Object.assign(S, { query: q, scan: { query: q }, groups: {}, decisions: {} });
    }
    scanUI();
    const st = S.scan, t0 = Date.now(), from = st.done || 0;
    await G.scan(st, {
      stop: () => stopFlag,
      onStatus: msg => ($('#scanStatus').textContent = msg),
      onMessages: msgs => {
        msgs.forEach(addMessage);
        const rate = (st.done - from) / ((Date.now() - t0) / 1000);
        const eta = Math.max(1, Math.round((st.total - st.done) / rate / 60));
        $('#scanStatus').textContent = `Read ${fmt(st.done)} of ${fmt(st.total)} emails · ${fmt(Object.keys(S.groups).length)} senders · about ${eta} min left`;
        $('#progBar').style.width = Math.min(100, 100 * st.done / st.total) + '%';
        $('#progWrap').hidden = false;
        $('#goSwipe').hidden = false;
        save();
      },
    });
  } catch (e) {
    $('#scanErr').textContent = e.message;
  } finally {
    scanning = false;
    save(true);
    scanUI();
  }
}

/* ---------- swipe deck ---------- */
const score = g => g.count * (0.4 + g.unread / g.count) * (g.unsub ? 1.3 : 1);
function queue() {
  return Object.values(S.groups)
    .filter(g => !S.decisions[g.key] && g.count >= S.opts.min && (S.opts.personal || !g.personal))
    .sort((a, b) => score(b) - score(a));
}

function hue(s) { let h = 0; for (const c of s) h = (h * 31 + c.charCodeAt(0)) % 360; return h; }
function ago(t) {
  if (!t) return '';
  const d = (Date.now() - t) / 864e5;
  if (d < 1) return 'today';
  if (d < 30) return Math.floor(d) + 'd ago';
  if (d < 365) return Math.floor(d / 30) + 'mo ago';
  return Math.floor(d / 365) + 'y ago';
}
function badge(g) {
  const u = g.unsub;
  if (u?.oneClick) return '<span class="badge ok">✓ One-click unsubscribe</span>';
  if (u?.mailto) return '<span class="badge mail">✉ Unsubscribes by email</span>';
  if (u?.http) return '<span class="badge link">↗ Unsubscribe link (you finish it)</span>';
  return '<span class="badge none">No unsubscribe option: will filter instead</span>';
}

function cardEl(g, pos) {
  const name = displayName(g);
  const unreadPct = Math.round(100 * g.unread / g.count);
  const el = document.createElement('div');
  el.className = 'card' + (pos ? ' behind' + pos : '');
  el.style.zIndex = 10 - pos;
  el.innerHTML = `
    <div class="stamp unsub">UNSUBSCRIBE</div><div class="stamp keep">KEEP</div><div class="stamp archive">CLEAR</div>
    <div class="top">
      <div class="avatar" style="background:hsl(${hue(g.domain)} 60% 62%)">${esc(name.charAt(0).toUpperCase())}</div>
      <div><h2>${esc(name)}</h2><div class="domain">${esc(fromOf(g))}${g.senders.length > 1 ? ` · ${g.senders.length} addresses` : ''}</div></div>
    </div>
    <div class="big">
      <div><b>${fmt(g.count)}</b><span>emails</span></div>
      <div><b>${unreadPct}%</b><span>never opened</span></div>
      <div><b class="sm">${ago(g.latest)}</b><span>last email</span></div>
    </div>
    <div class="badges">${badge(g)}${keptCount(g) > 0 ? `<span class="badge keep">🧾 ${fmt(keptCount(g))} receipts &amp; orders stay safe</span>` : ''}</div>
    <ul class="subjects">${g.subjects.map(s => `<li><small>${ago(s.d)}</small>${esc(s.s)}</li>`).join('')}</ul>
    <div class="foot"><button class="link review" data-review="${esc(g.key)}">👀 Review emails first</button>${(G.senderUrl(fromOf(g)) || g.link) ? `<a href="${esc(G.senderUrl(fromOf(g)) || g.link)}" target="_blank">Open in ${G.NAME} ↗</a>` : ''}</div>`;
  if (!DEMO && !g.personal) {
    const img = new Image();
    img.onload = () => { if (img.naturalWidth > 16) { const a = el.querySelector('.avatar'); a.textContent = ''; a.style.background = '#fff'; a.append(img); } };
    img.src = `https://www.google.com/s2/favicons?sz=64&domain=${encodeURIComponent(g.domain)}`;
  }
  if (!pos) attachDrag(el);
  return el;
}

const RESET_BTNS = '<div class="row reset-row"><button class="ghost small" data-reset="kept">↺ Swipe my kept brands again</button><button class="ghost small" data-reset="all">🔄 Start over</button></div>';
document.addEventListener('click', e => {
  const b = e.target.closest('[data-reset]');
  if (!b) return;
  if (b.dataset.reset === 'kept') {
    const kept = Object.keys(S.decisions).filter(k => S.decisions[k] === 'keep');
    if (!kept.length) return toast('You haven\'t kept any brands yet.');
    kept.forEach(k => delete S.decisions[k]);
    save(); toast(`${fmt(kept.length)} kept brands are back in the deck.`); show('swipe');
  } else if (confirm('Start over? This rescans your inbox and gives you a fresh deck. Nothing you already did in your mailbox is undone, and receipts stay safe.')) {
    Object.assign(S, { decisions: {}, stats: { unsub: 0, cleared: 0, kept: 0 }, manual: [] });
    save(true); show('scan'); runScan(true);
  }
});

function render() {
  renderStats();
  const deck = $('#deck');
  deck.innerHTML = '';
  const q = queue();
  $('#deckCount').textContent = q.length ? `${fmt(q.length)} brands to go` : '';
  if (!q.length) {
    deck.innerHTML = scanning ? '<div class="empty">Waiting for more senders from the scan…</div>'
      : Object.keys(S.groups).length ? `<div class="empty">All swiped! 🎉<br><button class="primary" data-go="done">See results</button>${RESET_BTNS}</div>`
      : '<div class="empty">Scan your inbox to fill the deck.<br><button class="primary" data-go="scan">Scan inbox</button></div>';
    return;
  }
  q.slice(0, 3).reverse().forEach((g, i, arr) => deck.append(cardEl(g, arr.length - 1 - i)));
}

const THRESH = 110;
function attachDrag(card) {
  let sx = 0, sy = 0, dx = 0, dy = 0, dragging = false;
  const stamps = { unsub: card.querySelector('.stamp.unsub'), keep: card.querySelector('.stamp.keep'), archive: card.querySelector('.stamp.archive') };
  card.addEventListener('pointerdown', e => {
    if (e.target.closest('a,button')) return;
    dragging = true; sx = e.clientX; sy = e.clientY; dx = dy = 0;
    card.setPointerCapture(e.pointerId);
    card.style.transition = 'none';
  });
  card.addEventListener('pointermove', e => {
    if (!dragging) return;
    dx = e.clientX - sx; dy = e.clientY - sy;
    card.style.transform = `translate(${dx}px, ${dy}px) rotate(${dx / 18}deg)`;
    const vertical = -dy > Math.abs(dx);
    stamps.unsub.style.opacity = vertical ? 0 : Math.max(0, -dx / THRESH);
    stamps.keep.style.opacity = vertical ? 0 : Math.max(0, dx / THRESH);
    stamps.archive.style.opacity = vertical ? Math.max(0, -dy / THRESH) : 0;
  });
  const end = () => {
    if (!dragging) return;
    dragging = false;
    card.style.transition = '';
    if (-dy > THRESH && -dy > Math.abs(dx)) return decide('archive', card);
    if (dx < -THRESH) return decide('unsub', card);
    if (dx > THRESH) return decide('keep', card);
    card.style.transform = '';
    Object.values(stamps).forEach(s => (s.style.opacity = 0));
  };
  card.addEventListener('pointerup', end);
  card.addEventListener('pointercancel', end);
}

const history = [];
const LABEL = { unsub: 'Unsubscribing from', archive: 'Clearing', keep: 'Keeping' };

function decide(action, card) {
  const g = queue()[0];
  if (!g) return;
  card ||= $('#deck .card:last-child');
  const off = { unsub: 'translate(-150%, 40px) rotate(-30deg)', keep: 'translate(150%, 40px) rotate(30deg)', archive: 'translate(0, -150%)' }[action];
  if (card) { card.style.transform = off; card.style.opacity = 0; card.querySelector('.stamp.' + action).style.opacity = 1; }
  S.decisions[g.key] = action;
  const entry = { g, action, state: 'pending' };
  if (action === 'keep') { S.stats.kept++; entry.state = 'done'; }
  else entry.timer = setTimeout(() => execute(entry), 4000); // grace period for Undo
  history.push(entry);
  const k = keptCount(g);
  toast(`${LABEL[action]} ${displayName(g)}${action === 'keep' ? '' : ` (${fmt(g.count - Math.max(0, k))} emails${k > 0 ? `, ${fmt(k)} receipts kept` : ''})`}`, undo);
  save();
  setTimeout(render, 220);
}

async function execute(entry) {
  entry.state = 'running';
  try {
    await brandAction(entry.g, entry.action);
    entry.state = 'done';
  } catch (e) {
    entry.state = 'failed';
    delete S.decisions[entry.g.key];
    toast(`Couldn't finish ${displayName(entry.g)}: ${e.message}. It's back in the deck.`);
    if (!$('#view-swipe').hidden) render();
  }
  save();
  renderStats();
}

function undo() {
  const e = history.at(-1);
  if (!e) return toast('Nothing to undo.');
  if (e.state === 'running' || (e.state === 'done' && e.action !== 'keep')) {
    return toast(S.opts.trash ? 'Already done. ' + G.BIN_NOTE : 'Already done. The emails are in your archive.');
  }
  clearTimeout(e.timer);
  history.pop();
  delete S.decisions[e.g.key];
  if (e.action === 'keep') S.stats.kept--;
  save();
  show('swipe');
}

/* ---------- results / links to finish ---------- */
function renderDone() {
  $('#doneText').textContent = `You've unsubscribed from ${fmt(S.stats.unsub)} brands and cleared ${fmt(S.stats.cleared)} emails.` +
    (S.manual.length ? ' These brands only offer a web link. Open each one and confirm. A filter is already keeping them out of your inbox:' : '');
  $('#manualList').innerHTML = S.manual.map((m, i) => `<a href="${esc(m.url)}" target="_blank" data-i="${i}">${esc(m.name)} <small>${esc(m.domain)}</small> ↗</a>`).join('');
}
$('#manualList').addEventListener('click', e => {
  const a = e.target.closest('a'); if (!a) return;
  setTimeout(() => { S.manual.splice(Number(a.dataset.i), 1); save(); renderDone(); renderStats(); }, 300);
});

/* ---------- wiring ---------- */
function bindOpts() {
  const o = S.opts;
  $('#optTrash').checked = o.trash; $('#optFilter').checked = o.filter; $('#optPersonal').checked = o.personal; $('#optMin').value = o.min;
  $('#optTrash').onchange = e => { o.trash = e.target.checked; save(); };
  $('#optFilter').onchange = e => { o.filter = e.target.checked; save(); };
  $('#optPersonal').onchange = e => { o.personal = e.target.checked; save(); };
  $('#optMin').onchange = e => { o.min = Math.max(1, Number(e.target.value) || 1); save(); };
  $('#query').value = S.query;
}

$('#scanStart').onclick = () => runScan(false);
$('#scanFresh').onclick = () => { if (confirm('Throw away the current scan and start over? (Anything you already did in Gmail stays done.)')) runScan(true); };
$('#scanStop').onclick = () => { stopFlag = true; $('#scanStatus').textContent = 'Pausing…'; };
$('#bUnsub').onclick = () => decide('unsub');
$('#bKeep').onclick = () => decide('keep');
$('#bArchive').onclick = () => decide('archive');
$('#bUndo').onclick = undo;
$('#toastUndo').onclick = runToastUndo;
document.addEventListener('keydown', e => {
  if ($('#view-swipe').hidden || e.target.matches('input') || !$('#review').hidden) return;
  const k = { ArrowLeft: 'unsub', ArrowRight: 'keep', ArrowUp: 'archive' }[e.key];
  if (k) { e.preventDefault(); decide(k); }
  if (e.key === 'z' || e.key === 'Backspace') { e.preventDefault(); undo(); }
});
window.addEventListener('beforeunload', e => {
  if (scanning || history.some(h => h.state === 'pending' || h.state === 'running')) { e.preventDefault(); e.returnValue = ''; }
});

/* ---------- setup ---------- */
let pick = CLIENT_ID ? PROVIDER : 'outlook', ownId = !!CLIENT_ID && CLIENT_ID !== SHARED[PROVIDER];
function setupUI() {
  const easy = !!SHARED[pick] && !ownId;
  document.querySelectorAll('[data-provider]').forEach(b => b.classList.toggle('on', b.dataset.provider === pick));
  document.querySelectorAll('.steps').forEach(el => (el.hidden = easy || el.dataset.for !== pick));
  $('#clientId').hidden = easy;
  $('#easyNote').hidden = !easy;
  $('#ownId').hidden = !easy;
  $('#clientId').placeholder = pick === 'outlook' ? '00000000-0000-0000-0000-000000000000' : '1234567890-abc123.apps.googleusercontent.com';
  $('#saveClient').textContent = pick === 'outlook' ? 'Sign in with Microsoft' : 'Sign in with Google';
}
document.querySelectorAll('[data-provider]').forEach(b => (b.onclick = () => { pick = b.dataset.provider; setupUI(); }));
if (!DEMO) {
  document.querySelectorAll('.redirectUri').forEach(el => (el.textContent = P.redirectURL()));
  document.querySelectorAll('.copyRedirect').forEach(b => (b.onclick = () => { navigator.clipboard.writeText(P.redirectURL()).catch(() => {}); b.textContent = 'Copied ✓'; }));
  $('#clientId').value = CLIENT_ID;
  $('#ownId').onclick = () => { ownId = true; setupUI(); $('#clientId').focus(); };
  if (AUTH_ERROR) $('#setupErr').textContent = AUTH_ERROR;
  $('#saveClient').onclick = async () => {
    const id = (SHARED[pick] && !ownId) ? SHARED[pick] : $('#clientId').value.trim();
    $('#setupErr').textContent = '';
    const ok = pick === 'outlook' ? /^[0-9a-f]{8}-([0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(id) : /\.apps\.googleusercontent\.com$/.test(id);
    if (!ok) { $('#setupErr').textContent = pick === 'outlook' ? 'That doesn\'t look like an Application (client) ID. It looks like 1a2b3c4d-....' : 'That doesn\'t look like a client ID (it ends in .apps.googleusercontent.com).'; return; }
    await P.store.set({ config: { provider: pick, clientId: id } });
    try {
      const P = pick === 'outlook' ? await import('./outlook.js') : await import('./gmail.js');
      await P.signIn(true);
      location.reload();
    } catch (e) { $('#setupErr').textContent = e.message; }
  };
  $('#switchAccount').onclick = async () => {
    if (!confirm('Disconnect this mailbox and set up another? (Nothing in your email changes.)')) return;
    await P.store.remove('config');
    await P.secret.clear();
    location.reload();
  };
}

/* ---------- demo banner ---------- */
if (DEMO && location.protocol === 'https:') {
  const bar = document.createElement('div'); bar.className = 'demo-bar';
  bar.innerHTML = '<span>✨ Demo with sample emails. Nothing real is changed.</span><a href="app.html">Connect your inbox →</a>';
  document.body.prepend(bar);
}

/* ---------- boot ---------- */
const saved = await loadSaved();
if (saved) Object.assign(S, saved, { opts: { ...S.opts, ...saved.opts }, done: saved.done || [], scan: saved.scan || {} });
if (DEMO) Object.assign(S, (await import('./demo.js')).demoState());
bindOpts();
const start = new URLSearchParams(location.search).get('tab');
setupUI();
$('#scanNote').innerHTML = G.SCAN_NOTE;
$('#queryWrap').hidden = PROVIDER !== 'gmail';
$('#acct').textContent = G.NAME;
show(start && VIEWS.includes(start) ? start : (S.scan?.done ? 'today' : 'scan'));
