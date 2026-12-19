// SPDX-License-Identifier: GPL-3.0-or-later
// Opens each free game's page in a WebView the user can see, and runs the
// ported claim script on it. Visible, so a captcha, an age check or Cloudflare's
// check can be passed by hand, as the extension brings its tab forward for.

import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter_inappwebview/flutter_inappwebview.dart';

import '../claim/scripts.dart';
import '../models/free_game.dart';
import '../services/app_state.dart';
import '../services/web_session.dart';
import '../stores/epic.dart';

class ClaimScreen extends StatefulWidget {
  final AppState app;
  final List<FreeGame> queue;
  const ClaimScreen({super.key, required this.app, required this.queue});

  @override
  State<ClaimScreen> createState() => _ClaimScreenState();
}

class _ClaimScreenState extends State<ClaimScreen> {
  // A game's page gets this long, including time for the user at a check.
  static const _perGame = Duration(minutes: 13);

  InAppWebViewController? _controller;
  int _index = 0;
  String _status = 'Opening…';
  bool _needsUser = false;
  bool _done = false;
  bool _sawAction = false;
  Timer? _timeout;
  final Set<Store> _signedOut = {};
  int _claimed = 0;
  int? _finishedIndex;

  FreeGame get _game => widget.queue[_index];

  String _urlFor(FreeGame g) => g.store == Store.epic ? withEpicEnglishLocale(g.link) : g.link;

  @override
  void dispose() {
    _timeout?.cancel();
    super.dispose();
  }

  void _startGame() {
    _sawAction = false;
    _needsUser = false;
    _timeout?.cancel();
    _timeout = Timer(_perGame, () => _finish('unfinished', 'timed out'));
    setState(() => _status = 'Claiming ${_game.title}');
    _controller?.loadUrl(urlRequest: URLRequest(url: WebUri(_urlFor(_game))));
  }

  Future<void> _onLoadStop(InAppWebViewController c, WebUri? url) async {
    if (_done || url == null) return;
    final host = url.host;
    final path = url.path;
    // The store sent the claim to its sign-in page: signed out.
    if ((host == 'www.epicgames.com' && path.startsWith('/id/')) ||
        (host.endsWith('steampowered.com') && path.startsWith('/login'))) {
      await _finish('signedOut', '');
      return;
    }
    final onGamePage = _game.store == Store.epic
        ? epicProductKey(url.toString()) == epicProductKey(_game.link)
        : host == 'store.steampowered.com' && (path.startsWith('/app/') || path.startsWith('/agecheck'));
    if (!onGamePage) return;
    final js = _game.store == Store.epic ? await loadEpicClaimJs() : steamClaimJs;
    await c.evaluateJavascript(source: js);
  }

  Future<void> _onMessage(List<dynamic> args) async {
    if (args.isEmpty || args.first is! Map || _done) return;
    final msg = Map<String, dynamic>.from(args.first as Map);
    final text = msg['text']?.toString() ?? '';
    switch (msg['type']) {
      case 'step':
        _sawAction = true;
        setState(() {
          _needsUser = false;
          _status = '${_game.title}: $text';
        });
      case 'user':
        setState(() {
          _needsUser = true;
          _status = text == 'captcha'
              ? 'Solve the captcha below to finish ${_game.title}'
              : 'Get past the check below ($text) to go on with ${_game.title}';
        });
        widget.app.addLog('${_game.title}: waiting for you at $text');
      case 'result':
        await _finish(msg['outcome']?.toString() ?? 'error', msg['detail']?.toString() ?? '');
    }
  }

  Future<void> _finish(String outcome, String detail) async {
    // One outcome per game: a late message, the timeout or Skip can race.
    if (_done || _finishedIndex == _index) return;
    _finishedIndex = _index;
    _timeout?.cancel();
    final game = _game;
    final app = widget.app;
    // A page that reloads after "Add to Account" may read as already owned.
    if (outcome == 'owned' && _sawAction) outcome = 'claimed';
    switch (outcome) {
      case 'claimed':
        _claimed++;
        await app.markClaimed(game);
        app.addLog('Claimed ${game.title} on ${game.store.label}');
      case 'owned':
        await app.markClaimed(game);
        app.addLog('${game.title} was already in your ${game.store.label} library');
      case 'requested':
        app.addLog('Asked Steam to add ${game.title}; check your library to be sure');
      case 'notFree':
        app.addLog('${game.title} isn\'t free on ${game.store.label} any more${detail.isEmpty ? '' : ' ($detail)'}, so nothing was ordered.',
            problem: true);
      case 'unavailable':
        app.addLog('${game.title} isn\'t available in your region on ${game.store.label}.', problem: true);
      case 'refused':
        app.addLog('${game.title}: $detail, so nothing was ordered. Claim now tries again.', problem: true);
      case 'signedOut':
        _signedOut.add(game.store);
        await app.setLoggedIn(game.store, false);
        app.addLog('Signed out of ${game.store.label}, so ${game.title} wasn\'t claimed. Sign in on the Stores tab.',
            problem: true);
      case 'userCheck':
        app.addLog('${game.title} wasn\'t claimed: $detail wasn\'t passed. Claim now tries again.', problem: true);
      case 'noButton':
        app.addLog('${game.title}: no claim button ($detail). The store may have changed.', problem: true);
      default:
        app.addLog('${game.title} wasn\'t claimed: ${detail.isEmpty ? outcome : detail}', problem: true);
    }
    await _next();
  }

  Future<void> _next() async {
    var i = _index + 1;
    while (i < widget.queue.length && _signedOut.contains(widget.queue[i].store)) {
      i++;
    }
    if (i >= widget.queue.length) {
      setState(() {
        _done = true;
        _needsUser = false;
        _status = _claimed == 0 ? 'Done. Nothing new was claimed.' : 'Done. Claimed $_claimed.';
      });
      return;
    }
    _index = i;
    // Not one right after another, as a person wouldn't.
    await Future<void>.delayed(const Duration(seconds: 2));
    if (mounted) _startGame();
  }

  @override
  Widget build(BuildContext context) {
    final scheme = Theme.of(context).colorScheme;
    return Scaffold(
      appBar: AppBar(
        title: Text(_done ? 'Claim finished' : 'Claiming ${_index + 1} of ${widget.queue.length}'),
        actions: [
          if (!_done)
            TextButton(onPressed: () => _finish('error', 'skipped'), child: const Text('Skip')),
          TextButton(onPressed: () => Navigator.of(context).pop(), child: Text(_done ? 'Close' : 'Stop')),
        ],
      ),
      body: Column(
        children: [
          Material(
            color: _needsUser ? scheme.tertiaryContainer : scheme.surfaceContainerHighest,
            child: Padding(
              padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 12),
              child: Row(
                children: [
                  if (!_done && !_needsUser)
                    const Padding(
                      padding: EdgeInsets.only(right: 12),
                      child: SizedBox(width: 16, height: 16, child: CircularProgressIndicator(strokeWidth: 2)),
                    ),
                  if (_needsUser) const Padding(padding: EdgeInsets.only(right: 12), child: Icon(Icons.touch_app)),
                  Expanded(child: Text(_status)),
                ],
              ),
            ),
          ),
          Expanded(
            child: InAppWebView(
              initialSettings: storeWebViewSettings(),
              onWebViewCreated: (c) {
                _controller = c;
                c.addJavaScriptHandler(handlerName: claimHandler, callback: _onMessage);
                _startGame();
              },
              onLoadStop: _onLoadStop,
            ),
          ),
        ],
      ),
    );
  }
}
