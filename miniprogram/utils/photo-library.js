// 项目相册的数据层：把散在量房房间与施工节点里的照片汇成一份按工地分组的清单。
//
// 系统相册建不了文件夹（微信没有这个 API），所以「按小区管理」在应用内做：
// 这里负责聚合与分组，页面负责展示，存手机/打包交给 photo-album.js。
// 纯函数、不碰 wx 存储，方便直接跑单测。

var common = require('./common.js');
var photoUtil = require('./photo.js');
var watermarkUtil = require('./watermark.js');

var KIND_LABELS = { measure: '量房', construction: '施工' };

// photoMeta 的键是云端 URL，而 photos 里可能已经是本地副本路径，
// 直接按路径查会落空，得再按 meta.local 反查一次。
function metaOf(map, path) {
  var m = map || {};
  if (m[path]) return m[path];
  var hit = null;
  Object.keys(m).forEach(function (k) {
    if (!hit && m[k] && m[k].local === path) hit = m[k];
  });
  return hit || {};
}

function push(list, path, meta, label, at, kind, forceLocal) {
  if (typeof path !== 'string' || !path) return;
  list.push({
    origin: path,
    src: photoUtil.pickSrc(path, meta, forceLocal),
    meta: meta,
    label: label || '现场',
    at: Number(at) || 0,
    kind: kind,
    kindText: KIND_LABELS[kind] || ''
  });
}

function collectProject(p, forceLocal) {
  if (!p || !p.pid) return null;
  var photos = [];

  (p.rooms || []).forEach(function (room) {
    if (!room) return;
    var map = room.photoMeta || {};
    (room.photos || []).forEach(function (path) {
      var meta = metaOf(map, path);
      push(photos, path, meta, meta.roomName || room.name, meta.addedAt, 'measure', forceLocal);
    });
  });

  var cons = p.construction || {};
  var consMeta = p.constructionMeta || {};
  common.NODE_KEYS.forEach(function (k) {
    var map = consMeta[k] || {};
    (cons[k] || []).forEach(function (path) {
      var meta = metaOf(map, path);
      push(photos, path, meta, common.NODE_LABELS[k], meta.at, 'construction', forceLocal);
    });
  });

  // 没有时间的老照片排在最后，别让它们占住「最新」的位置
  photos.sort(function (a, b) { return b.at - a.at; });

  return {
    pid: p.pid,
    name: p.name || '',
    place: watermarkUtil.projectText(p.addr) || p.name || '未命名工地',
    photos: photos,
    latest: photos.length ? photos[0].at : 0
  };
}

// opts: { kind: 'all'|'measure'|'construction', pid, keyword, forceLocal }
function build(projects, opts) {
  var o = opts || {};
  var kw = String(o.keyword || '').trim().toLowerCase();
  var groups = [];
  (projects || []).forEach(function (p) {
    if (o.pid && (!p || p.pid !== o.pid)) return;
    var g = collectProject(p, o.forceLocal);
    if (!g) return;
    if (kw && (g.place + ' ' + g.name).toLowerCase().indexOf(kw) < 0) return;
    if (o.kind && o.kind !== 'all') {
      g.photos = g.photos.filter(function (ph) { return ph.kind === o.kind; });
      g.latest = g.photos.length ? g.photos[0].at : 0;
    }
    if (!g.photos.length) return;
    g.count = g.photos.length;
    groups.push(g);
  });
  groups.sort(function (a, b) { return b.latest - a.latest; });
  return groups;
}

function total(groups) {
  var n = 0;
  (groups || []).forEach(function (g) { n += g.photos.length; });
  return n;
}

module.exports = {
  KIND_LABELS: KIND_LABELS,
  metaOf: metaOf,
  collectProject: collectProject,
  build: build,
  total: total
};