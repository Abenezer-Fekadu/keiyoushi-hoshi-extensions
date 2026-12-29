/// <reference path="../../hoshi.d.ts" />

// Flame Comics: a Next.js manga site with clean JSON "_next/data" routes
// (converted from Keiyoushi's FlameComics.kt). The site's data files are keyed
// by a build id read from the homepage, so it is fetched fresh and cached.

var BASE = 'https://flamecomics.xyz';
var CDN = 'https://cdn.flamecomics.xyz/uploads/images/series';

var buildId = null;

async function getBuildId() {
  if (buildId) return buildId;
  var resp = await http.get(BASE + '/');
  var m = /"buildId":"([^"]+)"/.exec(resp.text);
  if (!m) throw new Error('Could not find Flame Comics build id.');
  buildId = m[1];
  return buildId;
}

async function getData(path, query) {
  var b = await getBuildId();
  var url = BASE + '/_next/data/' + b + '/' + path;
  var resp = await http.get(url, { query: query, allowErrors: true });
  if (resp.status === 404) {
    // build id was rotated; refresh it and try once more.
    buildId = null;
    b = await getBuildId();
    resp = await http.get(BASE + '/_next/data/' + b + '/' + path, { query: query });
  }
  return resp.json();
}

function coverUrl(seriesId, cover) {
  if (!cover) return undefined;
  return CDN + '/' + seriesId + '/' + cover;
}

function toEntry(s) {
  if (!s || s.series_id == null) return null;
  var id = String(s.series_id);
  var title = (s.title || '').trim();
  if (!title) return null;
  var e = { id: id, type: 'manga', title: title };
  var c = coverUrl(id, s.cover);
  if (c) e.cover = c;
  return e;
}

function normalize(s) {
  return String(s || '').toLowerCase().replace(/[^a-z0-9 ]/g, '');
}

registerSource({
  browse: async function ({ listing, page }) {
    if (page > 1) return { entries: [], hasNextPage: false };
    if (listing === 'popular') {
      var d = await getData('browse.json');
      var series = (d.pageProps && d.pageProps.series) || [];
      series = series.slice().sort(function (a, b) {
        return (a.popularityRank != null ? a.popularityRank : 1e9) -
               (b.popularityRank != null ? b.popularityRank : 1e9);
      });
      return { entries: series.map(toEntry).filter(Boolean), hasNextPage: false };
    }
    var l = await getData('latest.json');
    var list = (l.pageProps && l.pageProps.allSeries) || [];
    return { entries: list.map(toEntry).filter(Boolean), hasNextPage: false };
  },

  search: async function ({ query, page }) {
    if (page > 1) return { entries: [], hasNextPage: false };
    var q = normalize(query);
    var d = await getData('browse.json');
    var series = (d.pageProps && d.pageProps.series) || [];
    var entries = [];
    for (var i = 0; i < series.length; i++) {
      var s = series[i];
      if (normalize(s.title).indexOf(q) >= 0) {
        var e = toEntry(s);
        if (e) entries.push(e);
      }
    }
    return { entries: entries, hasNextPage: false };
  },

  details: async function ({ id }) {
    var d = await getData('series/' + id + '.json', { id: id });
    var pp = d.pageProps || {};
    var s = pp.series || {};
    var chapters = pp.chapters || [];

    var status = 'unknown';
    var st = (s.status || '').toLowerCase();
    if (st === 'ongoing') status = 'ongoing';
    else if (st === 'completed') status = 'completed';
    else if (st === 'hiatus') status = 'hiatus';

    var genres = [];
    var tags = [s.type].concat(s.tags || []);
    for (var g = 0; g < tags.length; g++) {
      var t = String(tags[g] || '').trim();
      if (t && genres.indexOf(t) < 0) genres.push(t);
    }

    var units = [];
    for (var i = 0; i < chapters.length; i++) {
      var ch = chapters[i];
      var num = Number(ch.chapter);
      var label = 'Chapter ' + String(ch.chapter).replace(/\.0$/, '');
      if (ch.title) label += ' - ' + ch.title;
      units.push({
        id: ch.series_id + '/' + ch.token,
        title: label,
        number: isNaN(num) ? undefined : num,
      });
    }
    // Flame Comics lists chapters newest-first.
    units.reverse();

    return {
      id: id,
      type: 'manga',
      title: s.title || id,
      cover: coverUrl(id, s.cover),
      description: s.description || undefined,
      author: (s.author || []).join(', ') || undefined,
      genres: genres.length ? genres : undefined,
      status: status,
      webUrl: BASE + '/series/' + id,
      units: units,
    };
  },

  pages: async function ({ id }) {
    var parts = String(id || '').split('/');
    var seriesId = parts[0];
    var token = parts[1];
    if (!seriesId || !token) throw new Error('Invalid Flame Comics chapter id.');

    var d = await getData('series/' + seriesId + '/' + token + '.json', {
      id: seriesId, token: token,
    });
    var ch = (d.pageProps && d.pageProps.chapter) || {};
    var images = ch.images || {};

    var names = [];
    for (var k in images) {
      if (Object.prototype.hasOwnProperty.call(images, k) && images[k] && images[k].name) {
        names.push({ n: parseInt(k, 10), name: images[k].name });
      }
    }
    names.sort(function (a, b) { return (isNaN(a.n) ? 0 : a.n) - (isNaN(b.n) ? 0 : b.n); });

    var files = [];
    for (var i = 0; i < names.length; i++) {
      files.push({ url: CDN + '/' + seriesId + '/' + token + '/' + names[i].name });
    }
    if (!files.length) throw new Error('Could not find the pages of this chapter.');
    return files;
  },

  locate: function ({ url }) {
    var m = /\/series\/(\d+)/.exec(url || '');
    if (m && url.indexOf('flamecomics.xyz') >= 0) {
      return { id: m[1], type: 'manga' };
    }
    return null;
  },
});
