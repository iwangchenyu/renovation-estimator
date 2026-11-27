// 把水印真正压进照片：用页面里的隐藏 canvas 合成后导出 jpg，
// 后续持久化、预览、上传、分享拿到的都是带水印的同一张图。
var watermarkUtil = require('./watermark.js');

var CANVAS_ID = 'photoMarkCanvas';
var MAX_SIDE = 1280;

function readImage(src) {
  return new Promise(function (resolve) {
    wx.getImageInfo({
      src: src,
      success: resolve,
      fail: function () { resolve(null); }
    });
  });
}

function exportCanvas(page, w, h) {
  return new Promise(function (resolve) {
    wx.canvasToTempFilePath({
      canvasId: CANVAS_ID,
      x: 0, y: 0, width: w, height: h,
      destWidth: w, destHeight: h,
      fileType: 'jpg',
      quality: 0.84,
      success: function (res) { resolve(res.tempFilePath || ''); },
      fail: function () { resolve(''); }
    }, page);
  });
}

function compose(page, src, wm, info) {
  return readImage(src).then(function (img) {
    if (!img || !img.width || !img.height) return src;
    var scale = Math.min(1, MAX_SIDE / Math.max(img.width, img.height));
    var w = Math.max(1, Math.round(img.width * scale));
    var h = Math.max(1, Math.round(img.height * scale));
    return new Promise(function (resolve) {
      page.setData({ wmCanvasW: w, wmCanvasH: h }, function () {
        var ctx = wx.createCanvasContext(CANVAS_ID, page);
        ctx.drawImage(img.path || src, 0, 0, w, h);
        watermarkUtil.drawPhoto(ctx, wm, w, h, info || {});
        ctx.draw(false, function () {
          // 保留一帧给基础库完成绘制，紧接着导出偶发空白图
          setTimeout(function () {
            exportCanvas(page, w, h).then(function (out) {
              resolve(out || src);
            });
          }, 80);
        });
      });
    });
  }).catch(function () {
    return src;
  });
}

// 同一页面共用一个 canvas，批量选图时串行合成，避免尺寸和绘制互相覆盖。
function burn(page, src, wm, info) {
  if (!src || String(src).indexOf('https://') === 0) return Promise.resolve(src);
  if (!wm || !wm.photoMark || !watermarkUtil.hasContent(wm)) return Promise.resolve(src);
  var run = function () { return compose(page, src, wm, info); };
  var prev = page.__wmQueue || Promise.resolve();
  var next = prev.then(run, run);
  // 空回调吞掉失败，保证队列继续处理后续照片
  page.__wmQueue = next.then(function () {}, function () {}); // eslint-disable-line no-empty-function
  return next;
}

module.exports = {
  CANVAS_ID: CANVAS_ID,
  MAX_SIDE: MAX_SIDE,
  burn: burn
};
