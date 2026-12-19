'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { parseEpicPromotions, parseSteamFreeGames, epicApiUrl, steamSearchUrl } = require('../stores');

const fx = (f) => fs.readFileSync(path.join(__dirname, 'fixtures', f), 'utf8');

test('Epic: splits free now from coming free, skips plain discounts', () => {
  const games = parseEpicPromotions(fx('epic.json'));
  assert.deepEqual(games.filter((g) => !g.future).map((g) => g.title), ['Cardpocalypse Standard Edition', 'Mystery Game']);
  assert.deepEqual(games.filter((g) => g.future).map((g) => g.title), ['Breathedge']);
});

test('Epic: link from the page slug, wide image, dates and key', () => {
  const [g] = parseEpicPromotions(fx('epic.json'));
  assert.equal(g.link, 'https://store.epicgames.com/en-US/p/cardpocalypse');
  assert.equal(g.img, 'https://cdn1.epicgames.com/wide.jpg');
  assert.equal(g.endDate, '2026-12-25T16:00:00.000Z');
  assert.equal(g.key, 'epic:p/cardpocalypse');
  const next = parseEpicPromotions(fx('epic.json')).find((x) => x.future);
  assert.equal(next.link, 'https://store.epicgames.com/en-US/p/breathedge-abc');
  assert.equal(next.startDate, '2026-12-25T16:00:00.000Z');
});

test('Epic: no slug falls back to the free-games hub; bundles use /bundle/', () => {
  const games = parseEpicPromotions(fx('epic.json'));
  const mystery = games.find((g) => g.title === 'Mystery Game');
  assert.equal(mystery.link, 'https://store.epicgames.com/en-US/free-games');
  assert.equal(mystery.key, 'epic:Mystery Game');
  const data = JSON.parse(fx('epic.json'));
  data.data.Catalog.searchStore.elements[0].categories = [{ path: 'bundles' }];
  assert.match(parseEpicPromotions(data)[0].link, /\/bundle\/cardpocalypse$/);
});

test('Epic: an answer without the list is an error', () => {
  assert.throws(() => parseEpicPromotions('{"data":{}}'), /without its game list/);
});

test('Steam: reads free rows, drops priced ones, cleans links and entities', () => {
  const games = parseSteamFreeGames(fx('steam.html'));
  assert.deepEqual(games.map((g) => g.title), ['Rock & Roll Racer™ – Deluxe', 'Starter Pack']);
  assert.equal(games[0].link, 'https://store.steampowered.com/app/2379780/Some_Free_Game/');
  assert.equal(games[0].key, 'steam:app/2379780');
  assert.match(games[0].img, /^https:\/\/shared\.akamai\.steamstatic\.com\//);
  assert.equal(games[1].key, 'steam:sub/55555');
  assert.equal(games[1].img, 'https://store.steampowered.com/public/images/sub55555.jpg');
});

test('Steam: empty list is no games; a page without the list is an error', () => {
  assert.deepEqual(parseSteamFreeGames('<div id="search_result_container"><div id="search_resultsRows"></div></div>'), []);
  assert.throws(() => parseSteamFreeGames('<html>Access denied</html>'), /no result list/);
});

test('optional country settings go into the URLs', () => {
  assert.equal(new URL(epicApiUrl('PH')).searchParams.get('country'), 'PH');
  assert.equal(new URL(epicApiUrl()).searchParams.get('country'), null);
  assert.equal(new URL(steamSearchUrl('ph')).searchParams.get('cc'), 'ph');
});
