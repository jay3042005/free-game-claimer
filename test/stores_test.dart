// SPDX-License-Identifier: GPL-3.0-or-later
// Cases ported from the extension's epicGames.test.ts,
// epicMobileGiveaways.test.ts and steamGames.test.ts.

import 'dart:convert';

import 'package:flutter_test/flutter_test.dart';
import 'package:free_game_claimer/models/free_game.dart';
import 'package:free_game_claimer/stores/epic.dart';
import 'package:free_game_claimer/stores/steam.dart';

String epicPayload(List<Map<String, dynamic>> elements) => jsonEncode({
      'data': {
        'Catalog': {
          'searchStore': {'elements': elements}
        }
      }
    });

final currentlyFree = <String, dynamic>{
  'title': 'Cardpocalypse Standard Edition',
  'productSlug': 'cardpocalypse/home',
  'catalogNs': {
    'mappings': [
      {'pageSlug': 'cardpocalypse'}
    ]
  },
  'categories': [
    {'path': 'freegames'},
    {'path': 'games'}
  ],
  'keyImages': [
    {'type': 'Thumbnail', 'url': 'https://cdn/thumb.jpg'},
    {'type': 'OfferImageWide', 'url': 'https://cdn/wide.jpg'},
  ],
  'price': {
    'totalPrice': {'discountPrice': 0}
  },
  'promotions': {
    'promotionalOffers': [
      {
        'promotionalOffers': [
          {
            'startDate': '2026-12-11T16:00:00.000Z',
            'endDate': '2026-12-18T16:00:00.000Z',
            'discountSetting': {'discountPercentage': 0}
          }
        ]
      }
    ]
  },
};

final upcomingFree = <String, dynamic>{
  'title': 'Breathedge',
  'productSlug': 'breathedge',
  'price': {
    'totalPrice': {'discountPrice': 2499}
  },
  'promotions': {
    'upcomingPromotionalOffers': [
      {
        'promotionalOffers': [
          {'startDate': '2026-12-18T16:00:00.000Z', 'discountSetting': {'discountPercentage': 0}}
        ]
      }
    ]
  },
};

final upcomingDiscount = <String, dynamic>{
  'title': 'Ghostrunner 2',
  'price': {
    'totalPrice': {'discountPrice': 3999}
  },
  'promotions': {
    'upcomingPromotionalOffers': [
      {
        'promotionalOffers': [
          {'discountSetting': {'discountPercentage': 20}}
        ]
      }
    ]
  },
};

void main() {
  group('Epic weekly games', () {
    test('splits current and upcoming free games', () {
      final games = parseEpicPromotions(epicPayload([currentlyFree, upcomingFree, upcomingDiscount]));
      expect(games.where((g) => !g.future).map((g) => g.title), ['Cardpocalypse Standard Edition']);
      expect(games.where((g) => g.future).map((g) => g.title), ['Breathedge']);
    });

    test('builds the product link from the page slug, not a /home path', () {
      final game = parseEpicPromotions(epicPayload([currentlyFree])).single;
      expect(game.link, 'https://store.epicgames.com/en-US/p/cardpocalypse');
      expect(game.img, 'https://cdn/wide.jpg');
      expect(game.endDate, DateTime.utc(2026, 12, 18, 16));
      expect(game.key, 'p/cardpocalypse');
    });

    test('uses /bundle/ for bundles and the hub when there is no slug', () {
      final bundle = {
        ...currentlyFree,
        'categories': [
          {'path': 'bundles'}
        ]
      };
      expect(parseEpicPromotions(epicPayload([bundle])).single.link, contains('/bundle/cardpocalypse'));
      final noSlug = {...currentlyFree, 'productSlug': null, 'catalogNs': null};
      expect(parseEpicPromotions(epicPayload([noSlug])).single.link, epicFreeGamesUrl);
    });

    test('never lists a currently free game as upcoming', () {
      final both = {
        ...currentlyFree,
        'promotions': {
          ...(currentlyFree['promotions'] as Map),
          'upcomingPromotionalOffers': (upcomingFree['promotions'] as Map)['upcomingPromotionalOffers'],
        }
      };
      final games = parseEpicPromotions(epicPayload([both]));
      expect(games, hasLength(1));
      expect(games.single.future, isFalse);
    });

    test('rejects an answer without the game list', () {
      expect(() => parseEpicPromotions('{"data":{}}'), throwsFormatException);
    });

    test('forces English on Epic pages only', () {
      expect(withEpicEnglishLocale('https://store.epicgames.com/de/p/x?lang=de'),
          'https://store.epicgames.com/de/p/x?lang=en-US');
      expect(withEpicEnglishLocale('https://store.steampowered.com/app/1/'), 'https://store.steampowered.com/app/1/');
    });

    test('the product key matches the link and the page the claim lands on', () {
      expect(epicProductKey('https://store.epicgames.com/en-US/p/cardpocalypse'), 'p/cardpocalypse');
      expect(epicProductKey('https://store.epicgames.com/p/cardpocalypse?lang=en-US'), 'p/cardpocalypse');
      expect(epicProductKey(epicFreeGamesUrl), isNull);
    });
  });

  group("Epic's Android giveaway", () {
    final now = DateTime.utc(2026, 11, 30, 12, 15);
    Map<String, dynamic> offer(String title, String slug, List<Map<String, dynamic>> purchase) => {
          'content': {
            'title': title,
            'mapping': {'slug': slug},
            'media': {
              'card16x9': {'imageSrc': 'https://cdn/$slug-wide.png'}
            },
            'purchase': purchase,
          }
        };
    final discover = {
      'data': [
        {
          'type': 'featured',
          'offers': [
            offer('Fortnite', 'fortnite', [
              {'purchaseType': 'Claim', 'purchaseStateEffectiveDate': '2026-01-01T00:00:00.000Z'}
            ])
          ]
        },
        {
          'type': 'freeGame',
          'offers': [
            offer('A Tiny Sticker Tale', 'a-tiny-sticker-tale-android-7c58b7', [
              {
                'purchaseType': 'Purchase',
                'purchaseStateEffectiveDate': '2026-12-03T16:00:00.001Z',
              },
              {
                'purchaseType': 'Claim',
                'purchaseStateEffectiveDate': '2026-11-30T12:03:00.000Z',
                'discount': {'discountEndDate': '2026-12-03T16:00:00.000Z'},
              },
            ]),
            offer('Ended', 'ended-android', [
              {'purchaseType': 'Claim', 'purchaseStateEffectiveDate': '2026-11-01T00:00:00.000Z'},
              {'purchaseType': 'Purchase', 'purchaseStateEffectiveDate': '2026-11-20T00:00:00.000Z'},
            ]),
          ]
        },
      ]
    };

    test('lists the free-game shelf only, while its claim runs', () {
      final games = parseEpicMobileGiveaways(discover, now);
      expect(games.map((g) => g.title), ['A Tiny Sticker Tale (Android)']);
      final game = games.single;
      expect(game.link, 'https://store.epicgames.com/en-US/p/a-tiny-sticker-tale-android-7c58b7');
      expect(game.android, isTrue);
      expect(game.endDate, DateTime.utc(2026, 12, 3, 16));
    });

    test('a week without the shelf has no giveaway; no shelves at all is an error', () {
      expect(parseEpicMobileGiveaways({'data': []}, now), isEmpty);
      expect(() => parseEpicMobileGiveaways({'oops': 1}, now), throwsFormatException);
    });

    test('merging keeps the curated entry of a game listed twice', () {
      final a = FreeGame(title: 'A', store: Store.epic, link: '$epicProductBase/p/a');
      final a2 = FreeGame(title: 'A again', store: Store.epic, link: '$epicProductBase/p/a');
      final b = FreeGame(title: 'B', store: Store.epic, link: '$epicProductBase/p/b');
      expect(mergeEpicGames([a], [a2, b]).map((g) => g.title), ['A', 'B']);
    });
  });

  group('Steam', () {
    String page(String rows) => '''
      <div id="global_header"><div id="global_actions"></div></div>
      <div id="search_result_container"><div id="search_resultsRows">$rows</div></div>''';

    test('reads the free games from the search page', () {
      final games = parseSteamFreeGames(page('''
        <a class="search_result_row" href="https://store.steampowered.com/app/1234/Some_Game/?snr=1">
          <div class="search_capsule"><img src="https://cdn/1234.jpg"></div>
          <span class="title">Some Game</span></a>
        <a class="search_result_row" href="/app/99/Other/"><span class="title">Other</span><img data-src="/img/99.jpg"></a>'''));
      expect(games.map((g) => g.title), ['Some Game', 'Other']);
      expect(games.first.key, 'app/1234');
      expect(games.last.link, 'https://store.steampowered.com/app/99/Other/');
      expect(games.last.img, 'https://store.steampowered.com/img/99.jpg');
    });

    test('drops a row sold with its own price and the link\'s position token (#350)', () {
      final games = parseSteamFreeGames(page('''
        <a class="search_result_row" href="/app/1/Free/?snr=1_7"><span class="title">Free</span>
          <div class="search_price_discount_combined" data-price-final="0"></div></a>
        <a class="search_result_row" href="/app/2/Priced/"><span class="title">Priced</span>
          <div class="search_price_discount_combined" data-price-final="1999"></div></a>
        <a class="search_result_row" href="/app/3/Odd/"><span class="title">Odd</span>
          <div data-price-final=""></div></a>'''));
      expect(games.map((g) => g.title), ['Free', 'Odd']);
      expect(games.first.link, 'https://store.steampowered.com/app/1/Free/');
    });

    test('an empty result list is no games; a missing one means the page changed', () {
      expect(parseSteamFreeGames(page('')), isEmpty);
      expect(() => parseSteamFreeGames('<html><body>Access denied</body></html>'), throwsFormatException);
    });

    test('ownership: only a list of app ids counts', () {
      expect(parseSteamOwnedApps({'rgOwnedApps': [1, 2]}), {1, 2});
      expect(parseSteamOwnedApps({'rgOwnedApps': ['x']}), isNull);
      expect(parseSteamOwnedApps(null), isNull);
    });
  });

  test('a game survives a save and load', () {
    final g = FreeGame(
        title: 'T', store: Store.steam, link: 'https://store.steampowered.com/app/5/', claimed: true, endDate: DateTime.utc(2026));
    final back = FreeGame.fromJson(jsonDecode(jsonEncode(g.toJson())) as Map<String, dynamic>);
    expect(back.store, Store.steam);
    expect(back.claimed, isTrue);
    expect(back.endDate, DateTime.utc(2026));
  });
}
