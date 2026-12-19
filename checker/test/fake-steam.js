// Test helper: a fake store.steampowered.com for the signed-in claim requests. Serves
// fixtures/steam-app-<name>.html for /app/<id>/ by the map given, keeps an owned list that
// grows when a free license is posted, and records every request (with its headers).
'use strict';
const fs = require('fs');
const path = require('path');

function fakeJwt(expSeconds) {
  const b = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
  return `${b({ typ: 'JWT', alg: 'EdDSA' })}.${b({ iss: 'steam', sub: '76561198000000000', aud: ['web'], exp: expSeconds })}.c2lnbmF0dXJl`;
}

function fakeSession(expSeconds = Math.floor(Date.now() / 1000) + 86400) {
  return `76561198000000000%7C%7C${fakeJwt(expSeconds)}`;
}

function fakeSteam({ apps = {}, owned = [], loginAfter = Infinity } = {}) {
  const calls = [];
  const ownedApps = new Set(owned);
  const ownedPkgs = new Set();
  let pages = 0;
  const fetch = async (url, opts = {}) => {
    const u = new URL(String(url));
    calls.push({ url: u.toString(), method: opts.method || 'GET', headers: opts.headers || {}, body: opts.body });
    if (u.origin !== 'https://store.steampowered.com') throw new Error(`unexpected host ${u.origin}`);
    if (u.pathname === '/dynamicstore/userdata/') {
      return new Response(JSON.stringify({ rgOwnedApps: [...ownedApps], rgOwnedPackages: [...ownedPkgs] }), { status: 200 });
    }
    const app = u.pathname.match(/^\/app\/(\d+)\/$/);
    if (app && (opts.method || 'GET') === 'GET') {
      if (++pages > loginAfter) return new Response('', { status: 302, headers: { location: '/login/?redir=app' } });
      const name = apps[app[1]];
      if (name === 'agecheck') return new Response('', { status: 302, headers: { location: `/agecheck/app/${app[1]}/` } });
      if (!name) return new Response('not found', { status: 404 });
      const html = fs.readFileSync(path.join(__dirname, 'fixtures', `steam-app-${name}.html`), 'utf8');
      return new Response(html, { status: 200, headers: { 'set-cookie': 'browserid=1; path=/' } });
    }
    const lic = u.pathname.match(/^\/freelicense\/addfreelicense\/(\d+)$/);
    if (lic && opts.method === 'POST') {
      ownedPkgs.add(parseInt(lic[1], 10));
      for (const [id, name] of Object.entries(apps)) if (name === 'free') ownedApps.add(parseInt(id, 10));
      return new Response('[]', { status: 200 });
    }
    return new Response('nope', { status: 404 });
  };
  return { fetch, calls, ownedApps };
}

module.exports = { fakeSteam, fakeSession, fakeJwt };
