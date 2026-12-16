import * as gmail from './gmail.js';
import * as outlook from './outlook.js';

// Fake Gmail used when app.html is opened outside the extension, so the UI can be tried safely.
const wait = ms => new Promise(r => setTimeout(r, ms));
const hash = s => { let h = 7; for (const c of s) h = (h * 31 + c.charCodeAt(0)) >>> 0; return h; };
const day = 864e5;

const TODAY = [
  ['Lush Lane Salon <hello@lushlane.example>', 'Confirm your hair appointment', 'Thursday 4pm at Lush Lane Salon, reply to keep your spot', true],
  ['Mobile Co <billing@mobileco.example>', 'Your phone bill is ready', '£45 due tomorrow by direct debit', true],
  ['Mia <mia.r@gmail.com>', 'Saturday brunch?', 'Does 10am work for you? I can book the place by the park', false],
  ['Parcel Express <track@parcelx.example>', 'Your parcel is out for delivery', 'Arriving today between 9am and 5pm', true],
  ['Sam <sam.k@outlook.com>', 'Photos from the weekend', 'Here they are! Which ones do you want printed?', false],
];
const DEALS = [
  ['Little Lane <news@littlelane.example>', 'Free shipping ends tonight', 'Use code FREESHIP24 at checkout. Ends at midnight.'],
  ['Bloom Beauty <hi@bloom.example>', '25% off your favourites', 'Treat yourself: 25% off skincare with code GLOW25'],
  ['Sunday Studio <team@sunday.example>', 'Members-only sale is live', 'Up to 40% off. Last chance this weekend.'],
  ['Pixel Pantry <deals@pixel.example>', '£10 off your next shop', '£10 off when you spend £50 with code PANTRY10'],
];
const norm = (id, [from, subject, snippet, list]) => ({
  id, from, subject, snippet, date: Date.now() - (Number(id.slice(1)) % 4) * day / 3, unread: true,
  unsub: list ? { http: 'https://x' } : null, list: !!list, link: null,
});
const labels = [{ id: 'L1', name: 'Unsubscribed', user: true }];

export function demoProvider(which) {
  const P = which === 'outlook' ? outlook : gmail;
  return {
    ...P,
    async search(q) {
      await wait(200);
      if (q.newer === 4) return TODAY.map((t, i) => norm('t' + i, t));
      if (q.from) return ['Your order #4821 has shipped', '🔥 40% off everything this weekend', 'Your receipt from ' + q.from, 'New arrivals you\'ll love', 'Booking confirmation: Saturday 2pm', 'Last chance: sale ends tonight']
        .map((sub, i) => norm('f' + i, [q.from, sub, i % 2 ? 'Shop now before it\'s gone.' : 'Thanks for shopping with us.', true]));
      return DEALS.map((d, i) => norm('d' + i, [...d, true]));
    },
    async getText(id) { return DEALS[Number(id.slice(1))]?.[2] || ''; },
    async find(q) { await wait(150); return { ids: Array.from({ length: hash(JSON.stringify(q)) % 400 }, (_, i) => 'x' + i) }; },
    async count(q, cap) { await wait(120); const n = hash(JSON.stringify(q)) % (cap > 500 ? 3000 : 260); return { n: Math.min(n, cap), more: n > cap }; },
    async unreadTotal() { return 12480; },
    async listLabels() { return labels; },
    async newLabel(name) { const l = { id: 'L' + (labels.length + 1), name, user: true }; labels.push(l); return l; },
    async unsubDest() { return 'L1'; },
    async freshUnsub(g) { return g.unsub; },
    async scan(st) { st.done = st.total = 1; st.finished = true; },
    rule: () => wait(200), trash: () => wait(300), archive: () => wait(300), markRead: () => wait(300),
    markDone: () => wait(200), addLabel: () => wait(200), sendUnsubEmail: () => wait(300),
    async pool(items, n, fn) { return Promise.all(items.map(fn)); },
  };
}

export function demoState() {
  const cos = ['Northwind Outfitters', 'Brightleaf Books', 'Pixel Pantry', 'Summit Air', 'Lumen Bank', 'Cobalt Fitness', 'Harbor Home', 'Bloom Beauty', 'Sunday Studio', 'Little Lane', 'Maple & Pine', 'Crimson Coffee', 'Atlas Electronics', 'Pebble Pets', 'Starlight Cinema'];
  const subj = ['🔥 48 hours only: 40% off everything', 'Your weekly picks are here', 'We miss you! Here\'s £10 off', 'New arrivals you\'ll love', 'Last chance: sale ends tonight', 'Your order has shipped', 'Members get early access'];
  const groups = {};
  cos.forEach((c, i) => {
    const domain = c.toLowerCase().replace(/[^a-z]/g, '') + '.com';
    const count = Math.round(2400 / (i + 1) ** 1.1);
    const kinds = [{ oneClick: true, http: 'https://x' }, { mailto: 'mailto:u@x' }, { http: 'https://x' }, null];
    groups[domain] = {
      key: domain, domain, personal: false, names: { [c]: 1 }, count, unread: i % 3 ? Math.round(count * 0.8) : count, recent: Math.max(2, Math.round(count / 20)),
      ids: [], keepIds: i % 3 === 0 ? [] : Array.from({ length: 3 + i }, (_, k) => 'k' + k), senders: ['news@' + domain, 'deals@' + domain].slice(0, 1 + (i % 2)), latest: Date.now() - i * day * 2,
      subjects: [0, 1, 2, 3].map(k => ({ s: subj[(i + k) % subj.length], d: Date.now() - (i + k * 3) * day })), unsub: kinds[i % 4],
    };
  });
  return { groups, scan: { done: 1, total: 1, finished: true } };
}
