import 'dart:convert';

import 'package:flutter_test/flutter_test.dart';
import 'package:free_game_claimer/services/homedroid.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';

void main() {
  test('checker address: https anywhere, http only on the home network', () {
    expect(checkerBase('free-games.example.com').toString(), 'https://free-games.example.com/');
    expect(checkerBase('192.168.1.20:8790').toString(), 'http://192.168.1.20:8790/');
    expect(checkerBase('http://10.0.0.5:8790/checker').toString(), 'http://10.0.0.5:8790/checker/');
    expect(checkerBase(' https://x.example/ ').toString(), 'https://x.example/');
    expect(() => checkerBase('http://free-games.example.com'), throwsFormatException);
    expect(() => checkerBase('https://user:pw@x.example'), throwsFormatException);
    expect(() => checkerBase(''), throwsFormatException);
    expect(() => checkerBase('ftp://x.example'), throwsFormatException);
  });

  test('home network addresses', () {
    for (final h in ['10.1.2.3', '172.16.0.1', '172.31.255.1', '192.168.0.9', '127.0.0.1', 'localhost', 'homedroid.local']) {
      expect(isPrivateHost(h), isTrue, reason: h);
    }
    for (final h in ['172.32.0.1', '8.8.8.8', '192.169.1.1', 'example.com']) {
      expect(isPrivateHost(h), isFalse, reason: h);
    }
  });

  test('fingerprint is stable and differs per session', () {
    expect(fingerprint('abc'), fingerprint('abc'));
    expect(fingerprint('abc'), isNot(fingerprint('abd')));
    expect(fingerprint(''), 'cbf29ce484222325');
  });

  test('cookie header: later values win, empty ones dropped', () {
    expect(
      cookieHeader([const MapEntry('a', '1'), const MapEntry('b', ''), const MapEntry('a', '2'), const MapEntry('c', '3')]),
      'a=2; c=3',
    );
  });

  test('send: posts the session with the key, reads the answer', () async {
    late http.Request seen;
    final client = MockClient((r) async {
      seen = r;
      return http.Response(jsonEncode({'ok': true, 'expiresAt': '2026-12-21T10:00:00.000Z', 'autoClaim': 'on'}), 200);
    });
    final r = await sendSteamSession('free-games.example.com', 'k' * 20, '7656%7C%7Cabc', client: client);
    expect(r.ok, isTrue);
    expect(r.expiresAt, DateTime.utc(2026, 12, 21, 10));
    expect(seen.url.toString(), 'https://free-games.example.com/api/steam-session');
    expect(seen.method, 'POST');
    expect(seen.headers['Authorization'], 'Bearer ${'k' * 20}');
    expect(jsonDecode(seen.body), {'steamLoginSecure': '7656%7C%7Cabc'});
  });

  test('send: the checker\'s error comes through; a short key or bad address sends nothing', () async {
    var calls = 0;
    final client = MockClient((r) async {
      calls++;
      return http.Response(jsonEncode({'error': 'Wrong app key'}), 401);
    });
    expect((await sendSteamSession('x.example', 'k' * 20, 's', client: client)).message, 'Wrong app key');
    expect((await sendSteamSession('x.example', 'short', 's', client: client)).ok, isFalse);
    expect((await sendSteamSession('http://x.example', 'k' * 20, 's', client: client)).ok, isFalse);
    expect(calls, 1);
  });
}
