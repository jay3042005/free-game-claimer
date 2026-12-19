#!/usr/bin/env node
// SPDX-License-Identifier: GPL-3.0-or-later
// Headless free-games checker: checks Epic's and Steam's public free-game listings on a
// schedule, remembers what it has seen, and shows (and optionally notifies) the new ones.
// With a Steam session (STEAM_LOGIN_SECURE, or sent by the Free Game Claimer app to
// POST /api/steam-session with CLAIMER_APP_KEY), it also adds each free-to-keep Steam game
// to that account (steam-claim.js). With a Steam sign-in made by scanning the QR code on its
// page with the Steam mobile app (steam-signin.js), it makes those sessions itself.
// Otherwise it never signs in and never claims anything.

'use strict';

const http = require('http');
const os = require('os');
const path = require('path');
const { fetchEpic, fetchSteam } = require('./stores');
const { loadState, saveState, applyCheck, nextCheckDelay } = require('./checker');
const { notify } = require('./notify');
const { runSteamClaims, readSession } = require('./steam-claim');
const { loadReceived, saveReceived, forgetReceived, pickSession, keyMatches, lockout, MIN_KEY } = require('./session-store');
const { renderPage, renderFeed, SIGNIN_JS } = require('./page');
const { qrSignin, loadSignin, saveSignin, forgetSignin, signinSummary, generateAccessToken, cookieFor, RENEW_BEFORE_MS } = require('./steam-signin');

const env = process.env;
const PORT = parseInt(env.PORT || '8790', 10);
const HOST = env.HOST || '0.0.0.0';
const INTERVAL_MIN = Math.max(10, parseInt(env.CHECK_INTERVAL_MINUTES || '60', 10) || 60);
const DATA_DIR = env.DATA_DIR || path.join(os.homedir(), '.free-game-checker');
const STATE_FILE = path.join(DATA_DIR, 'state.json');
const STORES = (env.STORES || 'epic,steam').split(',').map((s) => s.trim()).filter((s) => s === 'epic' || s === 'steam');
const NOTIFY_FIRST_RUN = /^(1|true|yes)$/i.test(env.NOTIFY_ON_FIRST_RUN || '');
const MANUAL_GAP_MS = 2 * 60e3;
// Never logged or shown. The app's copy is kept in DATA_DIR/steam-session.json (mode 600).
const STEAM_ENV_SESSION = env.STEAM_LOGIN_SECURE || '';
const APP_KEY = env.CLAIMER_APP_KEY || '';
const keyLock = lockout();
function steamSession() {
  if (!STORES.includes('steam')) return { value: '', source: null };
  return pickSession(STEAM_ENV_SESSION, loadReceived(DATA_DIR));
}

const fetchers = {
  epic: () => fetchEpic({ epicCountry: env.EPIC_COUNTRY }),
  steam: () => fetchSteam({ steamCc: env.STEAM_CC }),
};

let state = loadState(STATE_FILE);
let timer = null;
let nextCheck = null;
let running = null;
let lastManual = 0;

function log(msg) {
  console.log(`${new Date().toISOString()} ${msg}`);
}

// The Steam sign-in by QR code. Its refresh token stays in DATA_DIR/steam-signin.json.
const signin = qrSignin({
  log,
  onDone: async ({ refreshToken, accessToken, steamId }) => {
    const at = new Date();
    saveSignin(DATA_DIR, { refreshToken, steamId, signedInAt: at.toISOString(), renewedAt: null });
    state.steamSignin = { status: 'ok', at: at.toISOString() };
    if (accessToken) saveReceived(DATA_DIR, cookieFor(steamId, accessToken), at, 'signin');
    setImmediate(() => check('steam sign-in').catch((e) => log(`check crashed: ${e.stack || e}`)));
  },
});

/** Makes a fresh Steam session from the sign-in when the one in use is about to run out. */
async function renewFromSignin(toSend) {
  const saved = loadSignin(DATA_DIR);
  if (!saved || !STORES.includes('steam')) return;
  const chosen = steamSession();
  const s = readSession(chosen.value);
  const left = s.expiresAt ? Date.parse(s.expiresAt) - Date.now() : 0;
  const last = state.steamClaim && state.steamClaim.session;
  const turnedAway = last && last.status === 'signed-out';
  if (chosen.value && !s.error && !s.off && left > RENEW_BEFORE_MS && !turnedAway) return;
  const at = new Date().toISOString();
  try {
    const r = await generateAccessToken(saved.refreshToken);
    saveSignin(DATA_DIR, { ...saved, refreshToken: r.refreshToken || saved.refreshToken, renewedAt: at });
    saveReceived(DATA_DIR, cookieFor(r.steamId, r.accessToken), new Date(at), 'signin');
    state.steamSignin = { status: 'ok', at };
    log(`steam sign-in: made a fresh Steam session${r.refreshToken ? ' and Steam extended the sign-in' : ''}`);
  } catch (err) {
    if (err.transient) {
      state.steamSignin = { status: 'retrying', at, message: err.message };
      log(`steam sign-in: couldn't make a fresh session, will try next check: ${err.message}`);
    } else {
      forgetSignin(DATA_DIR);
      state.steamSignin = { status: 'ended', at, message: err.message };
      log(`steam sign-in: Steam ended it: ${err.message}`);
      toSend.push({ type: 'steam-session', at, game: null, message: "Steam ended the checker's Steam sign-in. Scan the QR code on the checker's page again to keep Steam auto-claim going." });
    }
  }
}

async function check(reason) {
  if (running) return running;
  running = (async () => {
    const results = {};
    await Promise.all(STORES.map(async (s) => {
      try {
        results[s] = { games: await fetchers[s]() };
      } catch (err) {
        results[s] = { error: err.message || String(err) };
      }
    }));
    const events = applyCheck(state, results);
    for (const [s, r] of Object.entries(results)) {
      log(r.error ? `${s}: check failed: ${r.error}` : `${s}: ${r.games.length} free games listed`);
    }
    const toSend = events.filter((e) => !e.firstRun || NOTIFY_FIRST_RUN);
    for (const e of events) log(`${e.firstRun ? 'first run, noted' : 'new'}: ${e.type} ${e.game.store} ${e.game.title}`);
    try {
      await renewFromSignin(toSend);
    } catch (err) {
      log(`steam sign-in renewal failed: ${err.message}`);
    }
    try {
      const chosen = steamSession();
      const notices = await runSteamClaims(state, { value: chosen.value, source: chosen.source, receivedAt: chosen.receivedAt });
      const sc = state.steamClaim;
      if (sc.session.status !== 'off') {
        const counts = {};
        for (const r of Object.values(sc.games)) counts[r.status] = (counts[r.status] || 0) + 1;
        log(`steam auto-claim: session ${sc.session.status}; ${Object.entries(counts).map(([k, v]) => `${v} ${k}`).join(', ') || 'nothing to claim'}`);
      }
      for (const n of notices) {
        if (n.kind === 'claimed') {
          log(`steam auto-claim: added ${n.game.title}`);
          toSend.push({ type: 'claimed', at: new Date().toISOString(), game: n.game });
        } else {
          log(`steam auto-claim: ${n.message}`);
          toSend.push({ type: 'steam-session', at: new Date().toISOString(), message: n.message, game: null });
        }
      }
    } catch (err) {
      log(`steam auto-claim failed: ${err.message}`);
    }
    try {
      saveState(STATE_FILE, state);
    } catch (err) {
      log(`couldn't save ${STATE_FILE}: ${err.message}`);
    }
    const notifyErrors = await notify(toSend, env);
    for (const e of notifyErrors) log(`notification failed: ${e}`);
    log(`check done (${reason}): ${toSend.length} to announce, ${events.length - toSend.length} noted`);
    return events;
  })();
  try {
    return await running;
  } finally {
    running = null;
    schedule();
  }
}

function schedule() {
  clearTimeout(timer);
  const delay = nextCheckDelay(state, INTERVAL_MIN * 60e3);
  nextCheck = new Date(Date.now() + delay).toISOString();
  timer = setTimeout(() => check('scheduled').catch((e) => log(`check crashed: ${e.stack || e}`)), delay);
}

function send(res, status, type, body, extra = {}) {
  res.writeHead(status, {
    'Content-Type': type,
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'no-referrer',
    ...extra,
  });
  res.end(body);
}

function readBody(req, limit = 8192) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const parts = [];
    req.on('data', (c) => {
      size += c.length;
      if (size > limit) {
        reject(Object.assign(new Error('too big'), { status: 413 }));
        req.destroy();
      } else parts.push(c);
    });
    req.on('end', () => resolve(Buffer.concat(parts).toString('utf8')));
    req.on('error', reject);
  });
}

const json = (res, status, obj) => send(res, status, 'application/json', JSON.stringify(obj));

/** Checks CLAIMER_APP_KEY. Answers and returns false when the request can't go on. */
function authorized(req, res, what) {
  const ok = keyMatches(APP_KEY, req.headers.authorization);
  if (ok === 'off') {
    req.resume();
    json(res, 404, { error: 'Set CLAIMER_APP_KEY in Homedroid first' });
    return false;
  }
  if (keyLock.locked()) {
    req.resume();
    json(res, 429, { error: 'Too many wrong keys. Try again in 15 minutes' });
    return false;
  }
  if (!ok) {
    req.resume();
    keyLock.fail();
    log(`${what}: a request with a wrong app key was turned away`);
    json(res, 401, { error: 'Wrong key' });
    return false;
  }
  return true;
}

/** The Steam sign-in by QR code: GET its status, POST to show a QR code, DELETE to remove it. */
async function steamSigninEndpoint(req, res) {
  if (!authorized(req, res, 'steam sign-in')) return;
  req.resume();
  const summary = () => ({ signedIn: signinSummary(loadSignin(DATA_DIR)), renewal: state.steamSignin || null });
  if (!STORES.includes('steam')) return json(res, 409, { error: 'STORES leaves out steam' });
  if (req.method === 'POST') {
    try {
      return json(res, 200, { ...(await signin.start()), ...summary() });
    } catch (err) {
      log(`steam sign-in: couldn't start: ${err.message}`);
      return json(res, 502, { error: `Steam didn't give a QR code: ${err.message}`, ...summary() });
    }
  }
  if (req.method === 'DELETE') {
    signin.cancel();
    const had = forgetSignin(DATA_DIR);
    const r = loadReceived(DATA_DIR);
    if (r && r.origin === 'signin') forgetReceived(DATA_DIR);
    state.steamSignin = null;
    log(`steam sign-in: removed${had ? '' : ' (there was none)'}`);
    setImmediate(() => check('sign-in removed').catch((e) => log(`check crashed: ${e.stack || e}`)));
    return json(res, 200, { ok: true, removed: had, ...summary() });
  }
  return json(res, 200, { ...signin.status(), ...summary() });
}

/** POST (save) or DELETE (forget) the Steam session the app sends. Needs CLAIMER_APP_KEY. */
async function steamSessionEndpoint(req, res) {
  if (!authorized(req, res, 'steam session')) return;
  if (req.method === 'DELETE') {
    req.resume();
    const had = forgetReceived(DATA_DIR);
    log(`steam session: the app asked to forget its session${had ? '' : ' (there was none)'}`);
    setImmediate(() => check('session removed').catch((e) => log(`check crashed: ${e.stack || e}`)));
    return json(res, 200, { ok: true, removed: had, stillOnFromSetting: !!STEAM_ENV_SESSION.trim() });
  }
  let value;
  try {
    const body = JSON.parse(await readBody(req));
    value = body && typeof body.steamLoginSecure === 'string' ? body.steamLoginSecure : '';
  } catch (err) {
    return json(res, err.status || 400, { error: 'Send JSON: {"steamLoginSecure": "..."}' });
  }
  const s = readSession(value);
  if (s.off || s.error) return json(res, 400, { error: 'That isn\'t a steamLoginSecure value' });
  if (s.expiresAt && Date.parse(s.expiresAt) <= Date.now() + 60e3) {
    return json(res, 400, { error: 'That Steam session has already run out. Sign in to Steam in the app again' });
  }
  try {
    saveReceived(DATA_DIR, s.cookie);
  } catch (err) {
    log(`steam session: couldn't save it: ${err.message}`);
    return json(res, 500, { error: 'The checker couldn\'t save it' });
  }
  log(`steam session: received from the app${s.expiresAt ? `, good until ${s.expiresAt}` : ''}`);
  if (!STORES.includes('steam')) return json(res, 200, { ok: true, expiresAt: s.expiresAt, autoClaim: 'off: STORES leaves out steam' });
  setImmediate(() => check('session received').catch((e) => log(`check crashed: ${e.stack || e}`)));
  return json(res, 200, { ok: true, expiresAt: s.expiresAt, autoClaim: 'on' });
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  const p = url.pathname.replace(/\/+$/, '') || '/';
  try {
    if (req.method === 'GET' && p === '/') {
      return send(res, 200, 'text/html; charset=utf-8', renderPage(state, { nextCheck, signin: signinSummary(loadSignin(DATA_DIR)), keySet: APP_KEY.length >= MIN_KEY, steamOn: STORES.includes('steam') }), {
        'Content-Security-Policy': "default-src 'none'; img-src https: http:; style-src 'unsafe-inline'; script-src 'self'; connect-src 'self'; form-action 'self'",
      });
    }
    if (req.method === 'GET' && p === '/signin.js') {
      return send(res, 200, 'text/javascript; charset=utf-8', SIGNIN_JS);
    }
    if (['GET', 'POST', 'DELETE'].includes(req.method) && p === '/api/steam-signin') {
      return await steamSigninEndpoint(req, res);
    }
    if (req.method === 'GET' && p === '/api/games') {
      return send(res, 200, 'application/json', JSON.stringify({
        checkedAt: state.lastCheck,
        nextCheck,
        free: state.current.filter((g) => !g.future),
        upcoming: state.current.filter((g) => g.future),
        errors: state.errors,
        steamAutoClaim: state.steamClaim || { session: { status: 'off' }, games: {} },
      }, null, 2));
    }
    if (req.method === 'GET' && p === '/api/history') {
      return send(res, 200, 'application/json', JSON.stringify(state.history, null, 2));
    }
    if (req.method === 'GET' && p === '/feed.xml') {
      return send(res, 200, 'application/rss+xml; charset=utf-8', renderFeed(state, env.PUBLIC_URL));
    }
    if ((req.method === 'POST' || req.method === 'DELETE') && p === '/api/steam-session') {
      return await steamSessionEndpoint(req, res);
    }
    if (req.method === 'GET' && p === '/healthz') {
      return send(res, 200, 'application/json', JSON.stringify({ ok: true, lastCheck: state.lastCheck }));
    }
    if (req.method === 'POST' && p === '/api/check') {
      req.resume();
      const html = (req.headers.accept || '').includes('text/html');
      if (Date.now() - lastManual < MANUAL_GAP_MS && !running) {
        return html
          ? send(res, 303, 'text/plain', 'Checked a moment ago.', { Location: '../' })
          : send(res, 429, 'application/json', JSON.stringify({ error: 'checked less than 2 minutes ago' }));
      }
      lastManual = Date.now();
      const events = await check('asked');
      return html
        ? send(res, 303, 'text/plain', 'Checked.', { Location: '../' })
        : send(res, 200, 'application/json', JSON.stringify({ new: events.length, events }, null, 2));
    }
    send(res, 404, 'text/plain; charset=utf-8', 'Not found');
  } catch (err) {
    log(`request failed: ${err.stack || err}`);
    send(res, 500, 'text/plain; charset=utf-8', 'Something went wrong');
  }
});

if (APP_KEY && APP_KEY.length < MIN_KEY) console.log(`CLAIMER_APP_KEY is shorter than ${MIN_KEY} characters, so the app can't send sessions`);

server.listen(PORT, HOST, () => {
  log(`free-game-checker on http://${HOST}:${PORT}, checking ${STORES.join(' + ')} every ${INTERVAL_MIN} min, data in ${STATE_FILE}, Steam auto-claim ${steamSession().value ? 'on' : 'off'}, Steam sign-in ${loadSignin(DATA_DIR) ? 'saved' : 'none'}, app sessions ${APP_KEY.length >= MIN_KEY ? 'accepted' : 'off'}`);
  check('startup').catch((e) => log(`check crashed: ${e.stack || e}`));
});

for (const sig of ['SIGTERM', 'SIGINT']) {
  process.on(sig, () => {
    clearTimeout(timer);
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(0), 3000).unref();
  });
}
