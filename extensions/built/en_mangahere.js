/// <reference path="../../hoshi.d.ts" />

// MangaHere: a manga site with server-rendered HTML.
//
// Chapter pages hide their image list inside a Dean Edwards "packer" eval()
// (a lightweight obfuscation). This script unpacks it to get the real URLs.

const base = 'https://www.mangahere.cc';
const fileHeaders = { Referer: `${base}/` };

// ---------------------------------------------------------------------------
// Unpack a packed script
// ---------------------------------------------------------------------------

/**
 * The code inside a packed <script>, or null when it is not packed.
 *
 * A packed script looks like
 *   eval(function(p,a,c,k,e,d){...}('0 1=2',10,3,'var|x|5'.split('|'),0,{}))
 * Every word of the code was replaced by its index in the list, written in
 * base a. Putting the words back gives the original: var x=5
 */
function unpack(script) {
  var packed = new RegExp(
    'eval\\(function\\(p,a,c,k,e,[dr]\\)[\\s\\S]*?' +
    "\\}\\('([\\s\\S]*?)',\\s*(\\d+),\\s*\\d+,\\s*'([^']*)'\\.split\\('\\|'\\)",
  ).exec(script);
  if (!packed) return null;
  // The code is a string literal, so \' means ' and \\ means \
  var code = packed[1].replace(/\\(['\\])/g, '$1');
  var radix = parseInt(packed[2], 10);
  var words = packed[3].split('|');

  /** How the packer writes the number i. */
  function ident(i) {
    var c = i % radix;
    return (i < radix ? '' : ident(Math.floor(i / radix))) +
      (c > 35 ? String.fromCharCode(c + 29) : c.toString(36));
  }

  // A Map, because {} already has words such as "constructor".
  var dict = new Map();
  for (var i = 0; i < words.length; i++) {
    // An empty word means that the code has the word itself.
    if (words[i]) dict.set(ident(i), words[i]);
  }
  return code.replace(/\b\w+\b/g, function (w) {
    return dict.has(w) ? dict.get(w) : w;
  });
}

// ---------------------------------------------------------------------------
// Shared helpers
// ---------------------------------------------------------------------------

function entry(item) {
  var link = item.selectOne('a');
  if (!link) return null;
  var href = link.absUrl('href');
  if (!href) return null;
  // Id is the path segment: /manga/ghost_dating_simulation/
  var id = href.split('/manga/')[1] || '';
  id = id.split('/')[0];
  if (!id) return null;
  var cover = item.selectOne('img');
  return {
    id: id,
    type: 'manga',
    title: (link.attr('title') || link.text || id).trim(),
    cover: cover ? cover.absUrl('src') || cover.attr('src') || undefined : undefined,
  };
}

function pageEntries(doc) {
  var items = doc.select('.manga-list-1-list li');
  if (!items.length) items = doc.select('.manga-list-4-list li');
  var entries = [];
  for (var i = 0; i < items.length; i++) {
    var e = entry(items[i]);
    if (e) entries.push(e);
  }
  return entries;
}

function nextPageUrl(doc) {
  // Pager links: the "active" link has class "active", the next one is an <a>
  // with a numeric href.
  var pager = doc.selectOne('.pager-list');
  if (!pager) return null;
  var links = pager.select('a');
  for (var i = 0; i < links.length; i++) {
    var text = links[i].text.trim();
    if (text === '>' || text === '\u203a') {
      var href = links[i].absUrl('href');
      if (href && href.indexOf('javascript:') !== 0) return href;
    }
  }
  // Fallback: find the link whose page number is one more than the active one.
  var active = pager.selectOne('.active');
  var activeNum = active ? parseInt(active.text, 10) : 1;
  for (var j = 0; j < links.length; j++) {
    var num = parseInt(links[j].text, 10);
    if (num === activeNum + 1) return links[j].absUrl('href');
  }
  return null;
}

function latestNextUrl(doc) {
  var pager = doc.selectOne('.pager-list');
  if (!pager) return null;
  var links = pager.select('a');
  for (var i = 0; i < links.length; i++) {
    if (links[i].text.trim() === '>' && links[i].absUrl('href'))
      return links[i].absUrl('href');
  }
  return null;
}

// ---------------------------------------------------------------------------
// Pages — the chapter image list
// ---------------------------------------------------------------------------

/** Finds the <script> element whose text content matches a pattern. */
function findScript(doc, pattern) {
  var scripts = doc.select('script');
  for (var i = 0; i < scripts.length; i++) {
    if (scripts[i].rawText.indexOf(pattern) >= 0) return scripts[i].rawText;
  }
  return null;
}

/** Extracts the bare image URLs from a packed chapter page. */
function extractImages(doc) {
  var pageHtml = findScript(doc, 'newImgs');
  if (pageHtml) {
    // Inline images: the packed array contains full URLs.
    var unpacked = unpack(pageHtml) || '';
    var m = /newImgs\s*=\s*\[([\s\S]*?)\]/.exec(unpacked);
    if (m) {
      var images = [];
      var raw = m[1];
      var re = /'([^']*)'/g;
      var match;
      while ((match = re.exec(raw)) !== null) {
        var url = match[1];
        // Protocol-relative URLs get the scheme they need.
        if (url.indexOf('//') === 0) url = 'https:' + url;
        images.push(url);
      }
      return images;
    }
  }
  return null;
}

/** The number in "var name = 123" of any script on the page, or null. */
function scriptNumber(doc, name) {
  var pattern = new RegExp('var\\s+' + name + '\\s*=\\s*(\\d+)');
  var scripts = doc.select('script');
  for (var i = 0; i < scripts.length; i++) {
    var match = pattern.exec(scripts[i].rawText);
    if (match) return match[1];
  }
  return null;
}

/**
 * Asks the site for the address of one page. The answer usually has that of
 * the page after it too, so this gives a list. Empty when there is none.
 */
async function fetchImagesFrom(chapterUrl, chapterId, page) {
  var response = await http.get(resolveUrl(chapterUrl, 'chapterfun.ashx'), {
    query: { cid: chapterId, page: page, key: '' },
    headers: { Referer: chapterUrl, 'X-Requested-With': 'XMLHttpRequest' },
  });
  var code = unpack(response.text) || '';
  var folder = /pix\s*=\s*"([^"]+)"/.exec(code);
  var names = /pvalue\s*=\s*\[([^\]]*)\]/.exec(code);
  if (!folder || !names) return [];
  return (names[1].match(/"[^"]+"/g) || []).map(function (name) {
    return resolveUrl(chapterUrl, folder[1] + name.slice(1, -1));
  });
}

/** The address n pages after this one, if the files are simply numbered. */
function numberedUrl(url, n) {
  var match = /^(.*?)(\d+)(\.\w+)$/.exec(url.slice(url.lastIndexOf('/')));
  if (!match) return null;
  var number = String(parseInt(match[2], 10) + n);
  while (number.length < match[2].length) number = '0' + number;
  return url.slice(0, url.lastIndexOf('/')) + match[1] + number + match[3];
}

/** For chapters that load their images one by one. */
async function fetchAjaxImages(doc, chapterUrl, imageCount) {
  var chapterId = scriptNumber(doc, 'chapterid');
  if (!chapterId) return null;

  var images = await fetchImagesFrom(chapterUrl, chapterId, 1);
  if (!images.length) return null;
  if (images.length >= imageCount) return images.slice(0, imageCount);

  // Files are mostly numbered: u001.jpg, u002.jpg... When the last page is
  // where that says it is, there is no need to ask for all those between.
  var last = await fetchImagesFrom(chapterUrl, chapterId, imageCount);
  if (last.length && last[0] === numberedUrl(images[0], imageCount - 1)) {
    var first = images[0];
    images = [];
    for (var i = 0; i < imageCount; i++) images.push(numberedUrl(first, i));
    return images;
  }

  while (images.length < imageCount) {
    var more = await fetchImagesFrom(chapterUrl, chapterId, images.length + 1);
    // Better to say that it failed than to show a chapter with pages missing.
    if (!more.length) return null;
    images = images.concat(more);
  }
  return images.slice(0, imageCount);
}

// ---------------------------------------------------------------------------
// The source
// ---------------------------------------------------------------------------

registerSource({
  browse: async function ({ listing, page }) {
    if (listing === 'popular') {
      // Ranking page. The "totalrank" div has the full leaderboard; it is
      // hidden by default (display:none) but all its HTML is still there.
      var doc = (await http.get(base + '/ranking/')).document();
      var container = doc.selectOne('.container.totalrank.ranking');
      // Fall back to the first ranking list that has items.
      if (!container) container = doc.selectOne('.manga-list-1-list');
      if (!container) container = doc;
      var items = container.select('.manga-list-1-list li');
      if (!items.length) items = doc.select('.manga-list-1-list li');
      var entries = [];
      for (var i = 0; i < items.length; i++) {
        var e = entry(items[i]);
        if (e) entries.push(e);
      }
      return { entries: entries, hasNextPage: false };
    }
    // Latest
    var url = page === 1 ? base + '/latest/' : base + '/latest/' + page + '/';
    var response = await http.get(url);
    var doc = response.document();
    var next = latestNextUrl(doc);
    return { entries: pageEntries(doc), hasNextPage: !!next };
  },

  search: async function ({ query, page }) {
    var response = await http.get(base + '/search', {
      query: { title: query, page: String(page) },
    });
    var doc = response.document();
    var entries = pageEntries(doc);
    // Search results use the same pager as latest.
    var next = latestNextUrl(doc);
    return { entries: entries, hasNextPage: !!next };
  },

  details: async function ({ id }) {
    var doc = (await http.get(base + '/manga/' + id + '/')).document();

    var title = (doc.selectOne('.detail-info-right-title-font') || {}).text;
    var cover = doc.selectOne('.detail-info-cover-img');
    var statusText = (doc.selectOne('.detail-info-right-title-tip') || {}).text || '';
    var status = statusText.toLowerCase().indexOf('ongoing') >= 0 ? 'ongoing'
      : statusText.toLowerCase().indexOf('completed') >= 0 ? 'completed'
      : 'unknown';

    // Genres: links in the tag list.
    var genres = [];
    var tagList = doc.selectOne('.detail-info-right-tag-list');
    if (tagList) {
      var genreLinks = tagList.select('a');
      for (var i = 0; i < genreLinks.length; i++) {
        var g = genreLinks[i].text.trim();
        if (g) genres.push(g);
      }
    }

    // Author: inside .detail-info-right-say.
    var author = '';
    var say = doc.selectOne('.detail-info-right-say');
    if (say) {
      var authorLink = say.selectOne('a');
      author = authorLink ? authorLink.text.trim() : (
        say.text.replace(/^[^:]+:\s*/, '').trim()
      );
    }

    // Description: .fullcontent, or fall back to truncated .detail-info-right-content.
    var desc = '';
    var full = doc.selectOne('.fullcontent');
    if (full) {
      desc = full.text.trim();
    } else {
      var partial = doc.selectOne('.detail-info-right-content');
      if (partial) {
        desc = partial.text.trim();
        if (desc) desc = desc.replace(/\s*more$/, '');
      }
    }

    // Chapters.
    var units = [];
    var chapterItems = doc.select('.detail-main-list li');
    for (var c = 0; c < chapterItems.length; c++) {
      var item = chapterItems[c];
      var link = item.selectOne('a');
      if (!link) continue;
      var href = link.absUrl('href');
      if (!href) continue;
      var label = (item.selectOne('.title3') || {}).text || link.text.trim();
      if (!label) label = link.attr('title') || '';
      units.push({
        id: href,
        title: label,
        // The shared reader picks up "Ch.030" and "Vol.02 Ch.006" by itself.
      });
    }

    return {
      id: id,
      type: 'manga',
      title: title || id,
      cover: cover ? cover.absUrl('src') || undefined : undefined,
      description: desc || undefined,
      author: author || undefined,
      genres: genres.length ? genres : undefined,
      status: status,
      webUrl: base + '/manga/' + id + '/',
      units: units,
    };
  },

  pages: async function ({ id }) {
    // id is the chapter URL, e.g. /manga/ghost_dating_simulation/c030/1.html
    var response = await http.get(id);
    var doc = response.document();

    var imageCount = parseInt(scriptNumber(doc, 'imagecount') || '0', 10);
    if (!imageCount) {
      throw new Error('Could not find the images of this chapter.');
    }

    // Try inline images first.
    var urls = extractImages(doc);
    // Fall back to AJAX.
    if (!urls || !urls.length) {
      urls = await fetchAjaxImages(doc, response.url, imageCount);
    }

    if (!urls || !urls.length) {
      throw new Error('Could not find the images of this chapter.');
    }

    var files = [];
    for (var i = 0; i < urls.length; i++) {
      files.push({ url: urls[i], headers: fileHeaders });
    }
    return files;
  },

  locate: function ({ url }) {
    var m = /\/manga\/([\w-]+)(?:\/|$)/.exec(url);
    if (m) return { id: m[1], type: 'manga' };
    return null;
  },
});