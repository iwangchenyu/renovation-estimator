// 把留档照片送到手机：存系统相册，或打包成按小区命名的文件发出去。
//
// 平台限制先说清楚：wx.saveImageToPhotosAlbum 只收 filePath，没有文件名参数，
// 微信也没有建相册的 API。所以「按小区管理」靠三件事凑出来：
//   1. 水印里写小区名（相册里肉眼可认，iOS 实况文本还能按图中文字搜）
//   2. 应用内项目相册按小区分组
//   3. 真要拿到按小区命名的文件，就走这里的 ZIP 导出
//
// 照片可能已经是云端 URL：优先用 meta.local 的本地副本，没有再下载，
// 否则每次保存都要重下一遍，没信号的工地直接保存失败。

var xlsx = require('./xlsx.js');
var watermarkUtil = require('./watermark.js');

// ZIP 用的是无压缩打包，字节要在 JS 里过一遍；12 张 1280px 的 jpg 约 3MB，
// 再多低端机会顶到内存上限。超出让用户分批，不静默截断。
var ZIP_LIMIT = 12;

var saving = false;

function isRemote(src) {
  return typeof src === 'string' && src.indexOf('https://') === 0;
}

function download(src) {
  return new Promise(function (resolve) {
    wx.downloadFile({
      url: src,
      success: function (res) {
        resolve(res.statusCode === 200 ? (res.tempFilePath || '') : '');
      },
      fail: function () { resolve(''); }
    });
  });
}

// 返回可直接交给相册/文件接口的本地路径；拿不到就返回空串由调用方计入失败
function localPath(src, meta) {
  if (!src || typeof src !== 'string') return Promise.resolve('');
  if (!isRemote(src)) return Promise.resolve(src);
  var local = meta && meta.local;
  if (local && !isRemote(local)) return Promise.resolve(local);
  return download(src);
}

function saveOne(path) {
  return new Promise(function (resolve) {
    wx.saveImageToPhotosAlbum({
      filePath: path,
      success: function () { resolve('ok'); },
      fail: function (e) {
        var msg = String((e && e.errMsg) || '');
        if (/cancel/i.test(msg)) { resolve('cancel'); return; }
        if (/auth|deny|denied|authorize/i.test(msg)) { resolve('denied'); return; }
        resolve('fail');
      }
    });
  });
}

// 被拒过之后系统不会再弹框，只能引导用户自己去设置页打开
function askSetting() {
  return new Promise(function (resolve) {
    wx.showModal({
      title: '需要相册权限',
      content: '保存照片需要你允许「保存到相册」。去设置里打开后回来重试即可。',
      confirmText: '去设置',
      cancelText: '暂不',
      success: function (res) {
        if (!res.confirm) { resolve(false); return; }
        wx.openSetting({
          success: function (r) {
            resolve(!!(r && r.authSetting && r.authSetting['scope.writePhotosAlbum']));
          },
          fail: function () { resolve(false); }
        });
      },
      fail: function () { resolve(false); }
    });
  });
}

function runBatch(list, onProgress, offset) {
  var base = offset || 0;
  var out = { ok: 0, fail: 0, done: 0, denied: false, cancelled: false, total: list.length };
  var chain = Promise.resolve();
  list.forEach(function (item, i) {
    chain = chain.then(function () {
      if (out.denied || out.cancelled) return;
      if (onProgress) onProgress(base + i + 1, base + list.length);
      out.done++;
      return localPath(item.src, item.meta).then(function (path) {
        if (!path) { out.fail++; return; }
        return saveOne(path).then(function (r) {
          if (r === 'ok') out.ok++;
          else if (r === 'denied') out.denied = true;
          else if (r === 'cancel') out.cancelled = true;
          else out.fail++;
        });
      });
    });
  });
  return chain.then(function () { return out; });
}

// items: [{ src, meta }]；已保存过的不重复计数，失败逐张计入而不中断整批
function saveToAlbum(items) {
  var list = (items || []).filter(function (it) { return it && it.src; });
  if (!list.length) return Promise.resolve({ ok: 0, fail: 0, total: 0, skipped: true });
  if (saving) return Promise.resolve({ ok: 0, fail: 0, total: list.length, busy: true });
  saving = true;

  var progress = function (n, total) {
    wx.showLoading({ title: '存到手机 ' + n + '/' + total, mask: true });
  };
  progress(1, list.length);

  return runBatch(list, progress).then(function (res) {
    if (!res.denied) return res;
    wx.hideLoading();
    return askSetting().then(function (granted) {
      if (!granted) return res;
      // 从被拒的那张接着存：它自己肯定没存进去，而它前面的可能已经存了，
      // 整批重来会存重复，只补后面的又会把这一张漏掉。
      var from = Math.max(0, res.done - 1);
      var rest = list.slice(from);
      if (!rest.length) return res;
      return runBatch(rest, progress, from).then(function (more) {
        return {
          ok: res.ok + more.ok,
          fail: res.fail + more.fail,
          done: from + more.done,
          denied: more.denied,
          cancelled: more.cancelled,
          total: list.length
        };
      });
    });
  }).then(function (res) {
    saving = false;
    wx.hideLoading();
    report(res);
    return res;
  }, function () {
    saving = false;
    wx.hideLoading();
    wx.showToast({ title: '保存失败，请重试', icon: 'none' });
    return { ok: 0, fail: list.length, total: list.length };
  });
}

function report(res) {
  if (res.cancelled) {
    wx.showToast({ title: res.ok ? ('已存 ' + res.ok + ' 张，其余已取消') : '已取消', icon: 'none' });
    return;
  }
  if (res.denied) {
    wx.showToast({
      title: res.ok ? ('已存 ' + res.ok + ' 张，其余未获相册权限') : '未获得相册权限，未保存',
      icon: 'none'
    });
    return;
  }
  if (!res.ok) {
    wx.showToast({ title: '保存失败，照片可能已失效', icon: 'none' });
    return;
  }
  var msg = '已存 ' + res.ok + ' 张到手机相册';
  if (res.fail) msg += '，' + res.fail + ' 张失败';
  wx.showToast({ title: msg, icon: res.fail ? 'none' : 'success' });
}

/* ---------------- 按小区命名的文件导出 ---------------- */

// 调用方大多不接返回值，这里不说一声用户就只看到「点了没反应」
function refuse(msg) {
  wx.showToast({ title: msg, icon: 'none' });
  return Promise.resolve({ ok: false, msg: msg });
}

function safeName(v, max) {
  var s = String(v == null ? '' : v).replace(/[\\/:*?"<>|\s]+/g, ' ').trim();
  return s.slice(0, max || 30);
}

function stamp(ts) {
  var d = ts ? new Date(ts) : new Date();
  if (isNaN(d.getTime())) d = new Date();
  var p = function (n) { return n < 10 ? '0' + n : String(n); };
  return '' + d.getFullYear() + p(d.getMonth() + 1) + p(d.getDate()) +
    '-' + p(d.getHours()) + p(d.getMinutes());
}

// 客厅_01_20261111-1432.jpg：空间在前便于排序，序号保证同名不覆盖
function photoFileName(item, index) {
  var room = safeName(item.label || '现场', 16) || '现场';
  var n = index + 1;
  return room + '_' + (n < 10 ? '0' + n : String(n)) + '_' + stamp(item.at) + '.jpg';
}

function readBytes(path) {
  return new Promise(function (resolve) {
    wx.getFileSystemManager().readFile({
      filePath: path,
      success: function (res) { resolve(new Uint8Array(res.data)); },
      fail: function () { resolve(null); }
    });
  });
}

// items: [{ src, meta, label, at }]；project 为小区名，用于压缩包文件名
function exportNamed(items, project) {
  var list = (items || []).filter(function (it) { return it && it.src; });
  if (!list.length) return refuse('没有可导出的照片');
  if (typeof wx.shareFileMessage !== 'function') {
    return refuse('当前微信版本不支持发送文件，请改用「存到手机」');
  }
  if (list.length > ZIP_LIMIT) {
    return refuse('一次最多打包 ' + ZIP_LIMIT + ' 张，请先按空间筛选后分批导出');
  }
  if (saving) return refuse('上一次保存还没结束');
  saving = true;

  var base = safeName(watermarkUtil.projectText(project) || project, 24) || '现场照片';
  var files = [];
  var chain = Promise.resolve();
  list.forEach(function (item, i) {
    chain = chain.then(function () {
      wx.showLoading({ title: '打包 ' + (i + 1) + '/' + list.length, mask: true });
      return localPath(item.src, item.meta).then(function (path) {
        if (!path) return;
        return readBytes(path).then(function (bytes) {
          if (bytes && bytes.length) files.push({ name: photoFileName(item, i), data: bytes });
        });
      });
    });
  });

  return chain.then(function () {
    if (!files.length) throw new Error('empty');
    var zipName = base + '_' + stamp(list[0].at).slice(0, 8) + '.zip';
    var filePath = (wx.env.USER_DATA_PATH || '') + '/' + zipName;
    return new Promise(function (resolve, reject) {
      wx.getFileSystemManager().writeFile({
        filePath: filePath,
        data: xlsx.zip(files).buffer,
        success: function () { resolve(); },
        fail: function () { reject(new Error('write')); }
      });
    }).then(function () {
      return new Promise(function (resolve) {
        wx.shareFileMessage({
          filePath: filePath,
          fileName: zipName,
          success: function () { resolve({ ok: true, name: zipName, count: files.length }); },
          fail: function () { resolve({ ok: false, msg: '已取消发送', path: filePath }); }
        });
      });
    });
  }).catch(function () {
    return { ok: false, msg: '打包失败，照片可能已失效' };
  }).then(function (res) {
    saving = false;
    wx.hideLoading();
    if (res.ok) wx.showToast({ title: '已发送 ' + res.count + ' 张', icon: 'success' });
    else if (res.msg) wx.showToast({ title: res.msg, icon: 'none' });
    return res;
  });
}

module.exports = {
  ZIP_LIMIT: ZIP_LIMIT,
  localPath: localPath,
  saveToAlbum: saveToAlbum,
  exportNamed: exportNamed,
  photoFileName: photoFileName,
  safeName: safeName
};