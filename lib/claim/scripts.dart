// SPDX-License-Identifier: GPL-3.0-or-later
// The claim logic of spin311/epic-free-games-claim's content scripts
// (epic.content.ts, utils/epicClaimStart.ts, utils/epicClaimEnd.ts,
// steam.content.ts, utils/steamFreeLicense.ts, utils/steamAgeCheck.ts),
// ported to scripts injected into an in-app WebView. Epic's page and
// checkout readers run unchanged from assets/js/epic_core.js (the
// extension's own code, bundled). GPL-3.0.
//
// Each script reports back through the handler named [claimHandler]:
//   {type: 'step', text}                      progress for the log
//   {type: 'user', text}                      the user has to act on the page
//   {type: 'result', outcome, detail}         the claim is over
// Outcomes: claimed, owned, signedOut, noButton, unfinished, userCheck,
// notFree, unavailable, refused, requested, error.

import 'package:flutter/services.dart' show rootBundle;

const claimHandler = 'fgc';

String? _epicClaimJs;

/// The extension's Epic readers (assets/js/epic_core.js) and the driver.
Future<String> loadEpicClaimJs() async {
  return _epicClaimJs ??=
      '${await rootBundle.loadString('assets/js/epic_core.js')}\n$epicClaimDriverJs';
}

/// Reads Epic's header: true / false once its web component has hydrated,
/// null before that (loginState.ts readEpicLoginState).
const epicLoginStateJs = r'''
(() => {
  if (/^\/site\//.test(location.pathname)) return null;
  const a = document.querySelector('egs-navigation')?.getAttribute('isloggedin');
  return a == null ? null : a === 'true';
})()
''';

/// Steam: the page's own #application_config says logged_in in its
/// data-userinfo on desktop and mobile layouts alike; the desktop header's
/// #account_pulldown (loginState.ts readSteamLoginState) is the fallback.
/// null: no store page read yet.
const steamLoginStateJs = '($_steamLoginFn)()';

const _steamLoginFn = r'''
() => {
  let fromConfig = null;
  try {
    const raw = document.querySelector('#application_config')?.getAttribute('data-userinfo');
    const info = raw ? JSON.parse(raw) : null;
    if (info && typeof info.logged_in === 'boolean') fromConfig = info.logged_in;
  } catch (e) {}
  const actions = document.querySelector('#global_actions');
  const fromHeader = actions ? !!actions.querySelector('#account_pulldown') : null;
  if (fromConfig === true || fromHeader === true) return true;
  if (fromConfig === false || fromHeader === false) return false;
  return null;
}
''';

/// The driver for Epic's claim, run after assets/js/epic_core.js (which
/// defines FGCEPIC). A port of epic.content.ts runClaim/completePurchase:
/// only Epic's free-order label ("Add to library") is clicked, read again
/// right before the click; a paid order's button or a non-zero Total is
/// never clicked and ends the claim as not free.
const epicClaimDriverJs = r'''
(async () => {
  if (window.__fgcClaimStarted) return;
  window.__fgcClaimStarted = true;
  const post = (msg) => { try { window.flutter_inappwebview.callHandler('fgc', msg); } catch (e) {} };
  const step = (text) => post({ type: 'step', text });
  const finish = (outcome, detail) => post({ type: 'result', outcome, detail: detail || '' });
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const rnd = (min, max) => Math.floor(Math.random() * (max - min)) + min;
  if (typeof FGCEPIC === 'undefined') return finish('error', 'claim code missing');
  const E = FGCEPIC;
  const L = E.BUILT_IN_EPIC_LABELS;

  const BUY_BUTTON_TIMEOUT_MS = 15000;
  const LOADING_TIMEOUT_MS = 45000;
  const CHECKOUT_TIMEOUT_MS = 60000;
  const AFTER_CHECKOUT_CLICK_MS = 30000;
  const USER_WAIT_MS = 10 * 60000;

  function realClick(el) {
    if (!el) return;
    for (const type of ['mousedown', 'mouseup', 'click']) {
      el.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true }));
    }
  }
  function frameDocs(root) {
    return Array.from(root.querySelectorAll('iframe')).flatMap((f) => {
      try { return f.contentDocument ? [f.contentDocument] : []; } catch (e) { return []; }
    });
  }
  const roots = () => [...frameDocs(document), document];

  // epicPageState.ts readEpicPage
  function isSecurityCheck() {
    return /^just a moment/i.test(document.title.trim()) ||
      document.querySelector('.cf_challenge_container, #challenge-form, #challenge-running') !== null;
  }
  function readLogin() {
    const a = document.querySelector('egs-navigation')?.getAttribute('isloggedin');
    return a == null ? null : a === 'true';
  }
  function readPage() {
    if (isSecurityCheck()) return { kind: 'securityCheck' };
    if (/^\/site\//.test(location.pathname)) return { kind: 'notFound' };
    if (readLogin() === false) return { kind: 'signedOut' };
    return E.readEpicPageContent(document, L);
  }
  const describe = (s) => E.describeEpicPage(s, document);

  // epicClaimStart.ts: wait for something to act on; a gate or a check
  // goes to the user, who sees this page in the app.
  async function waitForUser(check) {
    post({ type: 'user', text: describe(check) });
    const deadline = Date.now() + USER_WAIT_MS;
    let state = check;
    while (Date.now() < deadline) {
      await wait(1000);
      state = readPage();
      if (state.kind === 'get' || state.kind === 'owned' || state.kind === 'signedOut') return state;
    }
    return state;
  }
  async function waitForClaimablePage() {
    const start = Date.now();
    let page;
    for (;;) {
      page = readPage();
      if (E.isEpicPageSettled(page)) break;
      const limit = page.kind === 'loading' ? LOADING_TIMEOUT_MS : BUY_BUTTON_TIMEOUT_MS;
      if (Date.now() - start >= limit) break;
      await wait(500);
    }
    if (E.isEpicUserCheck(page)) page = await waitForUser(page);
    if (page.kind !== 'get') return page;
    await wait(rnd(100, 500));
    const latest = readPage();
    if (latest.kind === 'signedOut') return latest;
    if (E.isEpicUserCheck(latest)) return waitForUser(latest);
    return latest.kind === 'get' ? latest : page;
  }

  let captchaPending = false;
  let orderClicked = false;
  let checkoutDrawn = false;
  let lastReading = null;
  const captchaUp = () => roots().some((r) => E.isCaptchaShown(r));
  const checkoutNow = () => E.checkoutDocuments(roots(), document);

  // Each step clicked at most once: Epic keeps a button through its modal's
  // transition, and a second click mid-transition cancels the order.
  async function clickOnce(button, name, clicked, isStillSafe) {
    await wait(rnd(200, 400));
    if (!isStillSafe()) return false;
    clicked.add(name);
    step((button.textContent || '').trim() || name);
    realClick(button);
    await wait(rnd(800, 1200));
    return true;
  }

  async function completePurchase(timeoutMs, ownedAtGet) {
    let deadline = Date.now() + timeoutMs;
    const clicked = new Set();
    lastReading = null;
    while (Date.now() < deadline) {
      const rs = roots();
      const checkout = E.checkoutDocuments(rs, document);
      checkoutDrawn = checkoutDrawn || E.isCheckoutDrawn(checkout);
      const done = E.readEpicPurchaseDone(document, rs, ownedAtGet, L);
      if (done) { step(done); return { kind: 'done' }; }

      if (rs.some((r) => E.isCaptchaShown(r))) {
        if (!captchaPending) { captchaPending = true; post({ type: 'user', text: 'captcha' }); }
        await wait(1000);
        continue;
      }
      if (captchaPending) {
        captchaPending = false;
        step('captcha passed');
        clicked.clear();
        await wait(3000);
        continue;
      }

      let dismiss = null;
      for (const r of rs) {
        const b = E.findDeviceNotSupportedContinue(r, L);
        if (b && !b.disabled) { dismiss = b; break; }
      }
      if (dismiss) {
        step('Device not supported: Continue');
        await wait(rnd(200, 400));
        realClick(dismiss);
        await wait(rnd(300, 600));
        continue;
      }

      const order = E.readOrder(checkout, L);
      if (!orderClicked) lastReading = order;
      if (orderClicked && E.hasPaidOrderButton(checkout, L)) return { kind: 'refused' };
      if (order.kind === 'free' && !clicked.has('order')) {
        const ok = await clickOnce(order.button, 'order', clicked,
          () => E.isStillFreeOrder(checkoutNow(), order.button, L));
        if (ok) {
          orderClicked = true;
          deadline = Math.max(deadline, Date.now() + AFTER_CHECKOUT_CLICK_MS);
        }
        continue;
      }

      // EU accounts: the Right of Withdrawal consent after the free order.
      if (orderClicked && !clicked.has('consent')) {
        let consent = null;
        for (const r of rs) {
          consent = Array.from(r.querySelectorAll('button'))
            .find((b) => !b.disabled && E.hasLabel(L.consent, b.textContent || '')) || null;
          if (consent) break;
        }
        if (consent) {
          if (await clickOnce(consent, 'consent', clicked, () => !E.hasPaidOrderButton(checkoutNow(), L))) {
            deadline = Math.max(deadline, Date.now() + AFTER_CHECKOUT_CLICK_MS);
          }
          continue;
        }
      }
      await wait(250);
    }
    // epicClaimEnd.ts purchaseEndAtDeadline
    if (orderClicked || captchaPending) return { kind: 'timeout' };
    if (lastReading && lastReading.kind === 'notYet' && lastReading.paidTotal !== null) {
      return { kind: 'notFree', total: lastReading.paidTotal };
    }
    if (lastReading && lastReading.kind === 'notYet' && lastReading.paidLabel !== null) return { kind: 'timeout' };
    return checkoutDrawn ? { kind: 'refused' } : { kind: 'timeout' };
  }

  try {
    if (document.readyState === 'loading') {
      await new Promise((r) => document.addEventListener('DOMContentLoaded', r, { once: true }));
    }
    await wait(rnd(100, 500));
    const page = await waitForClaimablePage();
    switch (page.kind) {
      case 'get': break;
      case 'signedOut': return finish('signedOut');
      case 'owned': return finish('owned');
      case 'unavailable': return finish('unavailable', describe(page));
      case 'priced': return finish('notFree', describe(page));
      default: return finish(E.isEpicUserCheck(page) ? 'userCheck' : 'noButton', describe(page));
    }
    const ownedAtGet = E.countEpicOwnedButtons(document, L);
    realClick(page.button);
    step('Get');
    let end = await completePurchase(CHECKOUT_TIMEOUT_MS, ownedAtGet);
    if (end.kind === 'timeout' && captchaUp()) end = await completePurchase(USER_WAIT_MS, ownedAtGet);
    if (end.kind === 'done') return finish('claimed');
    if (end.kind === 'notFree') return finish('notFree', 'the checkout shows ' + end.total);
    if (end.kind === 'refused') return finish('refused', "Epic's checkout didn't offer a free order");
    return finish(captchaUp() ? 'userCheck' : 'unfinished', captchaUp() ? 'captcha not solved' : 'Epic did not confirm the order');
  } catch (e) {
    finish('error', String(e && e.message || e));
  }
})();
''';

/// steam.content.ts claimCurrentFreeGame with steamFreeLicense.ts: on the
/// game's page, the buy option at -100% has an "Add to Account" form for a
/// free license, which is sent with fetch so the answer can be read.
/// A birthday age check is the user's to answer; a signed-in account's
/// content warning with only a View Page button is passed.
const steamClaimJs = 'window.__fgcSteamLogin = $_steamLoginFn;\n$_steamClaimBody';

const _steamClaimBody = r'''
(async () => {
  if (window.__fgcClaimStarted) return;
  window.__fgcClaimStarted = true;
  const post = (msg) => { try { window.flutter_inappwebview.callHandler('fgc', msg); } catch (e) {} };
  const step = (text) => post({ type: 'step', text });
  const finish = (outcome, detail) => post({ type: 'result', outcome, detail: detail || '' });
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const readLogin = window.__fgcSteamLogin;
  const isFree = (option) => {
    const pct = option.querySelector('div.game_purchase_action_bg div.discount_pct');
    return !!pct && pct.innerHTML.trim() === '-100%';
  };

  // steamFreeLicense.ts addFreeLicenseInMainWorld
  async function addFreeLicense(subId) {
    const form = document.querySelector('form[name="add_to_cart_' + subId + '"]');
    const action = form && form.getAttribute('action');
    if (!form || !action) return 'no-form';
    let address;
    try { address = new URL(action, document.baseURI); } catch (e) { return 'no-form'; }
    if (address.origin !== 'https://store.steampowered.com' || !address.pathname.startsWith('/freelicense/')) return 'no-form';
    const body = new URLSearchParams();
    for (const [name, value] of new FormData(form)) {
      if (typeof value === 'string') body.append(name, value);
    }
    try {
      const ctl = new AbortController();
      const timer = setTimeout(() => ctl.abort(), 30000);
      const response = await fetch(address.href, { method: 'POST', body, credentials: 'same-origin', signal: ctl.signal });
      clearTimeout(timer);
      if (response.redirected && new URL(response.url).pathname.startsWith('/login')) return 'signed-out';
      return response.ok ? 'sent' : 'failed';
    } catch (e) {
      return 'failed';
    }
  }

  try {
    if (document.readyState === 'loading') {
      await new Promise((r) => document.addEventListener('DOMContentLoaded', r, { once: true }));
    }
    if (/^\/agecheck\//.test(location.pathname)) {
      const viewPage = document.querySelector('#view_product_page_btn');
      const asksBirthday = document.querySelector('#ageYear, #ageDay, #ageMonth') !== null;
      if (viewPage && !asksBirthday && !sessionStorage.getItem('fgcContentWarning')) {
        sessionStorage.setItem('fgcContentWarning', '1');
        step('content warning: View Page');
        viewPage.click();
        await wait(30000);
        return finish('userCheck', "Steam's content warning");
      }
      post({ type: 'user', text: "Steam's age check" });
      const deadline = Date.now() + 10 * 60000;
      while (/^\/agecheck\//.test(location.pathname) && Date.now() < deadline) await wait(1000);
      return finish('userCheck', "Steam's age check");
    }
    sessionStorage.removeItem('fgcContentWarning');
    let login = null;
    for (let i = 0; i < 10 && login === null; i++) {
      login = readLogin();
      if (login === null) await wait(500);
    }
    if (login === false) return finish('signedOut');
    if (document.querySelector('.game_area_already_owned')) return finish('owned');

    let options = [];
    for (let i = 0; i < 20 && options.length === 0; i++) {
      options = Array.from(document.querySelectorAll('div.game_area_purchase_game'));
      if (options.length === 0) await wait(500);
    }
    if (options.length === 0) return finish('noButton', 'no buy options on the page');
    for (const option of options) {
      if (!isFree(option)) continue;
      const anchor = option.querySelector('div.btn_addtocart a');
      if (!anchor) continue;
      const m = (anchor.getAttribute('href') || '').match(/^javascript:\s*addToCart\(\s*(\d+)\s*\)\s*;?\s*$/i);
      if (!m) return finish('noButton', 'Add to Account is no addToCart link');
      step('Add to Account');
      const outcome = await addFreeLicense(parseInt(m[1], 10));
      if (outcome === 'sent') return finish('claimed');
      if (outcome === 'signed-out') return finish('signedOut');
      if (outcome === 'failed') return finish('error', "Steam didn't answer Add to Account");
      return finish('noButton', 'no free-license form for Add to Account');
    }
    finish('noButton', 'no buy option at -100%');
  } catch (e) {
    finish('error', String(e && e.message || e));
  }
})();
''';

/// Epic's Android store answers anything but a browser with 403, so it is
/// asked from inside a store page (run with callAsyncJavaScript).
const fetchJsonInPageJs = r'''
const res = await fetch(url, { credentials: 'include' });
if (!res.ok) throw new Error('HTTP ' + res.status);
return await res.json();
''';
