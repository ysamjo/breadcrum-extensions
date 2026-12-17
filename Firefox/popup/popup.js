'use strict';

const $ = (id) => document.getElementById(id);
const send = (msg) => browser.runtime.sendMessage(msg);
const show = (el) => el.classList.remove('hidden');
const hide = (el) => el.classList.add('hidden');
const cloneTemplate = (tpl) => tpl.content.firstElementChild.cloneNode(true);
const BACKEND_ERR = 'Konnte nicht mit dem Hintergrund kommunizieren: ';
const errorText = (err) => (err && err.message ? err.message : err);

const state = {
  token: null, urlStatusEnabled: false, cursor: null, hasMore: false, loadingList: false,
  activeTabId: null, activeTabUrl: null, activeBookmark: null, filter: 'all', searchQuery: '',
  items: [], rows: new Map(),
};

const FLAG_META = {
  starred: { on: 'Favorit entfernen', off: 'Als Favorit markieren' },
  toread: { on: 'Als gelesen markieren', off: 'Auf To-Read Liste setzen' },
};

function statusEl(el, message, kind) {
  el.textContent = message;
  el.classList.toggle('err', kind === 'err');
  el.classList.toggle('ok', kind === 'ok');
  show(el);
}
const showBmStatus = (message, kind) => statusEl($('bm-status'), message, kind);

function switchView(name) {
  for (const view of ['bookmarks', 'edit', 'settings']) $('view-' + view).classList.toggle('hidden', view !== name);
  if (name === 'bookmarks') loadBookmarks(true);
  if (name === 'settings') {
    show($('no-token-banner'));
    $('token').focus();
  }
}

function setActiveBookmark(bookmark) {
  state.activeBookmark = bookmark;
  const btn = $('save-btn-head');
  btn.classList.toggle('already-saved', Boolean(bookmark));
  btn.title = bookmark ? 'Bereits gespeichert – Zum Bearbeiten klicken' : 'Aktuelle Seite speichern';
}
const markActiveSaved = (bookmark) => setActiveBookmark(bookmark);
const clearActiveBookmark = () => setActiveBookmark(null);

/* ---------- Overlay (quick save) ---------- */

const savedCardTemplate = $('saved-card-tpl');

function buildSavedCard(bm, editUrl) {
  const card = cloneTemplate(savedCardTemplate);
  card.querySelector('.bm-title').textContent = bm.title || bm.url || '(ohne Titel)';
  const tags = bm.tags || [];
  if (!tags.length) {
    card.querySelector('.bm-meta').remove();
  } else {
    const tagsEl = card.querySelector('.bm-tags');
    for (const tag of tags.slice(0, 5)) {
      const chip = document.createElement('span');
      chip.className = 'bm-tag';
      chip.textContent = tag;
      tagsEl.append(chip);
    }
  }
  const editBtn = card.querySelector('[data-action="edit"]');
  if (editUrl) {
    editBtn.addEventListener('click', () => { browser.tabs.create({ url: editUrl }); window.close(); });
  } else {
    editBtn.disabled = true;
    editBtn.title = 'Keine Edit-URL verfügbar';
  }
  card.querySelector('[data-action="done"]').addEventListener('click', () => { overlay.close(); loadBookmarks(true); });
  return card;
}

const overlay = {
  el: null, spinnerEl: null, contentEl: null, timer: null,
  init() {
    this.el = $('save-overlay');
    this.spinnerEl = $('save-spinner');
    this.contentEl = $('save-content');
    this.el.addEventListener('click', (e) => { if (e.target === this.el) this.close(); });
  },
  showSaving() {
    this.contentEl.textContent = '';
    const msg = document.createElement('div');
    msg.className = 'save-message';
    msg.textContent = 'Speichere …';
    this.contentEl.append(msg);
    show(this.spinnerEl);
    show(this.el);
  },
  showResult({ ok, message, bookmark, editUrl, noToken }) {
    this.contentEl.textContent = '';
    hide(this.spinnerEl);
    const msg = document.createElement('div');
    msg.className = 'save-message' + (ok ? '' : ' error');
    if (ok) {
      const check = document.createElement('span');
      check.className = 'check';
      msg.append(check);
    }
    msg.append(document.createTextNode(message));
    this.contentEl.append(msg);
    if (ok && bookmark) this.contentEl.append(buildSavedCard(bookmark, editUrl));
    if (noToken) {
      const btn = document.createElement('button');
      btn.className = 'primary';
      btn.textContent = 'Zu den Einstellungen';
      btn.addEventListener('click', () => { this.close(); switchView('settings'); });
      this.contentEl.append(btn);
    }
    show(this.el);
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.close(), ok ? 4000 : 6000);
  },
  close() {
    clearTimeout(this.timer);
    hide(this.el);
  },
};

/* ---------- Save & Active Tab Check ---------- */

async function extractActiveTab() {
  const [tab] = (await browser.tabs.query({ active: true, currentWindow: true })) || [];
  if (!tab || tab.id == null) return null;
  state.activeTabId = tab.id;
  state.activeTabUrl = tab.url;
  return tab;
}

async function checkActiveTabStatus() {
  if (!state.urlStatusEnabled) return;
  const tab = await extractActiveTab();
  if (!tab || !tab.url) return;
  try {
    const res = await send({ type: 'check-url', url: tab.url });
    if (res && res.saved) markActiveSaved(res.bookmark || { id: res.id, url: tab.url });
  } catch (_) {}
}

async function handleQuickSave() {
  const btn = $('save-btn-head');
  if (btn.disabled) return;
  if (state.activeBookmark && state.activeBookmark.id) {
    openEdit(state.activeBookmark.id);
    return;
  }
  btn.classList.add('saving');
  overlay.showSaving();
  const fail = (message, extra = {}) => overlay.showResult({ ok: false, message, ...extra });

  try {
    if (!state.token) {
      fail('Kein API-Token – bitte in den Einstellungen hinterlegen.', { noToken: true });
      return;
    }
    const tab = await extractActiveTab();
    if (!tab) {
      fail('Kein aktiver Tab gefunden.');
      return;
    }
    const extracted = await send({ type: 'extract', tabId: tab.id });
    if (!extracted || !extracted.ok) {
      fail((extracted && extracted.message) || 'Konnte Seite nicht lesen.');
      return;
    }
    const data = extracted.data || {};
    // Episoden-Erkennung (YouTube/Audio) passiert im Hintergrund.
    const res = await send({ type: 'save', data });
    if (!res || !res.ok) {
      fail((res && res.message) || 'Fehler beim Speichern.', { noToken: res && res.code === 'no-token' });
      return;
    }
    overlay.showResult({
      ok: true,
      message: res.message || 'Gespeichert',
      bookmark: { title: data.title, url: data.url, tags: data.tags },
      editUrl: res.id ? editUrlFor({ id: res.id }) : null,
    });
    markActiveSaved({ id: res.id, url: data.url, title: data.title, tags: data.tags });
  } catch (err) {
    fail(String(errorText(err)));
  } finally {
    btn.classList.remove('saving');
  }
}

/* ---------- Shared formatting / edit state ---------- */

const dateFormat = new Intl.DateTimeFormat(undefined, { day: '2-digit', month: 'short', year: 'numeric' });
const EDIT_INPUTS = { title: 'edit-title', url: 'edit-url', tags: 'edit-tags', note: 'edit-note', starred: 'edit-starred', toread: 'edit-toread' };

function fmtDate(iso) {
  if (!iso) return '';
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? '' : dateFormat.format(date);
}

const editUrlFor = (bm) => (bm.id ? `https://breadcrum.net/bookmarks/view/?id=${encodeURIComponent(bm.id)}` : null);
const tagsToString = (tags) => (!tags ? '' : Array.isArray(tags) ? tags.filter(Boolean).join(', ') : String(tags));
const parseTagsInput = (value) => value.split(',').map((t) => t.trim()).filter(Boolean);

let editContext = { id: null, loaded: null };
let deleteArmed = false, deleteTimer = null;

function setEditStatus(message, kind) {
  const el = $('edit-status');
  el.textContent = message || '';
  el.classList.remove('ok', 'err');
  if (!message) {
    hide(el);
    return;
  }
  el.classList.toggle('err', kind === 'err');
  el.classList.toggle('ok', kind === 'ok');
  show(el);
}

function setEditBusy(busy) {
  for (const id of [...Object.values(EDIT_INPUTS), 'edit-save', 'edit-delete', 'edit-cancel']) $(id).disabled = busy;
}

function fillEditForm(bm) {
  for (const [field, id] of Object.entries(EDIT_INPUTS)) {
    const el = $(id);
    if (field === 'tags') el.value = tagsToString(bm.tags);
    else if (field === 'starred' || field === 'toread') el.checked = Boolean(bm[field]);
    else el.value = bm[field] || '';
  }
}

function collectEditForm() {
  const form = {};
  for (const [field, id] of Object.entries(EDIT_INPUTS)) {
    const el = $(id);
    if (field === 'tags') form.tags = parseTagsInput(el.value);
    else if (field === 'starred' || field === 'toread') form[field] = el.checked;
    else form[field] = field === 'note' ? el.value : el.value.trim();
  }
  return form;
}

async function openEdit(bookmarkOrId) {
  const id = typeof bookmarkOrId === 'string' ? bookmarkOrId : bookmarkOrId && bookmarkOrId.id;
  if (!id) return;
  editContext = { id, loaded: null };
  switchView('edit');
  hide($('edit-form'));
  show($('edit-loading'));
  $('edit-loading').textContent = 'Lade Bookmark …';
  setEditStatus('', null);

  try {
    const res = await send({ type: 'get', id });
    if (!res || !res.ok) {
      $('edit-loading').textContent = (res && res.message) || 'Konnte Bookmark nicht laden.';
      return;
    }
    const bm = res.data || {};
    editContext.loaded = bm;
    fillEditForm(bm);
    hide($('edit-loading'));
    show($('edit-form'));
    $('edit-title').focus();
    $('edit-title').select();
  } catch (err) {
    $('edit-loading').textContent = String(errorText(err));
  }
}

async function submitEdit(ev) {
  ev.preventDefault();
  if (!editContext.id) return;
  setEditStatus('', null);
  setEditBusy(true);

  const form = collectEditForm();
  if (!form.url) {
    setEditStatus('URL darf nicht leer sein.', 'err');
    setEditBusy(false);
    $('edit-url').focus();
    return;
  }
  try {
    const res = await send({ type: 'update', id: editContext.id, patch: form });
    if (!res || !res.ok) {
      setEditStatus((res && res.message) || 'Speichern fehlgeschlagen.', 'err');
      setEditBusy(false);
      return;
    }
    setEditStatus('Gespeichert ✓', 'ok');
    setEditBusy(false);
    editContext.loaded = res.data || { ...(editContext.loaded || {}), ...form };
    if (state.activeBookmark && String(state.activeBookmark.id) === String(editContext.id)) {
      if (form.url === state.activeTabUrl) markActiveSaved({ ...state.activeBookmark, ...form });
      else clearActiveBookmark();
    }
    loadBookmarks(true);
  } catch (err) {
    setEditStatus(String(errorText(err)), 'err');
    setEditBusy(false);
  }
}

function resetEditDelete() {
  deleteArmed = false;
  $('edit-delete').textContent = 'Löschen …';
  $('edit-delete').classList.remove('armed');
}

function armDelete() {
  const btn = $('edit-delete');
  if (deleteArmed) {
    performDelete();
    return;
  }
  deleteArmed = true;
  btn.textContent = 'Wirklich löschen?';
  btn.classList.add('armed');
  clearTimeout(deleteTimer);
  deleteTimer = setTimeout(resetEditDelete, 3000);
}

async function performDelete() {
  if (!editContext.id) return;
  clearTimeout(deleteTimer);
  resetEditDelete();
  setEditBusy(true);
  setEditStatus('', null);
  try {
    const res = await send({ type: 'delete', id: editContext.id });
    if (!res || !res.ok) {
      setEditStatus((res && res.message) || 'Löschen fehlgeschlagen.', 'err');
      setEditBusy(false);
      return;
    }
    if (state.activeBookmark && state.activeBookmark.id === editContext.id) clearActiveBookmark();
    switchView('bookmarks');
  } catch (err) {
    setEditStatus(String(errorText(err)), 'err');
    setEditBusy(false);
  }
}

/* ---------- Bookmark rows (delegated events, cached rows) ---------- */

const rowTemplate = $('bm-row-tpl');
const itemKey = (bm) => (bm.id ? String(bm.id) : `url:${bm.url || ''}`);
const itemLabel = (bm) => bm.title || bm.url || '';

function syncFlag(row, bm, field) {
  const btn = row.querySelector(`.bm-toggle-${field}`);
  const active = Boolean(bm[field]);
  btn.classList.toggle('active', active);
  btn.title = FLAG_META[field][active ? 'on' : 'off'];
  btn.setAttribute('aria-label', btn.title);
  btn.removeAttribute('aria-hidden');
}

function buildRow(bm) {
  const row = cloneTemplate(rowTemplate);
  row.dataset.key = itemKey(bm);
  row.querySelector('.bm-item').href = bm.url || '#';
  row.querySelector('.bm-title').textContent = itemLabel(bm) || '(ohne Titel)';
  const tagsEl = row.querySelector('.bm-tags');
  for (const tag of (bm.tags || []).slice(0, 5)) {
    const chip = document.createElement('span');
    chip.className = 'bm-tag';
    chip.textContent = tag;
    tagsEl.append(chip);
  }
  row.querySelector('.bm-date').textContent = fmtDate(bm.created_at);
  syncFlag(row, bm, 'starred');
  syncFlag(row, bm, 'toread');
  for (const [selector, action, emptyTitle, aria] of [
    ['.bm-edit', 'bearbeiten', 'Keine ID für Edit verfügbar', 'Bookmark bearbeiten: '],
    ['.bm-delete', 'löschen', 'Keine ID zum Löschen verfügbar', 'Bookmark löschen: '],
  ]) {
    const btn = row.querySelector(selector);
    btn.title = bm.id ? `Bookmark ${action}` : emptyTitle;
    btn.disabled = !bm.id;
    btn.setAttribute('aria-label', aria + itemLabel(bm));
  }
  return row;
}

async function toggleFlag(bm, row, field) {
  if (!bm.id) return;
  const next = !bm[field];
  const apply = (value) => { bm[field] = value; syncFlag(row, bm, field); };
  const fail = (message) => { apply(!next); showBmStatus(message, 'err'); };
  apply(next);
  try {
    const res = await send({ type: 'update', id: bm.id, patch: { [field]: next } });
    if (!res || !res.ok) fail((res && res.message) || 'Änderung fehlgeschlagen.');
  } catch (err) {
    fail(String(errorText(err)));
  }
}

function resetRowDelete(row, btn, bm) {
  btn.dataset.armed = 'false';
  btn.classList.remove('armed');
  row.classList.remove('row-armed');
  btn.title = 'Bookmark löschen';
  btn.setAttribute('aria-label', 'Bookmark löschen: ' + itemLabel(bm));
}

function armRowDelete(bm, row, btn) {
  if (btn.dataset.armed === 'true') {
    performRowDelete(bm, row, btn);
    return;
  }
  btn.dataset.armed = 'true';
  btn.classList.add('armed');
  row.classList.add('row-armed');
  btn.title = 'Zum Bestätigen erneut klicken';
  btn.setAttribute('aria-label', 'Löschen bestätigen: ' + itemLabel(bm));
  clearTimeout(btn.deleteTimer);
  btn.deleteTimer = setTimeout(() => resetRowDelete(row, btn, bm), 3000);
}

async function performRowDelete(bm, row, btn) {
  clearTimeout(btn.deleteTimer);
  btn.dataset.armed = 'false';
  row.classList.remove('row-armed');
  row.classList.add('deleting');
  const fail = (message) => {
    row.classList.remove('deleting');
    resetRowDelete(row, btn, bm);
    showBmStatus(message, 'err');
  };
  try {
    const res = await send({ type: 'delete', id: bm.id });
    if (!res || !res.ok) {
      fail((res && res.message) || 'Löschen fehlgeschlagen.');
      return;
    }
    if (state.activeBookmark && state.activeBookmark.id === bm.id) clearActiveBookmark();
    const key = itemKey(bm);
    state.items = state.items.filter((item) => itemKey(item) !== key);
    state.rows.delete(key);
    row.remove();
    applySearchFilter();
  } catch (err) {
    fail(String(errorText(err)));
  }
}

function appendRows(items) {
  const fragment = document.createDocumentFragment();
  for (const bm of items) {
    const key = itemKey(bm);
    if (state.rows.has(key)) continue;
    const row = buildRow(bm);
    state.rows.set(key, row);
    fragment.append(row);
  }
  $('bm-list').insertBefore(fragment, $('bm-empty'));
}

function clearRows() {
  for (const row of state.rows.values()) row.remove();
  state.rows.clear();
  state.items = [];
}

$('bm-list').addEventListener('click', (e) => {
  const btn = e.target.closest('button[data-action]');
  if (!btn) return;
  e.preventDefault();
  e.stopPropagation();
  const row = btn.closest('.bm-row');
  const bm = state.items.find((item) => itemKey(item) === row.dataset.key);
  if (!bm) return;
  const action = btn.dataset.action;
  if (action === 'star' || action === 'toread') toggleFlag(bm, row, action);
  else if (action === 'edit') openEdit(bm);
  else if (action === 'delete') armRowDelete(bm, row, btn);
});

/* ---------- Search, Filter & List ---------- */

const SEARCH_FIELDS = ['title', 'url', 'note'];
const matchesQuery = (bm, query) =>
  !query ||
  SEARCH_FIELDS.some((field) => bm[field] && bm[field].toLowerCase().includes(query)) ||
  (Array.isArray(bm.tags) && bm.tags.some((tag) => tag && tag.toLowerCase().includes(query)));

function applySearchFilter() {
  const query = state.searchQuery.toLowerCase();
  let visible = 0;
  for (const bm of state.items) {
    const row = state.rows.get(itemKey(bm));
    if (!row) continue;
    const match = matchesQuery(bm, query);
    row.hidden = !match;
    if (match) visible += 1;
  }
  const empty = $('bm-empty');
  empty.hidden = visible > 0;
  empty.textContent = state.searchQuery ? 'Keine passenden Bookmarks gefunden.' : 'Keine Bookmarks gefunden.';
  if (state.searchQuery) {
    $('bm-count').textContent = `${visible} von ${state.items.length} Treffer`;
    $('bm-more').classList.add('hidden');
  } else {
    $('bm-count').textContent = state.items.length
      ? `${state.items.length} ${state.cursor ? 'geladen' : 'zuletzt gespeichert'}` : '';
    $('bm-more').classList.toggle('hidden', !state.hasMore);
  }
}

let searchTimer = null;

function initSearchAndFilters() {
  const searchInput = $('bm-search');
  const searchClear = $('bm-search-clear');
  const filterChips = $('bm-filter-chips');

  searchInput.addEventListener('input', (e) => {
    state.searchQuery = e.target.value.trim();
    searchClear.classList.toggle('hidden', !state.searchQuery);
    clearTimeout(searchTimer);
    searchTimer = setTimeout(applySearchFilter, 100);
  });

  searchClear.addEventListener('click', () => {
    clearTimeout(searchTimer);
    searchInput.value = '';
    state.searchQuery = '';
    hide(searchClear);
    applySearchFilter();
    searchInput.focus();
  });

  filterChips.addEventListener('click', (e) => {
    const btn = e.target.closest('.filter-chip');
    if (!btn || btn.classList.contains('active')) return;
    for (const chip of filterChips.querySelectorAll('.filter-chip')) chip.classList.remove('active');
    btn.classList.add('active');
    state.filter = btn.dataset.filter || 'all';
    $('bm-open-site').href = state.filter === 'all'
      ? 'https://breadcrum.net/bookmarks'
      : `https://breadcrum.net/bookmarks?${state.filter}=true`;
    loadBookmarks(true);
  });
}

async function loadBookmarks(reset) {
  if (state.loadingList) return;
  state.loadingList = true;
  if (reset) {
    state.cursor = null;
    clearRows();
    $('bm-count').textContent = '';
  }
  const params = {};
  if (state.cursor) params.before = state.cursor;
  if (state.filter === 'toread') params.toread = true;
  if (state.filter === 'starred') params.starred = true;

  try {
    const res = await send({ type: 'list', ...params });
    if (!res || !res.ok) {
      showBmStatus((res && res.message) || 'Liste nicht abrufbar.', 'err');
      return;
    }
    const items = res.data || [];
    state.cursor = res.pagination?.before || null;
    state.hasMore = Boolean(state.cursor);
    if (reset) state.items = items;
    else state.items.push(...items);
    appendRows(items);
    applySearchFilter();
    $('bm-status').textContent = '';
    hide($('bm-status'));
  } catch (err) {
    showBmStatus(BACKEND_ERR + errorText(err), 'err');
  } finally {
    state.loadingList = false;
  }
}

/* ---------- Settings & Initialization ---------- */

$('settings-toggle').addEventListener('click', () => switchView('settings'));
$('save-btn-head').addEventListener('click', handleQuickSave);
$('bm-more').addEventListener('click', () => loadBookmarks(false));
$('edit-form').addEventListener('submit', submitEdit);
$('edit-cancel').addEventListener('click', () => switchView('bookmarks'));
$('edit-delete').addEventListener('click', armDelete);

document.addEventListener('keydown', (e) => {
  if (e.key !== 'Escape') return;
  if (!overlay.el.classList.contains('hidden')) overlay.close();
  else if (!$('view-edit').classList.contains('hidden')) switchView('bookmarks');
});

function setTokenState(token) {
  state.token = token || null;
  $('save-btn-head').disabled = !state.token;
  if (state.token) hide($('no-token-banner'));
}

$('token-save').addEventListener('click', async () => {
  const token = $('token').value.trim();
  const status = $('token-status');
  const btn = $('token-save');
  btn.disabled = true;
  status.classList.remove('ok', 'err');
  show(status);
  const fail = (message) => {
    setTokenState(null);
    btn.disabled = false;
    status.classList.add('err');
    status.textContent = message;
    show($('no-token-banner'));
  };

  if (token) {
    status.textContent = 'Prüfe Token …';
    try {
      await send({ type: 'set-token', token });
      const check = await send({ type: 'validate-token' });
      if (!check || !check.ok) {
        await send({ type: 'set-token', token: '' });
        fail((check && check.message) || 'Token ungültig.');
        return;
      }
    } catch (err) {
      fail(BACKEND_ERR + errorText(err));
      return;
    }
  } else {
    await send({ type: 'set-token', token: '' });
  }

  setTokenState(token);
  btn.disabled = false;
  status.classList.add('ok');
  status.textContent = token ? 'Token gespeichert und verifiziert.' : 'Token entfernt.';
  if (token) checkActiveTabStatus();
});

$('url-status-enabled').addEventListener('change', async (event) => {
  state.urlStatusEnabled = event.target.checked;
  try {
    await send({ type: 'set-url-status-enabled', enabled: state.urlStatusEnabled });
    clearActiveBookmark();
    if (state.urlStatusEnabled && state.token) checkActiveTabStatus();
  } catch (err) {
    state.urlStatusEnabled = !event.target.checked;
    event.target.checked = state.urlStatusEnabled;
    statusEl($('token-status'), 'Einstellung konnte nicht gespeichert werden: ' + errorText(err), 'err');
  }
});

(async function init() {
  overlay.init();
  initSearchAndFilters();

  let tokenRes, urlStatus;
  try {
    [tokenRes, urlStatus] = await Promise.all([
      send({ type: 'get-token' }),
      send({ type: 'get-url-status-enabled' }).catch(() => null),
    ]);
  } catch (err) {
    showBmStatus(BACKEND_ERR + errorText(err), 'err');
    return;
  }
  state.token = tokenRes && tokenRes.token ? tokenRes.token : null;
  state.urlStatusEnabled = Boolean(urlStatus && urlStatus.enabled);
  $('url-status-enabled').checked = state.urlStatusEnabled;
  $('token').value = state.token || '';
  setTokenState(state.token);
  if (!state.token) switchView('settings');
  else checkActiveTabStatus();
  loadBookmarks(true);
})();
