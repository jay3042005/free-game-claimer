// SPDX-License-Identifier: GPL-3.0-or-later
// Keeps the Steam session on the Homedroid checker fresh while the app is closed.
//
// Steam's store session (steamLoginSecure) lasts about a day. The app's
// WebView also holds Steam's longer sign-in, which Steam itself uses to hand
// out a new session when a store page is opened. On a schedule the user
// picks, this opens Steam's store in a hidden WebView so Steam can do that,
// then sends the session to the checker when it has changed. It never signs
// in, never types anything and only opens store.steampowered.com and Steam's
// own login.steampowered.com refresh page.

import 'dart:async';
import 'dart:convert';

import 'package:flutter/widgets.dart';
import 'package:flutter_inappwebview/flutter_inappwebview.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'package:workmanager/workmanager.dart';

import 'homedroid.dart';

const refreshTaskName = 'steam-session-refresh';
const refreshUniqueName = 'steam-session-refresh';

/// How often the user can pick, in hours. 0 is off.
const refreshChoices = [0, 3, 6, 12];

/// When a steamLoginSecure value stops working, from the token inside it.
DateTime? sessionExpiry(String steamLoginSecure) {
  try {
    final v = Uri.decodeComponent(steamLoginSecure);
    final parts = v.split('||');
    if (parts.length != 2) return null;
    final jwt = parts[1].split('.');
    if (jwt.length != 3) return null;
    final payload = jsonDecode(utf8.decode(base64Url.decode(base64Url.normalize(jwt[1]))));
    final exp = payload is Map ? payload['exp'] : null;
    return exp is int ? DateTime.fromMillisecondsSinceEpoch(exp * 1000) : null;
  } catch (_) {
    return null;
  }
}

/// Whether to ask Steam for a new session now: it's gone, unreadable, or runs
/// out before the next scheduled run (with two hours to spare).
bool needsRenewal(DateTime? expiry, DateTime now, int everyHours) =>
    expiry == null || expiry.isBefore(now.add(Duration(hours: everyHours + 2)));

/// Turns the schedule on, changes it or turns it off (0 hours).
Future<void> scheduleRefresh(int everyHours) async {
  if (everyHours <= 0) {
    await Workmanager().cancelByUniqueName(refreshUniqueName);
    return;
  }
  await Workmanager().registerPeriodicTask(
    refreshUniqueName,
    refreshTaskName,
    frequency: Duration(hours: everyHours),
    constraints: Constraints(networkType: NetworkType.connected),
    existingWorkPolicy: ExistingPeriodicWorkPolicy.update,
  );
}

@pragma('vm:entry-point')
void refreshDispatcher() {
  Workmanager().executeTask((task, input) async {
    WidgetsFlutterBinding.ensureInitialized();
    try {
      await runRefresh();
    } catch (e) {
      await _note('The background refresh stopped: $e', problem: true);
    }
    return true; // Not retried early; the next scheduled run tries again.
  });
}

/// One run: renew the Steam session in the app if needed and send it on.
Future<void> runRefresh() async {
  final prefs = await SharedPreferences.getInstance();
  await prefs.reload();
  final address = prefs.getString('homedroidAddress') ?? '';
  final key = prefs.getString('homedroidKey') ?? '';
  final every = prefs.getInt('steamRefreshHours') ?? 0;
  if (every <= 0 || address.isEmpty || key.isEmpty) return;

  var session = await readSteamSession();
  if (needsRenewal(session == null ? null : sessionExpiry(session), DateTime.now(), every)) {
    // Steam's own refresh page, the one its store sends a browser to when the
    // session has run out; then the store itself, in case that didn't do it.
    await _open('https://login.steampowered.com/jwt/refresh?redir=https%3A%2F%2Fstore.steampowered.com%2F');
    session = await readSteamSession();
    if (needsRenewal(session == null ? null : sessionExpiry(session), DateTime.now(), every)) {
      await _open('https://store.steampowered.com/account/');
      session = await readSteamSession();
    }
  }
  if (session == null) {
    await _note('Steam signed you out of this app, so Homedroid can\'t get a new session. Sign in to Steam again.',
        problem: true);
    return;
  }
  final expiry = sessionExpiry(session);
  if (expiry != null && expiry.isBefore(DateTime.now())) {
    await _note('Steam didn\'t give a new session. Open the app and sign in to Steam again.', problem: true);
    return;
  }
  final fp = fingerprint(session);
  if (fp == prefs.getString('steamSentFingerprint')) {
    await _note('Homedroid already has your current Steam session');
    return;
  }
  final r = await sendSteamSession(address, key, session);
  if (r.ok) {
    await prefs.setString('steamSentFingerprint', fp);
    await prefs.setString('steamSentAt', DateTime.now().toIso8601String());
  }
  await _note(r.ok ? 'Sent a new Steam session to Homedroid' : 'Couldn\'t send the new Steam session: ${r.message}',
      problem: !r.ok);
}

/// Opens [url] in a hidden WebView and waits for a Steam store page to load.
Future<void> _open(String url) async {
  final done = Completer<void>();
  final view = HeadlessInAppWebView(
    initialUrlRequest: URLRequest(url: WebUri(url)),
    initialSettings: InAppWebViewSettings(javaScriptEnabled: true),
    onLoadStop: (controller, u) {
      if (u?.host == 'store.steampowered.com' && !done.isCompleted) done.complete();
    },
    onReceivedError: (controller, request, error) {
      if (request.isForMainFrame == true && !done.isCompleted) done.complete();
    },
  );
  try {
    await view.run();
    await done.future.timeout(const Duration(seconds: 45), onTimeout: () {});
    await Future<void>.delayed(const Duration(seconds: 3)); // let the new cookies land
  } finally {
    await view.dispose();
  }
}

/// The last run's result, shown on the Homedroid card.
Future<void> _note(String text, {bool problem = false}) async {
  final prefs = await SharedPreferences.getInstance();
  await prefs.setString('steamRefreshAt', DateTime.now().toIso8601String());
  await prefs.setString('steamRefreshResult', text);
  await prefs.setBool('steamRefreshProblem', problem);
}
