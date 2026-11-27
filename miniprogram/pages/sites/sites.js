var common = require('../../utils/common.js');
var NODE_KEYS = common.NODE_KEYS;
var nodeDone = common.nodeDone;
var timeUtil = require('../../utils/time.js');
var photoUtil = require('../../utils/photo.js');
var shareUtil = require('../../utils/share.js');

Page({
  data: { list: [], isOwner: false, keyword: '', sort: 'recent' },

  onShow() {
    // 统一走全局判定：既认「我的」里切换的业主身份，也认分享链接建立的会话。
    // 原来只读 user-role，业主从分享链接进来后点「我的工地」会看到师傅的全部档案。
    var isOwner = getApp().isOwnerMode();

    var raw;
    if (isOwner) {
      // 业主视角只列出师傅分享给自己的工地。
      // 原先无论什么身份都读 project-list，师傅切到「业主」演示时会看到全部客户档案。
      try { raw = (wx.getStorageSync('shared-projects') || []).slice(); } catch (e) { raw = []; }
    } else {
      raw = getApp().migrateProjects().slice();
    }

    var list = raw.map(function (p) {
      var cons = p.construction || {};
      var consMeta = p.constructionMeta || {};
      var photoCount = 0;
      var cover = '';
      var coverLocal = '';
      var nodes = {};
      var doneCount = 0;
      NODE_KEYS.forEach(function (k) {
        var arr = cons[k] || [];
        nodes[k] = nodeDone(p, k);
        if (nodes[k]) doneCount++;
        if (arr.length) {
          photoCount += arr.length;
          cover = arr[arr.length - 1]; // 最近节点的最新一张作为封面
          var m = (consMeta[k] || {})[cover];
          coverLocal = (m && m.local) || '';
        }
      });
      // 施工状态：竣工节点已标记完成=竣工；开过工（照片或标记）=施工中；否则待开工
      var started = photoCount > 0;
      NODE_KEYS.forEach(function (k) { if (nodes[k]) started = true; });
      var status = '待开工';
      if (nodes.finish) status = '竣工';
      else if (started) status = '施工中';
      return {
        pid: p.pid, name: p.name, addr: p.addr,
        cons: cons, nodes: nodes, photoCount: photoCount, doneCount: doneCount, status: status,
        cover: cover,
        coverSrc: photoUtil.pickSrc(cover, { local: coverLocal }),
        coverLocal: coverLocal,
        coverFallback: false,
        // 排序用：更新时间取不到就退回建档日期，避免老工地一律按 0 排到最后
        updatedNum: timeUtil.parseTime(p.updatedAt || p.date) || 0,
        lastUp: timeUtil.formatDateTime(p.updatedAt) || (p.date || '')
      };
    });
    this._all = list;
    this.setData({ isOwner: isOwner });
    this.applyFilter();
    if (isOwner) this.verifyAccess();
  },

  // 搜索与排序都只在本地做：工地档案本来就在本机，
  // 与客户档案页同一套口径，师傅在两页间的肌肉记忆不用切换。
  applyFilter() {
    var kw = String(this.data.keyword || '').trim().toLowerCase();
    var sort = this.data.sort;
    var list = (this._all || []).filter(function (it) {
      if (!kw) return true;
      var fields = [it.name, it.addr];
      for (var i = 0; i < fields.length; i++) {
        if (String(fields[i] || '').toLowerCase().indexOf(kw) >= 0) return true;
      }
      return false;
    });
    list.sort(function (a, b) {
      if (sort === 'photo') return b.photoCount - a.photoCount || b.updatedNum - a.updatedNum;
      if (sort === 'node') return b.doneCount - a.doneCount || b.updatedNum - a.updatedNum;
      return b.updatedNum - a.updatedNum;
    });
    this.setData({ list: list });
  },

  onSearch(e) {
    this.setData({ keyword: e.detail.value });
    this.applyFilter();
  },

  clearSearch() {
    this.setData({ keyword: '' });
    this.applyFilter();
  },

  setSort(e) {
    var v = e.currentTarget.dataset.v;
    if (v === this.data.sort) return;
    wx.vibrateShort({ type: 'light' });
    this.setData({ sort: v });
    this.applyFilter();
  },

  // 师傅撤销分享后，只逛列表的业主也要立刻看不到。
  // 复核完若有变化就重渲染；此时节流已生效，不会再触发一轮。
  verifyAccess(force) {
    var that = this;
    shareUtil.verifySharedAccess(force).then(function (r) {
      if (!r || !r.changed) return;
      if (r.removed.length) {
        wx.showToast({ title: '有工地已被师傅收回分享', icon: 'none' });
      }
      that.onShow();
    });
  },

  onPullDownRefresh() {
    this.onShow();
    if (this.data.isOwner) this.verifyAccess(true);
    wx.stopPullDownRefresh();
  },

  // 封面加载失败只兜底一次：云图挂了换本地副本，本地副本被清换回云图，
  // 再失败就收起封面，避免两个源来回重试死循环
  onCoverError(e) {
    var pid = e.currentTarget.dataset.pid;
    var list = this.data.list;
    for (var i = 0; i < list.length; i++) {
      var it = list[i];
      if (it.pid !== pid) continue;
      var patch = {};
      var alt = it.coverSrc === it.cover ? it.coverLocal : it.cover;
      if (!it.coverFallback && alt && alt !== it.coverSrc) {
        patch['list[' + i + '].coverSrc'] = alt;
        patch['list[' + i + '].coverFallback'] = true;
      } else {
        patch['list[' + i + '].coverSrc'] = '';
      }
      this.setData(patch);
      return;
    }
  },

  openSite(e) {
    var pid = e.currentTarget.dataset.pid;
    // 业主视角先落到完整档案页（量房 + 报价 + 施工一处看全），
    // 施工留档从那里再进；与师傅分享过来的落地页保持一致。
    if (this.data.isOwner) {
      var url = '/pages/project/project?pid=' + encodeURIComponent(pid) + '&view=owner&shared=1';
      var tk = require('../../utils/share.js').getShareToken(pid);
      if (tk) url += '&share=' + encodeURIComponent(tk);
      wx.navigateTo({ url: url });
      return;
    }
    wx.navigateTo({ url: '/pages/construction/construction?pid=' + pid });
  },

  goMeasure() {
    wx.vibrateShort({ type: 'light' });
    wx.navigateTo({ url: '/pages/measure/measure' });
  },

  // 工地列表是业主视角，转发只给首页，不把其他人的项目带出去
  onShareAppMessage() {
    return require('../../utils/share.js').appCard();
  }
})
