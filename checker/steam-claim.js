// SPDX-License-Identifier: GPL-3.0-or-later
// Optional Steam auto-claim: adds each free-to-keep Steam game the checker finds to your
// Steam account, with Steam's own "Add to Account" free-license form, the way the Flutter
// app does it (lib/claim/scripts.dart steamClaimJs, from spin311/epic-free-games-claim
// steamFreeLicense.ts). Off unless STEAM_LOGIN_SECURE is set.
//
// Only a buy option shown at -100% whose form posts to store.steampowered.com/freelicense/
// is ever sent. That endpoint only grants free licenses, and nothing here opens a cart or a
// checkout, so nothing that costs money can be bought.
//
// The session value is a password in all but name: it is only read from the environment,
// sent only to store.steampowered.com, and never logged, saved, shown or sent anywhere else.

'use strict';

const crypto = require('crypto');

const STORE = 'https://store.steampowered.com';
const USERDATA = `${STORE}/dynamicstore/userdata/`;
const UA = 'Mozilla/5.0 (free-game-checker/1.1)';
const MAX_ATTEMPTS = 3;
// Final answers: not tried again for that game.
const FINAL = new Set(['claimed', 'owned', 'age-check', 'not-free']);

/**
 * Reads the steamLoginSecure value pasted into STEAM_LOGIN_SECURE. Accepts it with or without
 * a "steamLoginSecure=" in front and with "||" or "%7C%7C" in the middle. Returns
 * { cookie, steamId, expiresAt } or { error }. Never puts the value into an error.
 */
function readSession(raw) {
  let v = String(raw || '').trim().replace(/^["']|["']$/g, '').replace(/^steamLoginSecure=/i, '').replace(/;.*$/, '').trim();
  if (!v) return { off: true };
  v = v.replace(/\|\|/g, '%7C%7C');
  const m = v.match(/^(\d{17})%7C%7C([A-Za-z0-9_-]+\.([A-Za-z0-9_-]+)\.[A-Za-z0-9_-]+)$/i);
  if (!m) return { error: "STEAM_LOGIN_SECURE doesn't look like a steamLoginSecure value" };
  let expiresAt = null;
  try {
    const payload = JSON.parse(Buffer.from(m[3], 'base64url').toString('utf8'));
    if (Number.isFinite(payload.exp)) expiresAt = new Date(payload.exp * 1000).toISOString();
  } catch {
    return { error: "STEAM_LOGIN_SECURE doesn't look like a steamLoginSecure value" };
  }
  return { cookie: `${m[1]}%7C%7C${m[2]}`, steamId: m[1], expiresAt };
}

const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", '#39': "'", '#34': '"' };
const decode = (s) => s.replace(/&(amp|lt|gt|quot|apos|#39|#34);/g, (_, e) => ENT[e]);

function attr(tag, name) {
  const m = tag.match(new RegExp(`\\s${name}\\s*=\\s*("([^"]*)"|'([^']*)')`, 'i'));
  return m ? decode(m[2] !== undefined ? m[2] : m[3]) : undefined;
}

/** Signed in, per the page's #application_config data-userinfo, else its #account_pulldown. */
function readSignedIn(html) {
  const cfg = html.match(/<div\b[^>]*\bid\s*=\s*["']application_config["'][^>]*>/i);
  const info = cfg ? attr(cfg[0], 'data-userinfo') : undefined;
  if (info) {
    try {
      const o = JSON.parse(info);
      if (typeof o.logged_in === 'boolean') return o.logged_in;
    } catch {}
  }
  if (/\bid\s*=\s*["']account_pulldown["']/i.test(html)) return true;
  if (/\bid\s*=\s*["']global_actions["']/i.test(html)) return false;
  return null;
}

/**
 * What a signed-in game page offers: { kind: 'owned' } when it says you own it,
 * { kind: 'form', subId, action, fields } for a -100% option with a free-license form,
 * or { kind: 'not-free', detail } when there is none.
 */
function findFreeLicense(html) {
  if (/class\s*=\s*["'][^"']*\bgame_area_already_owned\b/i.test(html)) return { kind: 'owned' };
  const starts = [];
  const re = /<div\b[^>]*\bclass\s*=\s*["']([^"']*)["'][^>]*>/gi;
  let m;
  while ((m = re.exec(html))) {
    if (m[1].split(/\s+/).includes('game_area_purchase_game')) starts.push(m.index);
  }
  if (!starts.length) return { kind: 'not-free', detail: 'no buy options on the page' };
  for (let i = 0; i < starts.length; i++) {
    const part = html.slice(starts[i], starts[i + 1] || html.length);
    const pct = part.match(/<div\b[^>]*class\s*=\s*["'][^"']*\bdiscount_pct\b[^"']*["'][^>]*>([\s\S]*?)<\/div>/i);
    if (!pct || pct[1].trim() !== '-100%') continue;
    const a = part.match(/<div\b[^>]*class\s*=\s*["'][^"']*\bbtn_addtocart\b[^"']*["'][^>]*>\s*<a\b[^>]*>/i);
    const href = a ? (attr(a[0].slice(a[0].search(/<a\b/i)), 'href') || '') : '';
    const sub = href.match(/^javascript:\s*addToCart\(\s*(\d+)\s*\)\s*;?\s*$/i);
    if (!sub) return { kind: 'not-free', detail: 'Add to Account is no addToCart link' };
    const subId = sub[1];
    const form = html.match(new RegExp(`<form\\b[^>]*\\bname\\s*=\\s*["']add_to_cart_${subId}["'][^>]*>([\\s\\S]*?)</form>`, 'i'));
    if (!form) return { kind: 'not-free', detail: 'no free-license form for Add to Account' };
    let action;
    try {
      action = new URL(attr(form[0].match(/<form\b[^>]*>/i)[0], 'action') || '', `${STORE}/`);
    } catch {
      return { kind: 'not-free', detail: 'no free-license form for Add to Account' };
    }
    if (action.origin !== STORE || !action.pathname.startsWith('/freelicense/')) {
      return { kind: 'not-free', detail: "Add to Account doesn't post to Steam's free-license form" };
    }
    const fields = [];
    for (const inp of form[1].match(/<input\b[^>]*>/gi) || []) {
      const name = attr(inp, 'name');
      if (name) fields.push([name, attr(inp, 'value') || '']);
    }
    return { kind: 'form', subId, action: action.toString(), fields };
  }
  return { kind: 'not-free', detail: 'no buy option at -100%' };
}

/** The apps and packages on the account, or null for anything but Steam's lists. */
function parseOwned(data) {
  const apps = data && data.rgOwnedApps;
  const pkgs = data && data.rgOwnedPackages;
  if (!Array.isArray(apps) || !apps.every(Number.isInteger)) return null;
  return { apps: new Set(apps), packages: new Set(Array.isArray(pkgs) ? pkgs.filter(Number.isInteger) : []) };
}

function appIdOf(game) {
  const m = String(game.link || '').match(/^https:\/\/store\.steampowered\.com\/app\/(\d+)(\/|$)/);
  return m ? parseInt(m[1], 10) : null;
}

/** A small cookie jar for one run: steamLoginSecure plus Steam's sessionid. */
function jar(session) {
  const c = { steamLoginSecure: session.cookie, sessionid: crypto.randomBytes(12).toString('hex') };
  return {
    header: () => Object.entries(c).map(([k, v]) => `${k}=${v}`).join('; '),
    take(res) {
      const list = typeof res.headers.getSetCookie === 'function' ? res.headers.getSetCookie() : [];
      for (const sc of list) {
        const m = sc.match(/^\s*(sessionid|steamLoginSecure)=([^;]*)/);
        // Steam clears steamLoginSecure when the session is over; keep ours and let the
        // signed-in check on the page say so.
        if (m && m[2] && m[2] !== 'deleted' && m[1] === 'sessionid') c.sessionid = m[2];
      }
    },
    get sessionid() { return c.sessionid; },
    set sessionid(v) { c.sessionid = v; },
  };
}

/** GET a store page, following Steam's own redirects. { status, url, html } or { redirectedTo }. */
async function getPage(fetchImpl, cookies, url) {
  let u = url;
  for (let hop = 0; hop < 4; hop++) {
    const res = await fetchImpl(u, {
      headers: { 'User-Agent': UA, Cookie: cookies.header(), 'Accept-Language': 'en-US,en;q=0.9' },
      redirect: 'manual',
      signal: AbortSignal.timeout(25000),
    });
    cookies.take(res);
    if (res.status >= 300 && res.status < 400) {
      const loc = new URL(res.headers.get('location') || '', u);
      if (loc.origin !== STORE) return { redirectedTo: loc };
      if (/^\/(agecheck|login)\b/.test(loc.pathname)) return { redirectedTo: loc };
      u = loc.toString();
      continue;
    }
    return { status: res.status, url: u, html: await res.text() };
  }
  throw new Error('Steam kept redirecting');
}

async function fetchOwned(fetchImpl, cookies) {
  try {
    const res = await fetchImpl(`${USERDATA}?t=${Date.now()}`, {
      headers: { 'User-Agent': UA, Cookie: cookies.header(), Accept: 'application/json' },
      redirect: 'manual',
      signal: AbortSignal.timeout(25000),
    });
    if (res.status !== 200) return null;
    return parseOwned(await res.json());
  } catch {
    return null;
  }
}

/** One game: { status, detail, subId } or { signedOut: true }. */
async function claimOne(fetchImpl, cookies, appId) {
  const page = await getPage(fetchImpl, cookies, `${STORE}/app/${appId}/`);
  if (page.redirectedTo) {
    if (page.redirectedTo.pathname.startsWith('/login')) return { signedOut: true };
    if (page.redirectedTo.pathname.startsWith('/agecheck')) {
      return { status: 'age-check', detail: "Steam asks for an age check on this game's page" };
    }
    return { status: 'error', detail: 'Steam sent the game page somewhere else' };
  }
  if (page.status !== 200) return { status: 'error', detail: `Steam answered HTTP ${page.status}` };
  if (/^\/agecheck\b/.test(new URL(page.url).pathname)) {
    return { status: 'age-check', detail: "Steam asks for an age check on this game's page" };
  }
  if (readSignedIn(page.html) === false) return { signedOut: true };
  const offer = findFreeLicense(page.html);
  if (offer.kind === 'owned') return { status: 'owned' };
  if (offer.kind !== 'form') return { status: 'not-free', detail: offer.detail };

  const body = new URLSearchParams();
  for (const [k, v] of offer.fields) body.append(k, v);
  const formSession = offer.fields.find(([k]) => k === 'sessionid');
  if (formSession && formSession[1]) cookies.sessionid = formSession[1];
  else body.set('sessionid', cookies.sessionid);
  const res = await fetchImpl(offer.action, {
    method: 'POST',
    body: body.toString(),
    headers: {
      'User-Agent': UA,
      Cookie: cookies.header(),
      'Content-Type': 'application/x-www-form-urlencoded',
      Origin: STORE,
      Referer: page.url,
    },
    redirect: 'manual',
    signal: AbortSignal.timeout(30000),
  });
  cookies.take(res);
  const loc = res.headers.get('location');
  if (loc && new URL(loc, STORE).pathname.startsWith('/login')) return { signedOut: true };
  if (res.status >= 400) return { status: 'error', detail: `Steam didn't take Add to Account (HTTP ${res.status})`, subId: offer.subId };
  return { status: 'sent', subId: offer.subId };
}

function emptyClaimState() {
  return { session: { status: 'off' }, games: {} };
}

/**
 * Tries each free Steam game in state.current that isn't settled yet, and records the
 * results in state.steamClaim. Returns notices to send: [{ kind: 'claimed', game } |
 * { kind: 'session', status, message }]. Options: { value, fetch, now, pause }.
 */
async function runSteamClaims(state, opts = {}) {
  const fetchImpl = opts.fetch || fetch;
  const now = opts.now || new Date();
  const at = now.toISOString();
  const pause = opts.pause === undefined ? 1500 : opts.pause;
  const sc = state.steamClaim || (state.steamClaim = emptyClaimState());
  const notices = [];
  const session = readSession(opts.value);
  const prev = sc.session.status;
  const setSession = (status, message, extra = {}) => {
    sc.session = { status, at, message, ...origin, ...extra };
    if (status !== prev && (status === 'expired' || status === 'signed-out' || status === 'invalid')) {
      notices.push({ kind: 'session', status, message });
    }
  };
  const origin = { source: opts.source || 'setting', ...(opts.receivedAt ? { receivedAt: opts.receivedAt } : {}) };
  if (session.off) {
    sc.session = { status: 'off' };
    return notices;
  }
  if (session.error) {
    setSession('invalid', session.error);
    return notices;
  }
  if (session.expiresAt && Date.parse(session.expiresAt) <= now.getTime() + 60e3) {
    setSession('expired', 'The saved Steam session has run out', { expiresAt: session.expiresAt });
    return notices;
  }

  const todo = state.current.filter((g) => g.store === 'steam' && !g.future).filter((g) => {
    const r = sc.games[g.key];
    return !r || (!FINAL.has(r.status) && (r.attempts || 0) < MAX_ATTEMPTS);
  });
  const cookies = jar(session);
  const owned = await fetchOwned(fetchImpl, cookies);
  setSession('ok', '', { expiresAt: session.expiresAt });
  const record = (g, status, detail, extra = {}) => {
    const old = sc.games[g.key] || {};
    sc.games[g.key] = { title: g.title, link: g.link, status, detail: detail || '', at, attempts: (old.attempts || 0) + (extra.tried ? 1 : 0), ...(extra.subId ? { subId: extra.subId } : (old.subId ? { subId: old.subId } : {})) };
    if (status === 'claimed') notices.push({ kind: 'claimed', game: g });
  };

  let sent = 0;
  for (const g of todo) {
    const appId = appIdOf(g);
    const old = sc.games[g.key];
    if (appId === null) {
      record(g, 'not-free', 'not a Steam game page (a package or bundle): claim it in the app');
      continue;
    }
    if (owned && owned.apps.has(appId)) {
      record(g, old && old.status === 'sent' ? 'claimed' : 'owned');
      continue;
    }
    if (old && old.status === 'sent' && old.subId && owned && owned.packages.has(parseInt(old.subId, 10))) {
      record(g, 'claimed');
      continue;
    }
    if (sent++ && pause) await new Promise((r) => setTimeout(r, pause));
    let r;
    try {
      r = await claimOne(fetchImpl, cookies, appId);
    } catch (err) {
      r = { status: 'error', detail: err.name === 'TimeoutError' ? 'Steam took too long to answer' : 'Steam could not be reached' };
    }
    if (r.signedOut) {
      setSession('signed-out', 'Steam no longer accepts the saved session', { expiresAt: session.expiresAt });
      break;
    }
    record(g, r.status, r.detail, { tried: r.status === 'sent' || r.status === 'error', subId: r.subId });
  }

  // Confirm what was sent: Steam's list of what the account owns.
  const pending = Object.entries(sc.games).filter(([, r]) => r.status === 'sent');
  if (pending.length && sc.session.status === 'ok') {
    const after = await fetchOwned(fetchImpl, cookies);
    if (after) {
      for (const [key, r] of pending) {
        const appId = appIdOf(r);
        if ((appId !== null && after.apps.has(appId)) || (r.subId && after.packages.has(parseInt(r.subId, 10)))) {
          r.status = 'claimed';
          r.at = at;
          notices.push({ kind: 'claimed', game: { key, title: r.title, link: r.link, store: 'steam' } });
        }
      }
    }
  }
  // Forget results for games that are no longer free and were settled long ago.
  const live = new Set(state.current.map((g) => g.key));
  const cutoff = now.getTime() - 60 * 864e5;
  for (const [k, r] of Object.entries(sc.games)) if (!live.has(k) && Date.parse(r.at) < cutoff) delete sc.games[k];
  return notices;
}

const STATUS_TEXT = {
  claimed: 'Added to your Steam account',
  owned: 'Already on your Steam account',
  sent: "Sent to Steam, not in your library yet (checked again next time)",
  'age-check': 'Steam wants an age check: claim it in the app',
  'not-free': 'No free Add to Account option',
  error: "Couldn't claim",
};

module.exports = {
  readSession,
  readSignedIn,
  findFreeLicense,
  parseOwned,
  appIdOf,
  runSteamClaims,
  emptyClaimState,
  STATUS_TEXT,
  MAX_ATTEMPTS,
};
