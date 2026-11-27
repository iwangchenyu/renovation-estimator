var photoUtil = require('../../utils/photo.js');
var photoLib = require('../../utils/photo-library.js');
var photoAlbum = require('../../utils/photo-album.js');
var timeUtil = require('../../utils/time.js');
var shareUtil = require('../../utils/share.js');

// 一屏先铺 8 张，其余点开再渲染：几十个工地一次全铺会让 setData 卡住
var PAGE_SIZE = 8;

Page({
  data: {
    groups: [], counts: { all: 0, measure: 0, construction: 0 },
    kind: 'all', keyword: '', pid: '', isOwner: false, useLocal: false,
    zipLimit: photoAlbum.ZIP_LIMIT
  },

  onLoad(query) {
    this.setData({
      pid: (query && query.pid) || '',
      isOwner: getApp().isOwnerMode(),
      useLocal: !photoUtil.isNetOk()
    });
    this._open = {};
    var that = this;
    this._netHandler = photoUtil.onNetChange(function (ok) {
      that.setData({ useLocal: !ok });
      that.rebuild();
    });
  },

  onShow() {
    this.rebuild();
    if (this.data.isOwner) this.verifyAccess();
  },

  // 撤销分享后相册也要立刻收掉：这里原本只读缓存，师傅撤销了业主照样翻得到全部照片
  verifyAccess(force) {
    var that = this;
    shareUtil.verifySharedAccess(force).then(function (r) {
      if (!r || !r.changed) return;
      if (r.removed.length) {
        wx.showToast({ title: '有工地已被师傅收回分享', icon: 'none' });
      }
      that.rebuild();
    });
  },

  onUnload() {
    if (this._netHandler) photoUtil.offNetChange(this._netHandler);
    if (this._kwTimer) clearTimeout(this._kwTimer);
  },

  onPullDownRefresh() {
    this.rebuild();
    if (this.data.isOwner) this.verifyAccess(true);
    wx.stopPullDownRefresh();
  },

  // 业主只看师傅分享过来的工地，与「工地进度」同一口径，
  // 不能读本机 project-list，否则师傅切业主身份演示时会看到全部客户档案
  sourceProjects() {
    if (this.data.isOwner) {
      try { return (wx.getStorageSync('shared-projects') || []).slice(); } catch (e) { return []; }
    }
    return getApp().migrateProjects().slice();
  },

  rebuild() {
    var raw = this.sourceProjects();
    var opts = { pid: this.data.pid, keyword: this.data.keyword, forceLocal: this.data.useLocal };
    var all = photoLib.build(raw, opts);
    var counts = { all: 0, measure: 0, construction: 0 };
    all.forEach(function (g) {
      g.photos.forEach(function (ph) { counts.all++; counts[ph.kind]++; });
    });

    var kind = this.data.kind;
    var groups = all;
    if (kind !== 'all') {
      groups = all.map(function (g) {
        var photos = g.photos.filter(function (ph) { return ph.kind === kind; });
        return Object.assign({}, g, {
          photos: photos, count: photos.length,
          latest: photos.length ? photos[0].at : 0
        });
      }).filter(function (g) { return g.count; });
    }

    // meta / origin 留在逻辑层，视图只拿渲染要用的字段，避免整份照片元数据过 setData
    this._groups = groups;
    var open = this._open || {};
    var view = groups.map(function (g) {
      var expanded = !!open[g.pid];
      var shown = expanded ? g.photos : g.photos.slice(0, PAGE_SIZE);
      return {
        pid: g.pid,
        place: g.place,
        sub: (g.name && g.name !== g.place) ? g.name : '',
        count: g.count,
        expanded: expanded,
        more: g.count - shown.length,
        latestText: timeUtil.formatDateTime(g.latest),
        photos: shown.map(function (ph, i) {
          return {
            i: i, src: ph.src, label: ph.label, kindText: ph.kindText,
            atText: timeUtil.formatDateTime(ph.at)
          };
        })
      };
    });

    this.setData({ groups: view, counts: counts });
  },

  setKind(e) {
    var k = e.currentTarget.dataset.k;
    if (k === this.data.kind) return;
    this.setData({ kind: k });
    this.rebuild();
  },

  onKeyword(e) {
    var v = e.detail.value;
    var that = this;
    if (this._kwTimer) clearTimeout(this._kwTimer);
    this._kwTimer = setTimeout(function () {
      that._kwTimer = null;
      that.setData({ keyword: v });
      that.rebuild();
    }, 250);
  },

  clearKeyword() {
    if (this._kwTimer) clearTimeout(this._kwTimer);
    this._kwTimer = null;
    this.setData({ keyword: '' });
    this.rebuild();
  },

  toggleOpen(e) {
    var pid = e.currentTarget.dataset.pid;
    this._open = this._open || {};
    this._open[pid] = !this._open[pid];
    this.rebuild();
  },

  group(i) {
    return (this._groups || [])[i] || null;
  },

  // 交给相册/打包的一律是原始路径：云端 URL 会先找 meta.local 的本机副本，
  // 传展示路径反而可能把已经失效的临时路径当成本地文件
  items(g) {
    return g.photos.map(function (ph) {
      return { src: ph.origin, meta: ph.meta, label: ph.label, at: ph.at };
    });
  },

  preview(e) {
    var g = this.group(e.currentTarget.dataset.g);
    if (!g) return;
    var ph = g.photos[Number(e.currentTarget.dataset.i)];
    var urls = g.photos.map(function (p) { return p.src; }).filter(function (s) { return !!s; });
    if (!urls.length) return;
    // 失效的照片会被剔出 urls，下标不再对得上，按地址定位当前这张
    var cur = ph && ph.src;
    wx.previewImage({ current: urls.indexOf(cur) >= 0 ? cur : urls[0], urls: urls });
  },

  saveOne(e) {
    var g = this.group(e.currentTarget.dataset.g);
    if (!g) return;
    var ph = g.photos[Number(e.currentTarget.dataset.i)];
    if (!ph) return;
    photoAlbum.saveToAlbum([{ src: ph.origin, meta: ph.meta, label: ph.label, at: ph.at }]);
  },

  saveGroup(e) {
    var g = this.group(e.currentTarget.dataset.g);
    if (!g) return;
    photoAlbum.saveToAlbum(this.items(g));
  },

  // 照片多于打包上限时按空间分批：一次塞几十张会把低端机的内存顶满
  exportGroup(e) {
    var g = this.group(e.currentTarget.dataset.g);
    if (!g) return;
    if (g.count <= photoAlbum.ZIP_LIMIT) {
      photoAlbum.exportNamed(this.items(g), g.place);
      return;
    }
    var spaces = [];
    g.photos.forEach(function (ph) {
      var hit = null;
      spaces.forEach(function (s) { if (s.label === ph.label) hit = s; });
      if (hit) hit.items.push(ph);
      else spaces.push({ label: ph.label, items: [ph] });
    });
    var names = spaces.map(function (s) {
      return s.label + '（' + s.items.length + '张）';
    });
    if (names.length > 6) {
      wx.showToast({ title: '空间太多，请先用上方筛选缩小范围', icon: 'none' });
      return;
    }
    wx.showActionSheet({
      itemList: names,
      success(res) {
        var s = spaces[res.tapIndex];
        if (!s) return;
        if (s.items.length > photoAlbum.ZIP_LIMIT) {
          wx.showToast({
            title: '该空间超过 ' + photoAlbum.ZIP_LIMIT + ' 张，请改用「存到手机」',
            icon: 'none'
          });
          return;
        }
        photoAlbum.exportNamed(s.items.map(function (ph) {
          return { src: ph.origin, meta: ph.meta, label: ph.label, at: ph.at };
        }), g.place);
      }
    });
  },

  // 云图加载失败只兜底一次：换本机副本，再失败就收起这张，不来回重试
  onImgError(e) {
    var gi = Number(e.currentTarget.dataset.g);
    var i = Number(e.currentTarget.dataset.i);
    var g = this.group(gi);
    if (!g || !g.photos[i]) return;
    var ph = g.photos[i];
    var view = this.data.groups[gi];
    if (!view || !view.photos[i]) return;
    var alt = ph.src === ph.origin ? ((ph.meta && ph.meta.local) || '') : ph.origin;
    var patch = {};
    if (!ph.fallback && alt && alt !== ph.src) {
      ph.fallback = true;
      ph.src = alt;
      patch['groups[' + gi + '].photos[' + i + '].src'] = alt;
    } else {
      // 逻辑层也要一起收起：预览用的是这份 photos，只改视图的话
      // 点开大图还是会把这张打不开的算进去
      ph.src = '';
      patch['groups[' + gi + '].photos[' + i + '].src'] = '';
    }
    this.setData(patch);
  },

  goSite(e) {
    var pid = e.currentTarget.dataset.pid;
    if (!pid) return;
    if (this.data.isOwner) {
      var url = '/pages/project/project?pid=' + encodeURIComponent(pid) + '&view=owner&shared=1';
      var tk = shareUtil.getShareToken(pid);
      if (tk) url += '&share=' + encodeURIComponent(tk);
      wx.navigateTo({ url: url });
      return;
    }
    wx.navigateTo({ url: '/pages/project/project?pid=' + encodeURIComponent(pid) });
  },

  goMeasure() {
    wx.navigateTo({ url: '/pages/measure/measure' });
  },

  onShareAppMessage() {
    return shareUtil.appCard();
  }
});