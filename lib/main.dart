// SPDX-License-Identifier: GPL-3.0-or-later
// Free Game Claimer for Android: a Flutter port of the claiming in
// spin311/epic-free-games-claim (https://github.com/spin311/epic-free-games-claim).
//
// This program is free software: you can redistribute it and/or modify it
// under the terms of the GNU General Public License as published by the Free
// Software Foundation, either version 3 of the License, or (at your option)
// any later version. See LICENSE.

import 'package:flutter/material.dart';
import 'package:workmanager/workmanager.dart';

import 'screens/home_screen.dart';
import 'services/app_state.dart';
import 'services/background_refresh.dart';

Future<void> main() async {
  WidgetsFlutterBinding.ensureInitialized();
  await Workmanager().initialize(refreshDispatcher);
  final app = AppState();
  await app.load();
  runApp(ClaimerApp(app: app));
}

class ClaimerApp extends StatelessWidget {
  final AppState app;
  const ClaimerApp({super.key, required this.app});

  @override
  Widget build(BuildContext context) {
    return MaterialApp(
      title: 'Free Game Claimer',
      theme: ThemeData(colorSchemeSeed: const Color(0xFF3D5AFE), useMaterial3: true),
      darkTheme: ThemeData(colorSchemeSeed: const Color(0xFF3D5AFE), brightness: Brightness.dark, useMaterial3: true),
      home: HomeScreen(app: app),
    );
  }
}
