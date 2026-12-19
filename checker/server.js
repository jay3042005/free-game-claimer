#!/usr/bin/env node
// SPDX-License-Identifier: GPL-3.0-or-later
// Headless free-games checker: checks Epic's and Steam's public free-game listings on a
// schedule, remembers what it has seen, and shows (and optionally notifies) the new ones.
// With STEAM_LOGIN_SECURE set, it also adds each free-to-keep Steam game to that Steam
// account (steam-claim.js). Otherwise it never signs in and never claims anything.

'use strict';

const http = require('http');
const os = require('os');
const path = require('path');
const { fetchEpic, fetchSteam } = require('./stores');
const { loadState, saveState, applyCheck, nextCheckDelay } = require('./checker');
const { notify } = require('./notify');
const { runSteamClaims } = require('./steam-claim');
const { renderPage, renderFeed } = require('./page');

const env = process.env;
const PORT = parseInt(env.PORT || '8790', 10);
const HOST = env.HOST || '0.0.0.0';
const INTERVAL_MIN = Math.max(10, parseInt(env.CHECK_INTERVAL_MINUTES || '60', 10) || 60);
const DATA_DIR = env.DATA_DIR || path.join(os.homedir(), '.free-game-checker');
const STATE_FILE = path.join(DATA_DIR, 'state.json');
const STORES = (env.STORES || 'epic,steam').split(',').map((s) => s.trim()).filter((s) => s === 'epic' || s === 'steam');
const NOTIFY_FIRST_RUN = /^(1|true|yes)$/i.test(env.NOTIFY_ON_FIRST_RUN || '');
const MANUAL_GAP_MS = 2 * 60e3;
// Read once; never logged, saved or shown.
const STEAM_SESSION = STORES.includes('steam') ? env.STEAM_LOGIN_SECURE || '' : '';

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
      const notices = await runSteamClaims(state, { value: STEAM_SESSION });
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

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  const p = url.pathname.replace(/\/+$/, '') || '/';
  try {
    if (req.method === 'GET' && p === '/') {
      return send(res, 200, 'text/html; charset=utf-8', renderPage(state, { nextCheck }), {
        'Content-Security-Policy': "default-src 'none'; img-src https: http:; style-src 'unsafe-inline'; form-action 'self'",
      });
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

server.listen(PORT, HOST, () => {
  log(`free-game-checker on http://${HOST}:${PORT}, checking ${STORES.join(' + ')} every ${INTERVAL_MIN} min, data in ${STATE_FILE}, Steam auto-claim ${STEAM_SESSION ? 'on' : 'off'}`);
  check('startup').catch((e) => log(`check crashed: ${e.stack || e}`));
});

for (const sig of ['SIGTERM', 'SIGINT']) {
  process.on(sig, () => {
    clearTimeout(timer);
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(0), 3000).unref();
  });
}
