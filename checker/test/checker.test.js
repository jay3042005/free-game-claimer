'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { emptyState, applyCheck, nextCheckDelay, loadState, saveState } = require('../checker');

const g = (key, extra = {}) => ({ key, store: key.split(':')[0], title: key, link: 'https://example.com/' + key, img: '', future: false, startDate: null, endDate: null, ...extra });
const t0 = new Date('2026-12-19T10:00:00Z');

test('first run notes everything as first-run, later runs report only new games', () => {
  const s = emptyState();
  const first = applyCheck(s, { epic: { games: [g('epic:a')] }, steam: { games: [g('steam:1')] } }, t0);
  assert.equal(first.length, 2);
  assert.ok(first.every((e) => e.firstRun));
  const again = applyCheck(s, { epic: { games: [g('epic:a')] }, steam: { games: [g('steam:1'), g('steam:2')] } }, new Date(t0.getTime() + 3600e3));
  assert.deepEqual(again.map((e) => [e.type, e.game.key, e.firstRun]), [['free', 'steam:2', false]]);
  assert.equal(s.current.length, 3);
});

test('an upcoming Epic game is reported again when it turns free', () => {
  const s = emptyState();
  applyCheck(s, { epic: { games: [] } }, t0);
  const up = applyCheck(s, { epic: { games: [g('epic:b', { future: true })] } }, t0);
  assert.deepEqual(up.map((e) => e.type), ['upcoming']);
  const live = applyCheck(s, { epic: { games: [g('epic:b')] } }, t0);
  assert.deepEqual(live.map((e) => e.type), ['free']);
  assert.equal(applyCheck(s, { epic: { games: [g('epic:b')] } }, t0).length, 0);
});

test('a failed store keeps its last list and records the error', () => {
  const s = emptyState();
  applyCheck(s, { epic: { games: [g('epic:a')] }, steam: { games: [g('steam:1')] } }, t0);
  applyCheck(s, { epic: { games: [] }, steam: { error: 'answered HTTP 503' } }, t0);
  assert.deepEqual(s.current.map((x) => x.key), ['steam:1']);
  assert.equal(s.errors.steam.message, 'answered HTTP 503');
  applyCheck(s, { epic: { games: [] }, steam: { games: [] } }, t0);
  assert.deepEqual(s.errors, {});
  assert.equal(s.current.length, 0);
});

test('next check: interval, earlier for an Epic switch, 15 min after an error', () => {
  const s = emptyState();
  const now = t0.getTime();
  assert.equal(nextCheckDelay(s, 3600e3, now), 3600e3);
  s.current = [g('epic:a', { endDate: new Date(now + 20 * 60e3).toISOString() })];
  assert.equal(nextCheckDelay(s, 3600e3, now), 22 * 60e3);
  s.errors.epic = { message: 'x' };
  assert.equal(nextCheckDelay(s, 3600e3, now), 15 * 60e3);
});

test('state survives a save and load; a broken file starts fresh', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fgc-'));
  const file = path.join(dir, 'sub', 'state.json');
  const s = emptyState();
  applyCheck(s, { epic: { games: [g('epic:a')] } }, t0);
  saveState(file, s);
  assert.ok(loadState(file).seen['epic:a']);
  fs.writeFileSync(file, '{oops');
  assert.equal(loadState(file).initialized, false);
});

test('a store that was down at first only notes its games on its first good check', () => {
  const s = emptyState();
  applyCheck(s, { epic: { games: [g('epic:a')] }, steam: { error: 'down' } }, t0);
  const later = applyCheck(s, { epic: { games: [g('epic:a')] }, steam: { games: [g('steam:1')] } }, t0);
  assert.deepEqual(later.map((e) => [e.game.key, e.firstRun]), [['steam:1', true]]);
  const after = applyCheck(s, { epic: { games: [g('epic:a')] }, steam: { games: [g('steam:1'), g('steam:2')] } }, t0);
  assert.deepEqual(after.map((e) => [e.game.key, e.firstRun]), [['steam:2', false]]);
});
