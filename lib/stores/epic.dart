// SPDX-License-Identifier: GPL-3.0-or-later
// Ported from spin311/epic-free-games-claim (utils/epicGames.ts and
// utils/epicMobileGiveaways.ts), GPL-3.0.

import 'dart:convert';

import 'package:http/http.dart' as http;

import '../models/free_game.dart';

const epicApiUrl =
    'https://store-site-backend-static-ipv4.ak.epicgames.com/freeGamesPromotions?locale=en-US';
const epicStoreUrl = 'https://store.epicgames.com/en-US/';
const epicProductBase = 'https://store.epicgames.com/en-US';
const epicFreeGamesUrl = 'https://store.epicgames.com/en-US/free-games';
const epicLoginUrl =
    'https://www.epicgames.com/id/login?redirectUrl=https%3A%2F%2Fstore.epicgames.com%2Fen-US%2F';

/// Epic's mobile store lists the week's Android giveaway; it answers anything
/// but a browser with 403, so it is fetched from inside a store page.
String epicMobileDiscoverUrl(String platform) => Uri.https(
      'egs-platform-service.store.epicgames.com',
      '/api/v2/public/discover/home',
      {
        'count': '10',
        'country': 'US',
        'locale': 'en',
        'platform': platform,
        'start': '0',
        'store': 'EGS',
      },
    ).toString();

/// Forces Epic pages into English so the claim script can match buttons by
/// their English labels, whatever the account's language.
String withEpicEnglishLocale(String url) {
  final uri = Uri.tryParse(url);
  if (uri == null || !uri.host.endsWith('epicgames.com')) return url;
  return uri.replace(queryParameters: {...uri.queryParameters, 'lang': 'en-US'}).toString();
}

String _normalizeSlug(Object? raw) {
  final trimmed = (raw is String ? raw : '').trim().replaceAll(RegExp(r'^/+|/+$'), '');
  if (trimmed.isEmpty) return '';
  return trimmed.split('/').first;
}

/// resolveEpicSlug: the page mappings carry the bare slug; productSlug is a
/// legacy path that can end in "/home".
String resolveEpicSlug(Map<String, dynamic> game) {
  final candidates = <Object?>[
    ...((game['catalogNs']?['mappings'] as List?) ?? []).map((m) => m is Map ? m['pageSlug'] : null),
    ...((game['offerMappings'] as List?) ?? []).map((m) => m is Map ? m['pageSlug'] : null),
    game['productSlug'],
  ];
  for (final c in candidates) {
    final slug = _normalizeSlug(c);
    if (slug.isNotEmpty) return slug;
  }
  return '';
}

Map<String, dynamic>? _firstOffer(Object? groups) {
  if (groups is! List || groups.isEmpty) return null;
  final first = groups.first;
  if (first is! Map) return null;
  final offers = first['promotionalOffers'];
  if (offers is! List || offers.isEmpty || offers.first is! Map) return null;
  return Map<String, dynamic>.from(offers.first as Map);
}

/// partitionEpicPromotions + formatEpicFreeGame: free now (price 0 with a
/// running promotion) and free next (an upcoming 100% promotion). A game is in
/// one list only.
List<FreeGame> parseEpicPromotions(String body) {
  final data = jsonDecode(body);
  final elements = data?['data']?['Catalog']?['searchStore']?['elements'];
  if (elements is! List) {
    throw const FormatException('Epic answered without its game list');
  }
  final games = elements.whereType<Map>().map((e) => Map<String, dynamic>.from(e)).toList();

  final current = games.where((g) {
    final price = g['price']?['totalPrice']?['discountPrice'];
    final promos = g['promotions']?['promotionalOffers'];
    return price == 0 && promos is List && promos.isNotEmpty;
  }).toList();
  final currentTitles = current.map((g) => g['title']).toSet();
  final future = games.where((g) {
    if (currentTitles.contains(g['title'])) return false;
    final offer = _firstOffer(g['promotions']?['upcomingPromotionalOffers']);
    return offer?['discountSetting']?['discountPercentage'] == 0;
  }).toList();

  return [
    ...current.map((g) => _formatEpic(g, false)),
    ...future.map((g) => _formatEpic(g, true)),
  ];
}

FreeGame _formatEpic(Map<String, dynamic> game, bool future) {
  final slug = resolveEpicSlug(game);
  final categories = game['categories'];
  final isBundle = categories is List && categories.any((c) => c is Map && c['path'] == 'bundles');
  final promotions = game['promotions'];
  final groups = promotions is Map
      ? promotions[future ? 'upcomingPromotionalOffers' : 'promotionalOffers']
      : null;
  final promo = _firstOffer(groups) ?? const <String, dynamic>{};
  final images = (game['keyImages'] as List?)?.whereType<Map>().toList() ?? const [];
  String image(String type) =>
      images.firstWhere((i) => i['type'] == type, orElse: () => const {})['url'] as String? ?? '';
  final img = [image('OfferImageWide'), image('Thumbnail'), images.isNotEmpty ? ((images.first['url'] as String?) ?? '') : '']
      .firstWhere((u) => u.isNotEmpty, orElse: () => '');
  return FreeGame(
    title: game['title'] as String? ?? '',
    store: Store.epic,
    link: slug.isNotEmpty ? '$epicProductBase/${isBundle ? 'bundle' : 'p'}/$slug' : epicFreeGamesUrl,
    img: img,
    description: game['description'] as String? ?? '',
    startDate: DateTime.tryParse(promo['startDate'] as String? ?? ''),
    endDate: DateTime.tryParse(promo['endDate'] as String? ?? ''),
    future: future,
  );
}

Future<List<FreeGame>> fetchEpicFreeGames(http.Client client) async {
  final res = await client.get(Uri.parse(epicApiUrl));
  if (res.statusCode != 200) {
    throw http.ClientException('Epic answered ${res.statusCode}');
  }
  return parseEpicPromotions(utf8.decode(res.bodyBytes));
}

/// parseEpicMobileGiveaways, Android only: the iOS copy is EU-only and of no
/// use on an Android phone.
List<FreeGame> parseEpicMobileGiveaways(Object? data, DateTime now) {
  final modules = data is Map ? data['data'] : null;
  if (modules is! List) {
    throw const FormatException("Epic's Android store answered without its shelves");
  }
  final shelf = modules.whereType<Map>().where((m) => m['type'] == 'freeGame').firstOrNull;
  if (shelf == null) return [];
  final offers = shelf['offers'];
  if (offers is! List) throw const FormatException("Epic's Android free-games shelf has no offer list");

  final result = <FreeGame>[];
  for (final offer in offers.whereType<Map>()) {
    final content = offer['content'];
    if (content is! Map) continue;
    final slug = (content['mapping']?['slug'] as String?)?.trim() ?? '';
    final title = (content['title'] as String?)?.trim() ?? '';
    final purchases = ((content['purchase'] as List?) ?? []).whereType<Map>().toList();
    DateTime at(Map p) =>
        DateTime.tryParse(p['purchaseStateEffectiveDate'] as String? ?? '') ?? DateTime.fromMillisecondsSinceEpoch(0);
    purchases.sort((a, b) => at(a).compareTo(at(b)));
    if (slug.isEmpty || title.isEmpty || purchases.isEmpty) continue;
    final started = purchases.where((p) => !at(p).isAfter(now)).length;
    final index = started - 1 < 0 ? 0 : started - 1;
    final current = purchases[index];
    final next = index + 1 < purchases.length ? purchases[index + 1] : null;
    if (current['purchaseType'] != 'Claim') continue;
    final endRaw = current['discount']?['discountEndDate'] ?? next?['purchaseStateEffectiveDate'];
    final media = content['media'];
    result.add(FreeGame(
      title: '$title (Android)',
      store: Store.epic,
      link: '$epicProductBase/p/$slug',
      img: (media?['card16x9']?['imageSrc'] as String?) ?? (media?['appIcon']?['imageSrc'] as String?) ?? '',
      endDate: endRaw is String ? DateTime.tryParse(endRaw) : null,
      android: true,
    ));
  }
  return result;
}

/// mergeEpicGames: each game once, the curated entry first.
List<FreeGame> mergeEpicGames(List<FreeGame> curated, List<FreeGame> extra) {
  final seen = <String>{};
  return [...curated, ...extra].where((g) => seen.add(g.key)).toList();
}
