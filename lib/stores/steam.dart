// SPDX-License-Identifier: GPL-3.0-or-later
// Ported from spin311/epic-free-games-claim (utils/steamGames.ts and
// utils/steamOwnership.ts), GPL-3.0.

import 'dart:convert';

import 'package:html/dom.dart' show Element;
import 'package:html/parser.dart' as html;
import 'package:http/http.dart' as http;

import '../models/free_game.dart';

/// Steam's search for games at 100% off (free to keep, not free to play).
const steamGamesUrl =
    'https://store.steampowered.com/search/?sort_by=Price_ASC&maxprice=free&category1=998&specials=1&ndl=1';
const steamStoreUrl = 'https://store.steampowered.com/';
const steamLoginUrl = 'https://store.steampowered.com/login/';
const steamUserDataUrl = 'https://store.steampowered.com/dynamicstore/userdata/';

/// The free games on the search page: an empty list when nothing is free.
/// Throws when the page has no result list at all (the page changed).
List<FreeGame> parseSteamFreeGames(String body) {
  final doc = html.parse(body);
  final container = doc.querySelector('div#search_result_container');
  if (container == null) {
    throw const FormatException("Steam's search page has no result list");
  }
  final games = <FreeGame>[];
  for (final row in container.querySelectorAll('a.search_result_row')) {
    final href = row.attributes['href'] ?? '';
    final title = row.querySelector('span.title')?.text.trim() ?? '';
    final imgEl = row.querySelector('img');
    final img = [imgEl?.attributes['src'], imgEl?.attributes['data-src'], imgEl?.attributes['data-lazy']]
        .whereType<String>()
        .map((s) => s.trim())
        .firstWhere((s) => s.isNotEmpty, orElse: () => '');
    if (href.isEmpty || title.isEmpty) continue;
    if (isPricedSearchRow(row)) continue;
    final base = Uri.parse(steamStoreUrl);
    // The link's ?snr= changes with the row's position.
    final link = base.resolve(href).replace(query: '').toString().replaceFirst(RegExp(r'\?$'), '');
    games.add(FreeGame(
      title: title,
      store: Store.steam,
      link: link,
      img: img.isEmpty ? '' : base.resolve(img).toString(),
    ));
  }
  return games;
}

/// steamGames.ts isPricedSearchRow: the search also lists a game whose free
/// package is sold on another app's page with a price of its own. A price
/// that doesn't read keeps the row.
bool isPricedSearchRow(Element row) {
  final price = row.querySelector('[data-price-final]')?.attributes['data-price-final'] ?? '';
  return RegExp(r'^\d+$').hasMatch(price) && int.parse(price) > 0;
}

Future<List<FreeGame>> fetchSteamFreeGames(http.Client client) async {
  final res = await client.get(Uri.parse(steamGamesUrl), headers: {'Accept-Language': 'en-US,en;q=0.9'});
  if (res.statusCode != 200) {
    throw http.ClientException('Steam answered ${res.statusCode}');
  }
  return parseSteamFreeGames(utf8.decode(res.bodyBytes));
}

/// parseSteamOwnedApps: null for anything but a list of app ids, so an odd
/// answer never reads as "owns nothing".
Set<int>? parseSteamOwnedApps(Object? data) {
  final owned = data is Map ? data['rgOwnedApps'] : null;
  if (owned is! List || !owned.every((id) => id is int)) return null;
  return owned.cast<int>().toSet();
}
