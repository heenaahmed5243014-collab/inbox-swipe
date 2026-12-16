// Hides the difference between running as a browser extension and as a web page (the phone version).
// Extension: chrome.storage + chrome.identity popups. Web: localStorage + full-page sign-in redirects.

export const EXT = !!(globalThis.chrome && chrome.identity && chrome.storage);
const qs = new URLSearchParams(location.search);
// Demo data when opened outside the extension on a non-https address (local testing) or with ?demo.
export const DEMO = !EXT && (qs.has('demo') || location.protocol !== 'https:');

const ls = {
  get(keys) {
    const o = {};
    for (const k of [].concat(keys)) {
      try { const v = localStorage.getItem('isw.' + k); if (v != null) o[k] = JSON.parse(v); } catch {}
    }
    return o;
  },
  set(obj) {
    for (const [k, v] of Object.entries(obj)) {
      try { localStorage.setItem('isw.' + k, JSON.stringify(v)); } catch (e) { console.warn('Could not save', k, e); }
    }
  },
  remove(keys) { for (const k of [].concat(keys)) try { localStorage.removeItem('isw.' + k); } catch {} },
};

export const store = {
  get: async k => DEMO ? {} : EXT ? chrome.storage.local.get(k) : ls.get(k),
  set: async o => DEMO ? undefined : EXT ? chrome.storage.local.set(o) : ls.set(o),
  remove: async k => DEMO ? undefined : EXT ? chrome.storage.local.remove(k) : ls.remove(k),
};

// Sign-in secrets (refresh tokens). Extension: forgotten when the browser closes. Web: kept on this device.
export const secret = {
  get: async k => EXT ? (await chrome.storage.session.get(k))[k] : ls.get('s_' + k)['s_' + k],
  set: async (k, v) => EXT ? chrome.storage.session.set({ [k]: v }) : ls.set({ ['s_' + k]: v }),
  clear: async () => {
    if (EXT) return chrome.storage.session.clear();
    try { Object.keys(localStorage).filter(k => k.startsWith('isw.s_')).forEach(k => localStorage.removeItem(k)); } catch {}
  },
};

// The address Google/Microsoft send you back to after sign-in. Register this in Azure / Google Cloud.
export const redirectURL = () => EXT ? chrome.identity.getRedirectURL() : new URL('app.html', location.href).href.split(/[?#]/)[0];

// Opens the sign-in page and resolves with the address it returns to (extension only).
// On the web the whole page goes to the sign-in page; authResponse() picks up the result when it comes back.
export async function authFlow(url, interactive) {
  if (EXT) return chrome.identity.launchWebAuthFlow({ url, interactive });
  if (!interactive) throw new Error('Sign-in needed');
  dispatchEvent(new Event('beforeauthredirect'));
  location.assign(url);
  return new Promise(() => {});
}

export function authResponse() {
  if (EXT || DEMO) return null;
  const u = new URL(location.href);
  const h = new URLSearchParams(u.hash.slice(1));
  return u.searchParams.has('code') || u.searchParams.has('error') || h.has('access_token') || h.has('error') ? location.href : null;
}
export const clearAuthResponse = () => history.replaceState(null, '', redirectURL());

// Remembers what a sign-in started with (PKCE verifier, state) across the web redirect.
export const pending = {
  set: v => EXT ? chrome.storage.session.set({ authPending: v }) : ls.set({ authPending: v }),
  take: async () => {
    const v = EXT ? (await chrome.storage.session.get('authPending')).authPending : ls.get('authPending').authPending;
    if (EXT) await chrome.storage.session.remove('authPending'); else ls.remove('authPending');
    return v || {};
  },
};
