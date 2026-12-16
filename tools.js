// The six dashboard tabs: Today, Unread, Brands, Clean up, Folders, Deals.
import { G, S, $, fmt, esc, toast, busy, save, fromOf, displayName, brandAction, ensureLabel, allLabels, keptCount } from './core.js';
import { KEEP_RE } from './group.js';

const openLink = (url, text) => url ? `<a href="${esc(url)}" target="_blank">${text}</a>` : '';

const head = (eyebrow, title, lede) => `<div class="eyebrow">${eyebrow}</div><h1>${title}</h1><p class="lede">${lede}</p>`;
const chip = (dot, label, n, extra = '') => `<span class="chip" ${extra}><i style="background:${dot}"></i>${label}<b>${n}</b></span>`;
const plus = r => fmt(r.n) + (r.more ? '+' : '');
const loading = el => (el.innerHTML = '<div class="loading">Reading your inbox…</div>');
const fail = (el, e) => (el.innerHTML = `<div class="err">Couldn't load: ${esc(e.message)}</div>`);
const ago = t => { const d = (Date.now() - t) / 864e5; return d < 1 ? 'today' : d < 2 ? 'yesterday' : `${Math.floor(d)}d ago`; };
const senderName = from => (from || '').replace(/<.*>/, '').replace(/"/g, '').trim() || from;

/* ============ What matters today ============ */
const TODAY_RULES = [
  { type: 'bill', color: 'var(--red)', re: /\b(bill|payment due|amount due|overdue|direct debit|invoice|pay by|balance due)\b/i },
  { type: 'appt', color: 'var(--pink)', re: /\b(appointment|booking|reservation|confirm your|reminder|rsvp|check-in|tomorrow at|today at)\b/i },
  { type: 'parcel', color: 'var(--violet)', re: /\b(out for delivery|arriving today|delivered|parcel|package|dispatched|your order)\b/i },
  { type: 'action', color: 'var(--amber)', re: /\b(action required|verify|expires?|deadline|urgent|security alert|sign in attempt|password)\b/i },
];
export async function renderToday(el) {
  el.innerHTML = head('Today', 'What matters <em>today</em>', 'The few emails that actually need you. Everything else can wait. Tick one off to mark it read and archive it.') + '<div id="todayList"></div>';
  const box = el.querySelector('#todayList');
  loading(box);
  try {
    const msgs = await G.search(G.TODAY_Q, 150);
    const items = [];
    for (const m of msgs) {
      if (S.done.includes(m.id)) continue;
      const text = `${m.subject} ${m.snippet}`;
      const rule = TODAY_RULES.find(r => r.re.test(text));
      const bulk = !!(m.unsub || m.list);
      let score = 0;
      if (rule) score += 3;
      if (!bulk) score += 3; // a real person, not a mailing list
      if (!bulk && /\?/.test(text)) score += 1;
      if (m.unread) score += 1;
      if (bulk && !rule) score = 0;
      if (score >= 3) items.push({ m, rule, bulk, score });
    }
    items.sort((a, b) => b.score - a.score || b.m.date - a.m.date);
    const top = items.slice(0, 10);
    if (!top.length) { box.innerHTML = '<div class="empty-note">Nothing needs you today. ✨</div>'; return; }
    box.innerHTML = top.map(({ m, rule, bulk }) => `
      <label class="todo" style="--stripe:${rule ? rule.color : bulk ? 'var(--line)' : 'var(--amber)'}">
        <input type="checkbox" data-id="${m.id}">
        <div><b>${esc(m.subject || '(no subject)')}</b>
        <span>${esc(senderName(m.from))} · ${ago(m.date)} · ${esc(m.snippet.slice(0, 110))}</span></div>
        ${openLink(m.link, '↗')}
      </label>`).join('');
    box.onchange = async e => {
      const id = e.target.dataset.id; if (!id) return;
      const row = e.target.closest('.todo');
      row.classList.add('ticked');
      S.done.push(id); save();
      try { await G.markDone([id]); setTimeout(() => row.remove(), 500); }
      catch (err) { row.classList.remove('ticked'); e.target.checked = false; toast(err.message); }
    };
  } catch (e) { fail(box, e); }
}

/* ============ Clear your unread ============ */
const AGES = [
  { label: 'This week', q: { newer: 7 } },
  { label: 'This month', q: { older: 7, newer: 30 } },
  { label: 'Older', q: { older: 30 } },
];
export async function renderUnread(el) {
  el.innerHTML = head('Unread', 'Clear your <em>unread</em>', 'Your unread emails, sorted by how old they are and what kind they are. Tap any box to mark those emails as read. Nothing gets deleted here.') + '<div id="unreadBody"></div>';
  const box = el.querySelector('#unreadBody');
  loading(box);
  try {
    const CATS = G.CATS;
    const base = { folder: 'inbox', unread: true };
    const [all, ...cells] = await Promise.all([
      G.unreadTotal(),
      ...AGES.flatMap(a => CATS.map(c => G.count({ ...base, ...c.q, ...a.q }, 200))),
    ]);
    const colTotals = await Promise.all(CATS.map(c => G.count({ ...base, ...c.q }, 100000)));
    const sum = colTotals.reduce((a, r) => a + r.n, 0) || 1;
    box.innerHTML = `
      <div class="hero">
        <div class="num">${fmt(all)}<small>unread in your inbox right now</small></div>
        <div class="grow">
          <div class="bar">${CATS.map((c, i) => `<span style="flex:${colTotals[i].n || 0.001};background:${c.color}"></span>`).join('')}</div>
          <div class="chips">${CATS.map((c, i) => chip(c.color, c.icon + ' ' + c.label, `${fmt(colTotals[i].n)} <small>${Math.round(100 * colTotals[i].n / sum)}%</small>`)).join('')}</div>
          <details class="hint"><summary>What do ${CATS.map(c => c.label).join(' and ')} mean?</summary>${G.CATS_HINT}</details>
        </div>
      </div>
      <div class="grid4" style="--cols:${CATS.length};grid-template-columns:90px repeat(${CATS.length}, 1fr)">
        <div></div>
        ${CATS.map((c, i) => `<div class="colhead" style="--c:${c.color}">${c.icon} ${c.label}<button class="link" data-col="${i}">Read all</button></div>`).join('')}
        ${AGES.map((a, r) => `<div class="rowhead">${a.label}</div>` + CATS.map((c, i) => {
          const v = cells[r * CATS.length + i];
          return `<button class="cell" style="--c:${c.color}" data-row="${r}" data-col="${i}" ${v.n ? '' : 'disabled'}>${plus(v)}</button>`;
        }).join('')).join('')}
      </div>`;
    box.onclick = e => {
      const b = e.target.closest('[data-col]'); if (!b || b.disabled) return;
      const c = CATS[b.dataset.col], a = b.dataset.row != null ? AGES[b.dataset.row] : null;
      const q = { ...base, ...c.q, ...(a ? a.q : {}) };
      busy(b, '…', async () => {
        const { ids } = await G.find(q);
        await G.markRead(ids);
        toast(`Marked ${fmt(ids.length)} ${c.label.toLowerCase()} emails as read.`);
        renderUnread(el);
      });
    };
  } catch (e) { fail(box, e); }
}

/* ============ Unsubscribe in bulk (Brands) ============ */
const STATUS = {
  keep: { label: '♥ Keep', color: 'var(--pink)' },
  autoread: { label: '👓 Auto-read', color: 'var(--blue)' },
  autobin: { label: '🗑 Auto-bin', color: 'var(--teal)' },
  unsub: { label: '👋 Unsubscribe', color: 'var(--amber)' },
};
let brandSearch = '';
const selected = new Set();
export function renderBrands(el) {
  const brands = Object.values(S.groups).filter(g => !g.personal && (g.unsub || g.count >= 3))
    .sort((a, b) => (b.recent ?? b.count) - (a.recent ?? a.count) || b.count - a.count);
  const neverOpened = brands.filter(g => g.unread === g.count).length;
  const counts = Object.fromEntries(Object.keys(STATUS).map(k => [k, brands.filter(g => S.decisions[g.key] === k).length]));
  el.innerHTML = head('Brands', 'Unsubscribe <em>in bulk</em>', 'Every brand emailing you. Pick what happens to each one, or tick several and do them all at once. Your choices apply to every email they\'ve sent.');
  if (!brands.length) { el.innerHTML += `<div class="empty-note">Scan your inbox first so I can find the brands. <button class="primary" data-go="scan">Scan inbox</button></div>`; return; }
  const shown = brands.filter(g => !brandSearch || (displayName(g) + g.domain).toLowerCase().includes(brandSearch.toLowerCase())).slice(0, 120);
  el.innerHTML += `
    <div class="hero">
      <div class="num">${fmt(brands.length)}<small>brands you're subscribed to</small></div>
      <div class="chips">${Object.entries(STATUS).map(([k, s]) => chip(s.color, s.label, counts[k])).join('')}${chip('var(--violet)', '🙈 Never opened', neverOpened)}</div>
    </div>
    <div class="toolbar">
      <input id="brandSearch" placeholder="Search for a brand…" value="${esc(brandSearch)}">
      <span class="bulk" ${selected.size ? '' : 'hidden'}>${selected.size} selected:
        ${Object.entries(STATUS).map(([k, s]) => `<button class="pill" data-bulk="${k}">${s.label}</button>`).join('')}
        <button class="pill clear" id="deselect">✕ Deselect all</button></span>
      <button class="pill" id="selectShown" ${selected.size ? 'hidden' : ''}>Select all shown</button>
      <button class="pill" id="sweepAll">🧹 Clear leftovers</button>
    </div>
    <div class="tiles">${shown.map(g => {
      const st = S.decisions[g.key];
      const pct = Math.round(100 * g.unread / g.count);
      const recent = g.recent != null ? `${fmt(g.recent)} emails in the last 30 days` : `${fmt(g.count)} emails`;
      return `<div class="tile ${st ? 'set' : ''}" style="--c:${st ? (STATUS[st]?.color || 'var(--line)') : 'var(--pink-soft)'}">
        <label class="tile-top"><input type="checkbox" data-sel="${esc(g.key)}" ${selected.has(g.key) ? 'checked' : ''}><b>${esc(displayName(g))}</b></label>
        <small>${recent} · ${pct}% never opened</small><small class="dom">${esc(g.domain)}${keptCount(g) > 0 ? ` · 🧾 ${fmt(keptCount(g))} receipts kept` : ''} · <button class="link" data-review="${esc(g.key)}">review emails</button></small>
        <div class="pills">${Object.entries(STATUS).map(([k, s]) => `<button class="pill ${st === k ? 'on' : ''}" data-key="${esc(g.key)}" data-act="${k}">${s.label}</button>`).join('')}</div>
      </div>`;
    }).join('')}</div>
    ${brands.length > shown.length ? `<p class="muted">Showing ${shown.length} of ${fmt(brands.length)}. Search to find the rest.</p>` : ''}`;
  const search = el.querySelector('#brandSearch');
  search.oninput = () => { brandSearch = search.value; renderBrands(el); const s = el.querySelector('#brandSearch'); s.focus(); s.setSelectionRange(s.value.length, s.value.length); };
  el.onchange = e => { const k = e.target.dataset.sel; if (!k) return; e.target.checked ? selected.add(k) : selected.delete(k); renderBrands(el); };
  el.onclick = async e => {
    if (e.target.closest('#deselect')) { selected.clear(); return renderBrands(el); }
    const sw = e.target.closest('#sweepAll');
    if (sw) {
      const done = Object.values(S.groups).filter(g => ['unsub', 'archive', 'autobin'].includes(S.decisions[g.key]));
      if (!done.length) return toast('You haven\'t cleared any brands yet.');
      if (!confirm(`Check ${fmt(done.length)} brands you've already cleared and move anything still in your inbox? Receipts stay safe.`)) return;
      await busy(sw, 'Sweeping…', async () => {
        let n = 0, i = 0;
        for (const g of done) { sw.textContent = `Sweeping ${++i}/${done.length}…`; n += await brandAction(g, 'sweep'); save(); }
        toast(n ? `Cleared ${fmt(n)} leftover emails.` : 'All clear. Nothing was left behind.');
      });
      return renderBrands(el);
    }
    if (e.target.closest('#selectShown')) { shown.forEach(g => !S.decisions[g.key] && selected.add(g.key)); return renderBrands(el); }
    const b = e.target.closest('[data-act],[data-bulk]'); if (!b) return;
    const action = b.dataset.act || b.dataset.bulk;
    const targets = b.dataset.bulk ? [...selected].map(k => S.groups[k]).filter(Boolean) : [S.groups[b.dataset.key]];
    if (action !== 'keep' && !confirm(`${STATUS[action].label.replace(/^\S+ /, '')} ${targets.length === 1 ? displayName(targets[0]) : targets.length + ' brands'}?${action === 'autoread' ? '' : ' Their emails go to ' + (action === 'autobin' || S.opts.trash ? 'the bin. ' + G.BIN_NOTE : 'your archive.')}`)) return;
    await busy(b, 'Working…', async () => {
      let n = 0;
      for (const g of targets) { n += await brandAction(g, action); S.decisions[g.key] = action; selected.delete(g.key); save(); }
      toast(`${STATUS[action].label}: ${targets.length} brand${targets.length > 1 ? 's' : ''}${n ? `, ${fmt(n)} emails` : ''}.`);
    });
    renderBrands(el);
  };
}

/* ============ Clean up the old stuff ============ */
export async function renderClean(el) {
  el.innerHTML = head('Clean up', 'Clean up <em>old emails</em>', 'Bin old emails you\'ll never need. Anything about orders, receipts, invoices, bookings, appointments, deliveries or payments is always kept safe. ' + G.BIN_NOTE) + '<div id="cleanBody"></div>';
  const box = el.querySelector('#cleanBody');
  loading(box);
  try {
    const OLD = G.CLEAN;
    const counts = await Promise.all(OLD.map(o => G.count({ ...o.q, protect: true }, 2000)));
    const total = counts.reduce((a, r) => a + r.n, 0);
    box.innerHTML = `
      <div class="hero">
        <div class="num">${fmt(total)}${counts.some(c => c.more) ? '+' : ''}<small>old emails ready to bin</small></div>
        <div class="grow"><div class="chips">${OLD.map((o, i) => `<button class="chip btn" data-i="${i}" ${counts[i].n ? '' : 'disabled'}><i style="background:${o.color}"></i>${o.label}<b>${plus(counts[i])}</b><span class="go">Bin</span></button>`).join('')}</div>
        <p class="safe">🔒 Orders, receipts, bookings and payments always stay safe.</p></div>
      </div>
      <div class="card-box">
        <h3>🔎 Remove emails from anyone</h3>
        <p class="muted">Type an email address, a website (like brand.com) or a name, and I'll find everything they've sent so you can bin it.</p>
        <form class="find"><input id="findQ" placeholder="e.g. hello@brand.com or brand.com"><button class="primary">Find</button></form>
        <div id="findOut"></div>
      </div>`;
    box.querySelector('.chips').onclick = e => {
      const b = e.target.closest('[data-i]'); if (!b) return;
      const o = OLD[b.dataset.i];
      if (!confirm(`Move ${b.querySelector('b').textContent} "${o.label.replace(/^\S+ /, '')}" emails to the Bin?`)) return;
      busy(b, 'Binning…', async () => {
        const { ids } = await G.find({ ...o.q, protect: true });
        await G.trash(ids);
        S.stats.cleared += ids.length; save();
        toast(`Binned ${fmt(ids.length)} emails.`);
        renderClean(el);
      });
    };
    box.querySelector('.find').onsubmit = async e => {
      e.preventDefault();
      const v = box.querySelector('#findQ').value.trim().replace(/[()]/g, '');
      if (!v) return;
      const out = box.querySelector('#findOut');
      out.innerHTML = '<div class="loading">Searching…</div>';
      try {
        const { ids } = await G.find({ from: v, protect: true });
        out.innerHTML = ids.length
          ? `<div class="found"><span><b>${fmt(ids.length)}</b> emails from <b>${esc(v)}</b> (receipts, orders and bookings left out) · ${openLink(G.senderUrl(v), 'look first ↗')}</span><button class="primary" id="binFound">Bin all</button></div>`
          : `<p class="muted">Nothing found from ${esc(v)}.</p>`;
        out.querySelector('#binFound')?.addEventListener('click', ev => busy(ev.target, 'Binning…', async () => {
          await G.trash(ids); S.stats.cleared += ids.length; save();
          out.innerHTML = `<p class="muted">Binned ${fmt(ids.length)} emails from ${esc(v)}.</p>`;
        }));
      } catch (err) { out.innerHTML = `<div class="err">${esc(err.message)}</div>`; }
    };
  } catch (e) { fail(box, e); }
}

/* ============ Folders that sort themselves ============ */
const SUGGESTED = [
  { name: 'Receipts & orders', icon: '🧾', desc: 'Order confirmations, receipts, invoices and deliveries', words: ['receipt', 'invoice', 'order confirmation', 'your order', 'order number', 'shipped', 'dispatched', 'out for delivery', 'has been delivered'] },
  { name: 'Travel', icon: '✈️', desc: 'Flights, hotels, itineraries and boarding passes', words: ['itinerary', 'boarding pass', 'flight', 'e-ticket', 'hotel booking', 'your trip', 'check-in', 'reservation'] },
  { name: 'Appointments', icon: '📅', desc: 'Bookings and reminders for hair, nails, health and more', words: ['appointment', 'booking confirmed', 'your booking', 'appointment reminder', 'reschedule', 'see you on'] },
  { name: 'Bills & payments', icon: '💳', desc: 'Bills, statements, renewals and direct debits', words: ['bill', 'statement', 'payment due', 'direct debit', 'renewal', 'payment received', 'amount due', 'your payment'] },
  { name: 'Jobs & career', icon: '💼', desc: 'Job alerts, applications and interviews', words: ['job alert', 'your application', 'interview', 'recruiter', 'vacancy', 'new jobs'] },
];
const SKIP_LABELS = /^(Unsubscribed)$/;
export async function renderFolders(el) {
  el.innerHTML = head('Folders', 'Your <em>folders</em>', 'Folders that fill themselves. Add one and every matching email, past and future, gets tagged with it in ' + G.NAME + '. Nothing leaves your inbox and nothing is binned.') + '<div id="foldBody"></div>';
  const box = el.querySelector('#foldBody');
  loading(box);
  try {
    const labels = await allLabels(true);
    const tile = (c, icon, name, desc, url) => `<${url ? `a href="${esc(url)}" target="_blank"` : 'div'} class="folder" style="--c:${c}"><span>${icon}</span>${name}<small>${desc}</small></${url ? 'a' : 'div'}>`;
    const user = labels.filter(l => l.type === 'user');
    const has = n => user.some(l => l.name.toLowerCase() === n.toLowerCase());
    const unsub = user.find(l => SKIP_LABELS.test(l.name));
    box.innerHTML = `
      <div class="eyebrow small">✨ Suggested folders</div>
      <div class="sugg">${SUGGESTED.map((s, i) => `
        <div class="sug"><span class="ico">${s.icon}</span><div><b>${s.name}</b><small>${s.desc}</small></div>
        ${has(s.name) ? '<span class="added">Added ✓</span>' : `<button class="primary small" data-add="${i}">+ Add</button>`}</div>`).join('')}</div>
      <div class="folders">
        ${tile('var(--pink)', '👋', 'Unsubscribed', unsub ? 'Mail from brands you left' : 'Fills as you unsubscribe', G.UNSUB_URL)}
        ${tile('var(--amber)', '🛍️', G.PROMO_TILE.name, G.PROMO_TILE.desc, G.PROMO_TILE.url)}
        ${user.filter(l => !SKIP_LABELS.test(l.name) && !l.name.includes('/')).slice(0, 30).map(l => tile('var(--violet)', '📁', esc(l.name), '', G.labelUrl(l.name))).join('')}
        <button class="folder new" id="newFolder"><span>＋</span>New folder<small>Your own rules</small></button>
      </div>
      <form class="card-box" id="newForm" hidden>
        <h3>New folder</h3>
        <input id="nfName" placeholder="Folder name, e.g. Kids' school" required>
        <input id="nfMatch" placeholder="Emails from (brand.com, a@b.com) or words they contain" required>
        <label class="inline"><input type="radio" name="nfType" value="from" checked> From these senders</label>
        <label class="inline"><input type="radio" name="nfType" value="words"> Containing these words</label>
        <button class="primary">Create folder</button>
      </form>`;
    const make = async (name, criteria) => {
      const label = await ensureLabel(name);
      await G.rule(criteria, { labelId: label.id });
      const { ids } = await G.find(criteria);
      if (ids.length) await G.addLabel(ids, label.id);
      toast(`"${name}" created, with ${fmt(ids.length)} emails sorted into it.`);
      renderFolders(el);
    };
    box.querySelector('.sugg').onclick = e => {
      const b = e.target.closest('[data-add]'); if (!b) return;
      const s = SUGGESTED[b.dataset.add];
      busy(b, 'Sorting…', () => make(s.name, { words: s.words }));
    };
    box.querySelector('#newFolder').onclick = () => { box.querySelector('#newForm').hidden = false; box.querySelector('#nfName').focus(); };
    box.querySelector('#newForm').onsubmit = e => {
      e.preventDefault();
      const name = box.querySelector('#nfName').value.trim();
      const match = box.querySelector('#nfMatch').value.trim().replace(/[(){}]/g, '');
      const from = box.querySelector('[name=nfType]:checked').value === 'from';
      const terms = match.split(/[,\s]+/).filter(Boolean);
      busy(e.submitter, 'Creating…', async () => {
        if (!from) return make(name, { words: terms });
        for (const t of terms) await make(name, { from: t });
      });
    };
  } catch (e) { fail(box, e); }
}

/* ============ Deals in one place ============ */
const NOT_CODE = /^(CODE|FREE|SALE|SHOP|NOW|OFF|HERE|TODAY|ONLY|THE|AND|YOUR|WITH|CLICK|ORDER|SAVE|PROMO|COUPON|EXTRA|DEAL|DEALS|NEW|BEST|LAST)$/;
function findCode(text) {
  for (const m of text.matchAll(/\b(?:promo ?code|coupon|voucher|code|use)\b\s*[:\-]?\s*["“'‘]?(?=([A-Z0-9][A-Z0-9-]{3,15})\b)/gi)) {
    const c = m[1];
    if (c === c.toUpperCase() && /[A-Z]/.test(c) && !NOT_CODE.test(c)) return c;
  }
  return null;
}
const OFFER = /(\d{1,2}\s?% off|£\s?\d+\s?off|\$\s?\d+\s?off|€\s?\d+\s?off|free (shipping|delivery|gift)|buy one get|bogo|half price|\bsale\b|\bdiscount\b|\bcode\b)/i;
const ENDING = /(ends? (tonight|today|soon|at midnight|midnight|tomorrow)|last chance|final (hours|day)|hours left|today only|expires? (today|tonight|soon)|ending soon|don'?t miss)/i;
const ENDED_WORDS = ['ends tonight', 'ends today', 'last chance', 'final hours', 'ends midnight', 'ending soon', 'today only', 'expires today', 'hours left'];
const endedQ = () => ({ ...G.DEALS_Q, newer: undefined, older: 7, words: ENDED_WORDS, protect: true });

export async function renderDeals(el) {
  el.innerHTML = head('Deals', 'Deals in <em>your inbox</em>', 'Promo emails from the last week that have a real offer or code. Codes are copied straight from the email. Tap a code to copy it.') + '<div id="dealBody"></div>';
  const box = el.querySelector('#dealBody');
  loading(box);
  try {
    const list = await G.search(G.DEALS_Q, 80);
    const msgs = await G.pool(list, 4, async m => ({ ...m, text: await G.getText(m.id).catch(() => '') }));
    const deals = [];
    const seen = new Set();
    for (const m of msgs) {
      const text = `${m.subject} ${m.snippet} ${m.text}`;
      const code = findCode(text);
      if (!code && !OFFER.test(text)) continue;
      const brand = senderName(m.from);
      const dedupe = brand + (code || m.subject);
      if (seen.has(dedupe)) continue;
      seen.add(dedupe);
      const pct = text.match(/(\d{1,2})\s?% off/i);
      deals.push({ link: m.link, brand, subject: m.subject, code, ending: ENDING.test(text), pct: pct ? pct[1] + '% off' : '', date: m.date });
    }
    deals.sort((a, b) => (b.ending - a.ending) || (!!b.code - !!a.code) || b.date - a.date);
    const ended = await G.count(endedQ(), 2000);
    const brands = new Set(deals.map(d => d.brand)).size;
    box.innerHTML = `
      <div class="hero">
        <div class="num">${deals.length}<small>live deals this week</small></div>
        <div class="grow"><div class="chips">${chip('var(--pink)', '✂️ With a code', deals.filter(d => d.code).length)}${chip('var(--amber)', '⏰ Ending soon', deals.filter(d => d.ending).length)}${chip('var(--violet)', '🏷️ Brands', brands)}</div>
        <div class="row"><button class="ghost small" id="dealRefresh">↻ Refresh</button>${ended.n ? `<button class="ghost small" id="binEnded">🗑 Bin ${plus(ended)} ended deals</button>` : ''}</div></div>
      </div>
      <div class="deals">${deals.map(d => `
        <div class="deal ${d.ending ? 'ending' : ''}">
          <small class="brand">${esc(d.brand)} · ${ago(d.date)}</small>
          <h3>${esc(d.subject)}</h3>
          <div class="row">${d.code ? `<button class="code" data-code="${esc(d.code)}">${esc(d.code)} <span>copy</span></button>` : ''}${d.pct ? `<span class="tag">${d.pct}</span>` : ''}${d.ending ? '<span class="tag warn">⏰ Ending soon</span>' : ''}</div>
          ${openLink(d.link, 'Open email ↗')}
        </div>`).join('') || '<div class="empty-note">No live deals this week.</div>'}</div>`;
    box.querySelector('#dealRefresh').onclick = () => renderDeals(el);
    box.querySelector('#binEnded')?.addEventListener('click', e => busy(e.target, 'Binning…', async () => {
      const { ids } = await G.find(endedQ());
      await G.trash(ids); S.stats.cleared += ids.length; save();
      toast(`Binned ${fmt(ids.length)} ended deals.`);
      renderDeals(el);
    }));
    box.querySelector('.deals').onclick = async e => {
      const b = e.target.closest('[data-code]'); if (!b) return;
      await navigator.clipboard.writeText(b.dataset.code).catch(() => {});
      b.querySelector('span').textContent = 'copied ✓';
      setTimeout(() => (b.querySelector('span').textContent = 'copy'), 1500);
    };
  } catch (e) { fail(box, e); }
}

/* ============ Review one brand's emails before acting ============ */
// Ticked = stays in your inbox when you swipe/act on the brand. Receipts start ticked.
export async function openReview(g, onClose) {
  const box = $('#review');
  const body = box.querySelector('.review-body');
  box.querySelector('h2').textContent = displayName(g);
  box.querySelector('.review-sub').textContent = 'Ticked emails stay in your inbox when you clear this brand. Receipts, orders and bookings start ticked.';
  body.innerHTML = '<div class="loading">Loading their emails…</div>';
  box.hidden = false;
  const close = () => { box.hidden = true; save(); onClose?.(); };
  box.querySelector('.review-close').onclick = close;
  box.onclick = e => { if (e.target === box) close(); };
  try {
    const msgs = await G.search({ folder: 'inbox', from: fromOf(g) }, 200);
    const auto = new Set(g.keepIds || []);
    const isKept = m => (g.userKeep || []).includes(m.id) || ((auto.has(m.id) || KEEP_RE.test(m.subject + ' ' + m.snippet)) && !(g.userBin || []).includes(m.id));
    if (!msgs.length) { body.innerHTML = '<div class="empty-note">No emails from this brand in your inbox right now.</div>'; return; }
    body.innerHTML = msgs.map(m => `
      <label class="todo rev ${isKept(m) ? 'kept' : ''}" style="--stripe:${isKept(m) ? 'var(--green)' : 'var(--line)'}">
        <input type="checkbox" data-id="${m.id}" data-auto="${auto.has(m.id) || KEEP_RE.test(m.subject + ' ' + m.snippet) ? 1 : 0}" ${isKept(m) ? 'checked' : ''}>
        <div><b>${esc(m.subject || '(no subject)')}</b><span>${ago(m.date)} · ${esc(m.snippet.slice(0, 120))}</span></div>
        <em>${isKept(m) ? 'Keep' : 'Clear'}</em>
      </label>`).join('') + (msgs.length >= 200 ? '<p class="muted">Showing the newest 200.</p>' : '');
    body.onchange = e => {
      const cb = e.target, id = cb.dataset.id; if (!id) return;
      const auto = cb.dataset.auto === '1';
      g.userKeep = (g.userKeep || []).filter(x => x !== id);
      g.userBin = (g.userBin || []).filter(x => x !== id);
      if (cb.checked && !auto) g.userKeep.push(id);
      if (!cb.checked && auto) g.userBin.push(id);
      const row = cb.closest('.rev');
      row.classList.toggle('kept', cb.checked);
      row.style.setProperty('--stripe', cb.checked ? 'var(--green)' : 'var(--line)');
      row.querySelector('em').textContent = cb.checked ? 'Keep' : 'Clear';
    };
  } catch (e) { fail(body, e); }
}
