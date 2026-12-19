// SPDX-License-Identifier: GPL-3.0-or-later

import 'package:flutter/material.dart';
import 'package:flutter/services.dart';

import '../models/free_game.dart';
import '../services/app_state.dart';
import '../services/background_refresh.dart';
import '../services/homedroid.dart';
import '../services/web_session.dart';
import 'claim_screen.dart';
import 'sign_in_screen.dart';

const _months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

String _date(DateTime d) {
  final l = d.toLocal();
  return '${_months[l.month - 1]} ${l.day}';
}

String _time(DateTime d) {
  final l = d.toLocal();
  return '${_date(l)}, ${l.hour.toString().padLeft(2, '0')}:${l.minute.toString().padLeft(2, '0')}';
}

class HomeScreen extends StatefulWidget {
  final AppState app;
  const HomeScreen({super.key, required this.app});

  @override
  State<HomeScreen> createState() => _HomeScreenState();
}

class _HomeScreenState extends State<HomeScreen> with WidgetsBindingObserver {
  int _tab = 0;

  AppState get app => widget.app;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addObserver(this);
    WidgetsBinding.instance.addPostFrameCallback((_) => _startup());
  }

  @override
  void dispose() {
    WidgetsBinding.instance.removeObserver(this);
    super.dispose();
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    if (state == AppLifecycleState.resumed) app.reloadShared();
  }

  Future<void> _startup() async {
    await app.refreshLoginStates();
    if (app.sendSteamOnOpen && app.homedroidSet && app.loggedIn[Store.steam] == true) {
      await app.sendSteamToHomedroid(onlyIfChanged: true);
    }
    await app.refreshGames();
    if (app.claimOnOpen && mounted) await _claimNow(auto: true);
  }

  Future<void> _claimNow({bool auto = false}) async {
    if (!auto) await app.refreshGames();
    final queue = app.claimQueue();
    if (!mounted) return;
    if (queue.isEmpty) {
      if (!auto) {
        final signedOut = Store.values.where((s) => app.isEnabled(s) && app.loggedIn[s] == false);
        final hint = signedOut.isEmpty ? '' : ' Sign in to ${signedOut.map((s) => s.label).join(' and ')} first.';
        ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text('Nothing new to claim.$hint')));
      }
      return;
    }
    app.addLog('Claim run started: ${queue.length} game${queue.length == 1 ? '' : 's'}');
    await Navigator.of(context).push(MaterialPageRoute<void>(builder: (_) => ClaimScreen(app: app, queue: queue)));
  }

  Future<void> _signIn(Store s) async {
    final seen = await Navigator.of(context).push(MaterialPageRoute<bool>(builder: (_) => SignInScreen(store: s)));
    if (seen == true) {
      // The store's own page said so on the sign-in screen.
      await app.setLoggedIn(s, true);
      app.addLog('Signed in to ${s.label}');
      return;
    }
    final state = await readLoginState(s);
    if (state != null) await app.setLoggedIn(s, state);
    app.addLog(switch (state) {
      true => 'Signed in to ${s.label}',
      false => '${s.label} still shows you signed out. Try the sign-in again, or Start sign-in over from its menu.',
      null => 'Couldn\'t check ${s.label}\'s sign-in just now',
    }, problem: state != true);
  }

  void _say(String text) {
    if (!mounted) return;
    ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(text)));
  }

  /// Copies a store's session after a warning, and clears it from the
  /// clipboard a minute later if it is still there.
  Future<void> _copySession(Store s) async {
    final session = s == Store.steam ? await readSteamSession() : await readEpicSession();
    if (!mounted) return;
    if (session == null) return _say('Sign in to ${s.label} in this app first.');
    final go = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: Text('Copy your ${s.label} session?'),
        content: Text([
          'Anyone who has this is signed in to your ${s.label} account'
              '${s == Store.steam ? ' and can spend your Steam Wallet' : ''}. '
              'Paste it only into your own Homedroid settings, never into a chat or a website.',
          if (s == Store.steam) 'It\'s the steamLoginSecure value: paste it into STEAM_LOGIN_SECURE in Homedroid.',
          if (s == Store.epic)
            'The checker on Homedroid doesn\'t use an Epic session: Epic games are claimed in this app, '
                'because Epic\'s checkout often shows a captcha that a server can\'t answer.',
          'It\'s cleared from your clipboard after 60 seconds.',
        ].join('\n\n')),
        actions: [
          TextButton(onPressed: () => Navigator.pop(ctx, false), child: const Text('Cancel')),
          FilledButton(onPressed: () => Navigator.pop(ctx, true), child: const Text('Copy')),
        ],
      ),
    );
    if (go != true) return;
    await Clipboard.setData(ClipboardData(text: session));
    _say('${s.label} session copied. It\'s cleared from the clipboard in 60 seconds.');
    Future.delayed(const Duration(seconds: 60), () async {
      try {
        final now = await Clipboard.getData(Clipboard.kTextPlain);
        if (now?.text == session) await Clipboard.setData(const ClipboardData(text: ''));
      } catch (_) {}
    });
  }

  Future<void> _sendSteam() async {
    final r = await app.sendSteamToHomedroid();
    _say(r.ok && r.expiresAt != null ? '${r.message}. Good until ${_time(r.expiresAt!)}.' : r.message);
  }

  Future<void> _editHomedroid() async {
    final address = TextEditingController(text: app.homedroidAddress);
    final key = TextEditingController(text: app.homedroidKey);
    var hide = true;
    final save = await showDialog<bool>(
      context: context,
      builder: (ctx) => StatefulBuilder(
        builder: (ctx, setLocal) => AlertDialog(
          title: const Text('Homedroid checker'),
          content: SingleChildScrollView(
            child: Column(
              mainAxisSize: MainAxisSize.min,
              children: [
                TextField(
                  controller: address,
                  keyboardType: TextInputType.url,
                  autocorrect: false,
                  decoration: const InputDecoration(
                    labelText: 'Checker address',
                    hintText: 'free-games.example.com or 192.168.1.20:8790',
                    helperText: 'https, or your home Wi-Fi address',
                  ),
                ),
                const SizedBox(height: 12),
                TextField(
                  controller: key,
                  obscureText: hide,
                  autocorrect: false,
                  enableSuggestions: false,
                  decoration: InputDecoration(
                    labelText: 'App key',
                    helperText: 'The same as CLAIMER_APP_KEY in Homedroid',
                    suffixIcon: IconButton(
                      icon: Icon(hide ? Icons.visibility : Icons.visibility_off),
                      onPressed: () => setLocal(() => hide = !hide),
                    ),
                  ),
                ),
              ],
            ),
          ),
          actions: [
            TextButton(onPressed: () => Navigator.pop(ctx, false), child: const Text('Cancel')),
            FilledButton(onPressed: () => Navigator.pop(ctx, true), child: const Text('Save')),
          ],
        ),
      ),
    );
    if (save != true) return;
    if (address.text.trim().isNotEmpty) {
      try {
        checkerBase(address.text);
      } on FormatException catch (e) {
        return _say(e.message);
      }
    }
    await app.setHomedroid(address.text, key.text);
    _say('Saved.');
  }

  Widget _homedroidCard(BuildContext context) {
    final signedIn = app.loggedIn[Store.steam] == true;
    return Card(
      child: Padding(
        padding: const EdgeInsets.all(12),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text('Steam auto-claim on Homedroid', style: Theme.of(context).textTheme.titleMedium),
            const SizedBox(height: 4),
            Text(
              app.homedroidSet
                  ? 'Checker: ${app.homedroidAddress}${app.steamSentAt != null ? '\nSteam session sent ${_time(app.steamSentAt!)}' : ''}'
                  : 'Send your Steam session from this app to the free-games checker, so it can add free Steam games '
                      'while your phone is off. Set CLAIMER_APP_KEY in Homedroid first, then type the address and key here.',
              style: Theme.of(context).textTheme.bodySmall,
            ),
            ListTile(
              contentPadding: EdgeInsets.zero,
              title: const Text('Keep it fresh in the background'),
              subtitle: Text(
                app.steamRefreshHours == 0
                    ? 'Steam\'s session lasts about a day. The app can renew it and send it on while closed.'
                    : app.steamRefreshAt == null
                        ? 'Renews your Steam session and sends it to Homedroid, even when the app is closed'
                        : 'Last run ${_time(app.steamRefreshAt!)}: ${app.steamRefreshResult}',
                style: app.steamRefreshProblem && app.steamRefreshHours > 0
                    ? TextStyle(color: Theme.of(context).colorScheme.error)
                    : null,
              ),
              trailing: DropdownButton<int>(
                value: refreshChoices.contains(app.steamRefreshHours) ? app.steamRefreshHours : 0,
                onChanged: app.homedroidSet && signedIn
                    ? (v) async {
                        await app.setRefreshHours(v ?? 0);
                        if ((v ?? 0) > 0) {
                          _say('Your Steam session will refresh every $v hours while your phone is online');
                        }
                      }
                    : null,
                items: [
                  for (final h in refreshChoices)
                    DropdownMenuItem(value: h, child: Text(h == 0 ? 'Off' : 'Every $h h')),
                ],
              ),
            ),
            SwitchListTile(
              contentPadding: EdgeInsets.zero,
              title: const Text('Send it again when it changes'),
              subtitle: const Text('When the app opens and Steam has given you a new session'),
              value: app.sendSteamOnOpen,
              onChanged: app.homedroidSet ? (v) => app.setSetting('sendSteamOnOpen', v) : null,
            ),
            Wrap(
              spacing: 8,
              runSpacing: 4,
              children: [
                FilledButton.tonal(
                  onPressed: app.homedroidSet && signedIn && !app.sending ? _sendSteam : null,
                  child: Text(app.sending ? 'Sending...' : 'Send Steam session'),
                ),
                TextButton(onPressed: _editHomedroid, child: Text(app.homedroidSet ? 'Change' : 'Set up')),
                if (app.homedroidSet && app.steamSentAt != null)
                  TextButton(
                    onPressed: () async => _say((await app.removeSteamFromHomedroid()).message),
                    child: const Text('Remove from Homedroid'),
                  ),
              ],
            ),
            if (!signedIn)
              Text('Sign in to Steam above first.', style: Theme.of(context).textTheme.bodySmall),
          ],
        ),
      ),
    );
  }

  Future<void> _signOut(Store s) async {
    await clearStoreCookies(s);
    await app.setLoggedIn(s, false);
    app.addLog('Signed out of ${s.label} in this app');
  }

  @override
  Widget build(BuildContext context) {
    return ListenableBuilder(
      listenable: app,
      builder: (context, _) => Scaffold(
        appBar: AppBar(
          title: const Text('Free Game Claimer'),
          actions: [
            IconButton(
              tooltip: 'Check again',
              onPressed: app.refreshing ? null : () => app.refreshGames(),
              icon: const Icon(Icons.refresh),
            ),
          ],
          bottom: app.refreshing
              ? const PreferredSize(preferredSize: Size.fromHeight(2), child: LinearProgressIndicator(minHeight: 2))
              : null,
        ),
        body: switch (_tab) {
          0 => _gamesTab(context),
          1 => _storesTab(context),
          _ => _logTab(context),
        },
        floatingActionButton: _tab == 0
            ? FloatingActionButton.extended(
                onPressed: app.refreshing ? null : _claimNow,
                icon: const Icon(Icons.download_done),
                label: const Text('Claim now'),
              )
            : null,
        bottomNavigationBar: NavigationBar(
          selectedIndex: _tab,
          onDestinationSelected: (i) => setState(() => _tab = i),
          destinations: const [
            NavigationDestination(icon: Icon(Icons.videogame_asset_outlined), label: 'Free games'),
            NavigationDestination(icon: Icon(Icons.storefront_outlined), label: 'Stores'),
            NavigationDestination(icon: Icon(Icons.list_alt), label: 'Log'),
          ],
        ),
      ),
    );
  }

  Widget _gamesTab(BuildContext context) {
    final current = app.games.where((g) => !g.future).toList();
    final upcoming = app.games.where((g) => g.future).toList();
    return RefreshIndicator(
      onRefresh: app.refreshGames,
      child: ListView(
        padding: const EdgeInsets.fromLTRB(12, 12, 12, 96),
        children: [
          if (app.lastChecked != null)
            Padding(
              padding: const EdgeInsets.only(bottom: 8, left: 4),
              child: Text('Checked ${_time(app.lastChecked!)}', style: Theme.of(context).textTheme.bodySmall),
            ),
          if (current.isEmpty && !app.refreshing)
            const Padding(
              padding: EdgeInsets.all(24),
              child: Text('No free games found right now. Pull down to check again.'),
            ),
          ...current.map((g) => _GameCard(game: g)),
          if (upcoming.isNotEmpty) ...[
            Padding(
              padding: const EdgeInsets.fromLTRB(4, 16, 4, 8),
              child: Text('Coming next', style: Theme.of(context).textTheme.titleMedium),
            ),
            ...upcoming.map((g) => _GameCard(game: g)),
          ],
        ],
      ),
    );
  }

  Widget _storesTab(BuildContext context) {
    Widget storeTile(Store s) {
      final state = app.loggedIn[s];
      final label = state == null ? 'Not checked yet' : (state ? 'Signed in' : 'Signed out');
      return Card(
        child: Padding(
          padding: const EdgeInsets.all(12),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Row(
                children: [
                  Expanded(child: Text(s.label, style: Theme.of(context).textTheme.titleMedium)),
                  Chip(
                    label: Text(label),
                    avatar: Icon(state == true ? Icons.check_circle : Icons.info_outline, size: 18),
                  ),
                ],
              ),
              SwitchListTile(
                contentPadding: EdgeInsets.zero,
                title: Text('Claim ${s.label} games'),
                value: app.isEnabled(s),
                onChanged: (v) => app.setSetting(s == Store.epic ? 'claimEpic' : 'claimSteam', v),
              ),
              if (s == Store.epic)
                SwitchListTile(
                  contentPadding: EdgeInsets.zero,
                  title: const Text("Include Epic's weekly Android game"),
                  value: app.claimEpicAndroid,
                  onChanged: app.claimEpic ? (v) => app.setSetting('claimEpicAndroid', v) : null,
                ),
              Wrap(
                spacing: 8,
                children: [
                  FilledButton.tonal(onPressed: () => _signIn(s), child: Text(state == true ? 'Open store' : 'Sign in')),
                  if (state == true) TextButton(onPressed: () => _signOut(s), child: const Text('Sign out')),
                  if (state == true) TextButton(onPressed: () => _copySession(s), child: const Text('Copy session')),
                ],
              ),
            ],
          ),
        ),
      );
    }

    return ListView(
      padding: const EdgeInsets.all(12),
      children: [
        storeTile(Store.epic),
        storeTile(Store.steam),
        _homedroidCard(context),
        Card(
          child: SwitchListTile(
            title: const Text('Claim when the app opens'),
            subtitle: const Text('Checks the stores and claims anything new each time you open the app.'),
            value: app.claimOnOpen,
            onChanged: (v) => app.setSetting('claimOnOpen', v),
          ),
        ),
        const Padding(
          padding: EdgeInsets.all(12),
          child: Text(
            'You sign in on each store\'s own page inside this app. The app never sees or keeps your password; '
            'the store\'s sign-in stays in the app like it would in a browser. Your Steam session leaves the app '
            'only when you send it to your own Homedroid checker or copy it.\n\n'
            'Based on Free Game Claimer by spin311 (github.com/spin311/epic-free-games-claim), GPL-3.0.',
          ),
        ),
      ],
    );
  }

  Widget _logTab(BuildContext context) {
    if (app.log.isEmpty) {
      return const Center(child: Text('Nothing here yet.'));
    }
    return Column(
      children: [
        Align(
          alignment: Alignment.centerRight,
          child: TextButton(onPressed: app.clearLog, child: const Text('Clear log')),
        ),
        Expanded(
          child: ListView.separated(
            itemCount: app.log.length,
            separatorBuilder: (_, _) => const Divider(height: 1),
            itemBuilder: (_, i) {
              final e = app.log[i];
              return ListTile(
                dense: true,
                leading: Icon(e.problem ? Icons.warning_amber : Icons.check, size: 20),
                title: Text(e.text),
                subtitle: Text(_time(e.at)),
              );
            },
          ),
        ),
      ],
    );
  }
}

class _GameCard extends StatelessWidget {
  final FreeGame game;
  const _GameCard({required this.game});

  @override
  Widget build(BuildContext context) {
    final meta = [
      game.store.label,
      if (game.future && game.startDate != null) 'Free from ${_date(game.startDate!)}',
      if (!game.future && game.endDate != null) 'Free until ${_date(game.endDate!)}',
    ].join(' · ');
    return Card(
      clipBehavior: Clip.antiAlias,
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          SizedBox(
            width: 120,
            height: 72,
            child: game.img.startsWith('http')
                ? Image.network(game.img, fit: BoxFit.cover, errorBuilder: (_, _, _) => const SizedBox())
                : const ColoredBox(color: Colors.black12),
          ),
          Expanded(
            child: Padding(
              padding: const EdgeInsets.all(10),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(game.title, style: Theme.of(context).textTheme.titleSmall, maxLines: 2, overflow: TextOverflow.ellipsis),
                  const SizedBox(height: 4),
                  Text(meta, style: Theme.of(context).textTheme.bodySmall),
                  if (game.claimed)
                    Padding(
                      padding: const EdgeInsets.only(top: 4),
                      child: Text('In your library', style: TextStyle(color: Theme.of(context).colorScheme.primary)),
                    ),
                ],
              ),
            ),
          ),
        ],
      ),
    );
  }
}
