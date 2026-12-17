(() => {
  'use strict';

  // Breadcrum 1.6.0 – YouTube: externe Links direkt öffnen,
  // ohne Umweg über die /redirect-Warnseite.
  // Kein Breadcrum-Button mehr auf /watch (Speichern geht weiter
  // über Popup, Kontextmenü und Alt+Shift+B).

  const REDIRECT_PATH = '/redirect';
  const HTTP_URL = /^https?:\/\//i;

  function extractTarget(rawHref) {
    if (!rawHref) return null;
    let url;
    try { url = new URL(rawHref, location.href); } catch (_) { return null; }
    // Nur youtube-redirects anfassen, z. B.
    // /redirect?q=https://example.com…&redir_token=…&event=video_description
    if (!url.pathname.endsWith(REDIRECT_PATH)) return null;
    const target = (url.searchParams.get('q') || '').trim();
    // Nur http(s) direkt öffnen – alles andere (z. B. javascript:) ignorieren.
    return HTTP_URL.test(target) ? target : null;
  }

  function fixAnchor(anchor) {
    if (!(anchor instanceof HTMLAnchorElement) || anchor.dataset.bcDirect === '1') return false;
    const target = extractTarget(anchor.getAttribute('href') || anchor.href);
    if (!target) return false;
    anchor.dataset.bcDirect = '1';
    try { anchor.href = target; } catch (_) { anchor.setAttribute('href', target); }
    // YouTube-eigene Klick-Tracker entfernen, damit kein Redirect re-gesetzt wird.
    for (const name of [...anchor.getAttributeNames()]) {
      if (name.startsWith('data-yt') || name === 'data-target-url') anchor.removeAttribute(name);
    }
    // Externe Links in neuem Tab, wie YouTube es auch tut.
    if (!anchor.getAttribute('target')) anchor.setAttribute('target', '_blank');
    anchor.setAttribute('rel', 'noopener noreferrer');
    return true;
  }

  function sweep(root) {
    if (root instanceof HTMLAnchorElement) fixAnchor(root);
    const scope = root && root.querySelectorAll ? root : document;
    for (const anchor of scope.querySelectorAll('a[href*="/redirect"]')) fixAnchor(anchor);
  }

  // 1) Falls wir selbst auf der Warnseite gelandet sind (z. B. Mittelklick
  // vor dem Rewrite, kopierter Link, No-JS-Fallback): sofort weiter.
  function forwardFromRedirectPage() {
    if (!location.pathname.endsWith(REDIRECT_PATH)) return;
    const target = (new URLSearchParams(location.search).get('q') || '').trim();
    if (HTTP_URL.test(target)) location.replace(target);
  }

  // Liefert das Redirect-Ziel und verhindert das native Klickverhalten.
  function claimRedirect(event, requireMiddleButton) {
    if (event.defaultPrevented) return null;
    if (requireMiddleButton && event.button !== 1) return null;
    const anchor = event.target && event.target.closest ? event.target.closest('a[href]') : null;
    if (!anchor) return null;
    const target = extractTarget(anchor.getAttribute('href') || anchor.href);
    if (!target) return null;
    event.preventDefault();
    event.stopPropagation();
    fixAnchor(anchor);
    return { target, anchor };
  }

  const openInNewTab = (target) => window.open(target, '_blank', 'noopener,noreferrer');

  // 2) Fallback für Klicks, die noch auf /redirect zeigen (SPA-Player,
  // dynamisch nachgeladene Beschreibungen): direkt öffnen statt Warnseite.
  function onClickCapture(event) {
    const claimed = claimRedirect(event, false);
    if (!claimed) return;
    const { target, anchor } = claimed;
    const forceSameTab = event.button !== 1 && !event.ctrlKey && !event.metaKey && !event.shiftKey
      && (anchor.getAttribute('target') || '_blank') !== '_blank';
    if (forceSameTab) location.href = target;
    else openInNewTab(target);
  }

  // Mittelklick separat abfangen (öffnet sonst ggf. doch /redirect).
  function onAuxClick(event) {
    const claimed = claimRedirect(event, true);
    if (claimed) openInNewTab(claimed.target);
  }

  forwardFromRedirectPage();
  sweep(document);

  document.addEventListener('click', onClickCapture, true);
  document.addEventListener('auxclick', onAuxClick, true);

  let scheduled = false;
  function scheduleSweep() {
    if (scheduled) return;
    scheduled = true;
    const run = () => {
      scheduled = false;
      forwardFromRedirectPage();
      sweep(document);
    };
    if (typeof requestAnimationFrame === 'function') requestAnimationFrame(run);
    else setTimeout(run, 50);
  }

  document.addEventListener('yt-navigate-finish', scheduleSweep);
  window.addEventListener('popstate', scheduleSweep);

  new MutationObserver((mutations) => {
    for (const mutation of mutations) {
      if (mutation.type === 'attributes') {
        if (mutation.target instanceof HTMLAnchorElement) fixAnchor(mutation.target);
        continue;
      }
      for (const node of mutation.addedNodes) if (node.nodeType === 1) sweep(node);
    }
  }).observe(document.documentElement, {
    childList: true, subtree: true, attributes: true, attributeFilter: ['href'],
  });

  scheduleSweep();
})();
