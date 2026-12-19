// SPDX-License-Identifier: GPL-3.0-or-later
// Optional notifications. Nothing is sent unless one of these is set:
//   NTFY_URL            an ntfy topic URL (ntfy.sh or your own ntfy server)
//   DISCORD_WEBHOOK_URL a Discord channel webhook
//   WEBHOOK_URL         any URL that takes a JSON POST of the new games

'use strict';

const STORE = { epic: 'Epic Games', steam: 'Steam' };

function fmtDate(iso) {
  if (!iso) return '';
  return new Date(iso).toLocaleString('en-US', {
    month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', timeZone: process.env.TZ || 'UTC', timeZoneName: 'short',
  });
}

function line(e) {
  if (e.type === 'steam-session') {
    return `Steam auto-claim stopped: ${e.message}. Sign in to Steam in the app and tap Send to Homedroid.`;
  }
  const g = e.game;
  if (e.type === 'claimed') return `Added to your Steam account: ${g.title}`;
  if (e.type === 'upcoming') {
    return `Coming free on ${STORE[g.store]}: ${g.title}${g.startDate ? ` (from ${fmtDate(g.startDate)})` : ''}`;
  }
  return `Free now on ${STORE[g.store]}: ${g.title}${g.endDate ? ` (until ${fmtDate(g.endDate)})` : ''}`;
}

async function post(url, body, headers) {
  const res = await fetch(url, { method: 'POST', body, headers, signal: AbortSignal.timeout(15000) });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
}

/** Sends [events] to every channel that's configured; returns the errors, if any. */
async function notify(events, env = process.env) {
  if (!events.length) return [];
  const errors = [];
  const text = events.map(line).join('\n');
  const jobs = [];
  if (env.NTFY_URL) {
    for (const e of events) {
      const title = { upcoming: 'Free game coming', claimed: 'Steam game added', 'steam-session': 'Steam auto-claim stopped' }[e.type] || 'New free game';
      jobs.push(['ntfy', post(env.NTFY_URL, line(e), {
        Title: title,
        Tags: e.type === 'steam-session' ? 'warning' : 'video_game',
        ...(e.game && e.game.link ? { Click: e.game.link } : {}),
        ...(e.game && e.game.img ? { Attach: e.game.img } : {}),
      })]);
    }
  }
  if (env.DISCORD_WEBHOOK_URL) {
    const content = events.map((e) => (e.game && e.game.link ? `${line(e)}\n<${e.game.link}>` : line(e))).join('\n').slice(0, 1900);
    jobs.push(['discord', post(env.DISCORD_WEBHOOK_URL, JSON.stringify({ content }), { 'Content-Type': 'application/json' })]);
  }
  if (env.WEBHOOK_URL) {
    jobs.push(['webhook', post(env.WEBHOOK_URL, JSON.stringify({ text, events }), { 'Content-Type': 'application/json' })]);
  }
  const results = await Promise.allSettled(jobs.map(([, job]) => job));
  results.forEach((r, i) => {
    if (r.status === 'rejected') errors.push(`${jobs[i][0]}: ${r.reason && r.reason.message}`);
  });
  return errors;
}

module.exports = { notify, line, fmtDate };
