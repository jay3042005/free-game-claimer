'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const si = require('../steam-signin');
const { readSession } = require('../steam-claim');
const { refreshToken, accessToken, STEAMID } = require('./fake-steam-auth');

const fx = (f) => path.join(__dirname, 'fixtures', f);
function waitFor(fn, ms = 10000) {
  const end = Date.now() + ms;
  return new Promise((resolve, reject) => {
    const tick = async () => {
      try {
        const v = await fn();
        if (v) return resolve(v);
      } catch {}
      if (Date.now() > end) return reject(new Error('timed out'));
      setTimeout(tick, 100);
    };
    tick();
  });
}

test('protobuf: what is written reads back, big numbers and negative int32 included', () => {
  const buf = si.encode([[1, 'varint', 1234567890123456789n], [2, 'string', 'héllo'], [3, 'msg', [[1, 'varint', -500]]], [4, 'fixed64', BigInt(STEAMID)], [5, 'bytes', Buffer.from([0, 255])]]);
  const d = si.decode(buf);
  assert.equal(d[1], 1234567890123456789n);
  assert.equal(d[2].toString('utf8'), 'héllo');
  assert.equal(BigInt.asIntN(64, si.decode(d[3])[1]), -500n);
  assert.equal(d[4].readBigUInt64LE(0), BigInt(STEAMID));
  assert.deepEqual([...d[5]], [0, 255]);
  assert.throws(() => si.decode(Buffer.from([0x0a, 0x05, 0x01])), /bad protobuf/);
});

test('a mobile-app access token becomes a steamLoginSecure value the claimer reads', () => {
  const s = readSession(si.cookieFor(STEAMID, accessToken()));
  assert.ok(!s.error && !s.off);
  assert.ok(Date.parse(s.expiresAt) > Date.now() + 23 * 3600e3);
});

test('the summary shows dates only, never the token', () => {
  const rt = refreshToken();
  const sum = si.signinSummary({ refreshToken: rt, signedInAt: '2026-12-20T00:00:00.000Z' });
  assert.ok(Date.parse(sum.goodUntil) > Date.now() + 199 * 86400e3);
  assert.ok(!JSON.stringify(sum).includes(rt.split('.')[1]));
  assert.equal(si.signinSummary(null), null);
});

test('the QR code is a square of 0 and 1', () => {
  const rows = si.qrRows('https://s.team/q/1/1234567890123456789');
  assert.ok(rows.length >= 21);
  assert.ok(rows.every((r) => r.length === rows.length && /^[01]+$/.test(r)));
});

function start(t, extraEnv) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fgc-si-'));
  const epic = path.join(dir, 'epic.json');
  fs.copyFileSync(fx('epic.json'), epic);
  const port = 21000 + Math.floor(Math.random() * 1000);
  const env = { ...process.env, PORT: String(port), HOST: '127.0.0.1', DATA_DIR: path.join(dir, 'data'), MOCK_EPIC: epic,
    MOCK_STEAM: fx('steam.html'), MOCK_STEAM_APPS: JSON.stringify({ 2379780: 'free' }), STEAM_LOGIN_SECURE: '', TZ: 'Asia/Manila', ...extraEnv };
  return { dir, base: `http://127.0.0.1:${port}`, run() {
    const child = spawn(process.execPath, ['-r', path.join(__dirname, 'mock-fetch.js'), path.join(__dirname, '..', 'server.js')], { env, stdio: ['ignore', 'pipe', 'pipe'] });
    const o = { out: '' };
    child.stdout.on('data', (d) => (o.out += d));
    child.stderr.on('data', (d) => (o.out += d));
    t.after(() => child.kill());
    return o;
  } };
}

test('QR sign-in: key needed, QR shown, approval saves the sign-in, claims start, nothing secret shown', async (t) => {
  const key = 'test-pairing-key-0123456789';
  const s = start(t, { CLAIMER_APP_KEY: key, MOCK_STEAM_AUTH: JSON.stringify({ approveAfter: 3 }) });
  const log = s.run();
  const api = (method, k = key) => fetch(`${s.base}/api/steam-signin`, { method, headers: k ? { Authorization: `Bearer ${k}` } : {} });
  await waitFor(async () => (await fetch(`${s.base}/api/games`).then((r) => r.json())).checkedAt);

  const page0 = await fetch(`${s.base}/`);
  assert.match(page0.headers.get('content-security-policy'), /script-src 'self'/);
  assert.match(await page0.text(), /Show QR code/);
  assert.match(await fetch(`${s.base}/signin.js`).then((r) => r.text()), /api\/steam-signin/);
  assert.equal((await api('POST', null)).status, 401);
  assert.equal((await api('GET', 'wrong-key-wrong-key')).status, 401);

  const first = await (await api('POST')).json();
  assert.equal(first.state, 'waiting');
  assert.ok(Array.isArray(first.qr) && first.qr.length >= 21);
  assert.equal(first.link, 'https://s.team/q/1/1234567890123');
  assert.equal(first.signedIn, null);

  const done = await waitFor(async () => {
    const j = await (await api('GET')).json();
    return j.state === 'done' ? j : null;
  });
  assert.ok(done.signedIn && done.signedIn.goodUntil);
  assert.equal(done.qr, null);

  const games = await waitFor(async () => {
    const j = await fetch(`${s.base}/api/games`).then((r) => r.json());
    const g = j.steamAutoClaim.games['steam:app/2379780'];
    return g && g.status === 'claimed' ? j : null;
  });
  assert.equal(games.steamAutoClaim.session.source, 'signin');
  const page = await fetch(`${s.base}/`).then((r) => r.text());
  assert.match(page, /made by the checker from its Steam sign-in/);
  assert.match(page, /Signed in by QR code/);
  assert.match(page, /Remove sign-in/);

  const saved = path.join(s.dir, 'data', 'steam-signin.json');
  assert.equal(fs.statSync(saved).mode & 0o777, 0o600);
  const { refreshToken: rt } = JSON.parse(fs.readFileSync(saved, 'utf8'));
  const sess = JSON.parse(fs.readFileSync(path.join(s.dir, 'data', 'steam-session.json'), 'utf8'));
  const state = fs.readFileSync(path.join(s.dir, 'data', 'state.json'), 'utf8');
  for (const [where, text] of [['log', log.out], ['page', page], ['json', JSON.stringify(games)], ['status', JSON.stringify(done)], ['state', state]]) {
    assert.ok(!text.includes(rt.split('.')[1]), `sign-in shows in the ${where}`);
    assert.ok(!text.includes(sess.value.split('%7C%7C')[1].split('.')[1]), `session shows in the ${where}`);
    assert.ok(!text.includes(key), `key shows in the ${where}`);
  }

  // Remove it: both the sign-in and the session it made go.
  const del = await (await api('DELETE')).json();
  assert.equal(del.removed, true);
  assert.ok(!fs.existsSync(saved));
  assert.ok(!fs.existsSync(path.join(s.dir, 'data', 'steam-session.json')));
});

test('a saved sign-in makes a fresh session by itself at startup, and Steam may extend it', async (t) => {
  const s = start(t, { MOCK_STEAM_AUTH: JSON.stringify({ newRefresh: true }) });
  fs.mkdirSync(path.join(s.dir, 'data'), { recursive: true });
  const old = refreshToken(10);
  fs.writeFileSync(path.join(s.dir, 'data', 'steam-signin.json'), JSON.stringify({ refreshToken: old, steamId: STEAMID, signedInAt: '2026-12-01T00:00:00.000Z' }));
  const log = s.run();
  const games = await waitFor(async () => {
    const j = await fetch(`${s.base}/api/games`).then((r) => r.json());
    const g = j.steamAutoClaim.games['steam:app/2379780'];
    return g && g.status === 'claimed' ? j : null;
  });
  assert.equal(games.steamAutoClaim.session.source, 'signin');
  assert.match(log.out, /made a fresh Steam session and Steam extended the sign-in/);
  const saved = JSON.parse(fs.readFileSync(path.join(s.dir, 'data', 'steam-signin.json'), 'utf8'));
  assert.notEqual(saved.refreshToken, old);
  assert.ok(saved.renewedAt);
  // A session with a day left isn't renewed again on the next check.
  const r = await fetch(`${s.base}/api/check`, { method: 'POST' });
  assert.ok(r.status === 200 || r.status === 429);
  assert.equal((log.out.match(/made a fresh Steam session/g) || []).length, 1);
});

test('when Steam ends the sign-in, it is removed, the page says so, and one notice goes out', async (t) => {
  const http = require('http');
  const hooks = [];
  const hook = http.createServer((req, res) => { let b = ''; req.on('data', (c) => (b += c)); req.on('end', () => { hooks.push(b); res.end('ok'); }); });
  await new Promise((r) => hook.listen(0, '127.0.0.1', r));
  t.after(() => hook.close());
  const s = start(t, { MOCK_STEAM_AUTH: JSON.stringify({ generate: 'denied' }), CLAIMER_APP_KEY: 'test-pairing-key-0123456789',
    WEBHOOK_URL: `http://127.0.0.1:${hook.address().port}/hook` });
  fs.mkdirSync(path.join(s.dir, 'data'), { recursive: true });
  fs.writeFileSync(path.join(s.dir, 'data', 'steam-signin.json'), JSON.stringify({ refreshToken: refreshToken(), steamId: STEAMID }));
  const log = s.run();
  await waitFor(() => /Steam ended it/.test(log.out));
  await waitFor(() => !fs.existsSync(path.join(s.dir, 'data', 'steam-signin.json')));
  const page = await fetch(`${s.base}/`).then((r) => r.text());
  assert.match(page, /Steam ended the checker's sign-in/);
  await waitFor(() => hooks.some((b) => /Scan the QR code/.test(b)));
});

test('when Steam is down, the sign-in is kept and tried again later', async (t) => {
  const s = start(t, { MOCK_STEAM_AUTH: JSON.stringify({ generate: 'down' }), CLAIMER_APP_KEY: 'test-pairing-key-0123456789' });
  fs.mkdirSync(path.join(s.dir, 'data'), { recursive: true });
  fs.writeFileSync(path.join(s.dir, 'data', 'steam-signin.json'), JSON.stringify({ refreshToken: refreshToken(), steamId: STEAMID }));
  const log = s.run();
  await waitFor(() => /will try next check/.test(log.out));
  assert.ok(fs.existsSync(path.join(s.dir, 'data', 'steam-signin.json')));
  const page = await fetch(`${s.base}/`).then((r) => r.text());
  assert.match(page, /Couldn't reach Steam for a fresh session/);
});
