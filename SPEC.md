# DevStream — Project Specification

Version 0.4 · 29 December 2026 · Draft, pending approval

**Supersedes:** the v0.3 drafts (last approved version: v0.2, 28 December 2026)\
**Platform:** Android\
**Distribution:** Orion Store\
**License:** GNU GPLv3

## 1. Project Overview

DevStream is a lightweight, free and open-source Android application for discovering and reading developer-related articles from DEV.to. It provides a clean reading experience, article discovery, topic exploration, bookmarks and offline reading.

The application uses the official Forem API. Version 1 supports DEV.to only, while the internal architecture should allow other developer-content platforms to be added later.

**Primary distribution target:** Orion Store.

## 2. Project Objectives

- Make discovering developer articles easier.
- Provide a clean, distraction-free reading experience.
- Allow users to save articles for later.
- Support offline access to bookmarked and cached content.
- Keep the application lightweight and responsive.
- Avoid unnecessary permissions, accounts and personal-data collection.
- Keep the architecture extensible without overengineering version 1.

## 3. Target Audience

Software developers, programming students and learners, technology enthusiasts, and people interested in software development, AI, cybersecurity and related topics. The app should be accessible to both beginners and experienced developers.

## 4. Version 1 — Core Features

### 4.1 Home Feed

Two feeds:

- **Popular:** `GET /articles?top=7` (most popular articles of the last 7 days).
- **Latest:** `GET /articles/latest`.

Each item shows the title, cover image where available, author, publication date, tags and reading time. Feeds support refresh and load-more pagination.

### 4.2 Explore

Users select a topic and browse related articles with `GET /articles?tag={slug}`. Initial topics and tag slugs (confirm each against real API results in Phase 2):

| Topic | Tag slug |
| --- | --- |
| JavaScript | `javascript` |
| Python | `python` |
| Android | `android` |
| AI | `ai` |
| Web development | `webdev` |
| CSS | `css` |
| Web3 | `web3` |
| Cybersecurity | `cybersecurity` |

### 4.3 Search

**Endpoint:** `GET /articles/search` (parameters: `q`, `page`, `per_page`).

- Search results are previews and may lack full content.
- Full content is retrieved with `GET /articles/{id}` whenever an article is opened or bookmarked.
- Pagination relies on returned results. Never assume that `results.length === per_page` means more pages exist, or that a shorter page is the last one.
- Stop requesting pages when a page is empty, when a page adds no new article IDs, or when the hard page cap (default 20) is reached.
- Deduplicate article IDs across pages.
- Handle empty pages and API errors defensively.
- Test `per_page` with several values, including 2 and 5. An earlier live test (five results per page, ten distinct IDs across two pages, no API key) confirmed distinct results across pages but did not establish that `per_page` is fully respected.

### 4.4 Article Reader

A dedicated screen showing full content, title, author, publication date, tags, reading time, images and formatting, code blocks, comments where available, and a link to the original DEV.to article. Readability, spacing and mobile-friendly formatting come first.

### 4.5 Comments and Discussion

Users can read public comments where the API permits. Long comment lists are paginated by top-level thread. Comment HTML is untrusted and is sanitized under 8.3, including its images and links.

DevStream has no comment-posting system. To participate, users open the original article through the Capacitor Browser plugin (a Chrome Custom Tab), where DEV.to handles authentication. Returning to DevStream retains the app’s article state where possible.

### 4.6 Bookmarks

Users can bookmark articles, remove bookmarks, view them and read them offline when content is available locally. Bookmarking is the only way to save an article permanently.

Download sequence:

1. Write the bookmark record with status `pending`.
2. Fetch the full article with `GET /articles/{id}`.
3. On success, copy it into `saved_articles`. On failure, keep the bookmark, mark it `not_downloaded` and offer retry.
4. Download images individually (see 4.7). A failed image shows a placeholder and does not fail the bookmark.
5. Set the status to `downloaded`. A bookmark still `pending` at app start is treated as `not_downloaded`.

Network requests are made outside IndexedDB transactions, and results are written afterwards. Removing a bookmark removes its record, saved content and images in one transaction. A download that finishes after removal is discarded.

### 4.7 Offline Reading and Image Storage

Users can read cached and bookmarked articles offline. Offline search covers local articles only. New discovery, refresh and uncached content need a connection.

- Images are stored only for bookmarked articles (cover and inline images). Feeds and the temporary cache store no images.
- Images are stored as Blobs in the `images` store.
- Limits: 2 MB per image and 50 MB total.
- At a limit, new image downloads are blocked and the user is informed. Bookmarked content and existing images are never evicted automatically.
- Local images are rendered from `blob:` URLs, revoked when the reader closes.
- A placeholder is shown for a missing or failed image.

**Download mechanism:** a WebView `fetch` works only if the image host allows it through CORS and the CSP `connect-src` permits it. If it fails, downloads use native HTTP (`CapacitorHttp`), subject to the rules in 8.6. Verify the approach on a real device in Phase 2.

### 4.8 Settings

- Light and dark themes.
- Storage usage (cache, saved content and images) and cache management.
- Clear temporary cached content (never deletes bookmarks, saved articles or their images).
- Bookmark export and import (7.5).
- Privacy information (Section 9).
- App information, license and third-party notices.

## 5. Excluded From Version 1

Not to be added without a separate specification and approval:

- Registration, login, accounts, profiles, passwords or personal API keys.
- Article publishing, comment posting, reactions or other authenticated actions.
- AI summaries or AI-generated content.
- Backend services, user databases or multi-platform aggregation.

## 6. API Integration

### 6.1 Provider

- **Base URL:** `https://dev.to/api`
- **Header:** `Accept: application/vnd.forem.api-v1+json`
- No shared or personal API key is included in the app.

### 6.2 Operations

- Popular and latest articles (4.1), and articles by tag (4.2).
- Search: `GET /articles/search`.
- Article by ID: `GET /articles/{id}`.
- Tags: `GET /tags`.
- Comments: `GET /comments?a_id={id}`.

### 6.3 Behaviour

- Handle loading states, empty results, network failures, rate limits and server errors.
- Avoid unnecessary repeated requests and cache appropriate responses.
- Do not assume an article has an image, comments or complete metadata.
- Locally saved content stays usable offline.

**Rate limiting and retries:**

- Requests go through a queue with at least 500 ms between calls. Cache reads are not throttled.
- Exponential backoff is the default, with at most 3 retries per request.
- No retries while the device is known to be offline.
- A WebView cannot read cross-origin headers such as `Retry-After` or `ETag` unless the server exposes them, and a 429 without CORS headers can look like a network failure. Treat both the same for backoff while online.
- Use `Retry-After` and conditional requests only where the headers are readable. The WebView HTTP cache may handle conditional requests on its own.
- `CapacitorHttp` is the fallback if header access or reliable status codes are needed, decided after the Phase 2 test.
- Show a friendly banner when rate limited or offline.

## 7. Technical Architecture

### 7.1 Technology

HTML, CSS, Vanilla JavaScript and Capacitor. No frontend framework in v1.

### 7.2 Android Packaging

- `@capacitor/app`: lifecycle and back button.
- `@capacitor/browser`: DEV.to discussions and external links.
- `@capacitor/filesystem`: writing export files.
- `@capacitor/share`: sharing export files.
- `CapacitorHttp` (part of Capacitor core): native HTTP fallback, only if the Phase 2 test shows it is needed.

**Android backup:** the manifest sets `android:allowBackup="false"`, and the data-extraction rules (Android 12+) exclude app data from both cloud backup and device-to-device transfer.

### 7.3 Local Storage

IndexedDB is the primary store:

- `articles`: temporary cache only.
- `saved_articles`: content of bookmarked articles.
- `bookmarks`: bookmark records and download status.
- `images`: Blobs for bookmarked articles.
- `reading_history`
- `settings`: all user preferences, including theme.

Cache cleanup never touches `saved_articles`, `bookmarks` or `images`.

**Cache limit:** `articles` holds at most 200 entries, removing the least recently used first. Bookmarked articles are copied into `saved_articles`, which this limit does not cover.

**Versioning:**

- `DB_NAME = 'devstream_db'`, `DB_VERSION = 1` at launch.
- `onupgradeneeded` migrations handle every later version.
- Opening a newer database with a lower version throws `VersionError`. Catch it, leave the database unmodified and ask the user to update the app.
- Migrations preserve bookmarks, saved content, images, reading history where applicable and preferences, and are tested before every release.

**Durability limits (stated to users):** Android can clear WebView storage under storage pressure, and uninstalling or clearing app data removes everything. Export/import is the recovery path for bookmarks.

### 7.4 Provider Architecture

`UI → Content Layer → DEV.to Provider → Forem API`

No multi-provider infrastructure in v1.

### 7.5 Bookmark Export and Import

- **Export:** a JSON file with bookmark records, article metadata and saved content where available, written with `@capacitor/filesystem` and shared with `@capacitor/share`. Images are excluded and re-downloaded after import where possible.
- **Import:** selected with a standard file picker. Maximum file size 20 MB, checked before parsing. Validate structure and field types before writing, and reject malformed files with no partial writes.
- Imported article HTML is sanitized like API content, and imported image and link URLs pass the same rules (8.3, 8.6).
- Export warns the user if the file would exceed the import limit, and offers export without article content.
- Import merges bookmarks and never deletes existing ones.
- The export format has its own version number.

## 8. Technical Requirements

### 8.1 Android Back Button

Priority: (1) close dialog, drawer or overlay, (2) go back a screen, (3) return to the home feed, (4) exit or minimize. Preserve feed scroll position where possible. Test button and gesture navigation.

### 8.2 Cache and Bookmark Protection

- Keep bookmarks and saved content separate from the temporary cache.
- Never evict bookmarked content or images.
- Keep bookmarks whose offline content is missing, and offer re-download.
- Use transactions for consistency.
- Cleanup and migrations never silently delete bookmarks.

### 8.3 Safe Content Rendering

Applies to all untrusted HTML: article bodies, comments and imported content.

- Sanitize with DOMPurify.
- Strip scripts, event handlers, iframes and unsafe URL schemes. Allow only safe tags and attributes.
- Before sanitizing, convert YouTube and CodePen embeds into link cards using their source URLs.
- Never execute third-party scripts or embeds.
- Links open through Capacitor Browser (HTTPS only).
- Images from unapproved hosts, in articles or comments, are replaced with a placeholder linking to the image. Comment images are not stored offline.

**Content Security Policy:**

- `img-src`: `https://media2.dev.to`, `https://dev.to`, `blob:` and any additional exact host confirmed in real API payloads. No bare `amazonaws.com`.
- `connect-src`: `https://dev.to`, plus exact image hosts if images are downloaded with `fetch`.
- Security rules are never weakened to accommodate an embed.

### 8.4 Mobile-Friendly Content

- Images scale to screen width.
- Code blocks and wide tables scroll horizontally.
- Embeds appear as link cards that open externally.

### 8.5 External Links

- Keep article navigation inside DevStream where supported.
- Open external HTTPS links and DEV.to discussions through Capacitor Browser.
- Avoid trapping users in an embedded browser.

### 8.6 Native HTTP Rules

Native requests are not governed by the WebView CSP, so app code must enforce:

- HTTPS only, with the same exact-host allowlist.
- Automatic redirects disabled, or each redirect target checked before it is followed. Verify this works in Phase 2.
- The 2 MB image limit, rejecting on declared size where available and always checking actual size before storing.
- An image content type before storing.

## 9. Privacy and Security

DevStream collects no email addresses, passwords, accounts or personal API keys, and runs no backend. Bookmarks, articles, images, history and preferences stay on the device and are excluded from Android backup. No advertising or behavioural tracking. DEV.to and its image hosts receive ordinary network requests, including the device’s IP address.

**Privacy text shown in Settings:**

> DevStream stores no credentials. Opening DEV.to discussions launches a Chrome Custom Tab, which may share your browser’s existing DEV.to login session. Sign in and out in your browser. DevStream never reads or stores browser credentials. Cookies and sessions are managed independently by your browser. Loading articles and images connects to DEV.to’s servers, which can see your IP address. Your saved data stays on this device and is not included in Android backups, so use Export in Settings to keep a copy of your bookmarks.

## 10. Performance and User Experience

Responsive on lower-spec devices: fast startup, minimal background activity, efficient requests, lazy loading, clear loading and error states, few animations and bounded temporary storage (7.3) and images (4.7).

## 11. Development, Build and Release

- Source in a GitHub repository with Git.
- APK builds through GitHub Actions.
- Minimal dependencies, with runtime and development dependencies separated.
- Free, open-source build tooling.

**Release requirements:**

- Choose the final package name before registration and first release.
- Sign release APKs with one permanent key. Keep the keystore and passwords out of the repository, store them in GitHub Actions secrets and keep a secure offline backup.
- Increase `versionCode` with every release.
- Publish signed APKs on GitHub Releases, which Orion Store can resolve.
- Complete Android developer verification and register the package name and signing key. Global rollout begins in January 2027, so start immediately.

## 12. Testing Requirements

- **API:** feeds, tags, search pagination (empty pages, duplicate IDs, page cap), `per_page` 2 and 5, article retrieval, comments, network failures, backoff and retry cap, offline behaviour.
- **Navigation:** screen transitions, back button, external links, return from the Custom Tab.
- **Storage:** bookmark creation and removal, partial and interrupted downloads, offline access, cache limit and cleanup, image limits, export and import (malformed, oversized and malicious files), migrations and `VersionError`.
- **Security:** CSP, sanitization of articles, comments and imports, unapproved image hosts, native HTTP redirects, type and size checks.
- **Rendering:** formatting, code blocks, tables, long articles, embed cards.
- **Android:** install, upgrade over a previous signed build, startup, gesture and button navigation, backup exclusion, small screens, low-spec performance.

## 13. Development Phases

| Phase | Scope |
| --- | --- |
| 1 | Repository, Capacitor setup, package name, developer verification started, app shell, navigation, basic back button, theme, backup settings |
| 2 | API client, data model, IndexedDB and versioning, feeds, search, topics. Early real-device test of API calls, failures, image downloads and native HTTP |
| 3 | Reader, sanitization and CSP, responsive rendering, comments, external discussions |
| 4 | Bookmarks, saved articles, image downloads, reading history, cache management, export and import |
| 5 | Back-button and security testing, performance, UI polish, device testing |
| 6 | Licensing notices, branding, signing, GitHub release, verification confirmed, Orion Store submission |

Each phase is reviewed before the next begins.

## 14. Future Possibilities

Not v1 commitments: more content providers, reading customization, better offline discovery, more feed filters and optional recommendations, keeping the lightweight and privacy-focused direction.

## 15. Licensing

- GNU General Public License v3.0, with the official text in the root `LICENSE` file.
- Check installed dependency versions for compatibility and include third-party notices before release.
- Commercial use is permitted subject to GPLv3 conditions.

## 16. Approval Status

**Draft v0.4, pending approval.** Significant changes to scope, architecture, privacy model or core behaviour must be approved before implementation.

## Appendix A — Changes Since the Last v0.3 Draft

1. Added release requirements: signing, keystore, `versionCode`, GitHub Releases and developer verification.
2. Added native HTTP security rules (8.6).
3. Extended sanitization and limits to imported files, with a 20 MB import cap.
4. Defined the bookmark download sequence and partial-failure states.
5. Unified “saved” and “bookmarked”, and moved preferences to the `settings` store (removing `@capacitor/preferences`).
6. Defined the Popular feed, topic tag slugs, comment pagination, the retry cap and offline retry behaviour.
7. Extended backup exclusion to device transfer and added network disclosure to the privacy text.
