/// <reference path="../../hoshi.d.ts" />

// MangaRead.org (https://www.mangaread.org): a standard "Madara" (WP Manga)
// WordPress site. Popular/latest listings, details and reader pages are all
// server-rendered, so this is a plain CSS-selector scraper. Converted from
// Keiyoushi's MangaRead.org extension.

var BASE = 'https://www.mangaread.org';
var IMG_HEADERS = { Referer: BASE + '/' };

function mangaId(href) {
  var m = /\/manga\/([^/?#]+)/.exec(href || '');
  return m ? m[1] : null;
}

// Listing cards: div.page-item-detail holds an <a href="/manga/…"> with the
// manga title in its title attribute, and the cover image beside it.
function cardEntry(card) {
  var link = card.selectOne('a[href*="/manga/"]');
  if (!link) return null;
  var href = link.absUrl('href') || link.attr('href');
  var slug = mangaId(href);
  if (!slug) return null;

  var title = (link.attr('title') || '').trim();
  if (!title) {
    var img = card.selectOne('img');
    title = img ? (img.attr('alt') || '') : '';
    title = title.replace(/^(Read|Baca)\s+/i, '').trim();
  }
  if (!title) {
    var t = card.selectOne('.post-title');
    title = t ? t.text.trim() : '';
  }
  if (!title) return null;

  var e = { id: 'manga/' + slug, type: 'manga', title: title };
  var img2 = card.selectOne('img');
  var cover = img2 ? (img2.attr('data-src') || img2.absUrl('src') || img2.attr('src')) : null;
  if (cover) e.cover = { url: cover, headers: IMG_HEADERS };
  return e;
}

function listEntries(doc) {
  var cards = doc.select('div.page-item-detail');
  if (!cards.length) cards = doc.select('.c-tabs-item__content');
  var seen = {};
  var entries = [];
  for (var i = 0; i < cards.length; i++) {
    var e = cardEntry(cards[i]);
    if (e && !seen[e.id]) { seen[e.id] = true; entries.push(e); }
  }
  return entries;
}

function chapterNumber(href, label) {
  var m = /chapter[-_ ]?([0-9]+(?:\.[0-9]+)?)/i.exec(label || '');
  if (m) return parseFloat(m[1]);
  m = /chapter[-_ ]?([0-9]+(?:\.[0-9]+)?)/i.exec(href || '');
  return m ? parseFloat(m[1]) : undefined;
}

// The .post-status block holds label/value rows such as Release, Status.
function metaValue(doc, label) {
  var items = doc.select('.post-status .post-content_item');
  for (var i = 0; i < items.length; i++) {
    var head = items[i].selectOne('.summary-heading');
    if (head && head.text.trim().toLowerCase().indexOf(label.toLowerCase()) === 0) {
      var val = items[i].selectOne('.summary-content');
      return val ? val.text.trim() : '';
    }
  }
  return '';
}

registerSource({
  browse: async function ({ listing, page }) {
    var order = listing === 'popular' ? 'views' : 'latest';
    var url = BASE + '/manga/' + (page > 1 ? 'page/' + page + '/' : '') + '?m_orderby=' + order;
    if (page === 1) url = BASE + '/manga/?m_orderby=' + order;
    var resp = await http.get(url);
    var doc = resp.document();
    var entries = listEntries(doc);
    // Madara paginates; a full page means there is likely a next one.
    return { entries: entries, hasNextPage: entries.length > 0 };
  },

  search: async function ({ query, page }) {
    var q = (query || '').trim();
    if (!q) {
      var pop = await http.get(BASE + '/manga/?m_orderby=views');
      return { entries: listEntries(pop.document()), hasNextPage: false };
    }
    var resp = await http.get(BASE + '/', {
      query: { s: q, post_type: 'wp-manga' },
    });
    return { entries: listEntries(resp.document()), hasNextPage: false };
  },

  details: async function ({ id }) {
    var resp = await http.get(BASE + '/' + id + '/');
    var doc = resp.document();
    var html = resp.text;

    var titleEl = doc.selectOne('.post-title h1');
    var title = titleEl ? titleEl.text.trim() : null;
    if (!title) {
      var og = doc.selectOne('meta[property="og:title"]');
      title = og ? og.attr('content') : (mangaId(id) || id);
    }

    var coverEl = doc.selectOne('.summary_image img');
    var cover = coverEl ? (coverEl.attr('data-src') || coverEl.absUrl('src') || coverEl.attr('src')) : null;

    var genreEls = doc.select('.genres-content a');
    var genres = [];
    for (var g = 0; g < genreEls.length; g++) {
      var gt = genreEls[g].text.trim();
      if (gt && genres.indexOf(gt) < 0) genres.push(gt);
    }

    var descEl = doc.selectOne('.description-summary .summary__content') ||
                 doc.selectOne('.description-summary');
    var description;
    if (descEl) {
      description = descEl.text.replace(/\s+/g, ' ').trim();
      // Drop the site's own "A brief description …" heading.
      description = description.replace(/^A brief description[^:]*:\s*/i, '');
    }

    var statusRaw = metaValue(doc, 'Status').toLowerCase();
    var status = 'unknown';
    if (statusRaw.indexOf('ongoing') >= 0 || statusRaw.indexOf('publishing') >= 0) status = 'ongoing';
    else if (statusRaw.indexOf('complete') >= 0) status = 'completed';
    else if (statusRaw.indexOf('hiatus') >= 0) status = 'hiatus';
    else if (statusRaw.indexOf('cancel') >= 0 || statusRaw.indexOf('drop') >= 0) status = 'completed';

    var author = metaValue(doc, 'Author') || undefined;
    if (!author) {
      var authorEls = doc.select('.author-content a, .manga-authors a');
      var names = [];
      for (var a = 0; a < authorEls.length; a++) {
        var at = authorEls[a].text.trim();
        if (at && names.indexOf(at) < 0) names.push(at);
      }
      if (names.length) author = names.join(', ');
    }

    // Chapters: the list is newest-first; sort ascending for Hoshi.
    var units = [];
    var seen = {};
    var chLinks = doc.select('.wp-manga-chapter a, li.wp-manga-chapter > a');
    for (var c = 0; c < chLinks.length; c++) {
      var href = chLinks[c].absUrl('href') || chLinks[c].attr('href');
      if (!href) continue;
      var label = chLinks[c].text.trim() || href;
      if (seen[href]) continue;
      seen[href] = true;
      var num = chapterNumber(href, label);
      var u = { id: href, title: label };
      if (typeof num === 'number' && !isNaN(num)) u.number = num;
      units.push(u);
    }
    units.sort(function (a, b) {
      var na = typeof a.number === 'number' ? a.number : Infinity;
      var nb = typeof b.number === 'number' ? b.number : Infinity;
      return na - nb;
    });

    return {
      id: id,
      type: 'manga',
      title: title,
      cover: cover ? { url: cover, headers: IMG_HEADERS } : undefined,
      description: description,
      author: author,
      genres: genres.length ? genres : undefined,
      status: status,
      webUrl: BASE + '/' + id + '/',
      units: units,
    };
  },

  pages: async function ({ id }) {
    var resp = await http.get(id);
    var imgs = resp.document().select('img.wp-manga-chapter-img');
    var files = [];
    for (var i = 0; i < imgs.length; i++) {
      var url = imgs[i].attr('data-src') || imgs[i].attr('src') || imgs[i].absUrl('src');
      if (!url) continue;
      url = String(url).replace(/^[\s\r\n\t]+/, '').trim();
      if (!url) continue;
      files.push({ url: url, headers: IMG_HEADERS });
    }
    if (!files.length) {
      // Some chapters put the images in div.reading-content > img.
      var imgs2 = resp.document().select('.reading-content img');
      for (var j = 0; j < imgs2.length; j++) {
        var u2 = imgs2[j].attr('data-src') || imgs2[j].attr('src');
        if (u2) files.push({ url: String(u2).trim(), headers: IMG_HEADERS });
      }
    }
    if (!files.length) throw new Error('Could not find the pages of this chapter.');
    return files;
  },

  locate: function ({ url }) {
    if (url.indexOf('mangaread.org') < 0) return null;
    var m = /\/manga\/([^/?#]+)/.exec(url);
    if (m) return { id: 'manga/' + m[1], type: 'manga' };
    return null;
  },
});
