'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { loadReceived, saveReceived, forgetReceived, pickSession, keyMatches, lockout } = require('../session-store');
const { fakeSession } = require('./fake-steam');

const now = Math.floor(Date.now() / 1000);

test('the app session is saved readable by its owner only, and can be forgotten', () => {
  const dir = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'fgc-ss-')), 'data');
  const v = fakeSession();
  saveReceived(dir, v);
  assert.equal(loadReceived(dir).value, v);
  assert.equal(fs.statSync(path.join(dir, 'steam-session.json')).mode & 0o777, 0o600);
  assert.equal(forgetReceived(dir), true);
  assert.equal(loadReceived(dir), null);
  assert.equal(forgetReceived(dir), false);
});

test('picks the session that runs out later; a broken or expired one loses', () => {
  const short = fakeSession(now + 3600);
  const long = fakeSession(now + 86400);
  assert.equal(pickSession(short, { value: long }).source, 'app');
  assert.equal(pickSession(long, { value: short }).source, 'setting');
  assert.equal(pickSession('junk', { value: short }).source, 'app');
  assert.equal(pickSession(fakeSession(now - 10), { value: short }).source, 'app');
  assert.equal(pickSession('', null).value, '');
  assert.equal(pickSession(short, null).source, 'setting');
});

test('app key: off when unset or short, Bearer only, exact match', () => {
  const key = 'a-long-enough-pairing-key';
  assert.equal(keyMatches('', `Bearer ${key}`), 'off');
  assert.equal(keyMatches('short', 'Bearer short'), 'off');
  assert.equal(keyMatches(key, `Bearer ${key}`), true);
  assert.equal(keyMatches(key, key), false);
  assert.equal(keyMatches(key, `Bearer ${key}x`), false);
  assert.equal(keyMatches(key, undefined), false);
});

test('lockout after 5 wrong keys for 15 minutes', () => {
  const l = lockout();
  const t = 1e9;
  for (let i = 0; i < 4; i++) l.fail(t);
  assert.equal(l.locked(t), false);
  l.fail(t);
  assert.equal(l.locked(t + 60e3), true);
  assert.equal(l.locked(t + 16 * 60e3), false);
});
