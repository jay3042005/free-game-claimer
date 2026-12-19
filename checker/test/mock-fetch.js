// Test helper, preloaded with -r: answers Epic's and Steam's URLs from files named in
// MOCK_EPIC / MOCK_STEAM (read on every call), and passes everything else to the real fetch.
'use strict';
const fs = require('fs');
const realFetch = global.fetch;
global.fetch = async (url, opts) => {
  const u = String(url);
  const file = u.includes('epicgames.com') ? process.env.MOCK_EPIC : u.includes('steampowered.com') ? process.env.MOCK_STEAM : null;
  if (!file) return realFetch(url, opts);
  if (!fs.existsSync(file)) return new Response('down', { status: 503 });
  return new Response(fs.readFileSync(file, 'utf8'), { status: 200 });
};
