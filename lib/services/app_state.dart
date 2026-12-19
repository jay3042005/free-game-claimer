// SPDX-License-Identifier: GPL-3.0-or-later

import 'dart:convert';

import 'package:flutter/foundation.dart';
import 'package:http/http.dart' as http;
import 'package:shared_preferences/shared_preferences.dart';

import '../models/free_game.dart';
import '../stores/epic.dart';
import '../stores/steam.dart';
import 'background_refresh.dart';
import 'homedroid.dart';
import 'web_session.dart';

class LogEntry {
  final DateTime at;
  final String text;
  final bool problem;
  LogEntry(this.at, this.text, {this.problem = false});

  Map<String, dynamic> toJson() => {'at': at.toIso8601String(), 'text': text, 'problem': problem};
  factory LogEntry.fromJson(Map<String, dynamic> j) =>
      LogEntry(DateTime.tryParse(j['at'] as String? ?? '') ?? DateTime.now(), j['text'] as String? ?? '',
          problem: j['problem'] as bool? ?? false);
}

class AppState extends ChangeNotifier {
  late SharedPreferences _prefs;

  List<FreeGame> games = [];
  final Map<Store, bool?> loggedIn = {Store.epic: null, Store.steam: null};
  final List<LogEntry> log = [];
  bool refreshing = false;
  DateTime? lastChecked;

  bool claimEpic = true;
  bool claimEpicAndroid = true;
  bool claimSteam = true;
  bool claimOnOpen = false;

  /// The free-games checker on Homedroid (checker/README.md).
  String homedroidAddress = '';
  String homedroidKey = '';
  bool sendSteamOnOpen = false;
  DateTime? steamSentAt;
  bool sending = false;

  /// Background refresh of the Steam session on Homedroid (background_refresh.dart).
  int steamRefreshHours = 0;
  DateTime? steamRefreshAt;
  String steamRefreshResult = '';
  bool steamRefreshProblem = false;

  /// Keys (FreeGame.key) of games a claim confirmed as on the account.
  Set<String> claimedKeys = {};

  Future<void> load() async {
    _prefs = await SharedPreferences.getInstance();
    claimEpic = _prefs.getBool('claimEpic') ?? true;
    claimEpicAndroid = _prefs.getBool('claimEpicAndroid') ?? true;
    claimSteam = _prefs.getBool('claimSteam') ?? true;
    claimOnOpen = _prefs.getBool('claimOnOpen') ?? false;
    claimedKeys = (_prefs.getStringList('claimedKeys') ?? []).toSet();
    homedroidAddress = _prefs.getString('homedroidAddress') ?? '';
    homedroidKey = _prefs.getString('homedroidKey') ?? '';
    sendSteamOnOpen = _prefs.getBool('sendSteamOnOpen') ?? false;
    _readShared();
    final savedGames = _prefs.getString('games');
    if (savedGames != null) {
      games = (jsonDecode(savedGames) as List).map((g) => FreeGame.fromJson(Map<String, dynamic>.from(g))).toList();
    }
    final savedLog = _prefs.getString('log');
    if (savedLog != null) {
      log.addAll((jsonDecode(savedLog) as List).map((e) => LogEntry.fromJson(Map<String, dynamic>.from(e))));
    }
    lastChecked = DateTime.tryParse(_prefs.getString('lastChecked') ?? '');
    for (final s in Store.values) {
      final v = _prefs.getString('loggedIn_${s.name}');
      loggedIn[s] = v == null ? null : v == 'true';
    }
    notifyListeners();
  }

  /// Values the background refresh also writes, read again from storage.
  void _readShared() {
    steamSentAt = DateTime.tryParse(_prefs.getString('steamSentAt') ?? '');
    steamRefreshHours = _prefs.getInt('steamRefreshHours') ?? 0;
    steamRefreshAt = DateTime.tryParse(_prefs.getString('steamRefreshAt') ?? '');
    steamRefreshResult = _prefs.getString('steamRefreshResult') ?? '';
    steamRefreshProblem = _prefs.getBool('steamRefreshProblem') ?? false;
  }

  /// Picks up what the background refresh did while the app was closed.
  Future<void> reloadShared() async {
    await _prefs.reload();
    _readShared();
    notifyListeners();
  }

  Future<void> setRefreshHours(int hours) async {
    steamRefreshHours = hours;
    await _prefs.setInt('steamRefreshHours', hours);
    await scheduleRefresh(hours);
    addLog(hours == 0
        ? 'Stopped refreshing your Steam session for Homedroid'
        : 'Your Steam session for Homedroid now refreshes every $hours hours');
    notifyListeners();
  }

  bool isEnabled(Store s) => s == Store.epic ? claimEpic : claimSteam;

  Future<void> setSetting(String key, bool value) async {
    switch (key) {
      case 'claimEpic':
        claimEpic = value;
      case 'claimEpicAndroid':
        claimEpicAndroid = value;
      case 'claimSteam':
        claimSteam = value;
      case 'claimOnOpen':
        claimOnOpen = value;
      case 'sendSteamOnOpen':
        sendSteamOnOpen = value;
    }
    await _prefs.setBool(key, value);
    notifyListeners();
  }

  void addLog(String text, {bool problem = false}) {
    log.insert(0, LogEntry(DateTime.now(), text, problem: problem));
    if (log.length > 200) log.removeRange(200, log.length);
    _prefs.setString('log', jsonEncode(log.map((e) => e.toJson()).toList()));
    notifyListeners();
  }

  Future<void> clearLog() async {
    log.clear();
    await _prefs.remove('log');
    notifyListeners();
  }

  Future<void> setLoggedIn(Store s, bool? value) async {
    loggedIn[s] = value;
    if (value == null) {
      await _prefs.remove('loggedIn_${s.name}');
    } else {
      await _prefs.setString('loggedIn_${s.name}', '$value');
    }
    notifyListeners();
  }

  Future<void> refreshLoginStates() async {
    for (final s in Store.values) {
      final state = await readLoginState(s);
      // A failed read leaves the last known state alone (loginState.ts).
      if (state != null) await setLoggedIn(s, state);
    }
  }

  /// Lists the current and upcoming free games of the stores turned on.
  Future<void> refreshGames() async {
    if (refreshing) return;
    refreshing = true;
    notifyListeners();
    final client = http.Client();
    final found = <FreeGame>[];
    try {
      if (claimEpic) {
        var epic = <FreeGame>[];
        try {
          epic = await fetchEpicFreeGames(client);
        } catch (e) {
          addLog('Could not list Epic\'s free games: $e', problem: true);
        }
        if (claimEpicAndroid) {
          try {
            epic = mergeEpicGames(epic, await fetchEpicAndroidGiveaways());
          } catch (e) {
            addLog('Could not read Epic\'s Android giveaway: $e', problem: true);
          }
        }
        found.addAll(epic);
      }
      if (claimSteam) {
        try {
          final steam = await fetchSteamFreeGames(client);
          final owned = steam.isEmpty ? null : await fetchSteamOwnedApps();
          for (final g in steam) {
            final id = steamAppId(g.link);
            if (owned != null && id != null && owned.contains(id)) {
              g.claimed = true;
              claimedKeys.add(g.key);
            }
          }
          found.addAll(steam);
        } catch (e) {
          addLog('Could not list Steam\'s free games: $e', problem: true);
        }
      }
      for (final g in found) {
        if (claimedKeys.contains(g.key)) g.claimed = true;
      }
      games = found;
      lastChecked = DateTime.now();
      await _prefs.setString('games', jsonEncode(games.map((g) => g.toJson()).toList()));
      await _prefs.setString('lastChecked', lastChecked!.toIso8601String());
      await _prefs.setStringList('claimedKeys', claimedKeys.toList());
    } finally {
      client.close();
      refreshing = false;
      notifyListeners();
    }
  }

  /// What a claim run should open: free now, not known to be owned, its store
  /// turned on and not known to be signed out.
  List<FreeGame> claimQueue() => games
      .where((g) => !g.future && !g.claimed && isEnabled(g.store) && loggedIn[g.store] != false)
      .where((g) => !g.android || claimEpicAndroid)
      .toList();

  bool get homedroidSet => homedroidAddress.trim().isNotEmpty && homedroidKey.trim().isNotEmpty;

  Future<void> setHomedroid(String address, String key) async {
    homedroidAddress = address.trim();
    homedroidKey = key.trim();
    await _prefs.setString('homedroidAddress', homedroidAddress);
    await _prefs.setString('homedroidKey', homedroidKey);
    notifyListeners();
  }

  /// Sends the app's Steam session to the checker. With [onlyIfChanged], it
  /// is sent only when it differs from the one sent last (when the app opens).
  Future<SendResult> sendSteamToHomedroid({bool onlyIfChanged = false}) async {
    if (!homedroidSet) return const SendResult(false, 'Type the checker\'s address and app key first');
    if (sending) return const SendResult(false, 'Already sending');
    final session = await readSteamSession();
    if (session == null) return const SendResult(false, 'Sign in to Steam in this app first');
    final fp = fingerprint(session);
    await _prefs.reload();
    if (onlyIfChanged && fp == _prefs.getString('steamSentFingerprint')) {
      return const SendResult(true, 'Homedroid already has this Steam session');
    }
    sending = true;
    notifyListeners();
    try {
      final r = await sendSteamSession(homedroidAddress, homedroidKey, session);
      if (r.ok) {
        steamSentAt = DateTime.now();
        await _prefs.setString('steamSentFingerprint', fp);
        await _prefs.setString('steamSentAt', steamSentAt!.toIso8601String());
      }
      addLog(r.ok ? 'Sent your Steam session to Homedroid' : 'Couldn\'t send your Steam session to Homedroid: ${r.message}',
          problem: !r.ok);
      return r;
    } finally {
      sending = false;
      notifyListeners();
    }
  }

  Future<SendResult> removeSteamFromHomedroid() async {
    if (!homedroidSet) return const SendResult(false, 'Type the checker\'s address and app key first');
    final r = await removeSteamSession(homedroidAddress, homedroidKey);
    if (r.ok) {
      steamSentAt = null;
      // Otherwise the background refresh would send it straight back.
      if (steamRefreshHours > 0) await setRefreshHours(0);
      await _prefs.remove('steamSentFingerprint');
      await _prefs.remove('steamSentAt');
    }
    addLog(r.ok ? 'Removed your Steam session from Homedroid' : 'Couldn\'t remove your Steam session from Homedroid: ${r.message}',
        problem: !r.ok);
    return r;
  }

  Future<void> markClaimed(FreeGame game) async {
    game.claimed = true;
    claimedKeys.add(game.key);
    await _prefs.setStringList('claimedKeys', claimedKeys.toList());
    await _prefs.setString('games', jsonEncode(games.map((g) => g.toJson()).toList()));
    notifyListeners();
  }
}
