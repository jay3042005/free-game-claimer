# Free Game Claimer

Two parts in one repo:

- **The Android app** (Flutter, this folder): signs in to Epic Games and Steam on your phone
  and claims their free games. Described below.
- **[The headless checker](checker/README.md)** (`checker/`, plain Node.js): runs on a
  server such as Homedroid, checks Epic's and Steam's public free-game listings on a schedule
  and tells you when a new free game shows up. With a Steam session, it can also add each free
  Steam game to your account by itself (Steam auto-claim, off by default). Scan a QR code on
  its page with the Steam mobile app once and it keeps its own Steam session fresh for months,
  or let the app send it a session with one tap.

## The Android app

A Flutter app that claims free games on your phone, with the stores signed in
inside the app. It is a port of the claiming in
[Free Game Claimer](https://github.com/spin311/epic-free-games-claim) by spin311
(browser extension, GPL-3.0, ported from commit `3d091e1`, Dec 8 2026). This
port is GPL-3.0 too; see `LICENSE`. It is for personal use, sideloaded on your
own phone, and is not published to any app store.

### What it does

- Lists Epic's weekly free games (and what's free next), Epic's weekly free
  Android game, and Steam's 100%-off games.
- Stores tab: sign in to Epic Games and Steam on the stores' own pages in an
  in-app browser. The app never sees or keeps your password; the store's
  session cookie stays in the app's WebView, like in a browser.
- Claim now: opens each free game's page in a visible in-app browser and runs
  the extension's claim logic on it (Epic: "Get", the checkout's
  "Device not supported", "Add to library" and the EU "I accept" steps;
  Steam: "Add to Account"). Epic's checkout is ordered only when Epic itself
  labels the order free: a paid button ("Place Order", "Pay Now") or a
  non-zero total is never clicked, and the log says the game isn't free.
  Epic's pages are read in its 16 store languages. If a captcha, a birthday
  age check or Cloudflare's check shows, the app says so and waits up to
  10 minutes for you to pass it on screen.
- Optional: claim each time the app opens.
- **Copy session** (Steam and Epic): copies the store's session after a warning, and clears the
  clipboard after a minute. Whoever has it is signed in as you.
- **Send Steam session to Homedroid**: posts the Steam session to the
  [checker](checker/README.md#send-it-from-the-android-app-easier), protected by the key in
  its `CLAIMER_APP_KEY` setting, so the checker can claim free Steam games by itself.
- **Keep it fresh in the background** (every 3, 6 or 12 hours): Steam's store
  session lasts about a day. On that schedule, while the phone is online, the
  app opens Steam's store in a hidden WebView so Steam renews the session from
  the app's sign-in, then sends the new one to the checker. It only opens
  `login.steampowered.com/jwt/refresh` and `store.steampowered.com`, never
  signs in or types anything, and the result shows on the Homedroid card. If
  Steam signs the app out, it stops and says so: sign in again in the app.
  Android decides the exact time a run happens, and battery savers can delay it.
- Log of what happened, kept on the phone.

### Ported from the extension

| Extension file | Here |
| --- | --- |
| `utils/epicGames.ts` (freeGamesPromotions feed, slugs, product keys) | `lib/stores/epic.dart` |
| `utils/epicMobileGiveaways.ts` (Android only) | `lib/stores/epic.dart`, fetched in-page by `lib/services/web_session.dart` |
| `utils/steamGames.ts`, `utils/steamOwnership.ts` | `lib/stores/steam.dart` |
| `utils/epicLabels.ts`, `epicPageState.ts`, `epicOrderTotal.ts`, `epicPurchaseDone.ts`, `helpers.ts` | bundled unchanged with esbuild into `assets/js/epic_core.js` |
| `epic.content.ts`, `utils/epicClaimStart.ts`, `utils/epicClaimEnd.ts` | `epicClaimDriverJs` in `lib/claim/scripts.dart` |
| `steam.content.ts`, `utils/steamFreeLicense.ts`, `utils/steamAgeCheck.ts` | `steamClaimJs` in `lib/claim/scripts.dart` |
| `utils/loginState.ts` | login-state scripts in `lib/claim/scripts.dart` |

Left out of this first version: GOG, IndieGala and Prime Gaming (each needs
its own redeem flows across other stores' sites), Epic's iOS giveaway (EU-only
and of no use on Android), Epic's store-search 100%-off sales, Steam's review
filter, and problem reports to GitHub.

### Build it

Needs Flutter (stable, 3.29 or newer) and the Android SDK (Android Studio
installs it).

```sh
cd flutter-claimer
flutter pub get
flutter test
flutter build apk --release
```

The APK is at `build/app/outputs/flutter-apk/app-release.apk`. With no
signing key of your own, the release build is signed with the debug key,
which is fine for sideloading on your own phone. Copy it to the phone and open
it (Android asks you to allow installs from that app once), or with the phone
on USB debugging:

```sh
flutter install
```

The app uses the 6.2 beta of `flutter_inappwebview`: its stable 6.1.5 doesn't
build with Android Gradle Plugin 9, which new Flutter projects use.

### Background claiming

The one thing the app does in the background is keep the Steam session on
Homedroid fresh (below). Claiming itself isn't in the background. Android lets an app run work in the background at most
every 15 minutes (WorkManager), and only without a screen, so a captcha or an
age check Epic shows mid-claim couldn't be passed and the claim would fail.
"Claim when the app opens" covers it: open the app once a week, after Epic
changes its free games (Thursdays at 16:00 UTC, just after midnight going into
Friday in the Philippines).

### Updated to the extension's 4.3.3 (Dec 18 2026)

Version 1.1.0 follows the extension up to commit 75e32ba: Epic's free-order
label decides the order and paid checkouts are never clicked (4.3.2, 4.3.3),
translated Epic pages, Epic's region and "content unavailable" pages, Steam's
priced search rows (#350) and Steam's free-license form sent with fetch
(4.3.1). Steam's birthday age check stays yours to answer: the app doesn't
fill in a birth date for you, unlike the extension. Steam's content warning
for a signed-in account (only a View Page button) is passed.

Steam sign-in: the sign-in page loads in Steam's phone layout, the screen
closes by itself once Steam's page shows you signed in, the session is saved
to disk right away, and "Start sign-in over" in its menu clears Steam's
cookies and the WebView cache (the known fix for Steam's sign-in looping
back to its form in newer Chromium).

### Notes

- Sign in to Epic with email and password or with Epic's own options. Google
  blocks its sign-in inside in-app browsers, so "Sign in with Google" may not
  work there.
- The app loads the stores' desktop pages (a desktop Chrome user agent), since
  the claim logic matches their desktop layout. Steam's sign-in page is the
  exception.
- To update `assets/js/epic_core.js` from a newer extension, bundle the files
  in the table above with esbuild (format iife, globalName FGCEPIC), stubbing
  `hooks/useStorage.ts` and `utils/network.ts`.
- When a store changes its pages, the matching part of `lib/claim/scripts.dart`
  needs the same fix the extension gets upstream.

### Checks

- `flutter test`: the store parsers, ported from the extension's own tests.
- `npm install --no-save jsdom && node tool/claim_scripts_check.js`: runs the claim
  scripts on mock Epic and Steam pages: 12 cases, among them a free order in
  a checkout frame, a German page, a paid checkout that must not be clicked,
  the EU consent, Steam's free-license form and a session that ends mid-claim.
