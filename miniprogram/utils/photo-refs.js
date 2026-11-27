// 本地照片引用与类型判定。清理未引用照片只能删「确定是图片、且确定没人引用」的文件：
// 项目档案、量房草稿、业主分享缓存都可能引用同一批本地文件，漏扫任何一处都会误删。
var PHOTO_RE = /\.(jpe?g|png|gif|webp|bmp|heic|heif|avif)$/i;

function isPhotoPath(path) {
  return PHOTO_RE.test(String(path || ''));
}

function addArr(map, arr) {
  // 脏记录（服务端下发的分享缓存不经 app.js 归位）里 photos/construction 值
  // 可能不是数组，这里 forEach 一次就会把整次扫描带崩。
  if (!Array.isArray(arr)) return;
  arr.forEach(function (ph) {
    if (typeof ph === 'string' && ph) map[ph] = 1;
  });
}

// 上云后照片数组里只剩 https URL，本地副本挂在 meta.local 上。
// 漏收这一份，清理就会把离线还要看的副本当孤儿删掉。
function addMeta(map, meta) {
  if (!meta || typeof meta !== 'object') return;
  Object.keys(meta).forEach(function (k) {
    var v = meta[k];
    if (v && typeof v === 'object' && typeof v.local === 'string' && v.local) map[v.local] = 1;
  });
}

function addProject(map, p) {
  if (!p || typeof p !== 'object') return;
  var rooms = Array.isArray(p.rooms) ? p.rooms : [];
  rooms.forEach(function (r) {
    if (!r) return;
    addArr(map, r.photos);
    addMeta(map, r.photoMeta);
  });
  var c = p.construction || {};
  Object.keys(c).forEach(function (k) { addArr(map, c[k]); });
  var cm = p.constructionMeta || {};
  Object.keys(cm).forEach(function (k) { addMeta(map, cm[k]); });
}

function collectRefs(items) {
  var map = {};
  (items || []).forEach(function (p) { addProject(map, p); });
  return map;
}

// 引用扫描的统一口径：项目档案 + 业主分享缓存（+ 可选量房草稿）。
// includeDraft 默认 true；「清空当前」要传 false —— 那份草稿正是本次要丢弃的对象，
// 把它算进引用会让草稿独有的照片永远删不掉。
function collectStorageRefs(opts) {
  var includeDraft = !opts || opts.includeDraft !== false;
  var items = [];
  try {
    var app = getApp();
    if (app && typeof app.migrateProjects === 'function') items = app.migrateProjects().slice();
  } catch (e) {}
  try {
    if (includeDraft) {
      var draft = wx.getStorageSync('measure-draft');
      if (draft) items.push(draft);
    }
    var shared = wx.getStorageSync('shared-projects');
    if (Array.isArray(shared)) items = items.concat(shared);
    var one = wx.getStorageSync('shared-project');
    if (one) items.push(one);
  } catch (e) {}
  return collectRefs(items);
}

// 这张照片这次到底会删掉哪个文件：云端 URL 删的是它的本地副本。
// 任一路径还被引用着就不能删，否则项目记录里的照片会变成永久破图。
function isReferenced(keep, path, meta) {
  if (!path || typeof path !== 'string') return false;
  if (keep[path]) return true;
  if (path.indexOf('https://') === 0) {
    var local = meta && meta[path] && meta[path].local;
    if (local && keep[local]) return true;
  }
  return false;
}

module.exports = {
  isPhotoPath: isPhotoPath,
  collectRefs: collectRefs,
  collectStorageRefs: collectStorageRefs,
  isReferenced: isReferenced
};
