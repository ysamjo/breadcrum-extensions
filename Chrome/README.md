# 🥖 Breadcrum – Chrome Extension

Saves the current page (or a link) straight to your
[Breadcrum](https://breadcrum.net) account – Instapaper style: one click, done.
External YouTube links (`/redirect?q=…`) open directly, without the
redirect warning page.

This build is packaged for **Chrome**. The shared logic lives in
`../extension-shared/` and is copied to Chrome and Firefox with
`node ../scripts/sync-browser-files.mjs`. It uses the
[WebExtension Polyfill](https://github.com/mozilla/webextension-polyfill).

## Features

- **1-click saving** via the Breadcrum API (`PUT /api/bookmarks`)
  with your personal auth token – extracts page metadata and saves immediately,
  with no need to switch to breadcrum.net.
- **Bookmarks manager in the popup:** browse your last 20 bookmarks with
  "Load more" cursor pagination, search, filter by **To-Read** or **Starred**,
  and open, edit (`title`, `url`, `tags`, `note`, `starred`, `toread`), or
  delete items right in the list (pencil and trash icons in each row; deleting
  is confirmed by a second click within three seconds).
- **Context menu:** save the current page/selection (`Seite zu Breadcrum speichern`)
  or a right-clicked link (`Link zu Breadcrum speichern`, with server-side
  metadata resolution via `meta=true`). *(Extension UI labels are currently in German.)*
- **Keyboard shortcut:** `Alt+Shift+B` saves the current page immediately.
- **YouTube direct links:** external links in descriptions/comments
  (`/redirect?q=…`) open directly – with no YouTube warning page at all.
  This also applies if you do end up on `/redirect` (immediate forwarding),
  for left, middle and Ctrl/Cmd clicks. The old 🥖 button on
  `/watch` pages has been removed; saving still works via the popup,
  context menu and keyboard shortcut.
- **YouTube & audio episodes:** YouTube links and direct URLs to common audio
  formats such as MP3, M4A, AAC, OGG, OPUS, WAV or FLAC automatically save with
  `episode=true`.
- **Status check:** the automatic check whether the open page has already been
  saved is off by default. It can be enabled in the settings; when enabled, the
  tab URL is sent to Breadcrum for the check. Only the active tab is ever
  checked – background and prerendered (prefetch) tabs do not trigger a request.
  The same URL is re-checked at most every 30 seconds per tab.

## Installation (Chrome – unpacked)

1. Open Chrome and go to `chrome://extensions`.
2. Enable **Developer mode** in the top right.
3. **Load unpacked** → select this folder.

After changes, simply click the **↻ (Reload)** icon for the extension in
`chrome://extensions`.

> Note: `--load-extension` on the command line has been ignored in regular
> Chrome builds since Chrome 137 – only "Developer mode → Load unpacked"
> works.

## Setup

1. Log in at [breadcrum.net/account](https://breadcrum.net/account).
2. Create an **auth token** there (Account → Auth Tokens → Create).
3. In the extension: right-click the 🥖 icon → **Settings**
   (or click ⚙ in the popup) → enter the token → **Save token**.

The token is stored only locally in `browser.storage.local` and sent
exclusively as `Authorization: Bearer <token>` to breadcrum.net.
Page content is read only when you explicitly save manually. The optional status
check transmits the current tab's URL to Breadcrum; it is disabled by default.

## How it works / API

- **Save:** `PUT https://breadcrum.net/api/bookmarks?meta=<true|false>&episode=<true|false>&archive=false&normalize=true`
  with the JSON body `{ url, title, note, summary, tags }`. Responses:
  `201` = newly saved, `200` = already existed, `401` = invalid token.
- **List:** `GET https://breadcrum.net/api/bookmarks?per_page=20[&before=<cursor>]`,
  pagination via `pagination.before`.

`episode` is `true` for YouTube links and recognizable audio file URLs, and
`false` for all other URLs. `meta` is `false` by default and `true` when saving
a link via the context menu (so the server fetches metadata). `archive` remains
`false`, and `normalize` is `true`.

## Structure

```
Chrome/                   ← unpacked, current version (Chrome loads this folder)
├── manifest.json         Chrome MV3 with service worker
├── background.js         API layer (save/list/get/update/delete/validate-token), context menu, command, notifications
├── extract.js            generic metadata extraction (port of the bookmarklet)
├── lib/browser-polyfill.min.js   WebExtension Polyfill (browser.* for Chrome)
├── sites/youtube.js      YouTube direct links (bypasses the /redirect warning page)
├── popup/                Popup: quick save, bookmarks with search/filters/edit/delete, settings
└── icons/                official Breadcrum artwork (16–128 px)
```

## Update workflow

1. Edit shared popup, extraction, and background logic in `../extension-shared/`
   first, then run `node ../scripts/sync-browser-files.mjs` and
   `node ../scripts/validate.mjs`.
2. Bump the version in `manifest.json` (and optionally build a ZIP archive with
   `npx web-ext build --source-dir . --artifacts-dir ./dist --overwrite-dest`).
3. In Chrome: `chrome://extensions` → **↻ (Reload)**.

Browser-specific manifests and polyfills stay in their respective platform folders.

## Note on the userscript

The old video page integration (the "Breadcrum" button + "Watch later" button in
the userscript) has been moved into the extension. The trimmed userscript
`YouTube Better Watch Later (nur Playlist).user.js` now contains only the
playlist part, so that YouTube does not show two "Breadcrum" buttons.

## Legal

Breadcrum is a service by [HifiWi.fi](https://hifiwi.fi) (AGPL-3.0,
[source code](https://github.com/hifiwi-fi/breadcrum.net)). The icon is based on
the official site logo. This extension is unofficial.
