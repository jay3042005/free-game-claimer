// SPDX-License-Identifier: GPL-3.0-or-later
// Sending the app's Steam session to the free-games checker on Homedroid
// (checker/server.js POST /api/steam-session), and copying a store's session.
//
// The session values are read from the app's own WebView cookies, sent only to
// the checker address you typed, and never written to the log.

import 'dart:convert';

import 'package:flutter_inappwebview/flutter_inappwebview.dart';
import 'package:http/http.dart' as http;

/// The checker's address as typed, cleaned up: https anywhere, or plain http
/// only on your own network (a private or local address), because over plain
/// http on the internet anyone on the way could read the session and the key.
/// Throws [FormatException] with a message for the person.
Uri checkerBase(String typed) {
  var t = typed.trim();
  if (t.isEmpty) throw const FormatException('Type the checker\'s address first');
  if (!t.contains('://')) t = isPrivateHost(t.split('/').first.split(':').first) ? 'http://$t' : 'https://$t';
  final Uri u;
  try {
    u = Uri.parse(t);
  } catch (_) {
    throw const FormatException('That address doesn\'t read as a web address');
  }
  if (u.host.isEmpty || (u.scheme != 'https' && u.scheme != 'http')) {
    throw const FormatException('That address doesn\'t read as a web address');
  }
  if (u.userInfo.isNotEmpty) throw const FormatException('Leave the user name and password out of the address');
  if (u.scheme == 'http' && !isPrivateHost(u.host)) {
    throw const FormatException('Use https for an address outside your home network, like your Homedroid domain');
  }
  final path = u.path.endsWith('/') ? u.path : '${u.path}/';
  return u.replace(path: path, query: null, fragment: null);
}

/// Home-network addresses: 10.x, 172.16-31.x, 192.168.x, 127.x, localhost, *.local.
bool isPrivateHost(String host) {
  final h = host.toLowerCase();
  if (h == 'localhost' || h.endsWith('.local')) return true;
  final m = RegExp(r'^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$').firstMatch(h);
  if (m == null) return false;
  final a = int.parse(m[1]!), b = int.parse(m[2]!);
  return a == 10 || a == 127 || (a == 192 && b == 168) || (a == 172 && b >= 16 && b <= 31);
}

/// A short fingerprint, to tell whether the session changed since it was last
/// sent without keeping a second copy of it (FNV-1a, 64 bits as hex).
String fingerprint(String s) {
  var h = BigInt.parse('cbf29ce484222325', radix: 16);
  final prime = BigInt.parse('100000001b3', radix: 16);
  final mask = (BigInt.one << 64) - BigInt.one;
  for (final b in utf8.encode(s)) {
    h = ((h ^ BigInt.from(b)) * prime) & mask;
  }
  return h.toRadixString(16);
}

/// A Cookie header from name/value pairs, later sites' values winning.
String cookieHeader(Iterable<MapEntry<String, String>> cookies) {
  final byName = <String, String>{};
  for (final c in cookies) {
    if (c.key.isNotEmpty && c.value.isNotEmpty) byName[c.key] = c.value;
  }
  return byName.entries.map((e) => '${e.key}=${e.value}').join('; ');
}

/// The signed-in Steam session in the app (the steamLoginSecure cookie), or null.
Future<String?> readSteamSession() async {
  try {
    final c = await CookieManager.instance()
        .getCookie(url: WebUri('https://store.steampowered.com/'), name: 'steamLoginSecure');
    final v = c?.value?.toString() ?? '';
    return v.isEmpty || v == 'deleted' ? null : v;
  } catch (_) {
    return null;
  }
}

/// The app's Epic Games cookies as one Cookie header, or null when there are none.
Future<String?> readEpicSession() async {
  try {
    final all = <MapEntry<String, String>>[];
    for (final u in ['https://www.epicgames.com/', 'https://store.epicgames.com/']) {
      for (final c in await CookieManager.instance().getCookies(url: WebUri(u))) {
        all.add(MapEntry(c.name, c.value?.toString() ?? ''));
      }
    }
    final h = cookieHeader(all);
    return h.isEmpty ? null : h;
  } catch (_) {
    return null;
  }
}

class SendResult {
  final bool ok;
  final String message;
  final DateTime? expiresAt;
  const SendResult(this.ok, this.message, {this.expiresAt});
}

String _errorOf(http.Response r) {
  try {
    final e = (jsonDecode(r.body) as Map)['error'];
    if (e is String && e.isNotEmpty) return e;
  } catch (_) {}
  return 'The checker answered HTTP ${r.statusCode}';
}

/// Sends [session] to the checker at [address] with the app [key].
Future<SendResult> sendSteamSession(String address, String key, String session, {http.Client? client}) async {
  final Uri base;
  try {
    base = checkerBase(address);
  } on FormatException catch (e) {
    return SendResult(false, e.message);
  }
  if (key.trim().length < 16) return const SendResult(false, 'The app key is 16 characters at least, the same as CLAIMER_APP_KEY in Homedroid');
  final c = client ?? http.Client();
  try {
    final r = await c
        .post(base.resolve('api/steam-session'),
            headers: {'Authorization': 'Bearer ${key.trim()}', 'Content-Type': 'application/json'},
            body: jsonEncode({'steamLoginSecure': session}))
        .timeout(const Duration(seconds: 30));
    if (r.statusCode == 200) {
      final j = jsonDecode(r.body) as Map;
      final exp = DateTime.tryParse(j['expiresAt'] as String? ?? '');
      return SendResult(true, 'Sent. Steam auto-claim on Homedroid: ${j['autoClaim'] ?? 'on'}', expiresAt: exp);
    }
    return SendResult(false, _errorOf(r));
  } catch (e) {
    return SendResult(false, 'Couldn\'t reach the checker: $e');
  } finally {
    if (client == null) c.close();
  }
}

/// Asks the checker to forget the session the app sent.
Future<SendResult> removeSteamSession(String address, String key, {http.Client? client}) async {
  final Uri base;
  try {
    base = checkerBase(address);
  } on FormatException catch (e) {
    return SendResult(false, e.message);
  }
  final c = client ?? http.Client();
  try {
    final r = await c
        .delete(base.resolve('api/steam-session'), headers: {'Authorization': 'Bearer ${key.trim()}'})
        .timeout(const Duration(seconds: 30));
    if (r.statusCode != 200) return SendResult(false, _errorOf(r));
    final still = (jsonDecode(r.body) as Map)['stillOnFromSetting'] == true;
    return SendResult(true, still
        ? 'Removed. Auto-claim stays on with the STEAM_LOGIN_SECURE setting in Homedroid'
        : 'Removed. Steam auto-claim on Homedroid is off');
  } catch (e) {
    return SendResult(false, 'Couldn\'t reach the checker: $e');
  } finally {
    if (client == null) c.close();
  }
}
