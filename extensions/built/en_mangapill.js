/// <reference path="../../hoshi.d.ts" />

// MangaPill: a clean server-rendered HTML manga site (converted from
// Keiyoushi's MangaPill.kt). Browsing (trending/latest), search, details and
// chapter pages all work; page images are lazy-loaded in <img data-src>.

var BASE = 'https://mangapill.com';
var IMG_HEADERS = { Referer: BASE + '/' };

function absHref(el) {
  return el.absUrl('href') || el.attr('href') || '';
}

// A manga card in a grid: an <a href="/manga/…"> (cover and/or title) plus a
// title div.line-clamp-2. Cards without a /manga/ link are chapter/news cards.
function cardEntry(card) {
  var link = null;
  var links = card.select('a');
  for (var i = 0; i < links.length; i++) {
    var h = links[i].attr('href') || '';
    if (h.indexOf('/manga/') === 0) { link = links[i]; break; }
  }
  if (!link) return null;

  var href = absHref(link);
  var m = /\/manga\/([^/?#]+)(?:\/([^/?#]+))?/.exec(href);
  if (!m) return null;
  var id = '/manga/' + m[1] + (m[2] ? '/' + m[2] : '');

  var img = card.selectOne('img');
  var cover = img ? (img.attr('data-src') || img.absUrl('src') || img.attr('src')) : null;
  var titleEl = card.selectOne('div.line-clamp-2');
  var title = titleEl ? titleEl.text : (img ? img.attr('alt') : '');
  title = (title || '').trim();
  if (!title) return null;

  var e = { id: id, type: 'manga', title: title };
  if (cover) e.cover = { url: cover, headers: IMG_HEADERS };
  return e;
}

function gridEntries(cards) {
  var seen = {};
  var entries = [];
  for (var i = 0; i < cards.length; i++) {
    var e = cardEntry(cards[i]);
    if (e && !seen[e.id]) { seen[e.id] = true; entries.push(e); }
  }
  return entries;
}

function parseStatus(rawHtml) {
  var m = /Status<\/label>[\s\S]*?<div[^>]*>\s*([a-zA-Z]+)/.exec(rawHtml);
  if (!m) return 'unknown';
  var v = m[1].toLowerCase();
  if (v.indexOf('publish') >= 0) return 'ongoing';
  if (v.indexOf('finish') >= 0 || v.indexOf('complete') >= 0) return 'completed';
  return 'unknown';
}

function chapterNumber(href) {
  var m = /[-/](\d+)$/.exec((href || '').split(/[?#]/)[0]);
  return m ? parseInt(m[1], 10) : undefined;
}

registerSource({
  browse: async function ({ listing, page }) {
    if (page > 1) return { entries: [], hasNextPage: false };

    if (listing === 'popular') {
      // Homepage "Trending Mangas" section (the grid with classes "my-3 grid").
      var home = await http.get(BASE + '/');
      var cards = home.document().select('div.my-3.grid > div');
      return { entries: gridEntries(cards), hasNextPage: false };
    }

    // Latest updates at /chapters.
    var latest = await http.get(BASE + '/chapters');
    var cards2 = latest.document().select('div.grid > div');
    return { entries: gridEntries(cards2), hasNextPage: false };
  },

  search: async function ({ query, page }) {
    var q = (query || '').trim();
    if (!q) {
      var pop = await http.get(BASE + '/');
      return { entries: gridEntries(pop.document().select('div.my-3.grid > div')), hasNextPage: false };
    }
    var resp = await http.get(BASE + '/search', {
      query: { q: q, page: String(page) },
    });
    var cards = resp.document().select('div.my-3.grid > div');
    return { entries: gridEntries(cards), hasNextPage: false };
  },

  details: async function ({ id }) {
    var resp = await http.get(BASE + (id || ''));
    var doc = resp.document();

    var title = (doc.selectOne('h1') || {}).text || id;
    var coverEl = doc.selectOne('meta[property="og:image"]');
    var cover = coverEl ? coverEl.attr('content') : null;

    var genreEls = doc.select('a[href*="genre"]');
    var genres = [];
    for (var g = 0; g < genreEls.length; g++) {
      var gt = genreEls[g].text.trim();
      if (gt && genres.indexOf(gt) < 0) genres.push(gt);
    }

    var descEl = doc.selectOne('p.text--secondary');
    var description = descEl ? descEl.text.trim() : undefined;

    // Chapters: site lists newest first; Hoshi wants first chapter first.
    var units = [];
    var chapterLinks = doc.select('#chapters a');
    for (var c = 0; c < chapterLinks.length; c++) {
      var link = chapterLinks[c];
      var href = absHref(link);
      if (!href || href.indexOf('/chapters/') < 0) continue;
      var label = link.text.trim() || link.attr('title') || '';
      var num = chapterNumber(href);
      var u = { id: href, title: label };
      if (typeof num === 'number') u.number = num;
      units.push(u);
    }
    units.reverse();

    return {
      id: id,
      type: 'manga',
      title: title,
      description: description,
      genres: genres.length ? genres : undefined,
      status: parseStatus(resp.text),
      webUrl: BASE + (id || ''),
      units: units,
    };
  },

  pages: async function ({ id }) {
    var resp = await http.get(id);
    var imgs = resp.document().select('picture img');
    var files = [];
    for (var i = 0; i < imgs.length; i++) {
      var url = imgs[i].attr('data-src') || imgs[i].absUrl('src') || imgs[i].attr('src');
      if (!url) continue;
      files.push({ url: url, headers: IMG_HEADERS });
    }
    if (!files.length) {
      throw new Error('Could not find the pages of this chapter.');
    }
    return files;
  },

  locate: function ({ url }) {
    var m = /\/manga\/([^/?#]+)(?:\/([^/?#]+))?/.exec(url || '');
    if (m && url.indexOf('mangapill.com') >= 0) {
      return { id: '/manga/' + m[1] + (m[2] ? '/' + m[2] : ''), type: 'manga' };
    }
    return null;
  },
});
