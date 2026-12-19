// SPDX-License-Identifier: GPL-3.0-or-later
// Sign-in happens on the store's own page inside the app. The app never sees
// or stores a password: the WebView keeps the store's session cookie.
//
// The screen watches the pages the store opens after its sign-in and closes
// by itself once the store's own page says the account is signed in, saving
// the session to disk first (Android writes cookies only every so often, so
// an app closed right after a sign-in could lose it).

import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter_inappwebview/flutter_inappwebview.dart';

import '../claim/scripts.dart';
import '../models/free_game.dart';
import '../stores/epic.dart';
import '../stores/steam.dart';
import '../services/web_session.dart';

class SignInScreen extends StatefulWidget {
  final Store store;
  const SignInScreen({super.key, required this.store});

  @override
  State<SignInScreen> createState() => _SignInScreenState();
}

class _SignInScreenState extends State<SignInScreen> {
  double _progress = 0;
  InAppWebViewController? _controller;
  InAppWebViewSettings? _settings;
  bool _signedIn = false;
  String? _error;

  String get _loginUrl => widget.store == Store.epic ? epicLoginUrl : steamLoginUrl;

  @override
  void initState() {
    super.initState();
    _prepare();
  }

  Future<void> _prepare() async {
    final settings = storeWebViewSettings();
    if (widget.store == Store.steam) {
      // Steam's sign-in in its phone layout: the desktop page shrunk to a
      // phone's width is hard to type in, and its Steam Guard step too.
      settings.userAgent = await steamSignInUserAgent();
      settings.useWideViewPort = false;
      settings.loadWithOverviewMode = false;
    }
    if (mounted) setState(() => _settings = settings);
  }

  bool _isAfterSignIn(WebUri url) {
    final host = url.host;
    final path = url.path;
    if (widget.store == Store.epic) {
      return host == 'store.epicgames.com';
    }
    final steamPage = host == 'store.steampowered.com' || host == 'steamcommunity.com';
    return steamPage && !path.startsWith('/login');
  }

  Future<void> _onLoadStop(InAppWebViewController c, WebUri? url) async {
    if (url == null || _signedIn) return;
    if (!_isAfterSignIn(url)) return;
    final js = widget.store == Store.epic ? epicLoginStateJs : steamLoginStateJs;
    // Epic's header reads only once it has hydrated.
    for (var i = 0; i < 20 && mounted && !_signedIn; i++) {
      final state = await c.evaluateJavascript(source: js);
      if (state == true) {
        await _confirmSignedIn();
        return;
      }
      if (state == false) return;
      await Future<void>.delayed(const Duration(milliseconds: 500));
    }
  }

  Future<void> _confirmSignedIn() async {
    await saveCookies();
    if (!mounted) return;
    setState(() => _signedIn = true);
    await Future<void>.delayed(const Duration(milliseconds: 1200));
    if (mounted) Navigator.of(context).pop(true);
  }

  /// Steam's sign-in can loop back to its form when the WebView holds an
  /// old session or cache; starting clean is the known fix.
  Future<void> _startOver() async {
    setState(() {
      _error = null;
      _signedIn = false;
    });
    await clearStoreCookies(widget.store);
    try {
      await InAppWebViewController.clearAllCache();
    } catch (_) {}
    await _controller?.loadUrl(urlRequest: URLRequest(url: WebUri(_loginUrl)));
  }

  @override
  Widget build(BuildContext context) {
    final scheme = Theme.of(context).colorScheme;
    return Scaffold(
      appBar: AppBar(
        title: Text('Sign in to ${widget.store.label}'),
        actions: [
          PopupMenuButton<String>(
            onSelected: (v) {
              if (v == 'over') _startOver();
            },
            itemBuilder: (_) => const [
              PopupMenuItem(value: 'over', child: Text('Start sign-in over')),
            ],
          ),
          TextButton(
            onPressed: () async {
              await saveCookies();
              if (context.mounted) Navigator.of(context).pop(_signedIn ? true : null);
            },
            child: const Text('Done'),
          ),
        ],
        bottom: _progress < 1
            ? PreferredSize(
                preferredSize: const Size.fromHeight(2),
                child: LinearProgressIndicator(value: _progress, minHeight: 2))
            : null,
      ),
      body: Column(
        children: [
          if (_signedIn || _error != null)
            Material(
              color: _signedIn ? scheme.primaryContainer : scheme.errorContainer,
              child: Padding(
                padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 12),
                child: Row(
                  children: [
                    Icon(_signedIn ? Icons.check_circle : Icons.error_outline),
                    const SizedBox(width: 12),
                    Expanded(
                      child: Text(_signedIn ? 'Signed in to ${widget.store.label}' : _error!),
                    ),
                    if (!_signedIn) TextButton(onPressed: _startOver, child: const Text('Start over')),
                  ],
                ),
              ),
            ),
          Expanded(
            child: _settings == null
                ? const Center(child: CircularProgressIndicator())
                : InAppWebView(
                    initialUrlRequest: URLRequest(url: WebUri(_loginUrl)),
                    initialSettings: _settings,
                    onWebViewCreated: (c) => _controller = c,
                    onProgressChanged: (_, p) => setState(() => _progress = p / 100),
                    onLoadStop: _onLoadStop,
                    onReceivedError: (c, request, error) {
                      if (request.isForMainFrame != true) return;
                      setState(() => _error = "${widget.store.label}'s page didn't load: ${error.description}");
                    },
                  ),
          ),
        ],
      ),
    );
  }
}
