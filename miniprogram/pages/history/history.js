var NODE_KEYS = require('../../utils/common.js').NODE_KEYS;

// 列表上要说人话：12 万别说成 120000，不到 1 万别说成 0.3 万。
function fmtWan(n) {
  if (n < 10000) return String(Math.round(n)) + '元';
  return (Math.round(n / 1000) / 10).toFixed(1).replace(/\.0$/, '') + '万';
}

// 没报价时返回空串而不是「0万」：后者会让人以为这单报价是零。
function quoteText(qa) {
  var l = Number(qa && qa.l) || 0;
  var h = Number(qa && qa.h) || 0;
  var lo = l || h;
  var hi = h || l;
  if (!lo) return '';
  return hi > lo ? fmtWan(lo) + ' ~ ' + fmtWan(hi) : fmtWan(lo);
}

function hasConstructionPhotos(cons) {
  if (!cons) return false;
  for (var i = 0; i < NODE_KEYS.length; i++) {
    var arr = cons[NODE_KEYS[i]];
    if (arr && arr.length) return true;
  }
  return false;
}

Page({
  data: { list: [], keyword: '', sort: 'recent', undoVisible: false, undoName: '', undoCount: 0 },

  onLoad() {
    // 待提交的删除队列。删除后数据仍留在本机 storage，只是从视图里隐藏，
    // 所以撤销是零成本完整恢复；真正落删只发生在 commitPending。
    this._pendings = [];
    this._undoTimer = null;
  },

  onShow() {
    // 这一页是师傅的全部客户档案（姓名/电话/地址），业主看到就等于信息泄露。
    if (getApp().guardOwnerPage()) return;
    this.refreshList();
    // 从后台或其他页面回来：续上还没提交的删除窗口
    if (this._pendings && this._pendings.length) this._armTimer();
  },

  onPullDownRefresh() {
    this.refreshList();
    wx.stopPullDownRefresh();
  },

  refreshList() {
    var hidden = this._pendings || [];
    var priceUtil = require('../../utils/price.js');
    var all = getApp().migrateProjects().filter(function (p) {
      for (var i = 0; i < hidden.length; i++) {
        if (hidden[i].pid === p.pid) return false;
      }
      return true;
    }).map(function (p) {
      var rooms = p.rooms || [];
      var incomplete = rooms.filter(function (r) { return r.valid === false || r.incomplete; }).length;
      var quote = p.quote || {};
      var qa = priceUtil.parseAmount(quote.mainRange || quote.fullRange || quote.halfRange || '');
      // 只给视图需要的字段，不再把整棵项目树（含照片、施工记录）塞进 setData
      return {
        pid: p.pid, name: p.name, addr: p.addr, phone: String(p.phone || ''),
        date: p.date, time: p.time,
        sumFloor: p.sumFloor,
        roomCount: rooms.length, incompleteRooms: incomplete,
        measureComplete: rooms.length > 0 && incomplete === 0,
        hasQuote: !!(p.quote && (p.quote.mainRange || p.quote.fullRange || p.quote.halfRange)),
        // 排序按报价排，卡片上却看不见金额，等于让人盲排；直接给可读区间
        quoteText: quoteText(qa),
        hasMaterial: !!(p.material && p.material.groups && p.material.groups.length),
        hasConstruction: hasConstructionPhotos(p.construction),
        // 排序用：面积、报价中值、最近更新时间（老项目没有 updatedAt 就退回录入时间）
        areaNum: parseFloat(p.sumFloor) || 0,
        quoteNum: qa.h || qa.l || 0,
        updatedNum: Date.parse(p.updatedAt) || Date.parse((p.date || '') + 'T' + (p.time || '00:00')) || 0
      };
    });
    this._all = all;
    this.applyFilter();
  },

  // 搜索与排序都在本地做：项目档案本来就在本机，没必要请求服务端
  applyFilter() {
    var kw = String(this.data.keyword || '').trim().toLowerCase();
    var list = (this._all || []).filter(function (it) {
      if (!kw) return true;
      var fields = [it.name, it.addr, it.phone];
      for (var i = 0; i < fields.length; i++) {
        if (String(fields[i] || '').toLowerCase().indexOf(kw) >= 0) return true;
      }
      return false;
    });
    var sort = this.data.sort;
    list.sort(function (a, b) {
      if (sort === 'area') return b.areaNum - a.areaNum;
      if (sort === 'quote') return b.quoteNum - a.quoteNum;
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

  openProject(e) {
    wx.navigateTo({ url: '/pages/project/project?pid=' + e.currentTarget.dataset.pid });
  },

  // 列表里就能直接拨号：号码在这一页看得见却要挨个点开项目找，是白点
  callPhone(e) {
    var phone = String(e.currentTarget.dataset.phone || '');
    if (!phone) {
      wx.showToast({ title: '这个项目还没留电话', icon: 'none' });
      return;
    }
    wx.vibrateShort({ type: 'light' });
    wx.makePhoneCall({ phoneNumber: phone });
  },

  // 删除是破坏操作，收进「更多」菜单，避免每张卡片常驻红色删除入口
  openMore(e) {
    var pid = e.currentTarget.dataset.pid;
    var that = this;
    wx.showActionSheet({
      itemList: ['打开项目', '删除项目'],
      success(res) {
        if (res.tapIndex === 0) that.openProject({ currentTarget: { dataset: { pid: pid } } });
        else if (res.tapIndex === 1) that.delByPid(pid);
      },
      fail() { /* 用户取消，不算错误 */ }
    });
  },

  delByPid(pid) {
    var that = this;
    wx.showModal({
      title: '删除项目',
      content: '确认删除该项目？量房、报价、材料、照片记录将一并清除。删除后 30 秒内可撤销。',
      success(res) {
        if (!res.confirm) return;
        var p = getApp().getProject(pid);
        if (!p) return;
        // 关键修复：不再手动改 project-list，也不再一进来就 commitPending。
        // 原写法会让「删 A 后 5 秒内再删 B」直接把 A 的撤销窗口关掉，
        // 且手动移除列表后再走 deleteProject 会造成状态不一致。
        that._pendings.push({ pid: pid, project: p, name: p.name || '该项目' });
        that._armTimer();
        that.refreshList();
      }
    });
  },

  _undoName() {
    if (!this._pendings.length) return '';
    if (this._pendings.length === 1) return this._pendings[0].name;
    return this._pendings[0].name + ' 等 ' + this._pendings.length + ' 项';
  },

  _armTimer() {
    if (this._undoTimer) clearTimeout(this._undoTimer);
    var that = this;
    this._undoTimer = setTimeout(function () {
      that._undoTimer = null;
      that.commitPending();
    }, 30000);
    this.setData({
      undoVisible: true,
      undoName: this._undoName(),
      undoCount: this._pendings.length
    });
  },

  undoDelete() {
    if (!this._pendings.length) return;
    if (this._undoTimer) { clearTimeout(this._undoTimer); this._undoTimer = null; }
    // 数据从头到尾没被真删过，清空队列就是完整恢复
    this._pendings = [];
    this.refreshList();
    this.setData({ undoVisible: false, undoName: '', undoCount: 0 });
    wx.showToast({ title: '已恢复', icon: 'success' });
  },

  commitPending() {
    if (this._undoTimer) { clearTimeout(this._undoTimer); this._undoTimer = null; }
    var pendings = this._pendings || [];
    this._pendings = [];
    if (!pendings.length) return;
    var app = getApp();
    pendings.forEach(function (it) {
      app.deleteProject(it.pid, it.project);
    });
    this.setData({ undoVisible: false, undoName: '', undoCount: 0 });
  },

  // 切后台不再立即落删 —— 否则一个电话进来撤销机会就没了
  onHide() { /* 有意留空：删除窗口留给 onUnload 或定时器提交 */ },

  // 页面销毁才真正提交删除
  onUnload() {
    this.commitPending();
  },

  // 空状态引导：去量房建档
  goMeasure() {
    wx.switchTab({ url: '/pages/index/index' });
  },

  // 历史列表含客户档案，转发只给首页
  onShareAppMessage() {
    return require('../../utils/share.js').appCard();
  }
})
