# DevStream

DevStream is a free, open-source Android app for reading [DEV.to](https://dev.to) articles.
It is built with plain HTML, CSS and vanilla JavaScript, wrapped for Android with
Capacitor 8 and no frontend framework.

> **Status: Phase 2 — API, data and feeds.** This release adds DEV.to feeds, topics
> and search with a local article cache. The article reader, comments, bookmarks and
> image storage arrive in later phases.

## What's in Phase 2

- **Home feeds** — Popular (`GET /articles?top=7`) and Latest
  (`GET /articles/latest`) with refresh, load-more pagination, article cards (cover
  image where available, title, author, date, tags, reading time) and loading, empty,
  error and offline states.
- **Explore topics** — eight initial topics (`javascript`, `python`, `android`, `ai`,
  `webdev`, `css`, `web3`, `cybersecurity`) with a topic article screen
  (`GET /articles?tag={slug}`).
- **Search** — `GET /articles/search` with defensive pagination: stops on an empty
  page, a page that adds no new IDs, or 20 pages; deduplicates IDs; never assumes a
  short page is the last. Falls back to searching locally cached articles offline.
- **API client** — serial request queue with at least 500 ms between calls,
  exponential backoff, at most 3 retries, no retries while offline, `Retry-After`
  support where readable, friendly offline/rate-limit/error banner.
- **IndexedDB** — database `devstream_db` version 1 with stores `articles`,
  `saved_articles`, `bookmarks`, `images`, `reading_history` and `settings`;
  `onupgradeneeded` migrations; `VersionError` handled without modifying the database
  and asks the user to update the app.
- **Temporary article cache** — the `articles` store holds at most 200 entries and
  evicts least-recently-used entries; protected stores are never touched.
- **Content Security Policy** updated per SPEC.md 8.3: `connect-src` allows
  `https://dev.to` and the exact image hosts (`https://media2.dev.to`) needed to test
  image downloads with `fetch`; `img-src` allows `https://media2.dev.to`,
  `https://dev.to`, `blob:` and `'self'` (no `data:`); scripts and styles remain
  self-hosted only.
- **Temporary diagnostics** — the Settings screen has a diagnostics card that tests an
  API call, image downloads as a Blob with WebView `fetch` and `CapacitorHttp`,
  redirect handling, and offline behaviour, with copyable results. It is for the
  Phase 2 real-device test and will be removed afterwards.
- **Theme persistence** — the chosen theme is stored in the IndexedDB `settings` store
  (`key: 'theme'`); `localStorage` only keeps a pre-paint mirror so `theme-boot.js` can
  avoid a flash while IndexedDB opens.
- **Earlier foundation retained** — five-tab app shell, Android back-button priority
  (overlay → previous screen → Home → minimize), light/dark themes, and Android backup
  exclusion (`allowBackup="false"`, data-extraction rules).
- **Tests and CI** — Node tests cover the HTTP queue/backoff/retries, API endpoints,
  data model, IndexedDB migrations and `VersionError`, LRU cache, feed and search
  controllers (including `per_page` 2 and 5, empty pages, duplicates and the page cap),
  and navigation. CI runs the tests, builds a debug APK and uploads it as an artifact.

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
│       ├── app.js                  # DOM wiring, feeds, search, Capacitor App plugin
│       ├── navigation.js           # Screen navigator with history stack
│       ├── overlays.js             # Dialog/overlay stack
│       ├── back.js                 # Back-button priority logic
│       ├── theme.js                # Theme manager (IndexedDB settings persistence)
│       ├── storage.js              # Safe localStorage wrapper
│       ├── theme-boot.js           # Applies the pre-paint theme mirror
│       ├── topics.js               # Initial Explore topics and tag slugs
│       ├── api/                    # HTTP queue/retries and DEV.to provider
│       ├── data/                   # Article model, IndexedDB schema, cache, settings
│       ├── services/               # Feed, search, pagination and diagnostics
│       └── ui/                     # DOM rendering and formatting helpers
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

- **Navigation and data logic are pure and framework-free.** `navigation.js`,
  `overlays.js`, `back.js`, `api/`, `data/` and `services/` do not touch the DOM, so
  the back-button order, HTTP queue, cache and feed/search pagination are unit tested
  directly. `app.js` wires the DOM, IndexedDB cache and Capacitor `App` plugin
  (`backButton` event and `minimizeApp()`). `ui/` helpers only build DOM nodes with
  `textContent` (no `innerHTML`).
- **Data flow:** `UI → services → DEV.to provider → Forem API`. Network requests are
  serialized through `api/http.js` and never run inside IndexedDB transactions. Cache
  reads are unthrottled. `articles` is a temporary 200-entry LRU cache; the other
  stores are reserved and untouched by cache cleanup.
- **Content Security Policy:** allows only the exact hosts confirmed in real API
  payloads (`https://dev.to` for API connections; `https://media2.dev.to` and
  `https://dev.to` for images) and keeps `'unsafe-inline'`/`'unsafe-eval'` out.
- **Theme choice** is stored in the IndexedDB `settings` store as the record
  `{ key: 'theme', value: 'light' | 'dark' }` and applied via
  `data-theme="light|dark"` on `<html>`. The same value is mirrored in `localStorage`
  under `devstream.theme` only so `theme-boot.js` can apply it before first paint
  without waiting for IndexedDB; the settings store is authoritative on startup.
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
