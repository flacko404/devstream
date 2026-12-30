# DevStream

DevStream is a free, open-source Android app for reading [DEV.to](https://dev.to) articles.
It is built with plain HTML, CSS and vanilla JavaScript, wrapped for Android with
Capacitor 8 and no frontend framework.

> **Status: Phase 1 — Foundation.** This release contains the app shell, navigation,
> themes and platform hardening only. Article feeds, search, the reader and bookmarking
> arrive in later phases.

## What's in Phase 1

- **App shell** with five tabs: Home, Explore, Search, Bookmarks and Settings, each
  with placeholder content.
- **Android back button** handled in this order:
  1. close an open dialog or overlay,
  2. go to the previous screen,
  3. return to Home,
  4. minimize the app.
- **Light and dark themes.** Follows the system preference until the user picks a
  theme; the choice is saved on the device.
- **Restrictive Content Security Policy** in `www/index.html` — self-hosted scripts and
  styles only, no inline scripts, no `unsafe-inline`/`unsafe-eval`.
- **Android backup disabled** — `android:allowBackup="false"`,
  `android:fullBackupContent="false"`, and data-extraction rules that exclude cloud
  backup and device transfer.
- **Unit tests** for the navigation, overlay and back-button logic and theme
  persistence.
- **CI** that runs the tests, builds a debug APK and uploads it as an artifact.

## Tech stack

| Layer | Choice |
| --- | --- |
| UI | HTML, CSS, vanilla JavaScript (ES modules) |
| Native shell | Capacitor 8 (`@capacitor/core`, `@capacitor/cli`, `@capacitor/android`, `@capacitor/app`) |
| App ID | `io.github.flacko404.devstream` |
| Tests | Node's built-in test runner (`node:test`), no extra dependencies |
| CI | GitHub Actions (Ubuntu, Node 24, JDK 21, Android SDK) |

## Getting started

Requirements: Node.js 22 or newer (Node 24 is used in CI) and npm.

```bash
npm install        # install dependencies
npm test           # run unit tests
npx cap sync android
```

To build the Android app locally you also need JDK 21 and the Android SDK
(`ANDROID_HOME` set):

```bash
npx cap sync android
cd android
./gradlew assembleDebug
# APK: android/app/build/outputs/apk/debug/app-debug.apk
```

## Project structure

```
.
├── .github/workflows/android.yml   # CI: test, build debug APK, upload artifact
├── www/                            # Web app (copied into the Android project)
│   ├── index.html                  # App shell, screens, CSP meta tag
│   ├── css/app.css                 # Light/dark theme tokens and layout
│   └── js/
│       ├── app.js                  # DOM wiring, Capacitor App plugin integration
│       ├── navigation.js           # Screen navigator with history stack
│       ├── overlays.js             # Dialog/overlay stack
│       ├── back.js                 # Back-button priority logic
│       ├── theme.js                # Theme manager (persisted choice)
│       ├── storage.js              # Safe localStorage wrapper
│       └── theme-boot.js           # Applies saved theme before first paint
├── tests/                          # Unit tests (node --test)
├── android/                        # Capacitor Android project
│   └── app/src/main/
│       ├── AndroidManifest.xml     # allowBackup="false", dataExtractionRules
│       └── res/xml/data_extraction_rules.xml
├── AGENTS.md                       # Rules for AI coding agents
├── LICENSE                         # GNU GPL v3.0
└── package.json
```

## Architecture notes

- **Navigation logic is pure and framework-free.** `navigation.js`, `overlays.js` and
  `back.js` do not touch the DOM, so the back-button priority order is unit tested
  directly. `app.js` only wires the DOM and the Capacitor `App` plugin
  (`backButton` event and `minimizeApp()`).
- **Theme choice** is stored under the `devstream.theme` key in `localStorage` and
  applied via `data-theme="light|dark"` on `<html>`. `theme-boot.js` applies it before
  first paint to avoid a flash of the wrong theme.
- **No bundler.** `www/` is served as-is; Capacitor plugins are accessed at runtime
  through `window.Capacitor.Plugins`.
- **Security.** Inline scripts and inline styles are not allowed by the CSP; keep all
  JavaScript in `www/js/` and all CSS in `www/css/app.css`.

## Continuous integration

`.github/workflows/android.yml` runs on pushes to `main`, pull requests and manual
dispatches:

1. `npm ci` and `npm test`
2. `npx cap sync android`
3. `./gradlew assembleDebug`
4. Uploads `app-debug.apk` as the `devstream-debug-apk` artifact

## Contributing

See `AGENTS.md` for project rules (stay in the current phase, no new dependencies
without asking, never weaken the CSP or backup settings, never commit keystores or
passwords, run `npm test` after changes).

## License

DevStream is free software: you can redistribute it and/or modify it under the terms
of the GNU General Public License as published by the Free Software Foundation, either
version 3 of the License, or (at your option) any later version. See [LICENSE](LICENSE).
