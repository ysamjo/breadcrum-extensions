# 🥖 Breadcrum Extensions

Unofficial community clients for [Breadcrum.net](https://breadcrum.net) — including Chrome and Firefox WebExtensions, a minimal Android Share Target / WebView app, and companion YouTube userscripts.

## Included Clients

| Client | Version | Location | Summary |
| --- | --- | --- | --- |
| **Chrome Extension** | `1.6.0` | [`Chrome/`](Chrome/README.md) | MV3 extension with instant 1-click saving, popup bookmark manager (search, filters, inline edit/delete), context menus, `Alt+Shift+B` shortcut, YouTube direct links, and automatic audio/YouTube episode detection. |
| **Firefox Extension** | `1.6.0` | [`Firefox/`](Firefox/README.md) | MV3 extension sharing core logic with Chrome via `extension-shared/` and `webextension-polyfill`. |
| **Android App** | — | [`Android/`](Android/README.md) | Minimal WebView app + Android Share Target that saves shared URLs directly via the Breadcrum API without leaving the active app; API token stored encrypted via Android Keystore. |
| **Userscripts** | `2.7.9` | [`Userscripts/`](Userscripts/) | Companion YouTube Watch Later userscripts (playlist view and legacy combined script). |

## Highlights (Browser Extensions)

- **1-click saving (`PUT /api/bookmarks`):** Save the current page immediately (with extracted page metadata) or save a right-clicked link directly to your Breadcrum account using your personal Auth Token.
- **Popup bookmark manager:** Browse your recent bookmarks with cursor pagination, search, filter by **To-Read** or **Starred**, and edit (`title`, `url`, `tags`, `note`, `starred`, `toread`) or delete bookmarks directly in the popup (2-click delete confirmation within 3 seconds).
- **Keyboard shortcut & context menus:** Press `Alt+Shift+B` to save immediately, or right-click any page, text selection, or link. *(Note: the extension UI strings are currently in German.)*
- **Automatic episode detection:** YouTube links and direct URLs to common audio formats (`.mp3`, `.m4a`, `.aac`, `.ogg`, `.opus`, `.wav`, `.flac`) are automatically saved with `episode=true` across Chrome, Firefox, and Android.
- **YouTube direct links:** Bypasses YouTube's `/redirect?q=…` interstitial warning page for external links in descriptions and comments.

## Quick Start

1. Sign in at [breadcrum.net/account](https://breadcrum.net/account) and create a personal **Auth Token** (`Account → Auth Tokens → Create`).
2. Install the client you need:
   - **Chrome:** Open `chrome://extensions`, enable **Developer mode**, click **Load unpacked**, and select the `Chrome/` directory. See [`Chrome/README.md`](Chrome/README.md).
   - **Firefox:** Open `about:debugging`, go to **This Firefox → Load Temporary Add-on**, and select `Firefox/manifest.json` (or package/sign with `web-ext`). See [`Firefox/README.md`](Firefox/README.md).
   - **Android:** Build a debug APK with `cd Android && ./gradlew assembleDebug`. See [`Android/README.md`](Android/README.md).
3. Open the extension settings (⚙ in the popup) or Android app setup and paste your Auth Token.

## Privacy & Security

- **Local-only token storage:** Your Auth Token is stored only in `browser.storage.local` (browser extensions) or encrypted in the **Android Keystore** (Android app), and is sent exclusively as `Authorization: Bearer <token>` to `https://breadcrum.net`.
- **On-demand page reading:** Page content is only read when you explicitly trigger a save action.
- **Opt-in URL status check (off by default):** Automatic checking of whether the current tab is already bookmarked is **disabled by default**. If enabled in settings, only the active tab's URL is checked (never background or prefetched tabs), throttled to at most once every 30 seconds per tab for the same URL.

## Repository Structure & Development

Shared browser extension logic lives in `extension-shared/` and is synchronized into both `Chrome/` and `Firefox/`.

```text
breadcrum-extensions/
├── extension-shared/     Shared browser logic (background, extraction, popup, YouTube helper)
├── Chrome/               Chrome MV3 package (manifest, polyfill, icons, synced shared files)
├── Firefox/              Firefox MV3 package (manifest, polyfill, icons, synced shared files)
├── Android/              Minimal WebView + Share Target Android app
├── Userscripts/          YouTube Watch Later userscripts
└── scripts/              Sync and validation scripts
```

### Development Commands

```bash
# Copy shared browser files from extension-shared/ into Chrome/ and Firefox/
node scripts/sync-browser-files.mjs

# Validate manifests, JS syntax, and shared-file sync
node scripts/validate.mjs

# Build Android debug APK
cd Android && ./gradlew assembleDebug
```

## Legal & Credits

[Breadcrum](https://breadcrum.net) is an open-source service by [HifiWi.fi](https://hifiwi.fi) ([`hifiwi-fi/breadcrum.net`](https://github.com/hifiwi-fi/breadcrum.net), licensed under AGPL-3.0-or-later). The extension icons are based on the official site icon. This repository is an **unofficial community project** and is not affiliated with HifiWi.fi.
