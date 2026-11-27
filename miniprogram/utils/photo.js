// 照片本地副本管理。
//
// 背景：原来照片上传成功后立刻 unlink 本地文件，师傅回到没信号的新交房工地、
// 地下室打开小程序，照片全是白图 —— 数据"在云端"但此刻看不到等于没有。
//
// 现在的做法：上云成功后保留本地文件，把本地路径记在 meta.local；
// 展示时由 pickSrc 决定用云端 URL 还是本地副本。上云前用 stripLocal 剔掉
// 本地路径，避免把 wxfile:// 同步到别的设备变成一个永远打不开的地址。
//
// 代价：本地会多占一份空间，所以「我的 → 本地存储占用」提供了主动清理入口。

var netOk = true;
var listeners = [];

function setNetOk(ok) {
  ok = !!ok;
  if (netOk === ok) return;
  netOk = ok;
  listeners.slice().forEach(function (fn) {
    try { fn(ok); } catch (e) {}
  });
}

function initNetworkWatch() {
  try {
    wx.getNetworkType({
      success(r) {
        setNetOk(r && r.networkType && r.networkType !== 'none');
      }
    });
    if (wx.onNetworkStatusChange) {
      wx.onNetworkStatusChange(function (r) {
        setNetOk(!(r && r.isConnected === false));
      });
    }
  } catch (e) {}
}

function isNetOk() {
  return netOk;
}

function onNetChange(fn) {
  if (typeof fn === 'function' && listeners.indexOf(fn) < 0) listeners.push(fn);
  return fn;
}

function offNetChange(fn) {
  var i = listeners.indexOf(fn);
  if (i >= 0) listeners.splice(i, 1);
}

// 上云成功后调用：保留本地文件，把本地路径挂到该 URL 的元数据上
function keepLocalCopy(meta, url, localPath) {
  if (!url || !localPath || typeof localPath !== 'string') return meta;
  if (localPath.indexOf('https://') === 0) return meta;
  var m = meta || {};
  if (m[url] && typeof m[url] === 'object') {
    m[url].local = localPath;
    m[url].pending = false;
  } else {
    m[url] = { local: localPath, pending: false };
  }
  return m;
}

// 选择展示源：离线、或已确认加载失败时，退回本地副本
function pickSrc(url, meta, forceLocal) {
  if (!url || typeof url !== 'string') return '';
  if (url.indexOf('https://') !== 0) return url;
  var m = meta || {};
  var local = m.local || '';
  if (!local) return url;
  return (forceLocal || !netOk) ? local : url;
}

// 上云前剔除本地路径字段（整张 meta 表）
function stripLocal(meta) {
  if (!meta || typeof meta !== 'object') return meta;
  var out = {};
  Object.keys(meta).forEach(function (k) {
    out[k] = stripLocalOne(meta[k]);
  });
  return out;
}

// 单个 meta 值去掉 local 字段
function stripLocalOne(v) {
  if (!v || typeof v !== 'object') return v;
  var c = {};
  Object.keys(v).forEach(function (f) {
    if (f !== 'local') c[f] = v[f];
  });
  return c;
}

module.exports = {
  initNetworkWatch: initNetworkWatch,
  isNetOk: isNetOk,
  onNetChange: onNetChange,
  offNetChange: offNetChange,
  keepLocalCopy: keepLocalCopy,
  pickSrc: pickSrc,
  stripLocal: stripLocal,
  stripLocalOne: stripLocalOne
};
