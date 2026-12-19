// SPDX-License-Identifier: GPL-3.0-or-later
// Steam sign-in by QR code, so the checker can make its own Steam sessions.
//
// The checker's page shows a QR code from Steam. Scanning it with the official Steam mobile
// app and approving gives the checker a Steam sign-in of the "mobile app" kind: a refresh token
// that lasts about 200 days. From it the checker asks Steam for a fresh one-day session
// (steamLoginSecure) whenever the one it has is about to run out, so nobody has to send one.
// This is the same thing Steam's own mobile app does; see node-steam-session by Doctor McKay
// for the reference implementation of these calls.
//
// The refresh token is kept in DATA_DIR/steam-signin.json, readable by this user only, and is
// never logged, shown, or sent anywhere but Steam's own api.steampowered.com.

'use strict';

const fs = require('fs');
const path = require('path');
const qrcode = require('./vendor/qrcode');

const API = 'https://api.steampowered.com/IAuthenticationService';
// What the Steam mobile app sends.
const HEADERS = {
  accept: 'application/json, text/plain, */*',
  'sec-fetch-site': 'cross-site',
  'sec-fetch-mode': 'cors',
  'sec-fetch-dest': 'empty',
  'user-agent': 'okhttp/4.9.2',
  cookie: 'mobileClient=android; mobileClientVersion=777777 3.10.3',
};
const PLATFORM_MOBILE_APP = 3;
const OS_ANDROID_UNKNOWN = -500;
const FILE = 'steam-signin.json';
const ATTEMPT_MS = 5 * 60e3; // how long a QR code stays up
const RENEW_BEFORE_MS = 3 * 3600e3; // make a new session when the current one has less left
// Steam results that mean "try again later", not "this sign-in is over".
const TRANSIENT = new Set([2, 3, 16, 20, 84]); // Fail, NoConnection, Timeout, ServiceUnavailable, RateLimitExceeded

// ---- a small protobuf writer and reader, enough for these three calls ----

function varint(n) {
  let v = BigInt.asUintN(64, BigInt(n));
  const out = [];
  do {
    let b = Number(v & 0x7fn);
    v >>= 7n;
    if (v) b |= 0x80;
    out.push(b);
  } while (v);
  return Buffer.from(out);
}

/** fields: [[number, 'varint'|'string'|'bytes'|'fixed64'|'msg', value]] */
function encode(fields) {
  const parts = [];
  for (const [num, type, value] of fields) {
    if (value === undefined || value === null) continue;
    if (type === 'varint') {
      parts.push(varint(num << 3), varint(value));
    } else if (type === 'fixed64') {
      const b = Buffer.alloc(8);
      b.writeBigUInt64LE(BigInt.asUintN(64, BigInt(value)));
      parts.push(varint((num << 3) | 1), b);
    } else {
      const b = type === 'msg' ? encode(value) : type === 'string' ? Buffer.from(String(value), 'utf8') : Buffer.from(value);
      parts.push(varint((num << 3) | 2), varint(b.length), b);
    }
  }
  return Buffer.concat(parts);
}

/** Returns { [number]: value } (last one wins): varint → BigInt, length → Buffer, fixed → Buffer. */
function decode(buf) {
  const out = {};
  let i = 0;
  const readVarint = () => {
    let v = 0n;
    let shift = 0n;
    for (;;) {
      if (i >= buf.length) throw new Error('bad protobuf');
      const b = buf[i++];
      v |= BigInt(b & 0x7f) << shift;
      if (!(b & 0x80)) return v;
      shift += 7n;
    }
  };
  while (i < buf.length) {
    const key = Number(readVarint());
    const num = key >> 3;
    const wire = key & 7;
    if (wire === 0) out[num] = readVarint();
    else if (wire === 1) { out[num] = buf.subarray(i, i + 8); i += 8; }
    else if (wire === 5) { out[num] = buf.subarray(i, i + 4); i += 4; }
    else if (wire === 2) {
      const len = Number(readVarint());
      out[num] = buf.subarray(i, i + len);
      i += len;
    } else throw new Error('bad protobuf');
    if (i > buf.length) throw new Error('bad protobuf');
  }
  return out;
}

const str = (v) => (Buffer.isBuffer(v) ? v.toString('utf8') : '');

// ---- Steam's IAuthenticationService ----

async function call(method, fields) {
  const form = new FormData();
  form.append('input_protobuf_encoded', encode(fields).toString('base64'));
  let res;
  try {
    res = await fetch(`${API}/${method}/v1/`, { method: 'POST', headers: HEADERS, body: form, signal: AbortSignal.timeout(20e3) });
  } catch (err) {
    throw Object.assign(new Error(`couldn't reach Steam (${err.message})`), { transient: true });
  }
  if (!res.ok) throw Object.assign(new Error(`Steam answered ${res.status}`), { transient: res.status >= 500 || res.status === 429 });
  const eresult = parseInt(res.headers.get('x-eresult') || '0', 10);
  if (eresult !== 1) {
    const msg = res.headers.get('x-error_message');
    throw Object.assign(new Error(msg ? `Steam said: ${msg}` : `Steam refused (result ${eresult || 'missing'})`), { eresult, transient: TRANSIENT.has(eresult) });
  }
  return decode(Buffer.from(await res.arrayBuffer()));
}

const DEVICE = [
  [1, 'string', 'Galaxy S25'],
  [2, 'varint', PLATFORM_MOBILE_APP],
  [3, 'varint', OS_ANDROID_UNKNOWN],
  [4, 'varint', 528],
];

async function beginQr() {
  const r = await call('BeginAuthSessionViaQR', [[3, 'msg', DEVICE]]);
  const interval = r[4] ? r[4].readFloatLE(0) : 5;
  if (!r[1] || !r[2] || !r[3]) throw new Error('Steam sent an incomplete answer');
  return { clientId: r[1].toString(), challengeUrl: str(r[2]), requestId: Buffer.from(r[3]), interval: interval > 0 ? interval : 5 };
}

async function pollQr(clientId, requestId) {
  const r = await call('PollAuthSessionStatus', [[1, 'varint', BigInt(clientId)], [2, 'bytes', requestId]]);
  return {
    newClientId: r[1] ? r[1].toString() : null,
    newChallengeUrl: str(r[2]) || null,
    refreshToken: str(r[3]) || null,
    accessToken: str(r[4]) || null,
    hadRemoteInteraction: r[5] ? r[5] !== 0n : false,
  };
}

function jwtPayload(token) {
  try {
    return JSON.parse(Buffer.from(String(token).split('.')[1], 'base64url').toString('utf8'));
  } catch {
    return null;
  }
}

/** A fresh one-day access token from the refresh token (and a new refresh token if Steam gives one). */
async function generateAccessToken(refreshToken) {
  const p = jwtPayload(refreshToken);
  if (!p || !/^\d{17}$/.test(String(p.sub))) throw Object.assign(new Error('the saved Steam sign-in is damaged'), { eresult: 8 });
  const r = await call('GenerateAccessTokenForApp', [[1, 'string', refreshToken], [2, 'fixed64', BigInt(p.sub)], [3, 'varint', 1]]);
  const accessToken = str(r[1]);
  if (!accessToken) throw Object.assign(new Error('Steam sent no session'), { transient: true });
  return { accessToken, refreshToken: str(r[2]) || null, steamId: String(p.sub) };
}

/** The steamLoginSecure cookie value for a mobile-app access token. */
function cookieFor(steamId, accessToken) {
  return encodeURIComponent(`${steamId}||${accessToken}`);
}

// ---- the saved sign-in ----

function loadSignin(dataDir) {
  try {
    const j = JSON.parse(fs.readFileSync(path.join(dataDir, FILE), 'utf8'));
    return j && typeof j.refreshToken === 'string' && j.refreshToken ? j : null;
  } catch {
    return null;
  }
}

function saveSignin(dataDir, data) {
  fs.mkdirSync(dataDir, { recursive: true, mode: 0o700 });
  const file = path.join(dataDir, FILE);
  const tmp = `${file}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(data), { mode: 0o600 });
  fs.renameSync(tmp, file);
  fs.chmodSync(file, 0o600);
}

function forgetSignin(dataDir) {
  try {
    fs.rmSync(path.join(dataDir, FILE));
    return true;
  } catch {
    return false;
  }
}

/** What the page may show about the saved sign-in: never the token itself. */
function signinSummary(saved) {
  if (!saved) return null;
  const p = jwtPayload(saved.refreshToken);
  return {
    signedInAt: saved.signedInAt || null,
    renewedAt: saved.renewedAt || null,
    goodUntil: p && p.exp ? new Date(p.exp * 1000).toISOString() : null,
  };
}

/** The QR code as rows of 0 and 1, for the page to draw. */
function qrRows(text) {
  const q = qrcode(0, 'M');
  q.addData(text);
  q.make();
  const n = q.getModuleCount();
  const rows = [];
  for (let r = 0; r < n; r++) {
    let line = '';
    for (let c = 0; c < n; c++) line += q.isDark(r, c) ? '1' : '0';
    rows.push(line);
  }
  return rows;
}

/**
 * One QR sign-in at a time. onDone({ refreshToken, accessToken, steamId }) is called once
 * Steam says the sign-in was approved. log() never gets a token.
 */
function qrSignin({ onDone, log = () => {}, now = () => Date.now() }) {
  let a = null; // the current attempt
  let seq = 0;

  function stop(status, message) {
    if (!a) return;
    clearTimeout(a.timer);
    a.status = status;
    a.message = message || null;
    a.requestId = null;
  }

  async function tick(id) {
    if (!a || a.id !== id || !['waiting', 'scanned'].includes(a.status)) return;
    if (now() - a.startedAt > ATTEMPT_MS) {
      stop('expired', 'The QR code ran out. Show a new one.');
      return;
    }
    try {
      const r = await pollQr(a.clientId, a.requestId);
      if (!a || a.id !== id || !a.requestId) return;
      if (r.newClientId) a.clientId = r.newClientId;
      if (r.newChallengeUrl) a.challengeUrl = r.newChallengeUrl;
      if (r.hadRemoteInteraction && a.status === 'waiting') {
        a.status = 'scanned';
        log('steam sign-in: QR code scanned, waiting for approval in the Steam app');
      }
      if (r.refreshToken) {
        const p = jwtPayload(r.refreshToken);
        if (!p || !/^\d{17}$/.test(String(p.sub))) throw new Error('Steam sent a sign-in the checker can\'t read');
        stop('done');
        log('steam sign-in: approved');
        await onDone({ refreshToken: r.refreshToken, accessToken: r.accessToken, steamId: String(p.sub) });
        return;
      }
      a.fails = 0;
    } catch (err) {
      if (!a || a.id !== id) return;
      if (err.transient && ++a.fails < 5) {
        log(`steam sign-in: polling failed, trying again: ${err.message}`);
      } else {
        const ended = err.eresult === 9 || err.eresult === 27; // FileNotFound, Expired
        stop(ended ? 'expired' : 'failed', ended ? 'The QR code ran out or was turned down. Show a new one.' : `The sign-in didn't work: ${err.message}`);
        log(`steam sign-in: stopped: ${err.message}`);
        return;
      }
    }
    if (a && a.id === id && ['waiting', 'scanned'].includes(a.status)) {
      a.timer = setTimeout(() => tick(id), Math.min(10, Math.max(0.1, a.interval)) * 1000);
    }
  }

  return {
    async start() {
      if (a && ['waiting', 'scanned'].includes(a.status) && now() - a.startedAt < 20e3) return this.status();
      stop('cancelled');
      const b = await beginQr();
      const id = ++seq;
      a = { ...b, id, status: 'waiting', startedAt: now(), fails: 0, message: null, timer: null };
      log('steam sign-in: showing a QR code');
      a.timer = setTimeout(() => tick(id), Math.min(10, Math.max(0.1, a.interval)) * 1000);
      return this.status();
    },
    cancel() {
      if (a && ['waiting', 'scanned'].includes(a.status)) stop('cancelled');
    },
    status() {
      if (!a) return { state: 'none' };
      const live = ['waiting', 'scanned'].includes(a.status);
      return {
        state: a.status,
        message: a.message,
        qr: live ? qrRows(a.challengeUrl) : null,
        link: live ? a.challengeUrl : null,
        endsAt: live ? new Date(a.startedAt + ATTEMPT_MS).toISOString() : null,
      };
    },
  };
}

module.exports = {
  encode, decode, varint, beginQr, pollQr, generateAccessToken, cookieFor, jwtPayload,
  loadSignin, saveSignin, forgetSignin, signinSummary, qrRows, qrSignin,
  RENEW_BEFORE_MS, TRANSIENT, FILE,
};
