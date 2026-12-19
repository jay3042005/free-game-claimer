'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { readSession, findFreeLicense, readSignedIn, runSteamClaims, appIdOf } = require('../steam-claim');
const { emptyState } = require('../checker');
const { fakeSteam, fakeSession, fakeJwt } = require('./fake-steam');

const fx = (f) => fs.readFileSync(path.join(__dirname, 'fixtures', f), 'utf8');
const game = (id, extra = {}) => ({ key: `steam:app/${id}`, store: 'steam', title: `Game ${id}`, link: `https://store.steampowered.com/app/${id}/Game_${id}/`, img: '', future: false, ...extra });
const stateWith = (...games) => Object.assign(emptyState(), { current: games });

test('session value: pasted forms, expiry from the token, bad values', () => {
  const exp = 1893456000;
  const jwt = fakeJwt(exp);
  for (const raw of [`76561198000000000%7C%7C${jwt}`, `76561198000000000||${jwt}`, ` steamLoginSecure=76561198000000000%7C%7C${jwt}; path=/ `, `"76561198000000000%7C%7C${jwt}"`]) {
    const s = readSession(raw);
    assert.equal(s.cookie, `76561198000000000%7C%7C${jwt}`);
    assert.equal(s.expiresAt, new Date(exp * 1000).toISOString());
  }
  assert.deepEqual(readSession(''), { off: true });
  assert.deepEqual(readSession(undefined), { off: true });
  const bad = readSession('hunter2-not-a-token');
  assert.ok(bad.error);
  assert.ok(!bad.error.includes('hunter2'));
});

test('free-license form: only a -100% option that posts to /freelicense/', () => {
  const free = findFreeLicense(fx('steam-app-free.html'));
  assert.equal(free.kind, 'form');
  assert.equal(free.subId, '222');
  assert.equal(free.action, 'https://store.steampowered.com/freelicense/addfreelicense/222');
  assert.deepEqual(free.fields, [['action', 'add_to_cart'], ['sessionid', 'abc123def456'], ['subid', '222']]);
  assert.equal(findFreeLicense(fx('steam-app-priced.html')).kind, 'not-free');
  const trick = findFreeLicense(fx('steam-app-trick.html'));
  assert.equal(trick.kind, 'not-free');
  assert.match(trick.detail, /free-license/);
  assert.equal(findFreeLicense(fx('steam-app-owned.html')).kind, 'owned');
});

test('signed-in state from the page', () => {
  assert.equal(readSignedIn(fx('steam-app-free.html')), true);
  assert.equal(readSignedIn(fx('steam-app-signedout.html')), false);
  assert.equal(readSignedIn('<html></html>'), null);
});

test('app id only from a store.steampowered.com/app/ link', () => {
  assert.equal(appIdOf(game(10)), 10);
  assert.equal(appIdOf({ link: 'https://store.steampowered.com/sub/55/' }), null);
  assert.equal(appIdOf({ link: 'https://evil.example/app/10/' }), null);
});

test('off without a session value: no request at all', async () => {
  const steam = fakeSteam({ apps: { 10: 'free' } });
  const s = stateWith(game(10));
  assert.deepEqual(await runSteamClaims(s, { value: '', fetch: steam.fetch, pause: 0 }), []);
  assert.equal(s.steamClaim.session.status, 'off');
  assert.equal(steam.calls.length, 0);
});

test('claims a free game, skips priced, owned, age-checked and Epic games, and never posts to a cart', async () => {
  const steam = fakeSteam({ apps: { 10: 'free', 20: 'priced', 30: 'owned', 40: 'agecheck', 50: 'trick' }, owned: [60] });
  const s = stateWith(game(10), game(20), game(30), game(40), game(50), game(60),
    { key: 'epic:p/x', store: 'epic', title: 'Epic game', link: 'https://store.epicgames.com/en-US/p/x', future: false },
    game(70, { future: true }));
  const value = fakeSession();
  const notices = await runSteamClaims(s, { value, fetch: steam.fetch, pause: 0 });
  const st = Object.fromEntries(Object.entries(s.steamClaim.games).map(([k, r]) => [k, r.status]));
  assert.deepEqual(st, {
    'steam:app/10': 'claimed', 'steam:app/20': 'not-free', 'steam:app/30': 'owned',
    'steam:app/40': 'age-check', 'steam:app/50': 'not-free', 'steam:app/60': 'owned',
  });
  assert.deepEqual(notices.map((n) => [n.kind, n.game && n.game.title]), [['claimed', 'Game 10']]);
  const posts = steam.calls.filter((c) => c.method === 'POST');
  assert.equal(posts.length, 1);
  assert.equal(posts[0].url, 'https://store.steampowered.com/freelicense/addfreelicense/222');
  assert.equal(posts[0].body, 'action=add_to_cart&sessionid=abc123def456&subid=222');
  assert.match(posts[0].headers.Cookie, /sessionid=abc123def456/);
  // The session only ever goes to the Steam store.
  for (const c of steam.calls) {
    assert.ok(c.url.startsWith('https://store.steampowered.com/'));
    assert.ok(c.headers.Cookie.includes(`steamLoginSecure=${value}`));
  }
  assert.ok(!JSON.stringify(s).includes(value.split('%7C%7C')[1]));
  assert.equal(s.steamClaim.session.status, 'ok');

  // Next run: nothing left to do, no new requests to game pages or the form.
  const before = steam.calls.length;
  assert.deepEqual(await runSteamClaims(s, { value, fetch: steam.fetch, pause: 0 }), []);
  assert.ok(steam.calls.slice(before).every((c) => c.url.includes('/dynamicstore/userdata/')));
});

test('an expired session claims nothing and asks once for a new one', async () => {
  const steam = fakeSteam({ apps: { 10: 'free' } });
  const s = stateWith(game(10));
  const value = fakeSession(Math.floor(Date.now() / 1000) - 60);
  const n1 = await runSteamClaims(s, { value, fetch: steam.fetch, pause: 0 });
  assert.deepEqual(n1.map((n) => [n.kind, n.status]), [['session', 'expired']]);
  assert.equal(steam.calls.length, 0);
  const n2 = await runSteamClaims(s, { value, fetch: steam.fetch, pause: 0 });
  assert.deepEqual(n2, []);
  // A fresh value turns it back on.
  await runSteamClaims(s, { value: fakeSession(), fetch: steam.fetch, pause: 0 });
  assert.equal(s.steamClaim.session.status, 'ok');
  assert.equal(s.steamClaim.games['steam:app/10'].status, 'claimed');
});

test('Steam signing the session out stops the run and is reported once', async () => {
  const steam = fakeSteam({ apps: { 10: 'free', 11: 'free' }, loginAfter: 0 });
  const s = stateWith(game(10), game(11));
  const n = await runSteamClaims(s, { value: fakeSession(), fetch: steam.fetch, pause: 0 });
  assert.deepEqual(n.map((x) => [x.kind, x.status]), [['session', 'signed-out']]);
  assert.equal(steam.calls.filter((c) => c.url.includes('/app/')).length, 1);
  assert.equal(steam.calls.filter((c) => c.method === 'POST').length, 0);
  assert.deepEqual(s.steamClaim.games, {});
});

test('a page that says signed out counts as signed out', async () => {
  const steam = fakeSteam({ apps: { 10: 'signedout' } });
  const s = stateWith(game(10));
  await runSteamClaims(s, { value: fakeSession(), fetch: steam.fetch, pause: 0 });
  assert.equal(s.steamClaim.session.status, 'signed-out');
  assert.equal(steam.calls.filter((c) => c.method === 'POST').length, 0);
});

test('network errors are retried at most 3 times', async () => {
  const s = stateWith(game(10));
  const failing = async (url) => {
    if (String(url).includes('userdata')) return new Response('{}', { status: 500 });
    throw new TypeError('fetch failed');
  };
  for (let i = 0; i < 5; i++) await runSteamClaims(s, { value: fakeSession(), fetch: failing, pause: 0 });
  const r = s.steamClaim.games['steam:app/10'];
  assert.equal(r.status, 'error');
  assert.equal(r.attempts, 3);
});
