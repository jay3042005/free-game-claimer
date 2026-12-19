# Free games checker (headless)

A small server that checks Epic Games' and Steam's public free-game listings on a schedule,
remembers what it has already seen, and tells you when a new free-to-keep game shows up.
It is the server half of Free Game Claimer. On its own it never signs in to a store and never
claims anything. With a Steam session saved in Homedroid (see [Steam auto-claim](#steam-auto-claim)),
it also adds each free-to-keep Steam game to your Steam account. Epic games are claimed in the
Android app.

Plain Node.js (18 or newer) with no dependencies, so it runs on Homedroid's Alpine as is.

## What it checks

- **Epic Games:** the weekly free games and the ones announced as free next, from Epic's
  public `freeGamesPromotions` feed (the same feed the app and the extension use).
- **Steam:** games at 100% off (free to keep, not free to play), from Steam's store search,
  skipping packages that are sold with a price of their own.

Epic's weekly free Android game isn't checked: Epic's mobile store answers only a browser.

It checks every hour by default, and also 2 minutes after an Epic giveaway starts or ends
(Thursdays at 16:00 UTC, just after midnight going into Friday in Manila). After a failed check
it tries again in 15 minutes and keeps showing that store's last list.

The first time a store is checked, its games are only noted, so a fresh install doesn't
announce every game that is already free. From then on, a game is reported when it first
shows up as free now, and an Epic game also when it's first announced as coming free.

## Pages

| Path | What |
| --- | --- |
| `/` | Status page: free now, coming free on Epic, recently found, and a Check now button |
| `/api/games` | JSON of the current lists |
| `/api/history` | JSON of what was found and when (last 200) |
| `/feed.xml` | RSS feed of new games, for any feed reader |
| `/healthz` | `{"ok":true}` for uptime checks |
| `POST /api/check` | Check now (at most once every 2 minutes) |

## Settings (environment variables)

All optional.

| Variable | Default | What |
| --- | --- | --- |
| `PORT` | `8790` | Port to listen on (Homedroid sets it) |
| `CHECK_INTERVAL_MINUTES` | `60` | How often to check, 10 at least |
| `TZ` | `UTC` | Time zone for times on the page and in notifications, e.g. `Asia/Manila` |
| `DATA_DIR` | `~/.free-game-checker` | Where `state.json` (what it has seen) is kept |
| `STORES` | `epic,steam` | Which stores to check |
| `EPIC_COUNTRY` | none | Country code for Epic's feed, e.g. `PH` |
| `STEAM_CC` | none | Country code for Steam's store, e.g. `ph` |
| `NTFY_URL` | none | ntfy topic URL to push each new game to (e.g. `https://ntfy.sh/<your-topic>`) |
| `DISCORD_WEBHOOK_URL` | none | Discord channel webhook to post new games to |
| `WEBHOOK_URL` | none | Any URL that takes a JSON POST: `{"text": "...", "events": [...]}` |
| `NOTIFY_ON_FIRST_RUN` | off | Set to `1` to also announce the games found on the first check |
| `PUBLIC_URL` | none | The checker's own address, used as the RSS feed's link |
| `STEAM_LOGIN_SECURE` | none | Your Steam session, to turn on Steam auto-claim (below). Off when empty |

Nothing is sent anywhere unless you set one of the notification variables. With ntfy, pick a
long, hard-to-guess topic name, since anyone who knows a topic on ntfy.sh can read it.

## Steam auto-claim

Off unless `STEAM_LOGIN_SECURE` is set. When it's on, after every check the checker opens each
free-to-keep Steam game's store page as you and presses Steam's own **Add to Account** for it,
the same way the Android app does. Then it reads your Steam library to confirm the game is there.

What it will and won't do:

- It only sends a buy option that Steam shows at **-100%** and whose form posts to Steam's
  free-license address (`store.steampowered.com/freelicense/...`). That address only adds free
  licenses. It never opens a cart or a checkout, so it can't buy anything.
- Games Steam lists at a price of their own, packages and bundles, and games behind Steam's age
  check are skipped and shown on the page. Claim those in the app.
- A game is tried at most 3 times if Steam doesn't answer; a game that's already in your library
  is left alone.
- The session goes only to `store.steampowered.com`. It is never written to the log, the status
  page, the JSON, the RSS feed, notifications or `state.json`.

The status page has a **Steam auto-claim** section with when the session runs out and what
happened to each game. If you set a notification variable, you also get a message for each
game added, and one when the session stops working.

### Get your Steam session value

Do this on a computer, in the browser you use for Steam (it's hard to reach cookies on a phone).

1. Go to `https://store.steampowered.com` and sign in, if you aren't already.
2. Open the developer tools: **F12**, or **Ctrl+Shift+I** (**Cmd+Option+I** on a Mac).
3. Chrome or Edge: open the **Application** tab, then **Storage > Cookies >
   https://store.steampowered.com**. Firefox: open the **Storage** tab, then **Cookies >
   https://store.steampowered.com**.
4. Click the row named **steamLoginSecure** and copy its whole **Value**. It starts with your
   17-digit Steam ID, then `%7C%7C`, then a long token.
5. Close the developer tools. Don't press **Sign out** on Steam in that browser, because that ends
   this session too. Closing the tab or the browser is fine.

### Put it in Homedroid

1. In Homedroid, open **Deployments**, then the checker's deployment (for example `free-games`).
2. Under **Environment variables**, add `STEAM_LOGIN_SECURE` with the value you copied.
3. Save and redeploy. The status page then shows **Steam auto-claim: On** and when the session
   runs out.

Paste the value only into Homedroid: anyone who has it is signed in to your Steam account and could
spend your Steam Wallet. If you think it leaked, open Steam > **Account details > Manage Steam
Guard > Deauthorize all other devices**, which ends every session, this one included.

### When the session runs out

Steam sessions don't last forever: the page shows the date from the session itself, and Steam can
also end one early (when you sign out, change your password or deauthorize devices). When that
happens, auto-claim stops by itself, the page shows a red note, and a notification goes out once
if you set one up. Nothing else breaks: the checker keeps listing free games. Copy a new value
the same way and replace `STEAM_LOGIN_SECURE` in Homedroid, then redeploy.

To turn auto-claim off, delete `STEAM_LOGIN_SECURE` (or leave it empty) and redeploy.

## Run it

```sh
npm start          # or: node checker/server.js
npm test           # parser, state, claim and server tests, with the stores mocked
```

## Deploy on Homedroid

Homedroid's **Deployments** page builds this repo in Alpine and recognises it as a Node app
from the `package.json` at the repo root.

| Field | Value |
| --- | --- |
| Source | Git |
| Repository | `https://github.com/jay3042005/free-game-claimer.git` (see below for a private repo) |
| Branch | `main` |
| Port | `8790`, or any free port |
| Runtime | auto (Node.js) |
| Build command | leave empty |
| Start command | leave empty (runs `npm start`) |
| Environment | `TZ=Asia/Manila`, plus any of the settings above |
| Auto-deploy | on, to pick up changes pushed to `main` |

Homedroid wipes untracked files in the project folder on every deploy, so the checker keeps its
state in `~/.free-game-checker` inside Alpine, outside the project folder.

**Private repo:** Homedroid can't sign in to GitHub. Either make the repo public, or put a
GitHub fine-grained token with read-only access to this one repo into the URL:
`https://x-access-token:<token>@github.com/jay3042005/free-game-claimer.git`. Homedroid keeps
the token out of the deployment's files, but it is saved in Homedroid's settings on the phone.

To reach it from outside your network, add a name for it on Homedroid's **Domains** page
(like your other `prozygent.me` apps). The page shows public store data, plus the names of the
Steam games auto-claim added when it's on; the Check now button is limited to once every 2 minutes.
