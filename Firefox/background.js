'use strict';

if (typeof importScripts === 'function' && typeof browser === 'undefined') importScripts('lib/browser-polyfill.min.js');

const API_BASE = 'https://breadcrum.net';
const actionApi = typeof browser !== 'undefined' && (browser.action || browser.browserAction);
const AUDIO_EXT = new Set('aac aif aiff amr au caf flac m4a m4b mka mp2 mp3 oga ogg opus wav wave weba wma'.split(' '));
const CACHE_TTL_MS = 180000, CACHE_LIMIT = 250, BADGE_COOLDOWN_MS = 30000;
const MISS = Object.freeze({ saved: false, id: null });
const statusCache = new Map(), statusRequests = new Map(), badgeChecks = new Map();
let statusGeneration = 0, statusEnabled = null;

const parseUrl = (value) => { try { return new URL(value); } catch (_) { return null; } };
const isHttpUrl = (value) => {
  const url = parseUrl(value);
  return Boolean(url && (url.protocol === 'http:' || url.protocol === 'https:'));
};
function isAudioFileUrl(value) {
  const url = parseUrl(value);
  if (!url) return false;
  try {
    const match = decodeURIComponent(url.pathname).toLowerCase().match(/\.([a-z0-9]+)$/);
    return Boolean(match && AUDIO_EXT.has(match[1]));
  } catch (_) { return false; }
}
function isYouTubeUrl(value) {
  const host = (parseUrl(value)?.hostname || '').toLowerCase();
  return ['youtu.be', 'youtube.com', 'youtube-nocookie.com'].some((d) => host === d || host.endsWith('.' + d));
}
const getToken = () => browser.storage.local.get('token').then((r) => (r && r.token) || null);

async function getUrlStatusEnabled() {
  if (statusEnabled === null) {
    const settings = await browser.storage.local.get('urlStatusEnabled');
    statusEnabled = Boolean(settings && settings.urlStatusEnabled);
  }
  return statusEnabled;
}

function cacheStatus(url, entry) {
  statusCache.delete(url);
  statusCache.set(url, entry);
  while (statusCache.size > CACHE_LIMIT) statusCache.delete(statusCache.keys().next().value);
}

/* ---------- Badge ---------- */

const BADGE = {
  saved: { text: '✓', color: '#1e7d32', title: 'Breadcrum – Bereits gespeichert ✓' },
  unsaved: { text: '', title: 'Breadcrum – Speichern' },
};

async function setSavedBadge(tabId, isSaved) {
  if (!actionApi) return;
  const badge = isSaved ? BADGE.saved : BADGE.unsaved;
  try {
    if (actionApi.setBadgeText) await actionApi.setBadgeText({ text: badge.text, tabId });
    if (badge.color && actionApi.setBadgeBackgroundColor) await actionApi.setBadgeBackgroundColor({ color: badge.color, tabId });
    if (actionApi.setTitle) await actionApi.setTitle({ title: badge.title, tabId });
  } catch (_) { /* tab might have closed */ }
}

async function checkUrlSaved(url) {
  if (!url || !isHttpUrl(url) || !(await getUrlStatusEnabled())) return MISS;
  const cached = statusCache.get(url);
  if (cached && Date.now() - cached.ts < CACHE_TTL_MS) return cached;
  const pending = statusRequests.get(url);
  if (pending) return pending;

  const generation = statusGeneration;
  const request = (async () => {
    try {
      if (!(await getToken())) return MISS;
      const res = await api('/api/bookmarks', { query: `?url=${encodeURIComponent(url)}&exact_url=true` });
      const items = Array.isArray(res?.data) ? res.data : res?.data ? [res.data] : [];
      const bookmark = items[0] || null;
      const entry = { saved: items.length > 0, id: bookmark?.id || null, bookmark, ts: Date.now() };
      if (generation === statusGeneration && (await getUrlStatusEnabled())) cacheStatus(url, entry);
      return entry;
    } catch (_) { return MISS; }
  })();
  statusRequests.set(url, request);
  try { return await request; } finally { if (statusRequests.get(url) === request) statusRequests.delete(url); }
}

async function updateTabBadge(tabId, url, throttle = false) {
  if (!tabId) return;
  if (throttle) {
    const now = Date.now();
    const last = badgeChecks.get(tabId);
    if (last && last.url === url && now - last.ts < BADGE_COOLDOWN_MS) return;
    badgeChecks.set(tabId, { url, ts: now });
  }
  if (!url || !isHttpUrl(url) || !(await getUrlStatusEnabled())) {
    await setSavedBadge(tabId, false);
    return;
  }
  const status = await checkUrlSaved(url);
  await setSavedBadge(tabId, status.saved && (await getUrlStatusEnabled()));
}

async function refreshActiveTabBadge() {
  try {
    const [tab] = (await browser.tabs.query({ active: true, currentWindow: true })) || [];
    if (tab && tab.id != null && tab.url) await updateTabBadge(tab.id, tab.url);
  } catch (_) {}
}

async function clearSavedBadges() {
  try {
    const tabs = (await browser.tabs.query({})) || [];
    await Promise.all(tabs.filter((tab) => tab.id != null).map((tab) => setSavedBadge(tab.id, false)));
  } catch (_) {}
}

/* ---------- API ---------- */

async function api(path, { method = 'GET', body, query = '' } = {}) {
  const token = await getToken();
  if (!token) {
    const err = new Error('no-token');
    err.code = 'no-token';
    throw err;
  }
  const headers = { Authorization: `Bearer ${token}` };
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  const res = await fetch(`${API_BASE}${path}${query}`, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  let data = null;
  try { data = await res.json(); } catch (_) { /* empty body */ }
  if (!res.ok) {
    const err = new Error(String((data && (data.message || data.error)) || `HTTP ${res.status}`));
    err.status = res.status;
    err.data = data;
    throw err;
  }
  return data;
}

function friendlyError(err) {
  if (err && err.code === 'no-token') {
    return { ok: false, code: 'no-token', message: 'Kein API-Token konfiguriert – in den Einstellungen der Extension hinterlegen.' };
  }
  if (err && err.status === 401) {
    return { ok: false, message: 'Token ungültig oder abgelaufen – bitte in den Einstellungen erneuern.' };
  }
  return { ok: false, message: err && err.message ? err.message : 'Unbekannter Fehler' };
}

/* ---------- Bookmarks ---------- */

const SAVE_MESSAGES = { created: 'Gespeichert ✓', nochange: 'Bereits in Breadcrum vorhanden' };

async function saveBookmark(data, { meta = false, episode = false } = {}) {
  const body = {
    url: data.url,
    title: data.title || undefined,
    note: data.note || undefined,
    summary: data.summary || undefined,
    tags: Array.isArray(data.tags) && data.tags.length ? data.tags.filter(Boolean) : undefined,
  };
  const createEpisode = Boolean(episode) || isAudioFileUrl(data.url) || isYouTubeUrl(data.url);
  const query = `?${new URLSearchParams({
    meta: String(Boolean(meta)), episode: String(createEpisode), archive: 'false', normalize: 'true',
  })}`;
  const result = await api('/api/bookmarks', { method: 'PUT', body, query });
  const id = result?.data?.id || null;
  const status = result?.status || 'unknown';
  if (data.url) {
    cacheStatus(data.url, { saved: true, id, bookmark: result?.data, ts: Date.now() });
    refreshActiveTabBadge();
  }
  return { ok: true, status, message: SAVE_MESSAGES[status] || 'Gespeichert', site_url: result && result.site_url, id };
}

async function deleteBookmark(id) {
  const res = await api(`/api/bookmarks/${encodeURIComponent(id)}`, { method: 'DELETE' });
  for (const [url, entry] of statusCache) {
    if (entry.id === id) cacheStatus(url, { saved: false, id: null, ts: Date.now() });
  }
  refreshActiveTabBadge();
  return res;
}

async function updateBookmark(id, patch) {
  const result = await api(`/api/bookmarks/${encodeURIComponent(id)}`, { method: 'PUT', body: patch });
  const previous = [...statusCache].filter(([, entry]) => String(entry.id) === String(id));
  for (const [url] of previous) cacheStatus(url, { saved: false, id: null, ts: Date.now() });
  const bookmark = {
    ...(previous.find(([, entry]) => entry.bookmark)?.[1].bookmark || {}),
    ...patch,
    ...(result?.data || {}),
    id: result?.data?.id || id,
  };
  if (bookmark.url) cacheStatus(bookmark.url, { saved: true, id: bookmark.id || id, bookmark, ts: Date.now() });
  refreshActiveTabBadge();
  return result;
}

const getBookmark = (id) => api(`/api/bookmarks/${encodeURIComponent(id)}`);

async function listBookmarks({ before, toread, starred } = {}) {
  const params = new URLSearchParams({ per_page: '20' });
  if (before) params.set('before', before);
  if (toread) params.set('toread', 'true');
  if (starred) params.set('starred', 'true');
  const result = await api('/api/bookmarks', { query: `?${params}` });
  return { ok: true, data: result.data || [], pagination: result.pagination || {} };
}

/* ---------- Tab extraction ---------- */

async function extractFromTab(tabId) {
  const results = await browser.scripting.executeScript({ target: { tabId }, files: ['extract.js'] });
  const value = results && results[0] && results[0].result;
  if (!value) throw new Error('Konnte keine Metadaten aus der Seite lesen.');
  return value;
}

async function saveCurrentTab(tabId, extra = {}) {
  const meta = await extractFromTab(tabId);
  const data = { url: meta.url, title: meta.title, summary: meta.summary, tags: meta.tags, ...extra };
  if (!data.note && meta.note) data.note = meta.note;
  const result = await saveBookmark(data, { meta: false });
  if (tabId) await setSavedBadge(tabId, true);
  return result;
}

function notify(message, title = 'Breadcrum') {
  try {
    browser.notifications.create({
      type: 'basic', iconUrl: browser.runtime.getURL('icons/icon-96.png'), title, message,
    });
  } catch (_) { /* notifications not available */ }
}

/* ---------- Message handling ---------- */

async function setStatusEnabled(enabled) {
  await browser.storage.local.set({ urlStatusEnabled: enabled });
  statusEnabled = enabled;
  statusGeneration += 1;
  statusCache.clear();
  statusRequests.clear();
}

const HANDLERS = {
  save: (msg) => saveBookmark(msg.data || {}, { meta: Boolean(msg.meta), episode: Boolean(msg.episode) }),
  update: async (msg) => ({ ok: true, data: (await updateBookmark(msg.id, msg.patch || {}))?.data }),
  delete: async (msg) => { await deleteBookmark(msg.id); return { ok: true }; },
  get: async (msg) => { const result = await getBookmark(msg.id); return { ok: true, data: result?.data || result }; },
  list: (msg) => listBookmarks({ before: msg.before, toread: msg.toread, starred: msg.starred }),
  'check-url': async (msg) => ({ ok: true, ...(await checkUrlSaved(msg.url)) }),
  'update-badge': async (msg) => {
    if (msg.tabId && msg.url) {
      if (msg.saved !== undefined) {
        statusCache.set(msg.url, { saved: Boolean(msg.saved), id: msg.id || null, ts: Date.now() });
        await setSavedBadge(msg.tabId, Boolean(msg.saved));
      } else {
        await updateTabBadge(msg.tabId, msg.url);
      }
    }
    return { ok: true };
  },
  extract: async (msg) => ({ ok: true, data: await extractFromTab(msg.tabId) }),
  'get-token': async () => ({ ok: true, token: await getToken() }),
  'set-token': async (msg) => {
    await browser.storage.local.set({ token: String(msg.token || '').trim() });
    statusCache.clear();
    refreshActiveTabBadge();
    return { ok: true };
  },
  'get-url-status-enabled': async () => ({ ok: true, enabled: await getUrlStatusEnabled() }),
  'set-url-status-enabled': async (msg) => {
    const enabled = Boolean(msg.enabled);
    await setStatusEnabled(enabled);
    await (enabled ? refreshActiveTabBadge() : clearSavedBadges());
    return { ok: true, enabled };
  },
  'validate-token': async () => { await api('/api/bookmarks', { query: '?per_page=1' }); return { ok: true }; },
  'open-tab': async (msg) => { if (msg.url) await browser.tabs.create({ url: msg.url }); return { ok: true }; },
};

async function handleMessage(msg) {
  const handler = msg && HANDLERS[msg.type];
  if (!handler) return { ok: false, message: 'Unbekannte Nachricht' };
  try {
    return await handler(msg);
  } catch (err) {
    if (msg.type === 'extract') return { ok: false, message: 'Diese Seite kann nicht gelesen werden (z. B. about:-Seiten).' };
    return friendlyError(err);
  }
}

browser.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  handleMessage(msg).then(sendResponse);
  return true;
});

/* ---------- Menus & listeners ---------- */

function installMenus() {
  try { browser.contextMenus.removeAll(); } catch (_) { /* not yet installed */ }
  browser.contextMenus.create({ id: 'breadcrum-save-page', title: 'Seite zu Breadcrum speichern', contexts: ['page', 'selection'] });
  browser.contextMenus.create({ id: 'breadcrum-save-link', title: 'Link zu Breadcrum speichern', contexts: ['link'] });
}

browser.runtime.onInstalled.addListener(() => { installMenus(); refreshActiveTabBadge(); });
installMenus();
refreshActiveTabBadge();

browser.tabs.onActivated.addListener(async ({ tabId }) => {
  try {
    const tab = await browser.tabs.get(tabId);
    if (tab && tab.url) await updateTabBadge(tab.id, tab.url, true);
  } catch (_) {}
});

browser.tabs.onUpdated.addListener((tabId, changeInfo, tab) => {
  if (!tab || !tab.active) return;
  if (changeInfo.status === 'complete' || changeInfo.url) {
    const targetUrl = changeInfo.url || tab.url;
    if (targetUrl) updateTabBadge(tabId, targetUrl, true);
  }
});

browser.tabs.onRemoved.addListener((tabId) => badgeChecks.delete(tabId));

browser.contextMenus.onClicked.addListener(async (info, tab) => {
  try {
    if (info.menuItemId === 'breadcrum-save-link' && info.linkUrl) {
      const result = await saveBookmark({ url: info.linkUrl, title: '', summary: '', tags: [] }, { meta: true });
      notify(result.message);
    } else if (info.menuItemId === 'breadcrum-save-page' && tab && tab.id != null) {
      const extra = {};
      const selection = (info.selectionText || '').trim();
      if (selection) extra.note = `„${selection}“`;
      const result = await saveCurrentTab(tab.id, extra);
      if (tab.url) updateTabBadge(tab.id, tab.url);
      notify(result.message);
    }
  } catch (err) {
    notify(friendlyError(err).message, 'Breadcrum Fehler');
  }
});

browser.commands.onCommand.addListener(async (command) => {
  if (command !== 'save-page') return;
  try {
    const [tab] = (await browser.tabs.query({ active: true, currentWindow: true })) || [];
    if (!tab || tab.id == null) return;
    const result = await saveCurrentTab(tab.id);
    if (tab.url) updateTabBadge(tab.id, tab.url);
    notify(result.message);
  } catch (err) {
    notify(friendlyError(err).message, 'Breadcrum Fehler');
  }
});
