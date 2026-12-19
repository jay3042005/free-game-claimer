import 'dart:convert';

import 'package:flutter_test/flutter_test.dart';
import 'package:free_game_claimer/services/background_refresh.dart';

String token(int exp) {
  String part(Object o) => base64Url.encode(utf8.encode(jsonEncode(o))).replaceAll('=', '');
  return '${part({'alg': 'none'})}.${part({'exp': exp, 'sub': '76561190000000000'})}.sig';
}

void main() {
  test('reads when the session runs out, encoded or not', () {
    final exp = DateTime.utc(2026, 12, 21, 3, 21).millisecondsSinceEpoch ~/ 1000;
    final raw = '76561190000000000||${token(exp)}';
    expect(sessionExpiry(raw)!.toUtc(), DateTime.utc(2026, 12, 21, 3, 21));
    expect(sessionExpiry(raw.replaceAll('||', '%7C%7C'))!.toUtc(), DateTime.utc(2026, 12, 21, 3, 21));
    expect(sessionExpiry('nonsense'), isNull);
    expect(sessionExpiry('76561190000000000||not.a.token'), isNull);
  });

  test('renews only when the session would run out before the next run', () {
    final now = DateTime(2026, 12, 20, 3);
    expect(needsRenewal(null, now, 6), isTrue);
    expect(needsRenewal(now.add(const Duration(hours: 20)), now, 6), isFalse);
    expect(needsRenewal(now.add(const Duration(hours: 7)), now, 6), isTrue);
    expect(needsRenewal(now.subtract(const Duration(hours: 1)), now, 3), isTrue);
  });
}
