// SPDX-License-Identifier: GPL-3.0-or-later
// Ported from spin311/epic-free-games-claim (types/freeGame.ts), GPL-3.0.

enum Store { epic, steam }

extension StoreName on Store {
  String get label => this == Store.epic ? 'Epic Games' : 'Steam';
}

class FreeGame {
  final String title;
  final Store store;
  final String link;
  final String img;
  final String description;
  final DateTime? startDate;
  final DateTime? endDate;

  /// Announced as free next, not claimable yet.
  final bool future;

  /// Epic's weekly Android giveaway (from its mobile store).
  final bool android;

  /// Known to be on the account: Steam's ownership list, or a claim run that
  /// confirmed it for Epic.
  bool claimed;

  FreeGame({
    required this.title,
    required this.store,
    required this.link,
    this.img = '',
    this.description = '',
    this.startDate,
    this.endDate,
    this.future = false,
    this.android = false,
    this.claimed = false,
  });

  /// What identifies the game across runs: Epic's `p/<slug>` key, Steam's app
  /// id, else the link.
  String get key {
    if (store == Store.epic) return epicProductKey(link) ?? link;
    final id = steamAppId(link);
    return id != null ? 'app/$id' : link;
  }

  Map<String, dynamic> toJson() => {
        'title': title,
        'store': store.name,
        'link': link,
        'img': img,
        'description': description,
        'startDate': startDate?.toIso8601String(),
        'endDate': endDate?.toIso8601String(),
        'future': future,
        'android': android,
        'claimed': claimed,
      };

  factory FreeGame.fromJson(Map<String, dynamic> j) => FreeGame(
        title: j['title'] as String? ?? '',
        store: j['store'] == 'steam' ? Store.steam : Store.epic,
        link: j['link'] as String? ?? '',
        img: j['img'] as String? ?? '',
        description: j['description'] as String? ?? '',
        startDate: DateTime.tryParse(j['startDate'] as String? ?? ''),
        endDate: DateTime.tryParse(j['endDate'] as String? ?? ''),
        future: j['future'] as bool? ?? false,
        android: j['android'] as bool? ?? false,
        claimed: j['claimed'] as bool? ?? false,
      );
}

/// `p/<slug>` or `bundle/<slug>` (epicGames.ts epicProductKey): what the link
/// built from the API and the page a claim lands on have in common.
String? epicProductKey(String url) {
  final uri = Uri.tryParse(url);
  if (uri == null) return null;
  final m = RegExp(r'/(p|bundle)/([^/]+)').firstMatch(uri.path);
  return m == null ? null : '${m.group(1)}/${m.group(2)}';
}

/// steamOwnership.ts steamAppId.
int? steamAppId(String link) {
  final uri = Uri.tryParse(link);
  if (uri == null) return null;
  final m = RegExp(r'/app/(\d+)').firstMatch(uri.path);
  return m == null ? null : int.tryParse(m.group(1)!);
}
