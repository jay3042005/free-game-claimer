// SPDX-License-Identifier: GPL-3.0-or-later
// The status page and the RSS feed.

'use strict';

const { fmtDate, line } = require('./notify');
const { STATUS_TEXT } = require('./steam-claim');

const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const STORE = { epic: 'Epic Games', steam: 'Steam' };

function safeUrl(u) {
  try {
    const p = new URL(u);
    return p.protocol === 'https:' || p.protocol === 'http:' ? p.toString() : '';
  } catch {
    return '';
  }
}

function card(g) {
  const when = g.future
    ? g.startDate ? `Free from ${fmtDate(g.startDate)}` : 'Coming soon'
    : g.endDate ? `Free until ${fmtDate(g.endDate)}` : 'Free now';
  const img = safeUrl(g.img);
  return `<a class="card" href="${esc(safeUrl(g.link))}" target="_blank" rel="noopener noreferrer">
  <div class="thumb">${img ? `<img src="${esc(img)}" alt="" loading="lazy" referrerpolicy="no-referrer">` : ''}</div>
  <div class="meta"><span class="store ${esc(g.store)}">${esc(STORE[g.store] || g.store)}</span>
  <strong>${esc(g.title)}</strong><span class="when">${esc(when)}</span></div></a>`;
}

function section(title, games, empty) {
  return `<section><h2>${esc(title)}</h2>${games.length ? `<div class="grid">${games.map(card).join('')}</div>` : `<p class="empty">${esc(empty)}</p>`}</section>`;
}

const RENEW = 'In the Free Game Claimer app, sign in to Steam again and tap Send to Homedroid, or paste a new steamLoginSecure value into STEAM_LOGIN_SECURE in Homedroid.';
const SESSION_TEXT = {
  expired: `The Steam session has run out. ${RENEW}`,
  'signed-out': `Steam no longer accepts the saved session. ${RENEW}`,
  invalid: "The saved Steam session doesn't look like a steamLoginSecure value. Copy it again.",
};

function steamClaimSection(sc) {
  if (!sc || !sc.session || sc.session.status === 'off') {
    return '<section><h2>Steam auto-claim</h2><p class="empty">Off. Send your Steam session from the Free Game Claimer app, or set STEAM_LOGIN_SECURE in Homedroid, to turn it on.</p></section>';
  }
  const s = sc.session;
  const head = s.status === 'ok'
    ? `<p class="sub">On, with the session ${s.source === 'app' ? `sent from the app${s.receivedAt ? ` ${esc(fmtDate(s.receivedAt))}` : ''}` : 'from the STEAM_LOGIN_SECURE setting'}${s.expiresAt ? `. The Steam session is good until ${esc(fmtDate(s.expiresAt))}` : ''}.</p>`
    : `<div class="err">${esc(SESSION_TEXT[s.status] || s.message || s.status)}</div>`;
  const rows = Object.values(sc.games).sort((a, b) => String(b.at).localeCompare(String(a.at))).slice(0, 20);
  const list = rows.length
    ? `<ul>${rows.map((r) => `<li>${esc(fmtDate(r.at))}: <a href="${esc(safeUrl(r.link))}" target="_blank" rel="noopener noreferrer">${esc(r.title)}</a>: ${esc(STATUS_TEXT[r.status] || r.status)}${r.detail && r.status !== 'age-check' ? ` (${esc(r.detail)})` : ''}</li>`).join('')}</ul>`
    : '<p class="empty">No free Steam games to claim yet.</p>';
  return `<section><h2>Steam auto-claim</h2>${head}${list}</section>`;
}

function renderPage(state, info) {
  const now = state.current.filter((g) => !g.future);
  const next = state.current.filter((g) => g.future);
  const errors = Object.entries(state.errors);
  const recent = state.history.filter((e) => !e.firstRun).slice(0, 15);
  return `<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>Free games</title><link rel="alternate" type="application/rss+xml" title="New free games" href="feed.xml">
<style>
:root{color-scheme:light dark;--bg:#f6f5f2;--fg:#1d1d1b;--mute:#6b6a66;--card:#fff;--line:#e4e2dc;--epic:#2a2a2a;--steam:#1b4d7a}
@media(prefers-color-scheme:dark){:root{--bg:#121212;--fg:#ecebe8;--mute:#9a9893;--card:#1c1c1c;--line:#2b2b2b;--epic:#d9d9d9;--steam:#66a9e0}}
*{box-sizing:border-box}body{margin:0;font:15px/1.45 system-ui,-apple-system,Segoe UI,Roboto,sans-serif;background:var(--bg);color:var(--fg)}
main{max-width:960px;margin:0 auto;padding:28px 18px 48px}h1{font-size:26px;margin:0 0 4px}h2{font-size:16px;margin:28px 0 12px;color:var(--mute);font-weight:600;text-transform:uppercase;letter-spacing:.06em}
.sub{color:var(--mute);margin:0}.grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(210px,1fr));gap:14px}
.card{display:flex;flex-direction:column;background:var(--card);border:1px solid var(--line);border-radius:12px;overflow:hidden;color:inherit;text-decoration:none}
.card:hover{border-color:var(--mute)}.thumb{aspect-ratio:16/9;background:var(--line)}.thumb img{width:100%;height:100%;object-fit:cover;display:block}
.meta{display:flex;flex-direction:column;gap:3px;padding:10px 12px 12px}.store{font-size:12px;font-weight:600}.store.epic{color:var(--epic)}.store.steam{color:var(--steam)}
.when{font-size:13px;color:var(--mute)}.empty{color:var(--mute)}.err{border:1px solid #c0573f;color:#c0573f;border-radius:10px;padding:10px 12px;margin-top:16px}
ul{padding-left:18px}li{margin:4px 0}footer{margin-top:36px;color:var(--mute);font-size:13px}footer a{color:inherit}
form{display:inline}button{font:inherit;padding:6px 12px;border-radius:8px;border:1px solid var(--line);background:var(--card);color:var(--fg);cursor:pointer}
</style></head><body><main>
<h1>Free games</h1>
<p class="sub">Last checked ${esc(state.lastCheck ? fmtDate(state.lastCheck) : 'not yet')}${info.nextCheck ? ` · next check ${esc(fmtDate(info.nextCheck))}` : ''}</p>
${errors.map(([s, e]) => `<div class="err">${esc(STORE[s] || s)} couldn't be checked at ${esc(fmtDate(e.at))}: ${esc(e.message)}. Its last list is shown.</div>`).join('')}
${section('Free to keep now', now, 'Nothing free right now.')}
${section('Coming free on Epic', next, "Epic hasn't announced the next free game yet.")}
${steamClaimSection(state.steamClaim)}
<section><h2>Recently found</h2>${recent.length ? `<ul>${recent.map((e) => `<li>${esc(fmtDate(e.at))}: <a href="${esc(safeUrl(e.game.link))}" target="_blank" rel="noopener noreferrer">${esc(line(e))}</a></li>`).join('')}</ul>` : '<p class="empty">Nothing new since the checker started.</p>'}</section>
<footer><form method="post" action="api/check"><button type="submit">Check now</button></form>
· <a href="api/games">JSON</a> · <a href="feed.xml">RSS</a> · Checks the stores' public listings. Claim Epic games in the Free Game Claimer app.</footer>
</main></body></html>`;
}

function renderFeed(state, baseUrl) {
  const items = state.history.slice(0, 50).map((e) => `<item><title>${esc(line(e))}</title><link>${esc(safeUrl(e.game.link))}</link>
<guid isPermaLink="false">${esc(`${e.game.key}#${e.type}`)}</guid><pubDate>${new Date(e.at).toUTCString()}</pubDate></item>`).join('\n');
  return `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0"><channel><title>New free games</title><link>${esc(baseUrl || '')}</link>
<description>New free-to-keep games on Epic Games and Steam</description>
${items}
</channel></rss>`;
}

module.exports = { renderPage, renderFeed, esc };
