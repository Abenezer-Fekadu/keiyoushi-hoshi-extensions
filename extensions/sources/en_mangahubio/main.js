/// <reference path="../../hoshi.d.ts" />

// MangaHub (https://mangahub.io): a clean server-rendered manga site.
// Popular/new/updates/search lists, details and chapter pages all render
// directly as HTML, so this scraper stays a simple CSS-selector reader.

var BASE = 'https://mangahub.io';
var IMG_HEADERS = { Referer: BASE + '/' };

function mangaId(href) {
  var m = /\/manga\/([^/?#]+)/.exec(href || '');
  return m ? m[1] : null;
}

// A manga card: `div[data-scroll-manga-id]` holds a cover `img.manga-thumb`
// (whose alt text is the exact title) and a `/manga/…` link.
function cardEntry(card) {
  var img = card.selectOne('img.manga-thumb');
  var title = img ? img.attr('alt') : null;
  var link = card.selectOne('a[href*="/manga/"]');
  if (!link) return null;
  var href = link.absUrl('href') || link.attr('href');
  var slug = mangaId(href);
  if (!slug) return null;
  if (!title) {
    title = link.text;
    if (title && title.indexOf('by ') === 0) title = null;
  }
  title = (title || '').trim();
  if (!title) return null;

  var e = {
    id: BASE + '/manga/' + slug,
    type: 'manga',
    title: title,
  };
  var cover = img ? (img.absUrl('src') || img.attr('src')) : null;
  if (cover) e.cover = { url: cover, headers: IMG_HEADERS };
  return e;
}

function listEntries(doc) {
  var cards = doc.select('div[data-scroll-manga-id]');
  var seen = {};
  var entries = [];
  for (var i = 0; i < cards.length; i++) {
    var e = cardEntry(cards[i]);
    if (e && !seen[e.id]) {
      seen[e.id] = true;
      entries.push(e);
    }
  }
  return entries;
}

function chapterNumber(href) {
  var m = /\/chapter-([0-9]+(?:\.[0-9]+)?)/.exec(href || '');
  if (!m) return undefined;
  var n = parseFloat(m[1]);
  return isNaN(n) ? undefined : n;
}

function parseStatus(rawHtml) {
  var m = />Status<\/span><span>([^<]+)</.exec(rawHtml);
  if (!m) return 'unknown';
  var v = m[1].toLowerCase();
  if (v.indexOf('ongoing') >= 0 || v.indexOf('releasing') >= 0) return 'ongoing';
  if (v.indexOf('complete') >= 0 || v.indexOf('finished') >= 0) return 'completed';
  if (v.indexOf('hiatus') >= 0) return 'hiatus';
  return 'unknown';
}

registerSource({
  browse: async function ({ listing, page }) {
    var path = listing === 'popular' ? '/popular/page/' : '/updates/page/';
    var resp = await http.get(BASE + path + page);
    var entries = listEntries(resp.document());
    return { entries: entries, hasNextPage: entries.length > 0 };
  },

  search: async function ({ query, page }) {
    var q = (query || '').trim();
    if (!q) {
      var pop = await http.get(BASE + '/popular/page/' + page);
      return { entries: listEntries(pop.document()), hasNextPage: false };
    }
    var resp = await http.get(BASE + '/search', {
      query: { q: q, page: String(page) },
    });
    return { entries: listEntries(resp.document()), hasNextPage: false };
  },

  details: async function ({ id }) {
    var resp = await http.get(id);
    var doc = resp.document();

    // Title: the first text node of the <h1> (a "Hot" label and alternate
    // titles follow it inside nested elements).
    var title = id.replace(/^.*\/manga\//, '');
    var h1 = doc.selectOne('h1');
    if (h1) {
      var first = h1.rawText.split('<')[0].trim();
      if (first) title = first;
    }

    var coverEl = doc.selectOne('meta[property="og:image"]');
    var cover = coverEl ? coverEl.attr('content') : null;

    var genreEls = doc.select('a.genre-label');
    var genres = [];
    for (var g = 0; g < genreEls.length; g++) {
      var gt = genreEls[g].text.trim();
      if (gt && genres.indexOf(gt) < 0) genres.push(gt);
    }

    var descEl = doc.selectOne('meta[property="og:description"]');
    var description = descEl ? descEl.attr('content') : undefined;

    var authorEl = doc.selectOne('meta[name="author"]');
    var author = authorEl ? authorEl.attr('content') : undefined;
    if (!author) {
      var m = />Author<\/span><span>([^<]+)</.exec(resp.text);
      author = m ? m[1] : undefined;
    }

    // Chapters live in `ul.MWqeC` lists (one per range tab). Newest first, so
    // sort ascending by number to hand back first chapter first.
    var seen = {};
    var units = [];
    var links = doc.select('ul.MWqeC a[href*="/chapter/"]');
    for (var c = 0; c < links.length; c++) {
      var href = links[c].absUrl('href') || links[c].attr('href');
      if (!href) continue;
      var num = chapterNumber(href);
      var key = String(num);
      if (seen[key]) continue;
      seen[key] = true;
      var u = {
        id: href,
        title: typeof num === 'number' ? 'Chapter ' + num : 'Chapter',
      };
      if (typeof num === 'number') u.number = num;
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
      status: parseStatus(resp.text),
      webUrl: id,
      units: units,
    };
  },

  pages: async function ({ id }) {
    var resp = await http.get(id);
    var imgs = resp.document().select('img[src*="imgx.mghcdn"]');
    var files = [];
    for (var i = 0; i < imgs.length; i++) {
      var url = imgs[i].absUrl('src') || imgs[i].attr('src');
      if (!url) continue;
      files.push({ url: url, headers: IMG_HEADERS });
    }
    if (!files.length) {
      throw new Error('Could not find the pages of this chapter.');
    }
    return files;
  },

  locate: function ({ url }) {
    if (url.indexOf('mangahub.io') < 0) return null;
    var m = /\/manga\/([^/?#]+)/.exec(url);
    if (m) return { id: BASE + '/manga/' + m[1], type: 'manga' };
    return null;
  },
});
