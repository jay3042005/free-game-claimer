// Test helper, preloaded with -r: answers Epic's and Steam's URLs from files named in
// MOCK_EPIC / MOCK_STEAM (read on every call), and passes everything else to the real fetch.
// With MOCK_STEAM_APPS (JSON {appId: fixture name}), Steam's other pages (game pages, the
// free-license form, the owned list) come from the fake Steam in fake-steam.js.
'use strict';
const fs = require('fs');
const { fakeSteam } = require('./fake-steam');
const realFetch = global.fetch;
const fake = process.env.MOCK_STEAM_APPS ? fakeSteam({ apps: JSON.parse(process.env.MOCK_STEAM_APPS) }) : null;
global.fetch = async (url, opts) => {
  const u = String(url);
  if (fake && u.startsWith('https://store.steampowered.com/') && !u.startsWith('https://store.steampowered.com/search/')) {
    return fake.fetch(url, opts);
  }
  const file = u.includes('epicgames.com') ? process.env.MOCK_EPIC : u.includes('steampowered.com') ? process.env.MOCK_STEAM : null;
  if (!file) return realFetch(url, opts);
  if (!fs.existsSync(file)) return new Response('down', { status: 503 });
  return new Response(fs.readFileSync(file, 'utf8'), { status: 200 });
};
