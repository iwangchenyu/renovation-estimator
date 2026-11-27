var common = require('../../utils/common.js');
var demoUtil = require('../../utils/demo.js');
var NODE_KEYS = common.NODE_KEYS;
var NODE_LABELS = common.NODE_LABELS;
var nodeDone = common.nodeDone;
var shareUtil = require('../../utils/share.js');
var timeUtil = require('../../utils/time.js');
var quoteSheet = require('../../utils/quote-sheet.js');
var quoteTpl = require('../../utils/quote-template.js');
var mainSheet = require('../../utils/main-sheet.js');
var xlsx = require('../../utils/xlsx.js');
var priceUtil = require('../../utils/price.js');

function cleanRange(s) {
  return String(s == null ? '' : s)
    .replace(/^(全包参考|半包参考|参考)\s*[约:：]?\s*/, '')
    .replace(/^¥\s*/, '')
    .trim();
}

// 兼容旧数据：早期只存了 fullRange/halfRange，没有 mode/mainRange
function buildQuoteView(q) {
  if (!q) return null;
  var summary = q.summary || '';
  var mode = q.mode;
  if (mode !== 'full' && mode !== 'half') {
    mode = (summary.indexOf('半包') >= 0 && summary.indexOf('全包') < 0) ? 'half' : 'full';
  }
  var mainRange = cleanRange(q.mainRange) ||
    cleanRange(mode === 'half' ? q.halfRange : q.fullRange) ||
    cleanRange(q.fullRange) || cleanRange(q.halfRange);
  if (!mainRange) return null;
  var subRange = mode === 'full' ? cleanRange(q.halfRange) : '';
  var sourceMap = {
    remote: '服务端分项估算',
    local: '本地经验估算',
    'local-fallback': '本地估算（分项服务暂不可用）'
  };
  return {
    mainLabel: mode === 'half' ? '半包参考（人工+辅材）' : '全包参考（含主材）',
    mainRange: mainRange,
    subLabel: subRange ? '半包参考（人工+辅材）' : '',
    subRange: subRange,
    time: q.quoteAt || '',
    sourceText: sourceMap[q.source] || '',
    version: q.priceVersion || ''
  };
}

Page({
  data: {
    p: null, pid: '', isOwner: false, shared: false, missing: false, shareError: '',
    shareToken: '', shareLoading: false, company: null,
    // 师傅预览业主视图时的云端同步状态；真业主看不到这条
    previewSync: null,
    matCount: 0, hasMeasure: false, measureComplete: false, incompleteRooms: 0,
    hasQuote: false, hasMaterial: false, hasConstruction: false,
    quoteView: null,
    constructionCount: 0, constructionDone: 0, constructionPhotos: [],
    progress: 0, ownerProgress: 0, stageDone: 0, allDone: false,
    // 业主端：自己提交过的表态（确认报价 / 疑问）
    myFeedback: null,
    // 师傅端：业主对这个方案的反馈
    feedbacks: [], fbUnread: 0,
    // 工序进度时间轴：6 个节点的完成状态与首张照片时间
    timeline: [], timelineActive: -1
  },

  onLoad(opt) {
    opt = opt || {};
    var pid = opt.pid || '';
    // 师傅分享出来的链接：?pid=X&view=owner&shared=1&share=TOKEN
    // 令牌随链接走，是业主进入的唯一凭证（无需登录）
    var token = opt.share || '';
    var shared = opt.shared === '1' || !!token;
    var isOwner = opt.view === 'owner' || shared;
    // 业主从「我的工地」二次进入时不带 URL 令牌，按项目找回，否则只能看缓存
    if (shared && !token) token = shareUtil.resolveShareToken(pid);

    this.setData({
      pid: pid,
      shared: shared,
      isOwner: isOwner,
      shareToken: token,
      company: getApp().getCompany()
    });

    // 直接打开（无 pid、无令牌）时 onShow 会因 pid 为空提前返回，
    // 必须在这里落到「项目不存在」状态，否则页面一片空白。
    if (!pid && !token) {
      this.setData({ p: null, missing: true });
      return;
    }

    if (isOwner) {
      // 建立全局业主会话：这次使用期间进其它页面也走只读视图，
      // 不再靠每个页面各自读 URL 参数（业主绕过链接就能变回师傅视图）
      getApp().beginOwnerSession({ pid: pid, token: token, via: token ? 'share' : 'list' });
    }

    if (token) {
      // 只读拉取云端数据，绝不写入本机项目列表
      this.loadShared(token);
      wx.hideShareMenu();
      return;
    }
    if (!isOwner) {
      // 师傅侧：进页面就备好令牌，避免点右上角分享时链接还没就绪。
      // 优先用本地缓存（令牌是签名串，重复生成不会让业主手里的旧链接失效）
      wx.showShareMenu({ withShareTicket: true, menus: ['shareAppMessage'] });
      var cached = shareUtil.getMyToken(pid);
      if (cached) this.setData({ shareToken: cached });
      else this.ensureShareToken();
    }
  },

  onShow() {
    if (!this.data.pid) return;
    if (this.data.shared) {
      if (this.data.shareToken && !this.data.shareLoading) this.refreshShared();
      else this.loadProject();
      return;
    }
    this.loadProject();
    this.loadFeedback();
  },

  onPullDownRefresh() {
    if (this.data.shared) this.refreshShared();
    var that = this;
    setTimeout(function () { wx.stopPullDownRefresh(); that.loadProject(); }, 500);
  },

  // 分享页打开期间回到前台/下拉时拉取最新云端数据
  refreshShared() {
    if (this._refreshing) return;
    var token = this.data.shareToken || '';
    if (!token) {
      // 业主之前打开过，这次从「我的工地」进来没有 URL 令牌：按项目取，
      // 取不到再退回旧的单槽，避免多个分享链接串数据
      token = shareUtil.resolveShareToken(this.data.pid);
      if (!token) return;
    }
    var that = this;
    this._refreshing = true;
    require('../../utils/api.js').getSharedProject(token).then(function (p) {
      if (!p || !p.pid) return;
      that.applyShared(p, token);
    }, function (e) {
      var code = e && e.code;
      // 401 令牌失效/被撤销，400 项目已被师傅删掉：本机快照都不该再留着，
      // 否则业主换个入口（我的工地、相册）照样看得到
      var revoked = code === 'share-401' || code === 'share-400';
      if (revoked) {
        shareUtil.dropSharedAccess(that.data.pid, token);
        that.setData({ p: null, missing: true, shareToken: '', previewSync: null });
      }
      that.setData({
        shareError: revoked
          ? (code === 'share-400'
            ? '这个工地已被师傅删除，请联系师傅确认'
            : '分享链接已失效或被撤销，请联系师傅重新分享')
          : '暂时无法刷新，请稍后重试'
      });
    }).then(function () {
      that._refreshing = false;
    });
  },

  // 从分享链接进入：只读拉取，落 storage 供后续页面（施工留档）复用
  loadShared(token) {
    var that = this;
    this.setData({ shareLoading: true, shareError: '', missing: false });
    require('../../utils/api.js').getSharedProject(token).then(function (p) {
      that.setData({ shareLoading: false });
      if (!p || !p.pid) throw new Error('分享内容为空');
      that.applyShared(p, token);
    }).catch(function (e) {
      var code = e && e.code;
      var msg = (e && e.message) || '分享内容加载失败';
      // 401 令牌失效/被撤销，400 项目已被师傅删掉：本机快照都不该再留着
      if (code === 'share-401' || code === 'share-400') {
        msg = code === 'share-400'
          ? '这个工地已被师傅删除，请联系师傅确认'
          : '分享链接已失效，请联系师傅重新分享';
        shareUtil.dropSharedAccess(that.data.pid, token);
      }
      that.setData({ shareLoading: false, shareError: msg, p: null, missing: true, previewSync: null });
    });
  },

  applyShared(p, token) {
    // 服务方信息以师傅随项目上传的快照为准；本机的 company-config 是业主自己的，不能拿来冒充
    var comp = (p.company && p.company.brand) ? p.company : null;
    this.setData({
      pid: p.pid, shared: true, isOwner: true, shareToken: token,
      missing: false, shareError: '', company: comp,
      myFeedback: shareUtil.getMyFeedback(p.pid)
    });
    try {
      wx.setStorageSync('shared-project', p);
      wx.setStorageSync('shared-share-token', token);
      wx.setStorageSync('shared-share-pid', p.pid);
      // 按项目存令牌：业主有多个工地时，回头点旧的那个也能刷新到最新
      shareUtil.saveShareToken(p.pid, token);
      // 记入业主可见列表，业主身份之后还能再打开这个工地
      shareUtil.saveSharedProject(p);
    } catch (e) {}
    this.loadProject();
  },

  loadProject() {
    var p = getApp().getProject(this.data.pid);
    // 这一版是不是从师傅本机档案读出来的。业主机器上没有 project-list，
    // 只会走下面的分享缓存分支，那时不该显示同步状态。
    var fromLocal = !!p;
    if (!p && this.data.shared) {
      var sp = wx.getStorageSync('shared-project');
      if (sp && sp.pid === this.data.pid) p = sp;
      // 业主可能有多个工地，缓存里那条未必是当前这个
      else p = shareUtil.loadOwnerProject(this.data.pid);
    }
    if (!p) {
      this.setData({ p: null, missing: true, previewSync: null });
      return;
    }
    // 业主从「我的工地」二次进入时没有令牌，走不到 applyShared，
    // 服务方信息仍要以项目里的快照为准，不能退回业主本机的公司配置。
    if (this.data.isOwner) {
      this.setData({ company: (p.company && p.company.brand) ? p.company : null });
    }

    var roomList = p.rooms || [];
    var hasMeasure = roomList.length > 0;
    // 计价墙面按当前口径现算：老项目里存的 sumWall 还是按实测层高算的，不能直接展示。
    var wallSum = 0;
    roomList.forEach(function (r) { wallSum += demoUtil.dimsOf(r).wall; });
    var incompleteRooms = roomList.filter(function (r) { return r.valid === false || r.incomplete; }).length;
    var measureComplete = hasMeasure && incompleteRooms === 0;
    var quoteView = buildQuoteView(p.quote);
    var groups = (p.material && p.material.groups) || [];
    var matCount = 0;
    groups.forEach(function (g) { matCount += (g.items ? g.items.length : 0); });
    var hasMaterial = groups.length > 0;

    var cCount = 0, cDone = 0, cPhotos = [];
    NODE_KEYS.forEach(function (k) {
      var arr = (p.construction && p.construction[k]) || [];
      if (nodeDone(p, k)) cDone++;
      cCount += arr.length;
      arr.forEach(function (ph) {
        if (cPhotos.length < 6) cPhotos.push(ph);
      });
    });
    var hasConstruction = cCount > 0 || cDone > 0;

    // 工序进度时间轴：把「6 个相册」变成「施工到哪一步了」。
    // 节点完成以师傅标记为准，完成时间优先取标记时间，其次取最早一张照片的时间。
    var timeline = NODE_KEYS.map(function (k) {
      var arr = (p.construction && p.construction[k]) || [];
      var meta = (p.constructionMeta && p.constructionMeta[k]) || {};
      var st = (p.constructionState && p.constructionState[k]) || {};
      var first = null;
      arr.forEach(function (u) {
        var m = meta[u];
        if (!m || !m.at) return;
        if (!first || m.at < first.at) first = m;
      });
      var dateText = st.done && st.at
        ? timeUtil.formatDateTime(st.at)
        : (first ? (first.atText || timeUtil.formatDateTime(first.at)) : '');
      return {
        key: k,
        name: NODE_LABELS[k] || k,
        count: arr.length,
        done: nodeDone(p, k),
        dateText: dateText
      };
    });
    // 当前进行中：前面的节点都已完成、本节点还没开始
    var timelineActive = -1;
    for (var i = 0; i < timeline.length; i++) {
      if (timeline[i].done) continue;
      var prevDone = true;
      for (var j = 0; j < i; j++) {
        if (!timeline[j].done) { prevDone = false; break; }
      }
      if (prevDone) { timelineActive = i; break; }
    }

    // 进度：量房/报价/材料各占 20%，施工 40% 按 6 个节点均分。
    // 关键：施工没全部完成就不可能到 100%，不再出现「拍了 3 个节点就全部完成」。
    var stageDone = 0;
    if (measureComplete) stageDone++;
    if (quoteView) stageDone++;
    if (hasMaterial) stageDone++;
    var conRatio = cDone / NODE_KEYS.length;
    var progress = Math.round(stageDone * 20 + conRatio * 40);
    var allDone = stageDone === 3 && cDone === NODE_KEYS.length;
    // 业主只看报价和施工：报价 50% + 施工节点 50%
    var ownerProgress = Math.round((quoteView ? 50 : 0) + conRatio * 50);

    this.setData({
      p: p, missing: false,
      hasMeasure: hasMeasure, measureComplete: measureComplete, incompleteRooms: incompleteRooms,
      wallSum: wallSum.toFixed(1),
      hasQuote: !!quoteView, hasMaterial: hasMaterial, hasConstruction: hasConstruction,
      quoteView: quoteView,
      matCount: matCount, constructionCount: cCount, constructionDone: cDone, constructionPhotos: cPhotos,
      progress: progress, ownerProgress: ownerProgress, stageDone: stageDone, allDone: allDone,
      timeline: timeline, timelineActive: timelineActive,
      previewSync: fromLocal ? this.previewSyncNote(p) : null
    });
  },

  // 师傅在自己手机上预览业主视图时，读的是本机档案而不是云端那一份。
  // 刚改完价还没同步就预览，会误以为业主已经看到新价——这里把差别说清楚。
  // 只在数据确实来自本机档案时调用（见 loadProject 的 fromLocal），
  // 真业主机器上没有 project-list，读的是分享缓存，不该看到这条内部状态。
  previewSyncNote(p) {
    if (!this.data.isOwner) return null;
    var api = require('../../utils/api.js');
    if (!api.isSyncOn()) {
      return { warn: true, text: '未开启云同步 · 业主打开分享链接看不到这个项目' };
    }
    var at = api.pushedAt(p.pid);
    if (!at) {
      return { warn: true, text: '尚未上传云端 · 业主打开分享链接会是一片空白' };
    }
    var stamp = timeUtil.formatDateTime(at);
    // 与 api.pickPending 同一条判据：本机比上次成功上云新，就是还没推上去
    if (timeUtil.parseTime(p.updatedAt) > at) {
      return { warn: true, text: '本机有改动未同步 · 业主看到的还是 ' + stamp + ' 那一版' };
    }
    return { warn: false, text: '已同步 · 业主看到的就是这一版（' + stamp + '）' };
  },

  previewConstr(e) {
    wx.previewImage({
      current: e.currentTarget.dataset.url,
      urls: this.data.constructionPhotos
    });
  },

  goConstruction() {
    var pid = this.data.p.pid;
    if (this.data.shared) {
      // 分享落地页已改为 project，施工留档成了子页：直接跳过去并把令牌带上，
      // 让施工页也能按令牌拉云端照片（原来这里 navigateBack 是因为它是子页）
      var url = '/pages/construction/construction?pid=' + encodeURIComponent(pid) + '&role=owner&shared=1';
      if (this.data.shareToken) url += '&share=' + encodeURIComponent(this.data.shareToken);
      wx.navigateTo({ url: url });
      return;
    }
    wx.navigateTo({
      url: '/pages/construction/construction?pid=' + pid + (this.data.isOwner ? '&role=owner' : '')
    });
  },

  goMeasure() {
    wx.navigateTo({ url: '/pages/measure/measure?pid=' + this.data.p.pid });
  },

  // 相册只看这一个工地：量房照片也在这里，不只是施工节点
  goAlbum() {
    wx.navigateTo({ url: '/pages/album/album?pid=' + encodeURIComponent(this.data.p.pid) });
  },

  goQuote() {
    getApp().setCurrentProject(this.data.p.pid);
    // 量房已存则带空间面积去报价
    var da = common.fromRooms(this.data.p.rooms);
    if (common.hasArea(da)) {
      getApp().setHandoff('measureDetail', da, this.data.p.pid);
      getApp().setHandoff('measureArea', parseFloat(this.data.p.sumFloor) || 0, this.data.p.pid);
    }
    wx.navigateTo({ url: '/pages/quote/quote?from=measure&pid=' + this.data.p.pid });
  },

  goMaterial() {
    getApp().setCurrentProject(this.data.p.pid);
    wx.navigateTo({ url: '/pages/material/material?pid=' + this.data.p.pid });
  },

  // ===== 分享给业主：同一个小程序，业主只看到这一户的量房/报价 =====

  // 生成分享链接（业主在另一台手机打开同一个小程序，无需注册）
  shareProject() {
    wx.vibrateShort({ type: 'light' });
    var that = this;
    var api = require('../../utils/api.js');
    if (this.data.shared || this.data.isOwner) {
      wx.showToast({ title: '分享页为只读', icon: 'none' });
      return;
    }
    if (!api.isSyncOn()) {
      wx.showModal({
        title: '需要开启云同步',
        content: '业主在另一台手机查看方案，需要先把项目同步到云端。',
        confirmText: '去开启',
        success(res) {
          if (res.confirm) wx.navigateTo({ url: '/pages/sync/sync' });
        }
      });
      return;
    }
    wx.showShareMenu({ withShareTicket: true, menus: ['shareAppMessage'] });
    api.createShare(this.data.pid).then(function (r) {
      that.setData({ shareToken: r.share });
      shareUtil.saveMyToken(that.data.pid, r.share, r.expires || 0);
      wx.showToast({ title: '点右上角“...”发送给业主', icon: 'none' });
    }, function (e) {
      wx.showToast({ title: (e && e.message) || '分享链接生成失败', icon: 'none' });
    });
  },

  sharePath(token) {
    return shareUtil.projectPath(this.data.pid, token);
  },

  // 次要动作收进「更多」：复制/导出/撤销分享，避免和主操作抢版面
  openMore() {
    wx.vibrateShort({ type: 'light' });
    var that = this;
    var items = ['复制记录', '导出项目备份'];
    var p0 = this.data.p;
    if (p0 && p0.quote && p0.quote.sheet) items.push('导出报价单');
    if (p0 && p0.quote && p0.quote.sheet) items.push('导出主材明细');
    if (this.data.shareToken) items.push('撤销分享链接');
    wx.showActionSheet({
      itemList: items,
      success(res) {
        var t = items[res.tapIndex] || '';
        if (t === '复制记录') that.copyAll();
        else if (t === '导出项目备份') that.exportProject();
        else if (t === '导出报价单') that.exportQuoteSheet();
        else if (t === '导出主材明细') that.exportMainSheet();
        else if (t === '撤销分享链接') that.revokeShare();
      },
      fail() { /* 用户取消，不算错误 */ }
    });
  },

  // 历史报价导主材与设备明细表：读存档里的主材/甲供/待确认清单
  exportMainSheet() {
    var p = this.data.p;
    var sh = p && p.quote && p.quote.sheet;
    if (!sh || !sh.meta) {
      wx.showToast({ title: '该报价为旧版存档，无主材明细', icon: 'none' });
      return;
    }
    var comp = getApp().getCompany();
    var meta = sh.meta;
    var tplCfg = quoteTpl.get();
    var dt = new Date();
    var stamp = '' + dt.getFullYear() + ('0' + (dt.getMonth() + 1)).slice(-2) + ('0' + dt.getDate()).slice(-2);
    var sheet = mainSheet.build({
      brand: comp.brand || '',
      projectName: p.name || '',
      mode: meta.mode,
      old: meta.old,
      priceVersion: (p.quote && p.quote.priceVersion) || priceUtil.PRICE_VERSION,
      date: dt.toLocaleDateString(),
      mainItems: sh.mainItems || [],
      supplied: sh.supplied || [],
      pending: sh.pending || [],
      fontSize: quoteTpl.bodyPt(tplCfg.fontSize)
    });
    wx.showLoading({ title: '生成表格...', mask: true });
    xlsx.exportFile('主材明细-' + stamp + '.xlsx', [sheet], function (r) {
      wx.hideLoading();
      if (r.ok) wx.showToast({ title: '已生成，可右上角转发', icon: 'none' });
      else wx.showToast({ title: r.msg || '导出失败', icon: 'none' });
    });
  },

  // 历史报价导 6 列明细单：用存档里的原始分项与口径，不再依赖当次服务端算价
  exportQuoteSheet() {
    var p = this.data.p;
    var sh = p && p.quote && p.quote.sheet;
    if (!sh || !sh.meta || !Array.isArray(sh.rooms) || !sh.rooms.length) {
      wx.showToast({ title: '该报价为旧版存档，仅支持汇总导出', icon: 'none' });
      return;
    }
    var comp = getApp().getCompany();
    var meta = sh.meta;
    var tplCfg = quoteTpl.get();
    var dt = new Date();
    var stamp = '' + dt.getFullYear() + ('0' + (dt.getMonth() + 1)).slice(-2) + ('0' + dt.getDate()).slice(-2);
    var sheet = quoteSheet.build({
      brand: comp.brand || '',
      projectName: p.name || '',
      area: meta.area || 0,
      inner: meta.inner || 0,
      old: meta.old,
      mode: meta.mode,
      grade: meta.grade,
      priceVersion: (p.quote && p.quote.priceVersion) || priceUtil.PRICE_VERSION,
      rooms: sh.rooms,
      mainItems: sh.mainItems || [],
      supplied: sh.supplied || [],
      pending: sh.pending || [],
      duration: (p.quote && p.quote.duration) || '',
      customer: { name: p.name || '', phone: p.phone || '', addr: p.addr || '' },
      halfTotal: meta.halfTotal,
      total: meta.total,
      date: dt.toLocaleDateString(),
      tpl: tplCfg,
      fontSize: quoteTpl.bodyPt(tplCfg.fontSize)
    });
    wx.showLoading({ title: '生成表格...', mask: true });
    xlsx.exportFile('报价单-' + stamp + '.xlsx', [sheet], function (r) {
      wx.hideLoading();
      if (r.ok) wx.showToast({ title: '已生成，可右上角转发', icon: 'none' });
      else wx.showToast({ title: r.msg || '导出失败', icon: 'none' });
    });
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
          that.setData({ shareToken: '' });
          shareUtil.clearMyToken(that.data.pid);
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
    if (this.data.shared || this.data.isOwner || !this.data.pid) return;
    var api = require('../../utils/api.js');
    if (!api.isSyncOn()) return;
    if (this.data.shareToken || this._sharePending) return;
    // 本机没这条档案（被删了、换设备还没同步下来）就不去申请：
    // 服务端对未知 pid 直接 400，白撞限流，用户那边一点反馈都没有。
    if (!getApp().getProject(this.data.pid)) return;
    var that = this;
    this._sharePending = true;
    api.createShare(this.data.pid).then(function (r) {
      that._sharePending = false;
      if (r && r.share) {
        that.setData({ shareToken: r.share });
        shareUtil.saveMyToken(that.data.pid, r.share, r.expires || 0);
      }
    }, function () {
      that._sharePending = false;
    });
  },

  onShareAppMessage() {
    var comp = this.data.company || getApp().getCompany();
    // 标题会出现在聊天列表与朋友圈，不带客户称呼，与施工页同口径
    var title = comp.brand + ' · 你的量房报价与装修方案';
    var api = require('../../utils/api.js');
    // 业主打开的是别人的方案，不给转发（避免业主把链接扩散出去）
    if (this.data.shared || this.data.isOwner) {
      return { title: title, path: '/pages/index/index', imageUrl: shareUtil.COVER };
    }
    if (!api.isSyncOn() || !this.data.pid) {
      wx.showToast({ title: '请先开启云同步再分享', icon: 'none' });
      return { title: title, path: '/pages/index/index', imageUrl: shareUtil.COVER };
    }
    if (this.data.shareToken) {
      return { title: title, path: this.sharePath(this.data.shareToken), imageUrl: shareUtil.COVER };
    }
    // 档案已从本机删掉时令牌永远准备不好，说清原因，别让人对着「再点一次」白点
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

  // ===== 业主表态：确认报价 / 提出疑问 =====
  // 免登录提交，凭分享令牌；令牌失效要给出可行动的提示，而不是静默失败。

  confirmQuote() {
    var that = this;
    if (!this.data.shareToken) {
      wx.showToast({ title: '链接无效，无法提交', icon: 'none' });
      return;
    }
    wx.showModal({
      title: '确认这个报价',
      content: '确认后师傅会收到你的回复，并尽快与你联系。',
      confirmText: '确认',
      success(res) {
        if (res.confirm) that.sendFeedback('confirm', '');
      }
    });
  },

  askQuestion() {
    var that = this;
    if (!this.data.shareToken) {
      wx.showToast({ title: '链接无效，无法提交', icon: 'none' });
      return;
    }
    wx.showModal({
      title: '我对方案有疑问',
      placeholderText: '例如：阳台能不能不包？工期能否再短些？',
      editable: true,
      confirmText: '发送',
      success(res) {
        if (!res.confirm) return;
        var text = String(res.content || '').trim();
        // 空疑问师傅没法跟进，服务端也会拒，这里先拦一次省一次往返
        if (!text) {
          wx.showToast({ title: '请简单写一下你的疑问', icon: 'none' });
          return;
        }
        that.sendFeedback('question', text);
      }
    });
  },

  sendFeedback(kind, text) {
    var that = this;
    var api = require('../../utils/api.js');
    wx.showLoading({ title: '提交中...', mask: true });
    api.submitFeedback(this.data.shareToken, kind, text).then(function () {
      wx.hideLoading();
      var fb = { kind: kind, text: text || '', at: Date.now() };
      shareUtil.saveMyFeedback(that.data.pid, fb);
      that.setData({ myFeedback: fb });
      wx.showToast({
        title: kind === 'confirm' ? '已确认，师傅会联系你' : '已发送，师傅会回复你',
        icon: 'success'
      });
    }, function (e) {
      wx.hideLoading();
      var msg = (e && e.message) || '提交失败，请稍后重试';
      if (e && e.code === 'share-401') {
        msg = '链接已失效，请联系师傅重新分享';
        shareUtil.dropSharedAccess(that.data.pid, that.data.shareToken);
        that.setData({ p: null, missing: true, shareToken: '', shareError: msg, previewSync: null });
      }
      wx.showToast({ title: msg, icon: 'none' });
    });
  },

  // ===== 师傅侧：查看业主反馈 =====

  loadFeedback() {
    if (this.data.isOwner || !this.data.pid) return;
    var that = this;
    require('../../utils/api.js').listFeedback(this.data.pid).then(function (r) {
      var list = r.list || [];
      var unread = 0;
      var view = list.slice(0, 5).map(function (f) {
        if (!f.read) unread++;
        return {
          id: f.id,
          kindText: f.kind === 'confirm' ? '确认报价' : '提出疑问',
          text: f.text || '',
          time: timeUtil.formatDateTime(new Date((f.at || 0) * 1000).toISOString()),
          read: !!f.read
        };
      });
      that.setData({ feedbacks: view, fbUnread: unread });
    }, function () { /* 业主反馈取不到就不显示，不影响量房报价 */ });
  },

  markFeedbackRead() {
    var that = this;
    require('../../utils/api.js').readFeedback(this.data.pid).then(function () {
      var list = that.data.feedbacks.map(function (f) { f.read = true; return f; });
      that.setData({ feedbacks: list, fbUnread: 0 });
    });
  },

  // 业主侧闭环：直接拨师傅电话。没留电话就明说，不做假动作。
  callMaster() {
    var comp = this.data.company;
    var phone = comp && comp.phone ? String(comp.phone).replace(/[^\d]/g, '') : '';
    if (!phone) {
      wx.showToast({
        title: this.data.shared ? '师傅还没在方案里留电话，可直接在微信里联系他' : '还没配置公司电话，去「我的 → 公司信息」填写',
        icon: 'none'
      });
      return;
    }
    wx.makePhoneCall({ phoneNumber: phone, fail: function () { /* 用户取消拨号，不用提示 */ } });
  },

  goHistory() {
    // 业主没有「项目列表」，回自己的工地列表；
    // 走 history 会被全局守卫拦掉（那里是师傅的全部客户档案）
    var back = this.data.isOwner ? '/pages/sites/sites' : '/pages/history/history';
    wx.navigateBack({
      fail: function () { wx.reLaunch({ url: back }); }
    });
  },

  exportProject() {
    var p = this.data.p;
    if (!p) return;
    var backup = require('../../utils/backup.js');
    wx.showModal({
      title: '导出单个项目',
      content: '备份包含客户姓名、电话、地址和照片引用，请只发给自己或可信的人。',
      confirmText: '导出',
      success(res) {
        if (!res.confirm) return;
        wx.showLoading({ title: '生成备份...', mask: true });
        backup.exportProjects([p], (p.name || '装修项目') + '备份', function (r) {
          wx.hideLoading();
          if (r.ok) wx.showToast({ title: '备份已发送', icon: 'success' });
          else wx.showToast({ title: r.msg || '导出失败', icon: 'none' });
        });
      }
    });
  },

  copyAll() {
    wx.vibrateShort({ type: 'light' });
    var p = this.data.p;
    if (!p) return;
    var qv = this.data.quoteView;
    var comp = getApp().getCompany();
    var lines = ['【' + (p.name || '装修项目') + ' · 全套记录】', ''];
    lines.push('地址：' + (p.addr || '未填'));
    lines.push('时间：' + p.date + ' ' + p.time + ' · ' + (p.layout || ''));
    lines.push('量房：' + (p.rooms ? p.rooms.length : 0) + '间 · 地面' + p.sumFloor + '㎡ · 计价墙面' + this.data.wallSum + '㎡');
    lines.push('');
    if (qv) {
      lines.push('【报价】' + (p.quote.summary || ''));
      lines.push(qv.mainLabel + '：' + qv.mainRange);
      if (qv.subRange) lines.push(qv.subLabel + '：' + qv.subRange);
      if (p.quote.duration) lines.push('工期预估：' + p.quote.duration);
      lines.push('');
      if (p.quote.detailRows && p.quote.detailRows.length) {
        lines.push('费用构成：');
        p.quote.detailRows.forEach(function (r) {
          lines.push('· ' + (r.n || '') + '：' + (r.v || ''));
        });
        lines.push('');
      }
    }
    if (this.data.hasMaterial) {
      lines.push('【材料清单】' + (p.material.summary || ''));
      p.material.groups.forEach(function (g) {
        lines.push((g.title || g.name || '材料') + '：');
        (g.items || []).forEach(function (it) {
          lines.push('· ' + (it.name || it.n || '') + '：' + (it.num || it.v || '') + (it.unit ? ' ' + it.unit : ''));
        });
      });
      lines.push('');
    }
    lines.push('');
    lines.push('—— ' + comp.brand + (comp.phone ? ' · 量房咨询 ' + comp.phone : ''));
    wx.setClipboardData({
      data: lines.join('\n'),
      success() { wx.showToast({ title: '已复制全套记录', icon: 'success' }); }
    });
  }
})
