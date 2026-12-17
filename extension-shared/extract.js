(() => {
  'use strict';
  const ver = '1.0.13';

  const TEXT = (el) => (el ? el.innerText ?? el.textContent ?? '' : '');
  const clean = (t) => t.replace(/\r?\n/g, '').replace(/\s+/g, ' ').trim().substring(0, 255);
  const squash = (t) => (t || '').replace(/\s+/g, ' ').trim();
  const attr = (el) => el?.getAttribute('content') || el?.getAttribute('value');
  const metaContent = (doc, selector) => attr(doc.querySelector(selector));
  const stripTitle = (summary, title) => squash(summary?.replace(title, '') || summary);

  const TITLE_SELECTORS = [
    '.instapaper_title', 'article h1', '.entry-content h1', '.markdown-body h1', '.entry-title',
    '.post-title', '.pageTitle', '.post_title', '.headline h1', '.headline', '.story h1',
    '.entry-header h1', '.news_title', '#page-post h1', '.postheader h1', '.postheader h2',
    '.type-post h1',
  ];

  const LANG_TAGS = {
    javascript: 'javascript', js: 'javascript', clojure: 'clojure', clj: 'clojure',
    clojurescript: 'clojurescript', cljs: 'clojurescript', python: 'python', ios: 'ios',
    video: 'video', books: 'book', book: 'book',
  };

  // Regexe werden einmalig kompiliert statt bei jedem Seitenaufruf.
  const SITE_TAGS = [
    ['medium.com/([^/]+)$', 'blog'], ['medium.com/([^/]+)/.*', 'blog-posting'],
    ['stackoverflow.com/questions/\\d+/[^/]+/\\d+', 'answer'],
    ['stackoverflow.com/questions/\\d+/[^/]+/?$', 'question'],
    ['nytimes.com', 'article'], ['washingtonpost.com', 'article'], ['youtube.com/watch', 'video'],
    ['vimeo.com/\\d+', 'video'], ['imdb.com/title', 'movie'], ['imdb.com/name', 'person'],
    ['news.ycombinator.com/item', 'comment'], ['reddit.com', 'comment'], ['blog.', 'blog'],
    ['schema.org/\\S+', 'type'], ['goodreads.com/book/show/', 'book'],
  ].map(([pattern, tag]) => [new RegExp('\\b' + pattern + '\\b', 'i'), tag]);

  function titleFromSelectors(doc) {
    for (const selector of TITLE_SELECTORS) {
      const text = TEXT(doc.querySelector(selector)).trim();
      if (text) return text;
    }
  }

  function description(doc) {
    const direct = metaContent(doc, "meta[name='description'],meta[description]");
    if (direct) return squash(direct);
    const og = metaContent(doc, "meta[property='og:description']");
    if (og) return squash(og);
    const twitter = metaContent(doc, "meta[name='twitter:description']");
    return twitter ? squash(twitter) : '';
  }

  function pageTitle(doc, location) {
    let title = TEXT(doc.querySelector('title')).replace(/\r?\n/g, '');
    const host = location?.hostname || '';
    const path = location?.pathname || '';

    if (['twitter.com', 'x.com'].some((domain) => host.endsWith(domain)) && path.includes('/status/')) {
      return clean(title.split(': "')[0] ?? '');
    }
    if (host.endsWith('github.com')) {
      if (title.startsWith('GitHub - ')) title = title.replace('GitHub - ', '');
      const parts = title.split(':');
      return clean(parts.length > 1 ? parts[0] : title);
    }
    for (const selector of ["meta[property='og:title']", "meta[name='twitter:title']"]) {
      const content = doc.querySelector(selector)?.content;
      if (content && content.length > 5 && content.length < 100) return clean(content);
    }
    const heading = titleFromSelectors(doc);
    return heading && heading.length > 5 && heading.length < 100 ? clean(heading) : clean(title);
  }

  function pageSummary(doc, location, title) {
    const host = location?.hostname || '';
    const path = location?.pathname || '';
    const rawTitle = TEXT(doc.querySelector('title')).replace(/\r?\n/g, '');
    if (host.endsWith('twitter.com') && path.includes('/status/')) {
      return rawTitle.split(': "')[1]?.split('" / Twitter')[0] ?? '';
    }
    if (host.endsWith('x.com') && path.includes('/status/')) {
      return rawTitle.split(': "')[1]?.split('" / X')[0] ?? '';
    }
    const summary = description(doc);
    if (summary) return stripTitle(summary, title);
    const paragraph = TEXT(doc.querySelector('article p')).replace(/\r?\n/g, '').replace(/\s+/g, ' ').trim();
    return stripTitle(paragraph, title);
  }

  function buildTags(doc, location, title, summary) {
    const tags = new Set();
    const host = location?.hostname || '';
    const path = location?.pathname || '';

    const parts = [title.toLowerCase(), summary.toLowerCase()];
    const descriptionText = description(doc);
    if (descriptionText) parts.push(descriptionText.toLowerCase());
    const keywords = metaContent(doc, 'meta[name="keywords"],meta[itemprop="keywords"]');
    if (keywords) parts.push(keywords.toLowerCase());
    const haystack = parts.join(' ');
    for (const [needle, tag] of Object.entries(LANG_TAGS)) {
      if (haystack.includes(needle)) tags.add(tag);
    }

    if (host.endsWith('github.com')) {
      if (doc.querySelector('.h-card')) {
        tags.add('person');
        const nickname = doc.querySelector('.p-nickname')?.innerText;
        if (nickname) tags.add(`gh:${nickname}`);
      }
      const segments = path.split('/');
      if (segments.length >= 3) {
        tags.add('repo');
        tags.add(`gh:${segments[1]}`);
      }
    }
    if (['twitter.com', 'x.com'].some((domain) => host.endsWith(domain))) {
      const segments = path.split('/');
      if (path.includes('/status/')) tags.add('tweet');
      if (segments.length >= 2) tags.add(`twtr:${segments[1]}`);
    }
    for (const [pattern, tag] of SITE_TAGS) if (pattern.test(location?.href)) tags.add(tag);
    return Array.from(tags);
  }

  const doc = document;
  const location = doc.location;
  const title = pageTitle(doc, location);
  const summary = pageSummary(doc, location, title);
  const selection = String(doc.getSelection() || '').trim();
  return {
    url: location.href,
    title,
    summary,
    note: selection ? `„${selection}“` : '',
    tags: buildTags(doc, location, title, summary),
    ver,
  };
})();
