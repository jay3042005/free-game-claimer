// SPDX-License-Identifier: GPL-3.0-or-later
// Remembers which free games it has seen and works out what's new on each check.

'use strict';

const fs = require('fs');
const path = require('path');

const HISTORY_LIMIT = 200;

function emptyState() {
  return { version: 1, initialized: false, initStores: {}, seen: {}, current: [], history: [], lastCheck: null, errors: {} };
}

function loadState(file) {
  try {
    const s = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (s && s.version === 1 && s.seen && typeof s.seen === 'object') return { ...emptyState(), ...s };
  } catch (e) {
    if (e.code !== 'ENOENT') console.error(`Couldn't read ${file}, starting fresh: ${e.message}`);
  }
  return emptyState();
}

function saveState(file, state) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(state, null, 2));
  fs.renameSync(tmp, file);
}

/**
 * Merges one check's results into [state] and returns the events it found: a game first seen
 * free now ("free"), or first seen as Epic's coming free game ("upcoming"). A store whose check
 * failed keeps its last list. Mutates and returns state; events are also added to its history.
 */
function applyCheck(state, results, now = new Date()) {
  const at = now.toISOString();
  const events = [];
  const stores = Object.keys(results);
  const kept = state.current.filter((g) => !stores.includes(g.store) || results[g.store].error);
  const fresh = [];
  for (const store of stores) {
    const r = results[store];
    if (r.error) {
      state.errors[store] = { at, message: String(r.error) };
      continue;
    }
    delete state.errors[store];
    fresh.push(...r.games);
  }
  // A store's first good check only notes what's there, so a new install (or one whose
  // store was down at first) doesn't announce every game already free.
  const firstRunStores = new Set(stores.filter((s) => !results[s].error && !state.initStores[s]));
  for (const g of fresh) {
    const firstRun = firstRunStores.has(g.store);
    const seen = state.seen[g.key] || { firstSeen: at };
    const phase = g.future ? 'upcoming' : 'free';
    const flag = g.future ? 'sawUpcoming' : 'sawFree';
    if (!seen[flag]) {
      seen[flag] = at;
      events.push({ type: phase, at, firstRun, game: g });
    }
    Object.assign(seen, { title: g.title, store: g.store, link: g.link, lastSeen: at });
    state.seen[g.key] = seen;
  }
  state.current = [...kept, ...fresh];
  state.lastCheck = at;
  state.initialized = true;
  for (const s of firstRunStores) state.initStores[s] = true;
  state.history = [...events.slice().reverse(), ...state.history].slice(0, HISTORY_LIMIT);
  // Forget games not seen for 120 days, so the file doesn't grow forever.
  const cutoff = now.getTime() - 120 * 864e5;
  for (const [k, v] of Object.entries(state.seen)) if (Date.parse(v.lastSeen) < cutoff) delete state.seen[k];
  return events;
}

/**
 * When to check next: after [intervalMs], or 2 minutes after the nearest Epic promotion
 * starts or ends if that comes sooner. 15 minutes after a failed check.
 */
function nextCheckDelay(state, intervalMs, now = Date.now()) {
  if (Object.keys(state.errors).length) return Math.min(intervalMs, 15 * 60e3);
  let delay = intervalMs;
  for (const g of state.current) {
    for (const d of [g.startDate, g.endDate]) {
      const t = d ? Date.parse(d) + 2 * 60e3 - now : NaN;
      if (t > 60e3 && t < delay) delay = t;
    }
  }
  return delay;
}

module.exports = { emptyState, loadState, saveState, applyCheck, nextCheckDelay };
