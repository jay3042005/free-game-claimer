// Runs the app's claim scripts on mock store pages in jsdom.
// npm install jsdom && node tool/claim_scripts_check.js
const fs = require('fs');
const path = require('path');
const { JSDOM } = require('jsdom');
const root = path.join(__dirname, '..');
const dart = fs.readFileSync(path.join(root, 'lib', 'claim', 'scripts.dart'), 'utf8');
const grab = (name) => dart.split(`const ${name} = r'''`)[1].split("''';")[0];
const epicJs = fs.readFileSync(path.join(root, 'assets', 'js', 'epic_core.js'), 'utf8') + '\n' + grab('epicClaimDriverJs');
const steamJs = `window.__fgcSteamLogin = ${grab('_steamLoginFn')};\n${grab('_steamClaimBody')}`;

function run(html, js, url, setup, timeoutMs = 25000) {
  return new Promise((resolve) => {
    const dom = new JSDOM(html, { runScripts: 'outside-only', url, pretendToBeVisual: true });
    const w = dom.window;
    Object.defineProperty(w.HTMLElement.prototype, 'innerText', { get() { return this.textContent; } });
    const msgs = [];
    w.flutter_inappwebview = { callHandler: (_n, m) => { msgs.push(m); if (m.type === 'result') resolve({ msgs, w }); } };
    if (setup) setup(w);
    w.eval(js);
    setTimeout(() => resolve({ msgs: [...msgs, { type: 'result', outcome: 'TEST-TIMEOUT' }], w }), timeoutMs);
  });
}

const EPIC_URL = 'https://store.epicgames.com/en-US/p/test?lang=en-US';
const epicPage = (loggedIn, button) => `<html><head><title>Test</title></head><body>
  <egs-navigation isloggedin="${loggedIn}"></egs-navigation>
  <aside><button data-testid="purchase-cta-button">${button}</button></aside><div id="modal"></div></body></html>`;

// Epic's checkout renders in a same-origin iframe at /purchase.
function epicCheckout(w, { deviceModal = false, euConsent = false, orderLabel = 'Add to library', total = '$0.00' } = {}) {
  const doc = w.document;
  const clicks = [];
  w.__clicks = clicks;
  doc.querySelector('[data-testid="purchase-cta-button"]').addEventListener('click', () => {
    const modal = doc.getElementById('modal');
    const showOrder = () => {
      const frame = doc.createElement('iframe');
      modal.innerHTML = '';
      modal.appendChild(frame);
      const fdom = new JSDOM(`<html><body><div class="summary"><div><span>Total</span><span>${total}</span></div></div>
        <button aria-haspopup="true">menu</button><button id="order">${orderLabel}</button></body></html>`,
        { url: 'https://store.epicgames.com/purchase?offers=1' });
      Object.defineProperty(fdom.window.HTMLElement.prototype, 'innerText', { get() { return this.textContent; } });
      Object.defineProperty(frame, 'contentDocument', { get: () => fdom.window.document });
      const fdoc = fdom.window.document;
      fdoc.getElementById('order').addEventListener('click', () => {
        clicks.push(orderLabel);
        const done = () => { fdoc.body.innerHTML = '<div>Thanks for your order!</div>'; };
        if (euConsent) {
          fdoc.body.innerHTML = '<div role="dialog">Right of withdrawal <button id="ok">I Accept</button></div>';
          fdoc.getElementById('ok').addEventListener('click', () => { clicks.push('I Accept'); setTimeout(done, 300); });
        } else setTimeout(done, 300);
      });
    };
    if (deviceModal) {
      modal.innerHTML = '<div role="dialog">Device not supported <button>Continue</button></div>';
      modal.querySelector('button').addEventListener('click', () => setTimeout(showOrder, 200));
    } else setTimeout(showOrder, 200);
  });
}

const STEAM_URL = 'https://store.steampowered.com/app/123/Test/';
const steamPage = (signedIn, owned, { configOnly = false } = {}) => `<html><body>
  <div id="application_config" data-userinfo='${JSON.stringify({ logged_in: signedIn, country_code: 'PH' })}'></div>
  ${configOnly ? '' : `<div id="global_actions">${signedIn ? '<div id="account_pulldown">me</div>' : '<a href="/login">sign in</a>'}</div>`}
  ${owned ? '<div class="game_area_already_owned">In library</div>' : ''}
  <div class="game_area_purchase_game"><div class="game_purchase_action_bg">
    <div class="discount_pct">-100%</div>
    <div class="btn_addtocart"><a href="javascript:addToCart( 123 );">Add to Account</a></div>
  </div>
  <form name="add_to_cart_123" action="https://store.steampowered.com/freelicense/addfreelicense/123" method="POST">
    <input type="hidden" name="action" value="add_to_cart"><input type="hidden" name="sessionid" value="abc"></form>
  </div></body></html>`;

function steamFetch(answer) {
  return (w) => {
    w.__posts = [];
    w.fetch = async (url, opts) => {
      w.__posts.push({ url, body: String(opts.body) });
      return answer;
    };
    w.URLSearchParams = URLSearchParams;
  };
}

(async () => {
  const cases = [
    ['Epic: free order in the checkout frame', epicPage(true, 'Get'), epicJs, EPIC_URL, (w) => epicCheckout(w), 'claimed',
      (w) => JSON.stringify(w.__clicks) === '["Add to library"]'],
    ['Epic: device modal + EU consent', epicPage(true, 'Get'), epicJs, EPIC_URL, (w) => epicCheckout(w, { deviceModal: true, euConsent: true }), 'claimed',
      (w) => JSON.stringify(w.__clicks) === '["Add to library","I Accept"]'],
    ['Epic: translated page (German)', epicPage(true, 'Holen'), epicJs, EPIC_URL, (w) => epicCheckout(w, { orderLabel: 'Zur Bibliothek hinzufügen' }), 'claimed'],
    ['Epic: paid checkout is never clicked', epicPage(true, 'Get'), epicJs, EPIC_URL, (w) => epicCheckout(w, { orderLabel: 'Place Order', total: '$19.99' }), 'notFree',
      (w) => w.__clicks.length === 0, 70000],
    ['Epic: "Buy Now" page is not free', epicPage(true, 'Buy Now'), epicJs, EPIC_URL, null, 'notFree'],
    ['Epic: already owned', epicPage(true, 'In Library'), epicJs, EPIC_URL, null, 'owned'],
    ['Epic: signed out', epicPage(false, 'Get'), epicJs, EPIC_URL, null, 'signedOut'],
    ['Steam: free license sent', steamPage(true, false), steamJs, STEAM_URL, steamFetch({ ok: true, redirected: false, url: 'x' }), 'claimed',
      (w) => w.__posts.length === 1 && w.__posts[0].url.endsWith('/freelicense/addfreelicense/123') && w.__posts[0].body.includes('sessionid=abc')],
    ['Steam: signed in, phone layout (no header)', steamPage(true, false, { configOnly: true }), steamJs, STEAM_URL, steamFetch({ ok: true, redirected: false, url: 'x' }), 'claimed'],
    ['Steam: session ended mid-claim', steamPage(true, false), steamJs, STEAM_URL, steamFetch({ ok: true, redirected: true, url: 'https://store.steampowered.com/login/?redir=x' }), 'signedOut'],
    ['Steam: owned', steamPage(true, true), steamJs, STEAM_URL, steamFetch({ ok: true }), 'owned'],
    ['Steam: signed out', steamPage(false, false), steamJs, STEAM_URL, steamFetch({ ok: true }), 'signedOut'],
  ];
  let failed = 0;
  for (const [name, html, js, url, setup, want, extra, timeout] of cases) {
    const { msgs, w } = await run(html, js, url, setup, timeout);
    const got = msgs.find((m) => m.type === 'result');
    const ok = got.outcome === want && (!extra || extra(w));
    if (!ok) failed++;
    console.log(`${ok ? 'PASS' : 'FAIL'} ${name}: ${got.outcome}${got.detail ? ` (${got.detail})` : ''}  steps: ${msgs.filter((m) => m.type !== 'result').map((m) => m.text).join(' > ')}`);
  }
  console.log(failed ? `${failed} failed` : 'all passed');
  process.exit(failed ? 1 : 0);
})();
