# AGENTS.md

Guidance for AI coding agents working on DevStream.

DevStream is a free, open-source Android app for reading DEV.to articles, built with
HTML, CSS, vanilla JavaScript and Capacitor 8 (`@capacitor/*` packages stay on the same
major version). There is no frontend framework. The app package is
`io.github.flacko404.devstream`.

## Rules

1. **Stay in the current phase.** DevStream is built in phases. Implement only what
   belongs to the current phase (currently **Phase 2: API, data and feeds**) and do
   not add features from later phases. Phase 2 has API calls, IndexedDB caching,
   Home/Explore/Search feeds and topics, but no article reader, no sanitiser, no
   comments UI, no bookmarking and no image storage.
2. **No new dependencies without asking.** Do not add npm packages, Capacitor plugins,
   Gradle dependencies or other third-party code unless the user has explicitly agreed.
3. **Never weaken the CSP or backup settings.** Keep the Content Security Policy in
   `www/index.html` restrictive and free of `'unsafe-inline'` / `'unsafe-eval'`, and
   keep inline scripts and inline styles out of the web app. Keep
   `android:allowBackup="false"`, `android:fullBackupContent="false"` and
   `android:dataExtractionRules` in `android/app/src/main/AndroidManifest.xml`, and
   keep all exclusions in `android/app/src/main/res/xml/data_extraction_rules.xml`.
4. **Never commit keystores or passwords.** No `*.jks`, `*.keystore`, signing
   properties, tokens, `.env` files or any other secret may be committed. Keep them
   ignored by `.gitignore`.
5. **Run `npm test` after changes.** Every change must be followed by `npm test` and
   all tests must pass. After changing web assets or Capacitor config, also run
   `npx cap sync android`.
6. **Never push to `main` without approval.** Do not push to `main` (or force-push
   or rewrite shared history) until the user has explicitly approved it. Work on a
   branch and wait for approval before pushing.

## Project layout

- `www/` — web app shell: `index.html`, `css/app.css`, and ES modules in `js/`
  (`app.js`, `navigation.js`, `overlays.js`, `back.js`, `theme.js`, `storage.js`,
  `theme-boot.js`, `topics.js`, `api/`, `data/`, `services/`, `ui/`).
- `tests/` — Node built-in test runner unit tests (`npm test`).
- `android/` — Capacitor Android project (generated, then hardened).
- `.github/workflows/android.yml` — CI: tests, debug APK build, artifact upload.
