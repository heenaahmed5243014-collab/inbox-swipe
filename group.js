// Turns raw sender addresses into "company" groups.

// Emails with these words are worth keeping (receipts, orders, bookings…). Never binned by brand actions or clean-up.
export const KEEP_WORDS = ['order', 'receipt', 'invoice', 'booking', 'reservation', 'delivery', 'delivered', 'shipped', 'dispatched',
  'appointment', 'payment', 'statement', 'itinerary', 'ticket', 'refund', 'confirmation', 'tracking', 'warranty', 'e-ticket',
  'orders', 'receipts', 'invoices', 'bookings', 'reservations', 'payments', 'statements', 'tickets', 'refunds', 'confirmed',
  'purchase', 'purchases', 'purchased', 'transaction', 'paid', 'boarding pass', 'check-in', 'gift card', 'e-receipt'];
export const KEEP_RE = new RegExp('\\b(' + KEEP_WORDS.join('|') + ')s?\\b', 'i');

// Free mail providers: group these per person, never lump them together.
const PERSONAL = new Set([
  'gmail.com', 'googlemail.com', 'yahoo.com', 'yahoo.co.uk', 'ymail.com', 'hotmail.com', 'hotmail.co.uk',
  'outlook.com', 'live.com', 'live.co.uk', 'msn.com', 'icloud.com', 'me.com', 'mac.com', 'aol.com',
  'protonmail.com', 'proton.me', 'pm.me', 'gmx.com', 'gmx.de', 'yandex.com', 'mail.com', 'zoho.com',
  'btinternet.com', 'sky.com', 'virginmedia.com', 'talktalk.net', 'fastmail.com', 'hey.com',
]);

// Two-part public suffixes, so mail.shop.co.uk groups as shop.co.uk.
const SLD = new Set([
  'co.uk', 'org.uk', 'ac.uk', 'gov.uk', 'ltd.uk', 'plc.uk', 'me.uk', 'com.au', 'net.au', 'org.au', 'co.nz',
  'co.jp', 'co.in', 'co.za', 'com.br', 'com.mx', 'com.sg', 'com.hk', 'com.tr', 'co.kr', 'com.cn', 'com.ar',
  'co.id', 'com.my', 'com.ph', 'com.pk', 'com.ng', 'co.il', 'com.sa', 'com.eg', 'com.tw', 'com.vn',
]);

export function parseFrom(v = '') {
  const m = v.match(/^\s*"?([^"<]*?)"?\s*<([^>]+)>/);
  const name = m ? m[1].trim() : '';
  const email = (m ? m[2] : v).trim().toLowerCase();
  return { name, email: email.includes('@') ? email : '' };
}

export function baseDomain(host) {
  const p = host.split('.').filter(Boolean);
  if (p.length <= 2) return p.join('.');
  return SLD.has(p.slice(-2).join('.')) ? p.slice(-3).join('.') : p.slice(-2).join('.');
}

export function groupKey(email) {
  const host = (email.split('@')[1] || 'unknown').replace(/[^a-z0-9.-]/g, '');
  if (PERSONAL.has(host)) return { key: email, domain: host, personal: true };
  const d = baseDomain(host);
  return { key: d, domain: d, personal: false };
}

// List-Unsubscribe: <mailto:x@y.com?subject=unsub>, <https://y.com/u/123>
export function parseUnsub(header = '', post = '') {
  const out = {};
  for (const m of header.matchAll(/<([^>]+)>/g)) {
    const u = m[1].trim();
    if (/^mailto:/i.test(u)) out.mailto ||= u;
    else if (/^https?:/i.test(u)) out.http ||= u;
  }
  if (/one-click/i.test(post) && out.http?.startsWith('https:')) out.oneClick = true;
  return out.mailto || out.http ? out : null;
}

export function displayName(g) {
  const best = Object.entries(g.names || {}).sort((a, b) => b[1] - a[1])[0];
  if (best) return best[0];
  if (g.personal) return g.key;
  const label = g.domain.split('.')[0];
  return label.charAt(0).toUpperCase() + label.slice(1);
}
