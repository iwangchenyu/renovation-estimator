var common = require('../../utils/common.js');
var NODE_LABELS = common.NODE_LABELS;
var nodeDone = common.nodeDone;

// 节点名统一取自 utils/common.js：project 页时间轴和这里共用一份，
// 免得以后改了显示名只改一处。
var NODES = common.NODE_KEYS.map(function (k) {
  return { key: k, name: NODE_LABELS[k] + '阶段' };
});

// applyProject 是照着当前 nodes 逐项填照片的，清空时必须还原成这份模板，
// 置成 [] 会让之后任何一次成功加载都再也填不进节点。
function emptyNodes() {
  return NODES.map(function (n) {
    return { key: n.key, name: n.name, photos: [], photoMeta: {}, items: [] };
  });
}

var photoUtil = require('../../utils/photo.js');
// 带 pid 进来但项目已经不在本机列表时的统一兜底（文案与客户档案页一致）
var projectMissing = require('../../utils/project-missing.js');
var quoteView = require('../../utils/quote.js');
var shareUtil = require('../../utils/share.js');
var brandUtil = require('../../utils/brand.js');
var watermarkUtil = require('../../utils/watermark.js');
var photoMark = require('../../utils/photo-watermark.js');
var photoConfirm = require('../../utils/photo-confirm.js');
var photoAlbum = require('../../utils/photo-album.js');
var aboutContent = require('../../utils/about-content.js');

function wmStyleName(key) {
  var name = '水印';
  photoConfirm.STYLES.forEach(function (s) { if (s.key === key) name = s.name; });
  return name;
}

function quoteLine(q) {
  if (!q) return null;
  var summary = q.summary || '';
  var mode = q.mode;
  if (mode !== 'full' && mode !== 'half') {
    mode = (summary.indexOf('半包') >= 0 && summary.indexOf('全包') < 0) ? 'half' : 'full';
  }
  var range = quoteView.cleanRange(q.mainRange) ||
    quoteView.cleanRange(mode === 'half' ? q.halfRange : q.fullRange) ||
    quoteView.cleanRange(q.fullRange) || quoteView.cleanRange(q.halfRange);
  if (!range) return null;
  return {
    label: mode === 'half' ? '半包参考' : '全包参考',
    range: range
  };
}

Page({
  data: {
    p: null, pid: '',
    // 项目不存在兜底（工地页必须挂在真实项目上，不提供「按新客户重新填」）
    notFound: false, nfPid: '', nfText: '', nfFresh: '',
    nodes: emptyNodes(),
    copyText: '', copyKind: 'copy', copyPrivate: false,
    doneCount: 0, totalPhotos: 0, cloudCount: 0,
    isOwner: false, shared: false, loading: false, loadError: '',
    shareToken: '',
    // 令牌已失效：不再自动重试，也不给「重新加载」按钮，重试只会再拿一次 401
    shareRevoked: false,
    // 拉取失败但本机有同一令牌的缓存：先给业主看上次进度，别让页面变白
    offlineCached: false,
    // 离线/加载失败时改读本地照片副本，避免现场打开全是白图
    useLocal: false,
    wmStyles: photoConfirm.STYLES,
    wmBar: { visible: false, style: '', count: 0 },
    wmCanvasW: 1, wmCanvasH: 1
  },

  onLoad(opt) {
    var pid = (opt && opt.pid) || '';
    // 全局业主会话：师傅在自己手机切「业主」预览、或从分享链接进来都算
    var isOwner = !!(opt && opt.role === 'owner') || getApp().isOwnerMode();
    var shareToken = (opt && opt.share) || '';
    this.setData({ pid: pid, isOwner: isOwner, shareToken: shareToken });
    if (isOwner) getApp().beginOwnerSession({ pid: pid, token: shareToken, via: shareToken ? 'share' : 'list' });

    if (isOwner && shareToken) {
      // 分享链接：从服务端读取只读项目，不写入本机项目列表
      this.setData({ shared: true });
      this.loadShared(shareToken);
      wx.hideShareMenu();
      return;
    }
    if (isOwner && opt && opt.shared === '1') {
      var sp = wx.getStorageSync('shared-project');
      if (sp && sp.pid === pid) {
        // 优先按项目取令牌：业主有多个工地时，storage 里那条可能是别的工地的
        var tk = shareUtil.resolveShareToken(pid);
        this.setData({ shared: true, shareToken: tk });
        this.applyProject(sp, pid);
        wx.hideShareMenu();
        return;
      }
    }

    if (!isOwner && projectMissing.check(this, opt)) return;

    if (pid) {
      // 业主视角只读分享过来的项目，不碰本机项目列表
      var p = isOwner ? this.loadOwnerProject(pid) : getApp().getProject(pid);
      if (p) this.applyProject(p, pid);
      if (isOwner && !p) {
        wx.showToast({ title: '该工地需要先通过师傅分享的链接打开', icon: 'none' });
      }
    }
    if (!isOwner) {
      wx.showShareMenu({ withShareTicket: true, menus: ['shareAppMessage'] });
      // 进页面就预生成分享令牌，避免用户点分享时令牌还没就绪
      this.ensureShareToken();
    }
    // 断网/恢复时切换照片来源（云端 URL ↔ 本地副本）
    var that = this;
    this._netHandler = photoUtil.onNetChange(function (ok) {
      that.setData({ useLocal: !ok });
      if (that.data.nodes && that.data.nodes.length) that.refreshStats();
    });
    this.setData({ useLocal: !photoUtil.isNetOk() });
  },

  // 兜底页出口：项目不在本机列表里，工地进度无从谈起，只能退回上一页
  nfBack() { projectMissing.back(); },

  onUnload() {
    if (this._netHandler) photoUtil.offNetChange(this._netHandler);
  },

  // 云端图加载不出来（弱网/服务端 404）：整体切到本地副本，不再显示白图
  onImgError() {
    if (this.data.useLocal) return;
    this.setData({ useLocal: true });
    this.refreshStats();
  },

  onShow() {
    if (this.data.notFound) return;
    if (this.data.shareRevoked) return;
    if (this.data.shared) {
      // 从「我的工地」二次进入时可能没带上令牌，先按项目补回来。
      // 原来两个分支都要求 shareToken 非空，空令牌时既不加载也不刷新，
      // 业主会一直停在进页那一刻的旧进度上。
      var tk = this.data.shareToken || shareUtil.resolveShareToken(this.data.pid);
      if (tk && tk !== this.data.shareToken) this.setData({ shareToken: tk });
      if (tk && !this.data.loading) this.loadShared(tk);
      return;
    }
    // 业主从同步页返回：重新尝试加载项目（绑定账号拉取后即有数据）
    if (this.data.isOwner && !this.data.p && this.data.pid) {
      var p = this.loadOwnerProject(this.data.pid);
      if (p) this.applyProject(p, this.data.pid);
    }
    if (!this.data.shared && this.data.pid) this.retryPendingUploads();
  },

  // 业主视角的数据来源：只认「师傅通过分享链接给过我」的项目。
  // 原先直接读本机 project-list，师傅切到「业主」身份演示时，
  // 点「我家工地」看到的是全部客户档案（姓名/电话/地址），等于毫无隔离。
  // 列表读写已抽到 utils/share.js（project 页同样要用），这里只做转发。
  saveSharedProject(p) {
    shareUtil.saveSharedProject(p);
  },

  loadOwnerProject(pid) {
    return shareUtil.loadOwnerProject(pid);
  },

  applyProject(p, pid) {
    var nodes = this.data.nodes.map(function (n) {
      var saved = (p.construction && p.construction[n.key]) || [];
      var meta = (p.constructionMeta && p.constructionMeta[n.key]) || {};
      return { key: n.key, name: n.name, photos: saved, photoMeta: meta, items: [] };
    });
    // 换项目时重新起算：哪些路径是本页见过的，决定存档时能不能从云端补回
    this._seenPhotos = {};
    var seen = this._seenPhotos;
    nodes.forEach(function (n) {
      (n.photos || []).forEach(function (path) { seen[path] = 1; });
    });
    this.setData({ p: p, pid: pid || this.data.pid, nodes: nodes, loadError: '' });
    this.refreshStats();
  },

  loadShared(token) {
    var that = this;
    var api = require('../../utils/api.js');
    this.setData({ loading: true, loadError: '', offlineCached: false });
    api.getSharedProject(token).then(function (p) {
      that.setData({ loading: false });
      if (!p || !p.pid) throw new Error('分享内容为空');
      that.setData({ shared: true, isOwner: true, shareToken: token });
      that.applyProject(p, p.pid);
      try {
        wx.setStorageSync('shared-project', p);
        wx.setStorageSync('shared-share-token', token);
        wx.setStorageSync('shared-share-pid', p.pid);
        shareUtil.saveShareToken(p.pid, token);
        // 记入业主可见列表，业主身份才能再次查看这个工地
        that.saveSharedProject(p);
      } catch (e) {}
    }).catch(function (e) {
      var code = e && e.code;
      var msg = (e && e.message) || '分享内容加载失败';
      // 链接过期就是过期，拿旧缓存顶上去等于给业主看假进度；
      // 项目被师傅删掉（400）同理，缓存也要一起清
      if (code === 'share-401' || code === 'share-400') {
        that.dropShared(token, code === 'share-400' ? '这个工地已被师傅删除，请联系师傅确认' : '');
        return;
      }
      var cached = that.readSharedCache(token);
      if (cached) {
        that.setData({ loading: false, shared: true, isOwner: true, shareToken: token, offlineCached: true });
        that.applyProject(cached, cached.pid);
        return;
      }
      that.setData({ loading: false, loadError: msg });
    });
  },

  // 令牌失效：页面上还挂着上次拉到的进度，业主会以为工地还在推进。
  // 清掉页面数据和本机缓存，只留失效提示；业主可见列表里那条也一并移除，
  // 否则从「我的工地」进来照样看得到已撤销的内容。
  dropShared(token, msg) {
    var pid = (this.data.p && this.data.p.pid) || this.data.pid || '';
    this._seenPhotos = {};
    this.setData({
      loading: false, p: null, nodes: emptyNodes(), offlineCached: false,
      shareToken: '', shareRevoked: true,
      loadError: msg || '分享链接已失效，请让师傅重新分享'
    });
    this.refreshStats();
    shareUtil.dropSharedAccess(pid, token);
  },

  // 只认同一个分享令牌写下的缓存，避免把别的项目当成这条链接的内容
  readSharedCache(token) {
    try {
      if (!token || wx.getStorageSync('shared-share-token') !== token) return null;
      var p = wx.getStorageSync('shared-project');
      return (p && p.pid) ? p : null;
    } catch (e) { return null; }
  },

  retryShared() {
    if (this.data.shareToken) this.loadShared(this.data.shareToken);
  },

  // 查看完整项目信息（业主只读）
  goProject() {
    var url = '/pages/project/project?pid=' + this.data.pid;
    if (this.data.isOwner) {
      // shared=1 必须带上：项目页靠它回落到分享缓存。少了这个参数，
      // 从施工页点过去的业主会看到「项目不存在」，明明缓存里有快照。
      url += '&view=owner&shared=1';
    }
    wx.navigateTo({ url: url });
  },

  // 数据未同步：引导绑定账号（绑定后自动拉取）
  goSync() {
    wx.navigateTo({ url: '/pages/sync/sync' });
  },

  // 刷新进度统计 + 节点状态
  refreshStats() {
    var nodes = this.data.nodes;
    var p = this.data.p;
    var done = 0, total = 0, cloud = 0;
    var forceLocal = this.data.useLocal;
    nodes.forEach(function (n) {
      n.photoMeta = n.photoMeta || {};
      n.items = n.photos.map(function (ph) {
        var meta = n.photoMeta[ph] || null;
        return {
          src: photoUtil.pickSrc(ph, meta, forceLocal),
          origin: ph,
          cloud: ph.indexOf('https://') === 0,
          meta: meta
        };
      });
      // 完成状态以师傅标记为准：拍过照只说明「进行中」，不等于这道工序做完
      n.done = nodeDone(p, n.key);
      n.stateText = n.done ? '已完成' : (n.photos.length ? '进行中' : '未开始');
      if (n.done) done++;
      total += n.photos.length;
      n.photos.forEach(function (ph) { if (ph.indexOf('https://') === 0) cloud++; });
    });
    this.setData({ nodes: nodes, doneCount: done, totalPhotos: total, cloudCount: cloud });
  },

  // 手动标记节点完成 / 撤销完成。照片只是留档证据，是否完工由师傅确认。
  toggleNodeDone(e) {
    if (this.data.shared || this.data.isOwner) return;
    var key = e.currentTarget.dataset.key;
    var p = getApp().getProject(this.data.pid);
    if (!p) {
      wx.showToast({ title: '项目未同步，无法标记', icon: 'none' });
      return;
    }
    var done = nodeDone(p, key);
    var that = this;
    var apply = function () {
      var st = Object.assign({}, p.constructionState || {});
      st[key] = { done: !done, at: Date.now() };
      p.constructionState = st;
      p.sectionTimes = Object.assign({}, p.sectionTimes || {}, { construction: Date.now() });
      if (!getApp().saveProject(p)) {
        wx.showToast({ title: '保存失败，请重试', icon: 'none' });
        return;
      }
      that.setData({ p: p });
      that.refreshStats();
      wx.showToast({ title: done ? '已撤销完成' : '已标记完成', icon: 'success' });
    };
    if (!done) {
      apply();
      return;
    }
    wx.showModal({
      title: '撤销完成',
      content: '撤销后这个节点会回到未完成，业主看到的进度也会同步回退。',
      confirmText: '撤销',
      success(res) { if (res.confirm) apply(); }
    });
  },

  // 拍照/相册 二选一
  addPhoto(e) {
    if (this.data.shared) {
      wx.showToast({ title: '分享链接为只读，请联系师傅补充', icon: 'none' });
      return;
    }
    var key = e.currentTarget.dataset.key;
    var that = this;
    // 与量房页一致：一次最多选 9 张，原来写死 1 张，师傅每个节点要来回点十几次
    var node = null;
    this.data.nodes.forEach(function (n) { if (n.key === key) node = n; });
    var limit = 9 - ((node && node.photos) ? node.photos.length : 0);
    if (limit <= 0) {
      wx.showToast({ title: '该节点最多 9 张照片', icon: 'none' });
      return;
    }
    wx.showActionSheet({
      itemList: ['拍照', '从相册选择'],
      success(res) {
        var src = res.tapIndex === 0 ? 'camera' : 'album';
        wx.chooseMedia({
          count: limit, mediaType: ['image'], sourceType: [src], sizeType: ['compressed'],
          success(r) {
            var files = (r.tempFiles || []).map(function (f) { return f.tempFilePath; });
            if (!files.length) return;
            if (files.length === 1) {
              that.compressAndSave(key, files[0], src, undefined, undefined, []);
              return;
            }
            wx.showLoading({ title: '保存 1/' + files.length, mask: true });
            that.savePhotosSeq(key, files, src);
          }
        });
      }
    });
  },

  // 多张串行保存：并发动辄十几张会把文件系统打满，也会让进度提示乱跳
  savePhotosSeq(key, files, source) {
    var that = this;
    if (!this.data.pid || !getApp().getProject(this.data.pid)) {
      wx.hideLoading();
      wx.showToast({ title: '项目未同步，无法留档', icon: 'none' });
      return;
    }
    var i = 0, ok = 0;
    var batch = [];
    that._tempCount = 0;
    function step() {
      if (i >= files.length) {
        wx.hideLoading();
        var t = that._tempCount || 0;
        var msg = '已留存 ' + ok + ' 张';
        if (ok < files.length) msg += '，' + (files.length - ok) + ' 张失败';
        if (t) msg += '，其中 ' + t + ' 张为临时';
        wx.showToast({ title: msg, icon: (ok < files.length || t) ? 'none' : 'success' });
        if (batch.length) {
          that.showWmBar({ key: key, items: batch, style: brandUtil.getWatermark().style, busy: false });
        }
        return;
      }
      var n = i + 1;
      wx.showLoading({ title: '保存 ' + n + '/' + files.length, mask: true });
      that.compressAndSave(key, files[i++], source, function () { ok++; step(); }, step, batch);
    }
    step();
  },

  compressAndSave(key, src, source, done, onFail, batch) {
    var that = this;
    var at = Date.now();
    var single = typeof done !== 'function';
    if (single) wx.showLoading({ title: '照片处理中', mask: true });
    function finish(cb) {
      if (single) wx.hideLoading();
      if (typeof cb === 'function') cb();
    }
    function afterCompress(path) {
      var node = null;
      that.data.nodes.forEach(function (n) { if (n.key === key) node = n; });
      var wm = brandUtil.getWatermark();
      var info = {
        time: watermarkUtil.timeText(at),
        label: node ? node.name : '',
        project: (that.data.p && that.data.p.addr) || ''
      };
      var entry = null;
      if (batch) {
        entry = { src: path, info: info, saved: '' };
        batch.push(entry);
      }
      // 先烧水印再落盘：预览、上传、分享拿到的都是同一张带水印照片
      photoMark.burn(that, path, wm, info).then(function (marked) {
        that.storePhoto(key, marked, source, function () { finish(done); },
          function () { finish(onFail); }, at,
          function (savedPath) {
            if (entry) entry.saved = savedPath;
            if (batch && single && entry && entry.saved) {
              that.showWmBar({ key: key, items: batch, style: wm.style, busy: false });
            }
          });
      });
    }
    wx.compressImage({
      src: src, quality: 60,
      success(r) { afterCompress(r.tempFilePath); },
      fail() { afterCompress(src); }
    });
  },

  storePhoto(key, path, source, done, onFail, at, onStored) {
    var that = this;
    function bail() {
      if (typeof onFail === 'function') onFail();
    }
    if (this.data.shared) { bail(); return; }
    if (!this.data.pid || !getApp().getProject(this.data.pid)) {
      wx.showToast({ title: '项目未同步，无法留档', icon: 'none' });
      bail();
      return;
    }
    persistFile(path).then(function (saved) {
      var nodes = that.data.nodes;
      var target = null;
      nodes.forEach(function (n) { if (n.key === key) target = n; });
      if (!target) { bail(); return; }
      var p = saved.path;
      target.photoMeta = target.photoMeta || {};
      var meta = buildPhotoMeta(that.data.p, source, at);
      if (saved.temp) {
        meta.temp = true;
        that._tempCount = (that._tempCount || 0) + 1;
      }
      target.photoMeta[p] = meta;
      target.photos.push(p);
      that.setData({ nodes: nodes });
      that.refreshStats();
      var ok = that.saveConstruction();
      if (!ok) {
        wx.showToast({ title: '留档失败，请重试', icon: 'none' });
        if (typeof onFail === 'function') onFail();
        return;
      }
      if (typeof onStored === 'function') onStored(p);
      // 批量保存时由 savePhotosSeq 统一提示，单张时这里提示
      if (typeof done !== 'function') {
        wx.showToast({ title: saved.temp ? '已留存（临时，重进可能丢失）' : '已留存', icon: saved.temp ? 'none' : 'success' });
      }
      that.uploadToCloud(key, p);
      if (typeof done === 'function') done();
    });
  },

  showWmBar(batch) {
    if (this.data.shared) return;
    this.__wmBatch = batch;
    this.setData({ wmBar: { visible: true, style: batch.style, count: batch.items.length } });
  },

  closeWmBar() {
    this.__wmBatch = null;
    this.setData({ 'wmBar.visible': false });
  },

  // 换样式只重烧这一批照片，不改全局水印设置
  changeWmStyle(e) {
    var style = e.currentTarget.dataset.s;
    var batch = this.__wmBatch;
    if (!batch || batch.busy || !style || style === batch.style) return;
    var known = false;
    photoConfirm.STYLES.forEach(function (s) { if (s.key === style) known = true; });
    if (!known) return;
    var that = this;
    var wm = Object.assign({}, brandUtil.getWatermark(), { style: style });
    batch.busy = true;
    wx.showLoading({ title: '重新加水印', mask: true });
    photoConfirm.reburnAll(this, batch, wm).then(function (pairs) {
      var nodes = that.data.nodes;
      var target = null;
      nodes.forEach(function (n) { if (n.key === batch.key) target = n; });
      var reupload = [];
      if (target) {
        target.photoMeta = target.photoMeta || {};
        pairs.forEach(function (p) {
          var kind = photoConfirm.swapPath(target.photos, target.photoMeta, p.old, p.next);
          if (kind && p.next) reupload.push(p.next);
        });
        that.setData({ nodes: nodes });
        that.refreshStats();
        that.saveConstruction();
      }
      batch.style = style;
      batch.busy = false;
      wx.hideLoading();
      that.setData({ wmBar: { visible: true, style: style, count: batch.items.length } });
      reupload.forEach(function (p) { that.uploadToCloud(batch.key, p); });
      wx.showToast({ title: '已换成' + wmStyleName(style), icon: 'none' });
    }, function () {
      batch.busy = false;
      wx.hideLoading();
      wx.showToast({ title: '换样式失败', icon: 'none' });
    });
  },

  openWmPhoto() {
    var batch = this.__wmBatch;
    if (!batch) return;
    var urls = batch.items.map(function (it) { return it.saved; }).filter(function (p) { return !!p; });
    if (!urls.length) return;
    wx.previewImage({ urls: urls, current: urls[0] });
  },

  saveWmBatch() {
    var batch = this.__wmBatch;
    if (!batch) return;
    var items = batch.items.filter(function (it) { return !!it.saved; }).map(function (it) {
      return { src: it.saved, label: (it.info && it.info.label) || '' };
    });
    if (!items.length) {
      wx.showToast({ title: '照片还在处理，请稍候', icon: 'none' });
      return;
    }
    photoAlbum.saveToAlbum(items);
  },

  // 长按单张：存手机 / 按小区命名发送。业主只读视图也允许存，照片本就是给他看的
  onPhotoMenu(e) {
    var key = e.currentTarget.dataset.key;
    var origin = e.currentTarget.dataset.origin;
    var node = null;
    this.data.nodes.forEach(function (n) { if (n.key === key) node = n; });
    if (!node || !origin) return;
    var meta = (node.photoMeta || {})[origin] || {};
    var src = photoUtil.pickSrc(origin, meta, this.data.useLocal);
    var that = this;
    wx.showActionSheet({
      itemList: ['存到手机相册', '按小区命名发送文件', '打开项目相册'],
      success(res) {
        var item = { src: src, meta: meta, label: node.name, at: meta.at };
        if (res.tapIndex === 0) photoAlbum.saveToAlbum([item]);
        else if (res.tapIndex === 1) photoAlbum.exportNamed([item], (that.data.p && that.data.p.addr) || '');
        else that.goAlbum();
      }
    });
  },

  goAlbum() {
    var pid = this.data.pid;
    wx.navigateTo({ url: '/pages/album/album' + (pid ? '?pid=' + encodeURIComponent(pid) : '') });
  },

  saveNodePhotos(e) {
    var key = e.currentTarget.dataset.key;
    var node = null;
    this.data.nodes.forEach(function (n) { if (n.key === key) node = n; });
    if (!node || !(node.items || []).length) return;
    var items = node.items.map(function (ph) {
      return { src: ph.src, meta: ph.meta || {}, label: node.name, at: ph.meta && ph.meta.at };
    });
    photoAlbum.saveToAlbum(items);
  },

  // 照片上云：本地路径 → 公网URL；失败时保留本地文件并标记待传，下次进页面重试
  uploadToCloud(key, localPath) {
    if (localPath.indexOf('https://') === 0) return;
    // 只读分享项目与无 pid 时不上传，避免把留档写到别的工地或空 pid 请求失败
    if (!this.data.pid || this.data.shared) return;
    var that = this;
    var api = require('../../utils/api.js');
    if (!api.syncWanted()) return;
    var nodes = this.data.nodes;
    this._uploading = this._uploading || {};
    if (this._uploading[localPath]) return;
    this._uploading[localPath] = true;
    nodes.forEach(function (n) {
      if (n.key === key && n.photoMeta && n.photoMeta[localPath]) {
        n.photoMeta[localPath].pending = true;
      }
    });
    this.setData({ nodes: nodes });
    this.saveConstruction();
    var done = function () { delete that._uploading[localPath]; };
    api.uploadPhoto(localPath, this.data.pid, key).then(function (url) {
      done();
      if (!url) return;
      that.replacePhotoUrl(key, localPath, url);
    }, function () {
      done();
      // 保留 pending 标记，下次进入页面继续补传
    });
  },

  // 本地路径替换为云端 URL：数组和元数据键同时迁移，并清理本地文件
  replacePhotoUrl(key, localPath, url) {
    if (!url) return false;
    var nodes = this.data.nodes;
    var hit = false;
    var that = this;
    nodes.forEach(function (n) {
      if (n.key !== key) return;
      var i = n.photos.indexOf(localPath);
      if (i >= 0) { n.photos[i] = url; hit = true; }
      n.photoMeta = n.photoMeta || {};
      if (n.photoMeta[localPath]) {
        n.photoMeta[url] = n.photoMeta[localPath];
        n.photoMeta[url].pending = false;
        delete n.photoMeta[localPath];
      } else if (hit) {
        n.photoMeta[url] = buildPhotoMeta(that.data.p, '');
      }
      // 记下本地副本路径：离线时 pickSrc 会改读本地文件
      photoUtil.keepLocalCopy(n.photoMeta, url, localPath);
    });
    if (!hit) return false;
    // 不再删本地文件：留在本地做副本，离线/弱网时照片还能看，不会变白图
    this.setData({ nodes: nodes });
    this.refreshStats();
    this.saveConstruction();
    return true;
  },

  // 离线/失败的照片在回到页面时补传，避免永远停留在本地路径
  retryPendingUploads() {
    var api = require('../../utils/api.js');
    if (!api.syncWanted() || !this.data.pid || this.data.shared) return;
    var that = this;
    this._uploading = this._uploading || {};
    var chain = Promise.resolve();
    (this.data.nodes || []).forEach(function (n) {
      (n.photos || []).forEach(function (path) {
        if (typeof path !== 'string' || path.indexOf('https://') === 0) return;
        // 上一轮补传还没落地就跳过：否则每次回到页面都把同一张重推一遍，
        // 云端多出孤儿文件，两条链还会同时改同一张照片的 URL。
        if (that._uploading[path]) return;
        that._uploading[path] = true;
        chain = chain.then(function () {
          return api.uploadPhoto(path, that.data.pid, n.key).then(function (url) {
            if (url) that.replacePhotoUrl(n.key, path, url);
          }).catch(function () {
            // 单张失败不影响后续照片，保留本地文件下次再试
            return null;
          }).then(function () {
            delete that._uploading[path];
          });
        });
      });
    });
  },

  delPhoto(e) {
    // 业主身份不可删除施工照片（保护公司留档）
    if (this.data.isOwner) {
      wx.showToast({ title: this.data.shared ? '分享链接为只读，不能删除留档' : '业主仅可补充照片，不能删除留档', icon: 'none' });
      return;
    }
    var key = e.currentTarget.dataset.key;
    var url = e.currentTarget.dataset.url;
    var that = this;
    wx.showModal({
      title: '删除照片', content: '确认删除这张施工照片？',
      success(res) {
        if (res.confirm) {
          var nodes = that.data.nodes;
          nodes.forEach(function (n) {
            if (n.key === key) {
              var i = n.photos.indexOf(url);
              if (i >= 0) n.photos.splice(i, 1);
              if (n.photoMeta) {
                var local = n.photoMeta[url] && n.photoMeta[url].local;
                delete n.photoMeta[url];
                // 一并删除本地副本，避免删掉的照片在本地留孤儿文件占空间
                if (local && local.indexOf('https://') !== 0) {
                  wx.getFileSystemManager().unlink({ filePath: local, fail: function () {} });
                }
              }
            }
          });
          that.setData({ nodes: nodes });
          that.saveConstruction();
          if (url && url.indexOf('https://') !== 0) {
            wx.getFileSystemManager().unlink({ filePath: url, fail: function () { /* 换图后旧文件删不掉不影响记录 */ } });
          }
        }
      }
    });
  },

  preview(e) {
    var url = e.currentTarget.dataset.url;
    var force = !!this.data.useLocal;
    var urls = [];
    this.data.nodes.forEach(function (n) {
      (n.photos || []).forEach(function (p) {
        urls.push(photoUtil.pickSrc(p, n.photoMeta && n.photoMeta[p], force));
      });
    });
    // current 已是展示源（离线时为本地副本），urls 用同一映射保证 current 在列表内
    wx.previewImage({ current: url, urls: urls });
  },

  // 存档：{key: [photoPaths]} + 拍摄时间/地点元数据
  saveConstruction() {
    if (this.data.shared) return false;
    if (!this.data.pid) return false;
    var p = getApp().getProject(this.data.pid);
    if (!p) return false;
    var cons = {}, meta = {};
    var storedCons = p.construction || {};
    var storedMeta = p.constructionMeta || {};
    // 本页见过的路径：删照片、上传后把本地路径换成 URL、换水印改路径，
    // 都会让某个见过的路径从列表里消失。这种消失是本机的意图，不能补回。
    // 没见过的路径只可能是页面停留期间云端合进来的别人新拍的照片，要保住。
    var seen = this._seenPhotos || (this._seenPhotos = {});
    this.data.nodes.forEach(function (n) {
      var list = (n.photos || []).slice();
      list.forEach(function (path) { seen[path] = 1; });
      (storedCons[n.key] || []).forEach(function (path) {
        if (!seen[path] && list.indexOf(path) < 0) {
          list.push(path);
          // 合进来就算「本页见过」：之后用户删它才是本机意图，不会被下一次保存补回
          seen[path] = 1;
        }
      });
      cons[n.key] = list;
      var pm = Object.assign({}, storedMeta[n.key] || {}, n.photoMeta || {});
      // 元数据只跟着照片走：照片没了还留着 meta，会攒下指向已删本地文件的孤儿键
      Object.keys(pm).forEach(function (path) {
        if (list.indexOf(path) < 0) delete pm[path];
      });
      meta[n.key] = pm;
    });
    p.construction = cons;
    p.constructionMeta = meta;
    p.sectionTimes = Object.assign({}, p.sectionTimes || {}, { construction: Date.now() });
    var ok = getApp().saveProject(p);
    if (ok) {
      // 云端合进来的照片也要落到页面上：只写回存储的话本页看不见也删不掉，
      // 清空节点后重进又冒出来
      var nodes = this.data.nodes.map(function (n) {
        return Object.assign({}, n, { photos: cons[n.key] || [], photoMeta: meta[n.key] || {} });
      });
      this.setData({ p: p, nodes: nodes });
      this.refreshStats();
    }
    return ok;
  },

  // 分享工地：生成 90 天有效的只读链接（覆盖一个完整工期）
  shareSite() {
    wx.vibrateShort({ type: 'light' });
    var that = this;
    var api = require('../../utils/api.js');
    if (this.data.shared) {
      wx.showToast({ title: '分享页为只读', icon: 'none' });
      return;
    }
    if (!api.isSyncOn()) {
      wx.showModal({
        title: '需要开启云同步',
        content: '业主在另一台手机查看工地，需要先把项目同步到云端。',
        confirmText: '去开启',
        success(res) {
          if (res.confirm) wx.navigateTo({ url: '/pages/sync/sync' });
        }
      });
      return;
    }
    wx.showShareMenu({ withShareTicket: true, menus: ['shareAppMessage'] });
    api.createShare(this.data.pid).then(function (r) {
      shareUtil.saveMyToken(that.data.pid, r.share, r.expires);
      that.setData({ shareToken: r.share });
      wx.showToast({ title: '点右上角“...”发送给业主', icon: 'none' });
    }, function (e) {
      wx.showToast({ title: (e && e.message) || '分享链接生成失败', icon: 'none' });
    });
  },

  // 分享落地页走 project：业主先看到量房 + 报价完整方案，再按需进施工留档。
  // 原先直接落在施工留档页，而量房/报价阶段那里是空的，业主第一眼什么也看不到。
  sharePath(token) {
    return shareUtil.projectPath(this.data.pid, token);
  },

  // 撤销该项目所有已发出的分享链接；重新分享会生成新链接
  revokeShare() {
    var that = this;
    var api = require('../../utils/api.js');
    if (!api.isSyncOn()) {
      wx.showToast({ title: '请先开启云同步', icon: 'none' });
      return;
    }
    wx.showModal({
      title: '撤销分享链接',
      content: '撤销后，之前发给业主的链接会立即失效。对方手机上存过的离线副本，会在下次打开「我的工地」或相册时联网清掉。需要时重新分享即可。',
      confirmText: '撤销',
      success(res) {
        if (!res.confirm) return;
        wx.showLoading({ title: '撤销中...', mask: true });
        api.revokeShare(that.data.pid).then(function () {
          wx.hideLoading();
          // 清掉本地缓存令牌，避免撤销后仍拿旧令牌拼出死链
          shareUtil.clearMyToken(that.data.pid);
          that.setData({ shareToken: '' });
          wx.showToast({ title: '已撤销', icon: 'success' });
        }, function (e) {
          wx.hideLoading();
          wx.showToast({ title: (e && e.message) || '撤销失败', icon: 'none' });
        });
      }
    });
  },

  // 预生成分享令牌。微信要求 onShareAppMessage 同步返回对象，
  // 所以令牌必须提前准备好，不能等到点分享时才去请求。
  ensureShareToken() {
    if (this.data.shared || !this.data.pid) return;
    var api = require('../../utils/api.js');
    if (!api.isSyncOn()) return;
    if (this.data.shareToken || this._sharePending) return;
    // 优先复用缓存令牌：每次进页面都 createShare 会撞服务端限流
    var cached = shareUtil.getMyToken(this.data.pid);
    if (cached) {
      this.setData({ shareToken: cached });
      return;
    }
    // 本机已没这条档案（删了、或还没从别的设备同步下来）时不申请：
    // 服务端对未知 pid 返 400，白撞限流，用户那边也没有任何反馈。
    if (!getApp().getProject(this.data.pid)) return;
    var that = this;
    this._sharePending = true;
    api.createShare(this.data.pid).then(function (r) {
      that._sharePending = false;
      if (r && r.share) {
        shareUtil.saveMyToken(that.data.pid, r.share, r.expires);
        that.setData({ shareToken: r.share });
      }
    }, function () {
      that._sharePending = false;
    });
  },

  onShareAppMessage() {
    var company = getApp().getCompany();
    var title = company.brand + ' · 你的装修方案与工地进度';
    var api = require('../../utils/api.js');
    if (this.data.shared) {
      return { title: title, path: '/pages/index/index', imageUrl: shareUtil.COVER };
    }
    if (!api.isSyncOn() || !this.data.pid) {
      wx.showToast({ title: '请先开启云同步再分享', icon: 'none' });
      return { title: title, path: '/pages/index/index', imageUrl: shareUtil.COVER };
    }
    // 令牌已就绪：同步返回正确链接（关键修复，原先这里返回的是 Promise）
    if (this.data.shareToken) {
      return { title: title, path: this.sharePath(this.data.shareToken), imageUrl: shareUtil.COVER };
    }
    // 极少数情况令牌还没拿到：本次先给首页，后台补生成后提示再点一次
    if (!getApp().getProject(this.data.pid)) {
      wx.showToast({ title: '这个项目不在本机，无法生成查看链接', icon: 'none' });
      return { title: title, path: '/pages/index/index', imageUrl: shareUtil.COVER };
    }
    this.ensureShareToken();
    setTimeout(function () {
      wx.showToast({ title: '链接准备中，请再点一次分享', icon: 'none' });
    }, 400);
    return { title: title, path: '/pages/index/index', imageUrl: shareUtil.COVER };
  },

  // 生成小红书/朋友圈文案：默认脱敏，可切换包含客户信息
  genCopy() {
    wx.vibrateShort({ type: 'light' });
    if (!this.noProjectGuard()) return;
    this.setData({ copyKind: 'copy' }, () => this.regenCopy());
  },

  // 公众号初稿
  genDraft() {
    wx.vibrateShort({ type: 'light' });
    if (!this.noProjectGuard()) return;
    this.setData({ copyKind: 'draft' }, () => this.regenCopy());
  },

  // 项目未加载/未同步时给明确提示，避免按钮点了没反应像坏掉
  noProjectGuard() {
    if (this.data.p) return true;
    wx.showToast({ title: this.data.shared ? '分享链接为只读' : '项目未同步，请先同步', icon: 'none' });
    return false;
  },

  regenCopy() {
    var p = this.data.p;
    if (!p) return;
    var text = this.data.copyKind === 'draft'
      ? buildDraft(p, this.data.nodes, this.data.copyPrivate)
      : buildSocial(p, this.data.nodes, this.data.copyPrivate);
    this.setData({ copyText: text });
  },

  onCopyPrivacy(e) {
    this.setData({ copyPrivate: !!e.detail.value }, () => this.regenCopy());
  },

  onCopyEdit(e) {
    this.setData({ copyText: e.detail.value });
  },

  doCopy() {
    wx.setClipboardData({
      data: this.data.copyText,
      success() { wx.showToast({ title: '已复制', icon: 'success' }); }
    });
  }
})

function measureLine(p) {
  var rooms = p.rooms || [];
  var valid = rooms.filter(function (r) { return r.valid !== false && !r.incomplete; });
  var line = "量房" + valid.length + "间 · 地面" + (p.sumFloor || 0) + "㎡";
  if (p.incompleteRooms) line += "（另有" + p.incompleteRooms + "间未完成）";
  return line;
}

function buildSocial(p, nodes, privateMode) {
  var company = getApp().getCompany();
  var city = company.city || '';
  var brand = company.brand || '装修';
  var done = [];
  nodes.forEach(function (n) { if (n.photos.length) done.push(n.name); });
  var lines = [];
  if (privateMode && p.name) lines.push("🏠 " + brand + " · " + p.name + "家施工进度");
  else lines.push("🏠 " + brand + " · 施工进度打卡");
  lines.push("");
  lines.push("📍 " + (privateMode ? (p.addr || city || '地址未填写') : (city || '本地')));
  lines.push("📐 " + measureLine(p));
  if (done.length) lines.push("🔨 已进入：" + done.join(" → "));
  if (privateMode) {
    var qi = quoteLine(p.quote);
    if (qi) lines.push("💰 " + qi.label + "：" + qi.range);
  }
  lines.push("");
  lines.push("全程留档，每一道工序看得见");
  // 承诺那一行用公司自己填的核心优势，原来写死的「闭口报价 · 指定品牌 · 不转包」不是每家都做得到
  var promise = aboutContent.promiseLine(company, 3);
  if (promise) lines.push(promise);
  lines.push("");
  lines.push('#' + (city ? city.replace(/市$/, '') : '本地') + '装修 #旧房翻新 #装修日记 #' + brand.replace(/\s+/g, ''));
  return lines.join("\n");
}

function buildDraft(p, nodes, privateMode) {
  var company = getApp().getCompany();
  var done = [];
  nodes.forEach(function (n) { if (n.photos.length) done.push(n.name + "（" + n.photos.length + "图）"); });
  var lines = [];
  if (privateMode && p.name) lines.push("【" + p.name + "家 · 施工纪实】");
  else lines.push("【" + (company.brand || '装修') + " · 施工纪实】");
  lines.push("");
  if (privateMode) {
    lines.push("客户位于" + (p.addr || company.city || '地址未填写') + "的装修项目正在施工中。");
  } else {
    lines.push("一处位于" + (company.city || '本地') + "的装修项目正在施工中。");
  }
  lines.push("量房阶段" + measureLine(p) + "。");
  if (done.length) lines.push("目前施工已进入：" + done.join("、") + "。");
  var stamps = [];
  nodes.forEach(function (n) {
    if (!n.photos.length) return;
    var times = [];
    n.photos.forEach(function (ph) {
      var m = n.photoMeta && n.photoMeta[ph];
      if (m && m.at) times.push(m.at);
    });
    if (times.length) {
      times.sort(function (a, b) { return a - b; });
      stamps.push(n.name + " " + photoTimeText(times[0]) +
        (times.length > 1 ? " 至 " + photoTimeText(times[times.length - 1]) : ""));
    }
  });
  if (stamps.length) lines.push("照片留档时间：" + stamps.join("；") + "。");
  lines.push("我们坚持每道工序拍照留档，业主可随时查看进度。");
  lines.push("");
  lines.push("（配图：施工节点照片）");
  return lines.join("\n");
}

// 临时文件转本地永久文件；失败时退回临时路径并标 temp，让调用方明确提示而非静默当已留存。
function persistFile(path) {
  return new Promise(function (resolve) {
    if (!path || path.indexOf('https://') === 0 || path.indexOf(wx.env.USER_DATA_PATH) === 0) {
      resolve({ path: path || '', temp: false });
      return;
    }
    wx.getFileSystemManager().saveFile({
      tempFilePath: path,
      success(res) { resolve({ path: res.savedFilePath || path, temp: false }); },
      fail() { resolve({ path: path, temp: true }); }
    });
  });
}

function pad2(n) {
  return n < 10 ? '0' + n : String(n);
}

function photoTimeText(ts) {
  if (!ts) return '';
  var d = new Date(ts);
  if (isNaN(d.getTime())) return '';
  return pad2(d.getMonth() + 1) + '-' + pad2(d.getDate()) + ' ' +
    pad2(d.getHours()) + ':' + pad2(d.getMinutes());
}

// 拍摄时间 + 项目地址/坐标：用于后续核对照片是否属于本次施工
function buildPhotoMeta(p, source, at) {
  var now = at || Date.now();
  return {
    at: now,
    atText: photoTimeText(now),
    source: source === 'camera' ? '拍照' : (source === 'album' ? '相册' : ''),
    addr: (p && p.addr) || '',
    geo: (p && p.lat && p.lng) ? (p.lat + ',' + p.lng) : '',
    pending: false
  };
}
