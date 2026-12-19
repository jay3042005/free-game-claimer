// SPDX-License-Identifier: GPL-3.0-or-later
// Store reads that need the user's in-app sessions (cookies live in the
// app's WebView), done in a hidden WebView.

import 'dart:async';

import 'package:flutter_inappwebview/flutter_inappwebview.dart';

import '../claim/scripts.dart';
import '../models/free_game.dart';
import '../stores/epic.dart';
import '../stores/steam.dart';

/// A desktop Chrome user agent: the claim scripts match the stores' desktop
/// pages (the extension's selectors), and Epic's sign-in turns away the
/// default Android WebView agent for some sign-in methods.
const desktopUserAgent =
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

InAppWebViewSettings storeWebViewSettings() => InAppWebViewSettings(
      userAgent: desktopUserAgent,
      javaScriptEnabled: true,
      thirdPartyCookiesEnabled: true,
      useWideViewPort: true,
      loadWithOverviewMode: true,
      supportZoom: true,
      builtInZoomControls: true,
      displayZoomControls: false,
      mediaPlaybackRequiresUserGesture: true,
    );

/// The phone's own browser agent without WebView's marks ("; wv",
/// "Version/4.0"), so Steam serves its sign-in as to Chrome on a phone.
Future<String> steamSignInUserAgent() async {
  try {
    final ua = await InAppWebViewController.getDefaultUserAgent();
    return ua.replaceAll('; wv)', ')').replaceAll(RegExp(r'Version/[\d.]+ '), '');
  } catch (_) {
    return 'Mozilla/5.0 (Linux; Android 14; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36';
  }
}

/// Writes the WebView's cookies to disk now. Android does it only every
/// so often, so an app closed right after a sign-in could lose the session.
Future<void> saveCookies() async {
  try {
    await CookieManager.instance().flush();
  } catch (_) {}
}

/// Loads [url] in a hidden WebView, then runs [body] on it.
Future<T> withHiddenPage<T>(String url, Future<T> Function(InAppWebViewController c) body,
    {Duration loadTimeout = const Duration(seconds: 40)}) async {
  final loaded = Completer<InAppWebViewController>();
  final view = HeadlessInAppWebView(
    initialUrlRequest: URLRequest(url: WebUri(url)),
    initialSettings: storeWebViewSettings(),
    onLoadStop: (c, _) {
      if (!loaded.isCompleted) loaded.complete(c);
    },
    onReceivedError: (c, request, error) {
      if (request.isForMainFrame == true && !loaded.isCompleted) {
        loaded.completeError(Exception(error.description));
      }
    },
  );
  await view.run();
  try {
    final controller = await loaded.future.timeout(loadTimeout);
    return await body(controller);
  } finally {
    await view.dispose();
  }
}

/// Polls a script that answers true, false or null (not known yet).
Future<bool?> _pollLoginState(InAppWebViewController c, String js) async {
  final deadline = DateTime.now().add(const Duration(seconds: 12));
  while (DateTime.now().isBefore(deadline)) {
    final value = await c.evaluateJavascript(source: js);
    if (value is bool) return value;
    await Future<void>.delayed(const Duration(milliseconds: 400));
  }
  return null;
}

Future<bool?> readLoginState(Store store) async {
  try {
    return store == Store.epic
        ? await withHiddenPage(epicStoreUrl, (c) => _pollLoginState(c, epicLoginStateJs))
        : await withHiddenPage(steamStoreUrl, (c) => _pollLoginState(c, steamLoginStateJs));
  } catch (_) {
    return null;
  }
}

/// Epic's Android giveaway, asked from a store page.
Future<List<FreeGame>> fetchEpicAndroidGiveaways() {
  return withHiddenPage(epicStoreUrl, (c) async {
    final result = await c.callAsyncJavaScript(
      functionBody: fetchJsonInPageJs,
      arguments: {'url': epicMobileDiscoverUrl('android')},
    );
    if (result == null || result.error != null) {
      throw Exception("Epic's Android store: ${result?.error ?? 'no answer'}");
    }
    return parseEpicMobileGiveaways(result.value, DateTime.now());
  });
}

/// The app ids on the signed-in Steam account, or null when unknown.
Future<Set<int>?> fetchSteamOwnedApps() async {
  try {
    return await withHiddenPage(steamStoreUrl, (c) async {
      final result = await c.callAsyncJavaScript(
        functionBody: fetchJsonInPageJs,
        arguments: {'url': steamUserDataUrl},
      );
      if (result == null || result.error != null) return null;
      return parseSteamOwnedApps(result.value);
    });
  } catch (_) {
    return null;
  }
}

/// Signs the app out of a store by clearing that store's cookies.
Future<void> clearStoreCookies(Store store) async {
  final cookies = CookieManager.instance();
  final urls = store == Store.epic
      ? ['https://store.epicgames.com', 'https://www.epicgames.com', 'https://epicgames.com']
      : [
          'https://store.steampowered.com',
          'https://steamcommunity.com',
          'https://login.steampowered.com',
          'https://help.steampowered.com',
          'https://checkout.steampowered.com',
        ];
  for (final u in urls) {
    await cookies.deleteCookies(url: WebUri(u));
  }
  await saveCookies();
}
