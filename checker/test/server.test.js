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
