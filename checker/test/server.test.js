'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('child_process');
const fs = require('fs');
const http = require('http');
const os = require('os');
const path = require('path');

const fx = (f) => path.join(__dirname, 'fixtures', f);

function waitFor(fn, ms = 8000) {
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

test('serves the page, JSON, feed, and reports new games to a webhook', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fgc-srv-'));
  const epic = path.join(dir, 'epic.json');
  const steam = path.join(dir, 'steam.html');
  fs.copyFileSync(fx('epic.json'), epic);
  fs.writeFileSync(steam, '<div id="search_result_container"></div>');

  const hooks = [];
  const hook = http.createServer((req, res) => {
    let b = '';
    req.on('data', (c) => (b += c));
    req.on('end', () => { hooks.push({ url: req.url, headers: req.headers, body: b }); res.end('ok'); });
  });
  await new Promise((r) => hook.listen(0, '127.0.0.1', r));
  const hookBase = `http://127.0.0.1:${hook.address().port}`;
  const port = 18000 + Math.floor(Math.random() * 1000);

  const child = spawn(process.execPath, ['-r', path.join(__dirname, 'mock-fetch.js'), path.join(__dirname, '..', 'server.js')], {
    env: { ...process.env, PORT: String(port), HOST: '127.0.0.1', DATA_DIR: path.join(dir, 'data'), MOCK_EPIC: epic, MOCK_STEAM: steam,
      WEBHOOK_URL: `${hookBase}/hook`, NTFY_URL: `${hookBase}/ntfy`, TZ: 'Asia/Manila' },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let out = '';
  child.stdout.on('data', (d) => (out += d));
  child.stderr.on('data', (d) => (out += d));
  t.after(() => { child.kill(); hook.close(); });

  const base = `http://127.0.0.1:${port}`;
  const games = await waitFor(async () => {
    const r = await fetch(`${base}/api/games`);
    const j = await r.json();
    return j.checkedAt ? j : null;
  });
  assert.deepEqual(games.free.map((g) => g.title), ['Cardpocalypse Standard Edition', 'Mystery Game']);
  assert.deepEqual(games.upcoming.map((g) => g.title), ['Breathedge']);
  assert.equal(hooks.length, 0, 'first run notifies nothing');

  // Steam gets a free game; ask for a check.
  fs.copyFileSync(fx('steam.html'), steam);
  const r = await fetch(`${base}/api/check`, { method: 'POST' });
  const j = await r.json();
  assert.equal(j.new, 2);
  await waitFor(() => hooks.length >= 3);
  const webhook = hooks.find((h) => h.url === '/hook');
  assert.match(JSON.parse(webhook.body).text, /Free now on Steam: Rock & Roll Racer/);
  const ntfy = hooks.filter((h) => h.url === '/ntfy');
  assert.equal(ntfy.length, 2);
  assert.equal(ntfy[0].headers.click.startsWith('https://store.steampowered.com/'), true);

  // A second ask straight away is turned down.
  assert.equal((await fetch(`${base}/api/check`, { method: 'POST' })).status, 429);

  // Steam goes down: its list stays, the page says so.
  fs.rmSync(steam);
  const page = await fetch(`${base}/`).then((x) => x.text());
  assert.match(page, /Rock &amp; Roll Racer/);
  assert.match(page, /Recently found/);
  const feed = await fetch(`${base}/feed.xml`).then((x) => x.text());
  assert.match(feed, /<rss version="2.0">/);
  assert.match(feed, /Starter Pack/);
  assert.equal((await fetch(`${base}/nope`)).status, 404);
  assert.ok(fs.existsSync(path.join(dir, 'data', 'state.json')), out);
});

test('Steam auto-claim: claims the free game, shows it, and never shows the session', async (t) => {
  const { fakeSession } = require('./fake-steam');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fgc-srv-'));
  const epic = path.join(dir, 'epic.json');
  fs.copyFileSync(fx('epic.json'), epic);
  const hooks = [];
  const hook = http.createServer((req, res) => {
    let b = '';
    req.on('data', (c) => (b += c));
    req.on('end', () => { hooks.push({ url: req.url, body: b }); res.end('ok'); });
  });
  await new Promise((r) => hook.listen(0, '127.0.0.1', r));
  const port = 19000 + Math.floor(Math.random() * 1000);
  const value = fakeSession();
  const secret = value.split('%7C%7C')[1];
  const child = spawn(process.execPath, ['-r', path.join(__dirname, 'mock-fetch.js'), path.join(__dirname, '..', 'server.js')], {
    env: { ...process.env, PORT: String(port), HOST: '127.0.0.1', DATA_DIR: path.join(dir, 'data'), MOCK_EPIC: epic,
      MOCK_STEAM: fx('steam.html'), MOCK_STEAM_APPS: JSON.stringify({ 2379780: 'free' }),
      STEAM_LOGIN_SECURE: value, WEBHOOK_URL: `http://127.0.0.1:${hook.address().port}/hook`, TZ: 'Asia/Manila' },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let out = '';
  child.stdout.on('data', (d) => (out += d));
  child.stderr.on('data', (d) => (out += d));
  t.after(() => { child.kill(); hook.close(); });

  const base = `http://127.0.0.1:${port}`;
  const games = await waitFor(async () => {
    const j = await fetch(`${base}/api/games`).then((r) => r.json());
    return j.steamAutoClaim && j.steamAutoClaim.games['steam:app/2379780'] ? j : null;
  });
  assert.equal(games.steamAutoClaim.session.status, 'ok');
  assert.equal(games.steamAutoClaim.games['steam:app/2379780'].status, 'claimed');
  assert.equal(games.steamAutoClaim.games['steam:sub/55555'].status, 'not-free');
  const page = await fetch(`${base}/`).then((x) => x.text());
  assert.match(page, /Steam auto-claim/);
  assert.match(page, /Added to your Steam account/);
  assert.match(page, /The Steam session is good until/);
  await waitFor(() => hooks.length >= 1);
  assert.match(JSON.parse(hooks[0].body).text, /Added to your Steam account: Rock & Roll Racer/);
  await waitFor(() => /steam auto-claim: added/.test(out));
  const feed = await fetch(`${base}/feed.xml`).then((x) => x.text());
  const state = fs.readFileSync(path.join(dir, 'data', 'state.json'), 'utf8');
  for (const [where, text] of [['log', out], ['page', page], ['json', JSON.stringify(games)], ['feed', feed], ['state', state], ['webhook', hooks.map((h) => h.body).join('')]]) {
    assert.ok(!text.includes(secret), `session shows in the ${where}`);
  }
});

test('the app sends a Steam session: key needed, saved apart, claims start, never shown', async (t) => {
  const { fakeSession } = require('./fake-steam');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fgc-srv-'));
  const epic = path.join(dir, 'epic.json');
  fs.copyFileSync(fx('epic.json'), epic);
  const port = 20000 + Math.floor(Math.random() * 1000);
  const key = 'test-pairing-key-0123456789';
  const child = spawn(process.execPath, ['-r', path.join(__dirname, 'mock-fetch.js'), path.join(__dirname, '..', 'server.js')], {
    env: { ...process.env, PORT: String(port), HOST: '127.0.0.1', DATA_DIR: path.join(dir, 'data'), MOCK_EPIC: epic,
      MOCK_STEAM: fx('steam.html'), MOCK_STEAM_APPS: JSON.stringify({ 2379780: 'free' }), CLAIMER_APP_KEY: key,
      STEAM_LOGIN_SECURE: '', TZ: 'Asia/Manila' },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let out = '';
  child.stdout.on('data', (d) => (out += d));
  child.stderr.on('data', (d) => (out += d));
  t.after(() => child.kill());
  const base = `http://127.0.0.1:${port}`;
  await waitFor(async () => (await fetch(`${base}/api/games`).then((r) => r.json())).checkedAt);
  const off = await fetch(`${base}/api/games`).then((r) => r.json());
  assert.equal(off.steamAutoClaim.session.status, 'off');

  const value = fakeSession();
  const secret = value.split('%7C%7C')[1];
  const post = (body, k = key) => fetch(`${base}/api/steam-session`, {
    method: 'POST', headers: { 'Content-Type': 'application/json', ...(k ? { Authorization: `Bearer ${k}` } : {}) }, body: JSON.stringify(body),
  });
  assert.equal((await post({ steamLoginSecure: value }, null)).status, 401);
  assert.equal((await post({ steamLoginSecure: value }, 'wrong-key-wrong-key')).status, 401);
  assert.equal((await post({ steamLoginSecure: 'nope' })).status, 400);
  assert.equal((await post({ steamLoginSecure: fakeSession(Math.floor(Date.now() / 1000) - 5) })).status, 400);
  const ok = await post({ steamLoginSecure: `steamLoginSecure=${value}` });
  assert.equal(ok.status, 200);
  const okBody = await ok.json();
  assert.equal(okBody.autoClaim, 'on');
  assert.ok(!JSON.stringify(okBody).includes(secret));

  const games = await waitFor(async () => {
    const j = await fetch(`${base}/api/games`).then((r) => r.json());
    const g = j.steamAutoClaim.games['steam:app/2379780'];
    return g && g.status === 'claimed' ? j : null;
  });
  assert.equal(games.steamAutoClaim.session.source, 'app');
  const page = await fetch(`${base}/`).then((x) => x.text());
  assert.match(page, /sent from the app/);
  const file = path.join(dir, 'data', 'steam-session.json');
  assert.equal(fs.statSync(file).mode & 0o777, 0o600);
  const state = fs.readFileSync(path.join(dir, 'data', 'state.json'), 'utf8');
  for (const [where, text] of [['log', out], ['page', page], ['json', JSON.stringify(games)], ['state', state]]) {
    assert.ok(!text.includes(secret), `session shows in the ${where}`);
    assert.ok(!text.includes(key), `key shows in the ${where}`);
  }

  // Forget it from the app.
  const del = await fetch(`${base}/api/steam-session`, { method: 'DELETE', headers: { Authorization: `Bearer ${key}` } });
  assert.equal(del.status, 200);
  assert.ok(!fs.existsSync(file));

  // Wrong keys lock the address for a while, the right one included.
  for (let i = 0; i < 4; i++) await post({ steamLoginSecure: value }, `bad-key-number-${i}-xxxxx`);
  assert.equal((await post({ steamLoginSecure: value })).status, 429);
});

test('without CLAIMER_APP_KEY the app cannot send a session', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fgc-srv-'));
  const port = 21000 + Math.floor(Math.random() * 1000);
  const child = spawn(process.execPath, ['-r', path.join(__dirname, 'mock-fetch.js'), path.join(__dirname, '..', 'server.js')], {
    env: { ...process.env, PORT: String(port), HOST: '127.0.0.1', DATA_DIR: path.join(dir, 'data'), MOCK_EPIC: path.join(dir, 'none'),
      MOCK_STEAM: path.join(dir, 'none'), CLAIMER_APP_KEY: '' },
    stdio: 'ignore',
  });
  t.after(() => child.kill());
  const base = `http://127.0.0.1:${port}`;
  await waitFor(async () => (await fetch(`${base}/healthz`)).ok);
  const r = await fetch(`${base}/api/steam-session`, { method: 'POST', headers: { Authorization: 'Bearer anything-anything-anything' }, body: '{}' });
  assert.equal(r.status, 404);
  assert.ok(!fs.existsSync(path.join(dir, 'data', 'steam-session.json')));
});
