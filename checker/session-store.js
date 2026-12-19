// SPDX-License-Identifier: GPL-3.0-or-later
// The Steam session the Free Game Claimer app sends (POST /api/steam-session), or the one the
// checker made itself from its Steam sign-in (steam-signin.js), kept in
// DATA_DIR/steam-session.json, readable by this user only, apart from state.json. And the
// app's key check: CLAIMER_APP_KEY in Homedroid, sent by the app as a Bearer token.

'use strict';

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { readSession } = require('./steam-claim');

const FILE = 'steam-session.json';
const MIN_KEY = 16;

function loadReceived(dataDir) {
  try {
    const j = JSON.parse(fs.readFileSync(path.join(dataDir, FILE), 'utf8'));
    return j && typeof j.value === 'string' ? { value: j.value, receivedAt: j.receivedAt || null, origin: j.origin === 'signin' ? 'signin' : 'app' } : null;
  } catch {
    return null;
  }
}

// origin: 'app' (sent by the app) or 'signin' (made by the checker from its Steam sign-in).
function saveReceived(dataDir, value, now = new Date(), origin = 'app') {
  fs.mkdirSync(dataDir, { recursive: true, mode: 0o700 });
  const file = path.join(dataDir, FILE);
  const tmp = `${file}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify({ value, receivedAt: now.toISOString(), origin }), { mode: 0o600 });
  fs.renameSync(tmp, file);
  fs.chmodSync(file, 0o600);
}

function forgetReceived(dataDir) {
  try {
    fs.rmSync(path.join(dataDir, FILE));
    return true;
  } catch {
    return false;
  }
}

/**
 * Which session to use: the one from the app or the one in STEAM_LOGIN_SECURE, whichever
 * runs out later (a usable one always beats a broken one). { value, source, receivedAt }.
 */
function pickSession(envValue, received, now = Date.now()) {
  const options = [];
  if (envValue && String(envValue).trim()) options.push({ value: String(envValue), source: 'setting', receivedAt: null });
  if (received && received.value) options.push({ value: received.value, source: received.origin || 'app', receivedAt: received.receivedAt });
  if (!options.length) return { value: '', source: null, receivedAt: null };
  const score = (o) => {
    const s = readSession(o.value);
    if (s.error || s.off) return -2;
    if (!s.expiresAt) return Number.MAX_SAFE_INTEGER - (o.source === 'setting' ? 1 : 0);
    const exp = Date.parse(s.expiresAt);
    return exp <= now ? -1 : exp;
  };
  return options.sort((a, b) => score(b) - score(a))[0];
}

/** Checks the app's key. Off (false, 'off') unless CLAIMER_APP_KEY is set and long enough. */
function keyMatches(configured, header) {
  if (!configured || configured.length < MIN_KEY) return 'off';
  const m = String(header || '').match(/^Bearer\s+(.+)$/i);
  if (!m) return false;
  const a = crypto.createHash('sha256').update(m[1].trim()).digest();
  const b = crypto.createHash('sha256').update(configured).digest();
  return crypto.timingSafeEqual(a, b);
}

/** After 5 wrong keys, every request with a key is turned away for 15 minutes. */
function lockout(limit = 5, windowMs = 15 * 60e3) {
  let fails = [];
  return {
    locked(now = Date.now()) {
      fails = fails.filter((t) => now - t < windowMs);
      return fails.length >= limit;
    },
    fail(now = Date.now()) { fails.push(now); },
    reset() { fails = []; },
  };
}

module.exports = { loadReceived, saveReceived, forgetReceived, pickSession, keyMatches, lockout, MIN_KEY };
