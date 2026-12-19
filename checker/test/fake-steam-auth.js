// Test helper: a fake api.steampowered.com IAuthenticationService for the QR sign-in.
// BeginAuthSessionViaQR hands out a challenge, PollAuthSessionStatus approves it after
// `approveAfter` polls, and GenerateAccessTokenForApp makes sessions ('ok'), or refuses
// ('denied', Steam's AccessDenied), or is down ('down'). Records every call's method.
'use strict';
const { encode, decode } = require('../steam-signin');

const STEAMID = '76561198000000000';
function jwt(aud, expSeconds) {
  const b = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
  return `${b({ typ: 'JWT', alg: 'EdDSA' })}.${b({ iss: 'r:1', sub: STEAMID, aud, exp: expSeconds })}.c2lnbmF0dXJl`;
}
const now = () => Math.floor(Date.now() / 1000);
const refreshToken = (days = 200) => jwt(['client', 'mobile', 'renew', 'derive'], now() + days * 86400);
const accessToken = () => jwt(['client', 'mobile', 'web'], now() + 86400);

function fakeSteamAuth({ approveAfter = 2, generate = 'ok', interval = 0.1, newRefresh = false } = {}) {
  const calls = [];
  let polls = 0;
  const reply = (fields, eresult = 1) => new Response(encode(fields), { status: 200, headers: { 'x-eresult': String(eresult) } });
  const fetch = async (url, opts = {}) => {
    const u = new URL(String(url));
    const method = (u.pathname.match(/^\/IAuthenticationService\/(\w+)\/v1\/$/) || [])[1];
    const raw = opts.body && typeof opts.body.get === 'function' ? opts.body.get('input_protobuf_encoded') : null;
    const req = raw ? decode(Buffer.from(String(raw), 'base64')) : {};
    calls.push({ method, headers: opts.headers || {}, req });
    if (u.origin !== 'https://api.steampowered.com' || opts.method !== 'POST' || !method) return new Response('nope', { status: 404 });
    if (method === 'BeginAuthSessionViaQR') {
      const f = Buffer.alloc(4); f.writeFloatLE(interval);
      return new Response(Buffer.concat([encode([[1, 'varint', 1234567890123n], [2, 'string', 'https://s.team/q/1/1234567890123'], [3, 'bytes', Buffer.from('req-id')]]), Buffer.from([0x25]), f]), { status: 200, headers: { 'x-eresult': '1' } });
    }
    if (method === 'PollAuthSessionStatus') {
      polls++;
      if (polls === 1) return reply([[5, 'varint', 1]]);
      if (polls < approveAfter) return reply([]);
      return reply([[3, 'string', refreshToken()], [4, 'string', accessToken()], [6, 'string', 'someone']]);
    }
    if (method === 'GenerateAccessTokenForApp') {
      if (generate === 'denied') return reply([], 15);
      if (generate === 'down') return new Response('down', { status: 503 });
      return reply([[1, 'string', accessToken()], ...(newRefresh ? [[2, 'string', refreshToken(300)]] : [])]);
    }
    return new Response('nope', { status: 404 });
  };
  return { fetch, calls };
}

module.exports = { fakeSteamAuth, refreshToken, accessToken, STEAMID };
