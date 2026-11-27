// 拍后确认条：刚拍的照片可当场换水印样式，重新烧录后用新文件替换原照片路径。
var photoMark = require('./photo-watermark.js');

var STYLES = [
  { key: 'record', name: '工程记录' },
  { key: 'card', name: '品牌名片' },
  { key: 'tag', name: '角落标签' }
];

function persist(src) {
  return new Promise(function (resolve) {
    wx.getFileSystemManager().saveFile({
      tempFilePath: src,
      success: function (res) { resolve(res.savedFilePath || src); },
      fail: function () { resolve(src); }
    });
  });
}

function reburnOne(page, item, wm) {
  return photoMark.burn(page, item.src, wm, item.info).then(function (marked) {
    if (!marked || marked === item.src) {
      return { old: item.saved, next: item.saved };
    }
    return persist(marked).then(function (saved) {
      return { old: item.saved, next: saved };
    });
  });
}

function reburnAll(page, batch, wm) {
  var pairs = [];
  var chain = Promise.resolve();
  batch.items.forEach(function (item) {
    chain = chain.then(function () {
      return reburnOne(page, item, wm).then(function (pair) {
        if (pair.next) item.saved = pair.next;
        pairs.push(pair);
      });
    });
  });
  return chain.then(function () { return pairs; });
}

// 路径可能已被云端 URL 取代：优先换数组里的本地路径，
// 否则找到 meta.local 指向它的云端条目一起换掉，交给页面重新上传。
function swapPath(list, meta, oldPath, nextPath) {
  if (!oldPath || !nextPath || oldPath === nextPath) return '';
  var i = list.indexOf(oldPath);
  if (i >= 0) {
    list[i] = nextPath;
    if (meta && meta[oldPath]) {
      meta[nextPath] = meta[oldPath];
      delete meta[oldPath];
    }
    return 'local';
  }
  var cloudKey = '';
  Object.keys(meta || {}).forEach(function (k) {
    if (!cloudKey && meta[k] && meta[k].local === oldPath) cloudKey = k;
  });
  if (!cloudKey) return '';
  var j = list.indexOf(cloudKey);
  if (j < 0) return '';
  list[j] = nextPath;
  var nextMeta = meta[cloudKey] || {};
  nextMeta.local = nextPath;
  meta[nextPath] = nextMeta;
  delete meta[cloudKey];
  return 'cloud';
}

module.exports = {
  STYLES: STYLES,
  reburnAll: reburnAll,
  swapPath: swapPath
};
