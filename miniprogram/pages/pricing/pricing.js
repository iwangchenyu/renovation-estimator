var priceUtil = require('../../utils/price.js');
var localPlan = require('../../utils/local-plan.js');
var matPrice = require('../../utils/mat-price.js');
var waterPrice = require('../../utils/water-price.js');
var api = require('../../utils/api.js');
var xlsx = require('../../utils/xlsx.js');
var quoteTpl = require('../../utils/quote-template.js');
var priceSheet = require('../../utils/price-sheet.js');
var companySettings = require('../../utils/company-settings.js');
var keepRules = require('../../utils/keep-rules.js');

var FIELDS = [
  { key: 'grade_factor', g: 'eco', label: '经济系数' },
  { key: 'grade_factor', g: 'mid', label: '中档系数' },
  { key: 'grade_factor', g: 'lux', label: '高端系数' },
  { key: 'full_ratio', label: '全包系数' },
  { key: 'old_surcharge', label: '旧房上浮' },
  { key: 'mgmt_fee', label: '管理费' }
];

function fmt(n) {
  return Number(n).toFixed(2);
}

// 卡片登记表：折叠头、摘要行与吸底条的「去保存」都按这张表找去处。
// item（公司单项价）没有未保存态——改价是即时写的，所以不进 DIRTY_KEYS。
var CARDS = [
  { k: 'coef', name: '计算系数' },
  { k: 'keep', name: '默认报价方案' },
  { k: 'item', name: '公司单项价' },
  { k: 'plan', name: '局部翻新单价' },
  { k: 'mat', name: '主材与设备默认单价' },
  { k: 'wall', name: '壁布单价' },
  { k: 'water', name: '水电改造起步价' }
];
var DIRTY_KEYS = { coef: 'coefDirty', wall: 'wallDirty', keep: 'keepDirty', plan: 'planDirty', mat: 'matDirty', water: 'waterDirty' };
// 壁布是主材卡里的一个分组，没有自己的折叠态：跳过去要展开主材卡，再滚到分组锚点
var CARD_OF = { wall: 'mat' };

// 本机价目的「已保存」快照：用户改完又改回原值不算有改动，
// 不然离开时一直拦人。
function snapPlan(rows) {
  var o = {};
  rows.forEach(function (r) { o[r.k] = [Number(r.wl), Number(r.wh)]; });
  return o;
}

function planDirtyOf(rows, snap) {
  if (!snap) return false;
  for (var i = 0; i < rows.length; i++) {
    var s = snap[rows[i].k] || [];
    if (Number(rows[i].wl) !== s[0] || Number(rows[i].wh) !== s[1]) return true;
  }
  return false;
}

function snapVal(rows, field) {
  var o = {};
  rows.forEach(function (r) { o[r.k] = Number(r[field]); });
  return o;
}

function valDirtyOf(rows, snap, field) {
  if (!snap) return false;
  for (var i = 0; i < rows.length; i++) {
    if (Number(rows[i][field]) !== snap[rows[i].k]) return true;
  }
  return false;
}

// 默认方案的勾选集比对：勾掉再勾回来就不是改动。
// 用集合而不是数量，避免「换了一个项目」被数量相同糊过去。
function keepDirtyOf(keep, base) {
  var k = keep || {};
  var b = base || {};
  if (!base) return Object.keys(k).some(function (id) { return Object.keys(k[id] || {}).length > 0; });
  var ids = {};
  Object.keys(k).forEach(function (id) { ids[id] = 1; });
  Object.keys(b).forEach(function (id) { ids[id] = 1; });
  return Object.keys(ids).some(function (id) {
    var a = Object.keys(k[id] || {}).sort().join('|');
    var z = Object.keys(b[id] || {}).sort().join('|');
    return a !== z;
  });
}

function cloneKeep(keep) {
  var o = {};
  Object.keys(keep || {}).forEach(function (id) { o[id] = Object.assign({}, keep[id]); });
  return o;
}

Page({
  data: {
    pv: priceUtil.PRICE_VERSION,
    rows: [],
    isAdmin: false,
    syncBound: false,
    source: '本地默认',
    cloudText: '未开启',
    busy: false,
    canEdit: false,
    // 公司级单价（局部翻新/主材/水电起步价）：未开通云同步时按本地身份判断，
    // 开通后只有公司管理员能改，其余成员只读。
    canEditUnit: false,
    companyBound: false,
    coefDirty: false,
    planRows: [],
    planSource: '默认价目',
    planDirty: false,
    matRows: [],
    matSource: '默认价目',
    matDirty: false,
    waterStart: { price: '', points: '' },
    waterStartSource: '默认价目',
    waterDirty: false,
    // 8 张卡平铺实测 24.2 屏，改成摘要行 + 折叠头：默认只摊开主任务「计算系数」
    openCards: { coef: true, keep: false, item: false, plan: false, mat: false, water: false },
    coefSum: '', wallSum: '', keepSum: '', itemSum: '', planSum: '', matSum: '', waterSum: '',
    // 吸底条从「只报系数」升级成「全页未保存总览」：其余 5 块的脏原先只在卡片右上角小字
    dirtyCount: 0, dirtyItems: [],
    cloudError: false,
    // 公司级单价的读取状态：失败与「你没权限」必须长得不一样
    unitState: 'local', unitNotice: '', unitRetry: false, unitAdmin: false,
    // 本机改动与云端的差额：未上传几条 / 刚被自动补传过几条
    cloudNotice: '', cloudRetry: false,
    // 壁布单价：云端统一配置，普通用户只读回显
    wallVal: String(priceUtil.WALLCLOTH_PRICE),
    wallSource: '默认价目',
    wallDirty: false,
    // 默认方案编辑器（仅 admin 可读可写，数据来自服务端价目表）
    rooms: [], roomCats: [], catChips: [], roomCounts: {},
    activeRoomId: 0, activeCatId: 0, keepQuery: '',
    keepLoaded: false, keepError: '', keepDirty: false, keepTotal: 0, keepSaving: false,
    keepHelpOpen: false, keepSelLabel: '全选', keepClearLabel: '清空',
    // 公司单项价（仅 admin）：全局价 + 本公司覆盖价
    itemRows: [], itemCats: [], itemCat: '', itemQuery: '',
    itemLoaded: false, itemError: '', itemCustomCount: 0, itemSaving: false
  },

  onLoad() {
    if (getApp().guardOwnerPage()) return;
    this._enterAt = Date.now();
    var role = wx.getStorageSync('user-role') || 'company';
    this.setData({ canEdit: role !== 'owner', canEditUnit: role !== 'owner', syncBound: api.isBound() });
    this.render(this.baseConfig(), '本地默认');
    this.renderPlan();
    this.renderMat();
    this.renderWaterStart();
    // 已绑定云同步就主动读一次：否则页面一直显示「本地默认」，
    // 与线上实际系数不一致，用户以为改这里就能改线上。
    if (api.isBound()) this.loadCloud();
    this.refreshCloudTip();
    this.loadCompanySettings();
  },

  // pull() 会替用户把本机配置补传给云端（同事那边跟着变），这行必须看得见、也能重试。
  refreshCloudTip() {
    var n = companySettings.pendingCount();
    if (n) {
      this.setData({ cloudNotice: '本机有 ' + n + ' 项公司配置未上传，同事那边还是旧值', cloudRetry: true });
      return;
    }
    var up = companySettings.lastUpload();
    if (up.at && up.at >= (this._enterAt || 0)) {
      this.setData({ cloudNotice: '刚自动补传了 ' + up.n + ' 项公司配置，全公司生效', cloudRetry: false });
      return;
    }
    this.setData({ cloudNotice: '', cloudRetry: false });
  },

  retryCloud() {
    var that = this;
    companySettings.flushPending().then(function (n) {
      var left = companySettings.pendingCount();
      wx.showToast({
        title: left ? ('仍有 ' + left + ' 项没传上去，检查网络后再试') : (n ? '已上传 ' + n + ' 项' : '没有待上传的改动'),
        icon: 'none'
      });
      that.refreshCloudTip();
    });
  },

  // 公司级单价随公司下发：先拉到最新配置，再决定能不能编辑。
  // 拉失败与「你不是管理员」必须分开：前者该重试，后者重试也没用。
  loadCompanySettings() {
    if (!api.isBound()) {
      this.setData({
        companyBound: false, canEditUnit: this.data.canEdit, unitState: 'local',
        unitAdmin: false, unitRetry: false, unitNotice: ''
      });
      this.renderPlan();
      this.renderMat();
      this.renderWaterStart();
      return;
    }
    var that = this;
    this.setData({ companyBound: true, canEditUnit: false, unitState: 'loading', unitRetry: false, unitNotice: '' });
    companySettings.pull(true).then(function () {
      var admin = !!(that.data.canEdit && companySettings.isAdmin());
      that.setData({
        canEditUnit: admin, unitState: 'ok', unitAdmin: admin, unitRetry: false,
        unitNotice: admin ? '' : '单价由公司管理员维护，这个账号只能查看；改价要找管理员开通。'
      });
      that.renderPlan();
      that.renderMat();
      that.renderWaterStart();
      that.refreshCloudTip();
    }, function () {
      // 失败时显示的是本机已存的价，能改但要提示可能不是公司最新的一套
      that.setData({
        canEditUnit: that.data.canEdit, unitState: 'error', unitAdmin: false, unitRetry: true,
        unitNotice: '公司单价配置读取失败，现在显示的是这台手机已存的价。'
      });
      that.renderPlan();
      that.renderMat();
      that.renderWaterStart();
    });
  },

  // 从同步页返回后刷新绑定状态，并补读一次云端系数
  onShow() {
    var bound = api.isBound();
    if (bound === this.data.syncBound) {
      // 绑定态没变也要补拉一次公司配置：权限与单价可能在「公司信息 / 团队」页被改过。
      // 有未保存改动时不拉，否则 renderPlan 会把用户刚填的输入覆盖掉。
      if (bound && !this.hasDirty()) this.loadCompanySettings();
      return;
    }
    this.setData({ syncBound: bound });
    if (bound) {
      this.loadCloud();
      this.loadCompanySettings();
      return;
    }
    // 关闭云同步后回到本地默认口径，避免页面还挂着上次读到的云端值
    this.setData({
      isAdmin: false, cloudText: '未开启', keepLoaded: false, keepDirty: false, keepError: '',
      itemLoaded: false, itemError: '', itemRows: [], itemCats: [], itemCat: '', itemQuery: '',
      itemCustomCount: 0, companyBound: false, canEditUnit: this.data.canEdit,
      wallVal: String(priceUtil.WALLCLOTH_PRICE), wallSource: '未开启云同步', wallDirty: false
    });
    this.render(this.baseConfig(), '本地默认');
  },

  onUnload() {
    if (wx.disableAlertBeforeUnload) wx.disableAlertBeforeUnload();
  },

  // 系数、默认方案与四块单价都是手动点保存才落盘，任何一块有改动都要拦一下返回
  syncLeaveGuard() {
    var dirty = this.hasDirty();
    this.syncDirtyBar();
    if (!wx.enableAlertBeforeUnload) return;
    if (dirty === this._leaveGuarded) return;
    this._leaveGuarded = dirty;
    if (dirty) wx.enableAlertBeforeUnload({ message: '有改动还没保存，离开后将丢失。' });
    else wx.disableAlertBeforeUnload();
  },

  hasDirty() {
    var d = this.data;
    return !!(d.coefDirty || d.keepDirty || d.planDirty || d.matDirty || d.waterDirty || d.wallDirty);
  },

  // 吸底条要报得出「几处、是哪几处」：滚离卡片后右上角那行小字就看不见了
  syncDirtyBar() {
    var d = this.data;
    var items = [];
    CARDS.forEach(function (c) { if (d[DIRTY_KEYS[c.k]]) items.push({ k: c.k, name: c.name }); });
    var snap = items.map(function (x) { return x.k; }).join(',');
    if (snap === this._barSnap) return;
    this._barSnap = snap;
    this.setData({ dirtyCount: items.length, dirtyItems: items });
  },

  toggleCard(e) {
    var k = String((e && e.currentTarget && e.currentTarget.dataset.k) || '');
    if (!k) return;
    var open = Object.assign({}, this.data.openCards);
    open[k] = !open[k];
    this.setData({ openCards: open });
  },

  // 从吸底条跳到那块卡：先展开再滚过去，折叠态下光滚过去也看不见内容
  goDirty(e) {
    var k = String((e && e.currentTarget && e.currentTarget.dataset.k) || '');
    if (!k) return;
    var open = Object.assign({}, this.data.openCards);
    open[CARD_OF[k] || k] = true;
    this.setData({ openCards: open });
    this.scrollToCard(k);
  },

  scrollToCard(k) {
    var that = this;
    if (!wx.createSelectorQuery || !wx.pageScrollTo) return;
    wx.createSelectorQuery().in(this).select('#c-' + k).boundingClientRect(function (rect) {
      if (!rect) return;
      wx.pageScrollTo({ scrollTop: Math.max(0, (that._scrollTop || 0) + rect.top - 16), duration: 200 });
    }).exec();
  },

  onPageScroll(e) {
    this._scrollTop = (e && e.scrollTop) || 0;
  },

  goSync() {
    wx.navigateTo({ url: '/pages/sync/sync' });
  },

  // 局部翻新单价：默认值在 utils/local-plan.js，改后存本机，报价页按修改后的价目计算
  renderPlan() {
    var P = localPlan.getPlan();
    var rows = localPlan.ORDER.map(function (k) {
      var it = P[k];
      var def = localPlan.DEFAULT_PLAN[k];
      return {
        k: k, label: it.label, unit: it.unit || '㎡',
        wl: it.wl, wh: it.wh,
        edited: it.wl !== def.wl || it.wh !== def.wh
      };
    });
    this._planSnap = snapPlan(rows);
    this.setData({
      planRows: rows,
      planSource: localPlan.hasOverride() ? (this.data.companyBound ? '公司自定义' : '本机自定义') : '默认价目',
      planDirty: false,
      planSum: this.countSum(rows, '类单价')
    });
    this.syncLeaveGuard();
  },

  // 折叠态的摘要：把「改了几项」摆出来，师傅不用展开就知道这块现在的口径动过没有
  countSum(rows, noun) {
    var list = rows || [];
    var edited = list.filter(function (r) { return r.edited; }).length;
    return list.length + ' ' + noun + (edited ? '，已改 ' + edited + ' 项' : '，都是默认价');
  },

  onPlanInput(e) {
    if (!this.data.canEditUnit) return;
    var i = Number(e.currentTarget.dataset.i);
    var f = e.currentTarget.dataset.f;
    var rows = this.data.planRows.slice();
    if (!rows[i] || (f !== 'wl' && f !== 'wh')) return;
    var next = Object.assign({}, rows[i]);
    next[f] = e.detail.value;
    rows[i] = next;
    var dirty = planDirtyOf(rows, this._planSnap);
    this.setData({ planRows: rows, planDirty: dirty });
    this.syncLeaveGuard();
  },

  savePlan() {
    if (!this.data.canEditUnit) {
      wx.showToast({ title: api.isBound() ? '公司单价由管理员维护' : '当前身份不能改价', icon: 'none' });
      return;
    }
    var rows = this.data.planRows;
    for (var i = 0; i < rows.length; i++) {
      var l = Number(rows[i].wl);
      var h = Number(rows[i].wh);
      if (!isFinite(l) || !isFinite(h) || l <= 0 || h <= 0) {
        wx.showToast({ title: rows[i].label + '单价需大于 0', icon: 'none' });
        return;
      }
      if (h < l) {
        wx.showToast({ title: rows[i].label + '上限低于下限', icon: 'none' });
        return;
      }
    }
    rows.forEach(function (r) {
      localPlan.setPrices(r.k, { wl: Number(r.wl), wh: Number(r.wh) });
    });
    companySettings.pushKeyReport('local_plan');
    this.renderPlan();
    wx.showToast({ title: this.scopeToast(true), icon: 'none' });
  },

  // 「已保存」三个字说不清影响到谁：云端进客户报价，公司内同事能拿到，本机只有自己
  scopeToast(isUnit) {
    if (!isUnit) return '已保存到云端，之后的新报价生效';
    return this.data.companyBound ? '已同步给同事，之后的新报价生效' : '已保存在本机，只有这台手机的报价会变';
  },

  resetPlan() {
    if (!this.data.canEditUnit) return;
    var that = this;
    wx.showModal({
      title: '恢复默认价目',
      content: '局部翻新所有单价都会回到默认值。',
      success: function (res) {
        if (!res.confirm) return;
        localPlan.reset();
        companySettings.pushKeyReport('local_plan', true);
        that.renderPlan();
        wx.showToast({ title: '已恢复默认价目', icon: 'none' });
      }
    });
  },

  // 主材与设备默认单价：量房/报价卡里没手填价时按这里的价起算，现场仍可按项目改。
  // 与局部翻新单价同一套「默认值 + 本机覆盖」，不写进项目数据。
  renderMat() {
    var v = matPrice.flat();
    var items = matPrice.ITEMS;
    var rows = items.map(function (it, i) {
      return {
        k: it.k, label: it.label, unit: it.unit, val: String(v[it.k]), max: it.max,
        group: it.g,
        groupHead: i === 0 || items[i - 1].g !== it.g,
        edited: v[it.k] !== it.def
      };
    });
    this._matSnap = snapVal(rows, 'val');
    this.setData({
      matRows: rows,
      matSource: matPrice.hasOverride() ? (this.data.companyBound ? '公司自定义' : '本机自定义') : '默认价目',
      matDirty: false,
      matSum: this.countSum(rows, '项单价')
    });
    this.syncLeaveGuard();
  },

  onMatInput(e) {
    if (!this.data.canEditUnit) return;
    var i = Number(e.currentTarget.dataset.i);
    var rows = this.data.matRows.slice();
    if (!rows[i]) return;
    rows[i] = Object.assign({}, rows[i], { val: e.detail.value });
    this.setData({ matRows: rows, matDirty: valDirtyOf(rows, this._matSnap, 'val') });
    this.syncLeaveGuard();
  },

  saveMat() {
    if (!this.data.canEditUnit) {
      wx.showToast({ title: api.isBound() ? '公司单价由管理员维护' : '当前身份不能改价', icon: 'none' });
      return;
    }
    var rows = this.data.matRows;
    var patch = {};
    for (var i = 0; i < rows.length; i++) {
      var n = Number(rows[i].val);
      if (!isFinite(n) || n <= 0) {
        wx.showToast({ title: rows[i].label + '单价需大于 0', icon: 'none' });
        return;
      }
      if (n > rows[i].max) {
        wx.showToast({ title: rows[i].label + '单价过高', icon: 'none' });
        return;
      }
      patch[rows[i].k] = n;
    }
    if (!matPrice.setAll(patch)) {
      wx.showToast({ title: '保存失败', icon: 'none' });
      return;
    }
    companySettings.pushKeyReport('mat_price');
    this.renderMat();
    wx.showToast({ title: this.scopeToast(true), icon: 'none' });
  },

  resetMat() {
    if (!this.data.canEditUnit) return;
    var that = this;
    wx.showModal({
      title: '恢复默认单价',
      content: '主材与设备单价都会回到默认值，报价页下次进入按默认价起算。',
      success: function (res) {
        if (!res.confirm) return;
        matPrice.reset();
        companySettings.pushKeyReport('mat_price', true);
        that.renderMat();
        wx.showToast({ title: '已恢复默认单价', icon: 'none' });
      }
    });
  },

  // 水电起步价：按户收一次，含 N 个点位，超出按强/弱/水各自单价加收。
  renderWaterStart() {
    var st = waterPrice.getStart();
    var ws = { price: String(st.price), points: String(st.points) };
    this._waterSnap = { price: Number(st.price), points: Number(st.points) };
    var wsum = '起步 ' + ws.price + ' 元含 ' + ws.points + ' 点';
    this.setData({
      waterStart: ws,
      waterStartSource: waterPrice.hasOverride() ? (this.data.companyBound ? '公司自定义' : '本机自定义') : '默认价目',
      waterDirty: false,
      waterSum: waterPrice.hasOverride() ? wsum + '（已改）' : wsum
    });
    this.syncLeaveGuard();
  },

  onWaterStartInput(e) {
    if (!this.data.canEditUnit) return;
    var f = e.currentTarget.dataset.f;
    if (f !== 'price' && f !== 'points') return;
    var next = Object.assign({}, this.data.waterStart);
    next[f] = e.detail.value;
    var snap = this._waterSnap || {};
    var dirty = Number(next.price) !== snap.price || Number(next.points) !== snap.points;
    this.setData({
      waterStart: next,
      waterDirty: dirty,
      waterSum: '起步 ' + next.price + ' 元含 ' + next.points + ' 点'
    });
    this.syncLeaveGuard();
  },

  saveWaterStart() {
    if (!this.data.canEditUnit) {
      wx.showToast({ title: api.isBound() ? '公司单价由管理员维护' : '当前身份不能改价', icon: 'none' });
      return;
    }
    var price = Number(this.data.waterStart.price);
    var points = Number(this.data.waterStart.points);
    if (!isFinite(price) || price <= 0) {
      wx.showToast({ title: '起步价需大于 0', icon: 'none' });
      return;
    }
    if (price > waterPrice.MAX_PRICE) {
      wx.showToast({ title: '起步价过高', icon: 'none' });
      return;
    }
    if (!isFinite(points) || points < 0 || Math.round(points) !== points) {
      wx.showToast({ title: '含点位数需为整数', icon: 'none' });
      return;
    }
    if (points > waterPrice.MAX_POINTS) {
      wx.showToast({ title: '含点位数过多', icon: 'none' });
      return;
    }
    if (!waterPrice.setStart({ price: price, points: points })) {
      wx.showToast({ title: '保存失败', icon: 'none' });
      return;
    }
    companySettings.pushKeyReport('water_start');
    this.renderWaterStart();
    wx.showToast({ title: this.scopeToast(true), icon: 'none' });
  },

  resetWaterStart() {
    if (!this.data.canEditUnit) return;
    var that = this;
    wx.showModal({
      title: '恢复默认起步价',
      content: '水电起步价回到 2500 元含 10 点，报价页下次进入按默认口径计。',
      success: function (res) {
        if (!res.confirm) return;
        waterPrice.reset();
        companySettings.pushKeyReport('water_start', true);
        that.renderWaterStart();
        wx.showToast({ title: '已恢复默认起步价', icon: 'none' });
      }
    });
  },

  baseConfig() {
    return {
      grade_factor: priceUtil.GRADE_FACTOR,
      full_ratio: priceUtil.FULL_RATIO,
      old_surcharge: priceUtil.OLD_SURCHARGE,
      mgmt_fee: priceUtil.MGMT_FEE
    };
  },

  coefRows(cfg) {
    return FIELDS.map(function (f) {
      var v = f.g ? cfg.grade_factor[f.g] : cfg[f.key];
      return { key: f.key, g: f.g || '', label: f.label, val: fmt(v) };
    });
  },

  render(cfg, source) {
    var rows = this.coefRows(cfg);
    // 记录云端/本机口径的基准值，改完才能判断有没有未保存的改动
    this._coefBase = rows.map(function (r) { return r.val; });
    this.setData({ rows: rows, source: source, coefDirty: false, cloudError: false, coefSum: this.coefSumOf(rows) });
    this.syncLeaveGuard();
  },

  // 摘要行：折叠后 6 个系数还能一眼扫到，不用为核对一个数字再展开一张卡
  coefSumOf(rows) {
    return (rows || []).map(function (r) {
      var n = Number(r.val);
      var v = String(r.val).trim() !== '' && isFinite(n) ? n.toFixed(2) : r.val;
      return String(r.label).slice(0, 2) + ' ' + v;
    }).join(' · ');
  },

  // 只把输入框填回默认系数，必须再点「保存到云端」才生效
  resetCoef() {
    if (!this.data.isAdmin) return;
    var that = this;
    wx.showModal({
      title: '恢复默认系数',
      content: '输入框会填回默认系数，点「保存到云端」后才会影响线上报价。',
      success: function (res) {
        if (!res.confirm) return;
        var rows = that.coefRows(that.baseConfig());
        that.setData({ rows: rows, coefDirty: that.coefChanged(rows), coefSum: that.coefSumOf(rows) });
        that.syncLeaveGuard();
      }
    });
  },

  coefChanged(rows) {
    var base = this._coefBase || [];
    for (var i = 0; i < rows.length; i++) {
      var a = Number(rows[i].val);
      if (!isFinite(a) || a !== Number(base[i])) return true;
    }
    return false;
  },

  onInput(e) {
    if (!this.data.isAdmin) return;
    var i = Number(e.currentTarget.dataset.i);
    var rows = this.data.rows.slice();
    if (!rows[i]) return;
    rows[i] = Object.assign({}, rows[i], { val: e.detail.value });
    this.setData({ rows: rows, coefDirty: this.coefChanged(rows), coefSum: this.coefSumOf(rows) });
    this.syncLeaveGuard();
  },

  // 壁布没有价目行，全包按这里的云端单价进主材；0 表示仍按选样另计。
  renderWall(val, source) {
    var n = Number(val);
    if (!isFinite(n) || n < 0) n = priceUtil.WALLCLOTH_PRICE;
    this._wallBase = n;
    this.setData({ wallVal: String(n), wallSource: source, wallDirty: false, wallSum: n + ' 元/㎡' });
    this.syncLeaveGuard();
  },

  onWallInput(e) {
    if (!this.data.isAdmin) return;
    var v = e.detail.value;
    var n = Number(v);
    var dirty = String(v).trim() === '' || !isFinite(n) || n !== this._wallBase;
    this.setData({ wallVal: v, wallDirty: dirty, wallSum: v + ' 元/㎡' });
    this.syncLeaveGuard();
  },

  resetWall() {
    if (!this.data.isAdmin) return;
    var that = this;
    wx.showModal({
      title: '恢复默认壁布单价',
      content: '输入框会填回 45 元/㎡，点「保存壁布单价」后才会影响线上报价。',
      success: function (res) {
        if (!res.confirm) return;
        var v = String(priceUtil.WALLCLOTH_PRICE);
        that.setData({ wallVal: v, wallDirty: Number(v) !== that._wallBase, wallSum: v + ' 元/㎡' });
        that.syncLeaveGuard();
      }
    });
  },

  saveWall() {
    if (!this.data.isAdmin) {
      wx.showToast({ title: '当前账号无调价权限', icon: 'none' });
      return;
    }
    var raw = String(this.data.wallVal).trim();
    var n = Number(raw);
    if (raw === '' || !isFinite(n) || n < 0 || n > priceUtil.WALLCLOTH_PRICE_MAX) {
      wx.showToast({ title: '壁布单价需为 0~' + priceUtil.WALLCLOTH_PRICE_MAX, icon: 'none' });
      return;
    }
    n = Math.round(n * 100) / 100;
    var that = this;
    this.setData({ busy: true });
    wx.showLoading({ title: '保存中...', mask: true });
    api.setQuoteConfig('wallcloth_price', n).then(function () {
      wx.hideLoading();
      that.setData({ busy: false });
      that.renderWall(n, n === priceUtil.WALLCLOTH_PRICE ? '默认价目' : '云端自定义');
      wx.showToast({ title: that.scopeToast(false), icon: 'none' });
    }, function (e) {
      wx.hideLoading();
      that.setData({ busy: false });
      wx.showToast({ title: (e && e.message) || '保存失败', icon: 'none' });
    });
  },

  loadCloud() {
    if (!api.isBound()) {
      wx.showToast({ title: '请先开启云同步', icon: 'none' });
      return;
    }
    if (this.data.busy) return;
    var that = this;
    this.setData({ busy: true });
    wx.showLoading({ title: '读取中...' });
    api.getQuoteConfig().then(function (r) {
      wx.hideLoading();
      var cfg = that.baseConfig();
      var c = r.config || {};
      if (c.grade_factor) cfg.grade_factor = Object.assign({}, cfg.grade_factor, c.grade_factor);
      ['full_ratio', 'old_surcharge', 'mgmt_fee'].forEach(function (k) {
        if (c[k] != null) cfg[k] = c[k];
      });
      that.setData({
        busy: false,
        isAdmin: !!r.admin,
        cloudText: r.admin ? '已开通调价权限' : '当前账号只读'
      });
      that.render(cfg, '云端生效');
      that.renderWall(
        c.wallcloth_price != null ? c.wallcloth_price : priceUtil.WALLCLOTH_PRICE,
        c.wallcloth_price != null && Number(c.wallcloth_price) !== priceUtil.WALLCLOTH_PRICE ? '云端自定义' : '默认价目'
      );
      if (r.admin) {
        that.loadKeep();
        that.loadItems();
      }
    }).catch(function () {
      wx.hideLoading();
      // 只把失败写进第 8 张卡的小字不够：系数卡还挂着「本地默认」，
      // 用户会照着内置默认值给客户报价，以为那就是线上在用的价。
      that.setData({
        busy: false, cloudError: true, cloudText: '读取失败，可重试',
        source: '未读到线上值'
      });
    });
  },

  // ---- 默认报价方案：哪些项目进入「整体装修」报价 ----
  loadKeep() {
    var that = this;
    this.setData({ keepError: '' });
    api.getRoomItems().then(function (r) {
      var rooms = Array.isArray(r.rooms) ? r.rooms : [];
      // 勾选状态按「空间 id → 项目名」存，和服务端 default_keep 的项目名口径一致
      var keep = {};
      rooms.forEach(function (room) {
        keep[room.id] = {};
        (room.cats || []).forEach(function (cat) {
          (cat.items || []).forEach(function (it) {
            if (it.keep) keep[room.id][it.name] = true;
          });
        });
      });
      that._roomData = rooms;
      that._keep = keep;
      that._keepBase = cloneKeep(keep);
      that.setData({
        rooms: rooms.map(function (room) { return { id: room.id, name: room.name }; }),
        activeRoomId: rooms.length ? rooms[0].id : 0,
        activeCatId: 0,
        keepQuery: '',
        keepLoaded: true,
        keepDirty: false
      });
      that.renderKeep();
      that.syncLeaveGuard();
    }, function (e) {
      that.setData({ keepLoaded: false, keepError: (e && e.message) || '默认方案读取失败' });
    });
  },

  renderKeep() {
    var d = this.data;
    var rooms = this._roomData || [];
    var keep = this._keep || {};
    var room = null;
    rooms.forEach(function (r) { if (r.id === d.activeRoomId) room = r; });
    var counts = {};
    var total = 0;
    rooms.forEach(function (r) {
      var n = Object.keys(keep[r.id] || {}).length;
      counts[r.id] = n;
      total += n;
    });
    if (!room) {
      this.setData({
        roomCats: [], catChips: [], roomCounts: counts, keepTotal: total,
        keepSum: this.keepSumText(total), keepSelLabel: '全选', keepClearLabel: '清空'
      });
      return;
    }
    var sel = keep[room.id] || {};
    var q = String(d.keepQuery || '').trim();
    var catChips = [{ id: 0, name: '全部' }];
    var cats = [];
    (room.cats || []).forEach(function (cat) {
      catChips.push({ id: cat.id, name: cat.name });
      if (d.activeCatId && cat.id !== d.activeCatId) return;
      var items = (cat.items || []).filter(function (it) {
        if (!q) return true;
        return String(it.name).indexOf(q) >= 0 || String(it.desc || '').indexOf(q) >= 0;
      }).map(function (it) {
        return { name: it.name, price: it.price, unit: it.unit, note: it.desc || '', checked: !!sel[it.name], tags: keepRules.tags(it.name) };
      });
      if (items.length) cats.push({ id: cat.id, name: cat.name, items: items });
    });
    // 「全选 / 清空」只作用于眼前这一批，按钮上要写出是几项
    var visible = 0;
    cats.forEach(function (cat) { visible += cat.items.length; });
    var filtered = !!(q || d.activeCatId);
    this.setData({
      roomCats: cats, catChips: catChips, roomCounts: counts, keepTotal: total,
      keepSum: this.keepSumText(total),
      keepSelLabel: filtered ? '全选 ' + visible + ' 项' : '全选',
      keepClearLabel: filtered ? '清空 ' + visible + ' 项' : '清空'
    });
  },

  keepSumText(total) {
    var d = this.data;
    if (d.keepError) return '默认方案读取失败';
    if (!d.keepLoaded) return '正在读取方案项...';
    return '已选 ' + total + ' 项进入整体装修报价';
  },

  toggleKeepHelp() {
    this.setData({ keepHelpOpen: !this.data.keepHelpOpen });
  },

  goHelpKeep() {
    wx.navigateTo({ url: '/pages/help/help?id=quote-keep' });
  },

  setKeepRoom(e) {
    this.setData({ activeRoomId: Number(e.currentTarget.dataset.id), activeCatId: 0 });
    this.renderKeep();
  },

  setKeepCat(e) {
    this.setData({ activeCatId: Number(e.currentTarget.dataset.id) });
    this.renderKeep();
  },

  onKeepQuery(e) {
    this.setData({ keepQuery: e.detail.value });
    this.renderKeep();
  },

  toggleKeepItem(e) {
    if (!this._keep) return;
    var name = e.currentTarget.dataset.name;
    var sel = this._keep[this.data.activeRoomId] || {};
    if (sel[name]) delete sel[name];
    else sel[name] = true;
    this._keep[this.data.activeRoomId] = sel;
    this.markKeepDirty();
    this.renderKeep();
  },

  // 脏判定按已保存快照比对，不用布尔脏位：勾掉再勾回来不该一直拦人
  markKeepDirty() {
    this.setData({ keepDirty: keepDirtyOf(this._keep, this._keepBase) });
    this.syncLeaveGuard();
  },

  // 对当前筛选结果批量勾选/清空，100 多项逐个点不现实
  selectVisible(e) {
    if (!this._keep) return;
    var that = this;
    var on = String(e.currentTarget.dataset.v) === '1';
    var names = [];
    (this.data.roomCats || []).forEach(function (cat) {
      cat.items.forEach(function (it) { names.push(it.name); });
    });
    if (!names.length) return;
    // 清空是批量反勾选，点错要一个个勾回来，先确认并说明只影响眼前这一批
    if (!on) {
      if (!wx.showModal) { that.applyVisible(names, false); return; }
      wx.showModal({
        title: '清空当前 ' + names.length + ' 项',
        content: '只取消' + this.keepScopeText() + '这 ' + names.length + ' 项的勾选，其他空间的勾选不动。',
        success: function (res) { if (res.confirm) that.applyVisible(names, false); }
      });
      return;
    }
    this.applyVisible(names, true);
  },

  keepScopeText() {
    var d = this.data;
    var room = '';
    (this._roomData || []).forEach(function (r) { if (r.id === d.activeRoomId) room = r.name; });
    var cat = '';
    (this.data.catChips || []).forEach(function (c) { if (c.id === d.activeCatId) cat = c.name; });
    var t = (room || '当前') + '的';
    if (cat && cat !== '全部') t += '「' + cat + '」';
    else if (String(d.keepQuery || '').trim()) t += '搜「' + String(d.keepQuery).trim() + '」';
    else t += '全部';
    return t;
  },

  applyVisible(names, on) {
    if (!this._keep) return;
    var sel = this._keep[this.data.activeRoomId] || {};
    names.forEach(function (n) {
      if (on) sel[n] = true;
      else delete sel[n];
    });
    this._keep[this.data.activeRoomId] = sel;
    this.markKeepDirty();
    this.renderKeep();
  },

  // 把本机勾选整理成服务端 default_keep 结构：空间名 → 项目名数组
  buildKeepPayload() {
    var that = this;
    var payload = {};
    var empty = [];
    var coreRooms = ['厨房', '卫生间', '阳台', '客厅', '卧室', '餐厅'];
    (this._roomData || []).forEach(function (room) {
      var names = Object.keys(that._keep[room.id] || {});
      payload[room.name] = names;
      if (!names.length && coreRooms.indexOf(room.name) >= 0) empty.push(room.name);
    });
    return { payload: payload, empty: empty };
  },

  saveKeep() {
    if (!this.data.isAdmin || !this._keep || this.data.keepSaving) return;
    var that = this;
    var built = this.buildKeepPayload();
    var payload = built.payload;
    var empty = built.empty;
    var content = empty.length
      ? empty.join('、') + ' 将没有任何默认项目，报价里不再出现这些空间。确定保存？'
      : '保存后所有新报价都按这份默认方案计算，已归档报价不受影响。';
    wx.showModal({
      title: '保存默认方案',
      content: content,
      success: function (res) {
        if (!res.confirm) return;
        that.setData({ keepSaving: true });
        wx.showLoading({ title: '保存中...', mask: true });
        api.setQuoteConfig('default_keep', payload).then(function () {
          wx.hideLoading();
          that._keepBase = cloneKeep(that._keep);
          that.setData({ keepSaving: false, keepDirty: false });
          that.syncLeaveGuard();
          wx.showToast({ title: that.scopeToast(true), icon: 'none' });
        }, function (e) {
          wx.hideLoading();
          that.setData({ keepSaving: false });
          wx.showToast({ title: (e && e.message) || '保存失败', icon: 'none' });
        });
      }
    });
  },

  // ---- 公司单项价：只覆盖单价，按公司隔离 ----
  loadItems() {
    var that = this;
    this.setData({ itemError: '' });
    api.getItemPrices().then(function (r) {
      that._priceData = Array.isArray(r.items) ? r.items : [];
      that.setData({ itemLoaded: true });
      that.renderItems();
    }, function (e) {
      that.setData({ itemLoaded: false, itemError: (e && e.message) || '单项价读取失败' });
    });
  },

  renderItems() {
    var rows = this._priceData || [];
    var q = String(this.data.itemQuery || '').trim();
    var cat = this.data.itemCat;
    var cats = [];
    rows.forEach(function (r) {
      var name = String(r.cat || '');
      if (name && cats.indexOf(name) < 0) cats.push(name);
    });
    var list = rows.filter(function (r) {
      if (cat && String(r.cat || '') !== cat) return false;
      if (!q) return true;
      return String(r.name).indexOf(q) >= 0 || String(r.desc || '').indexOf(q) >= 0;
    });
    var custom = 0;
    rows.forEach(function (r) { if (r.custom) custom++; });
    this.setData({
      itemRows: list,
      itemCats: cats.map(function (n) { return { name: n }; }),
      itemCustomCount: custom,
      itemSum: rows.length + ' 项单价' + (custom ? '，公司已改 ' + custom + ' 项' : '，都跟全局价一致')
    });
  },

  setItemCat(e) {
    this.setData({ itemCat: String(e.currentTarget.dataset.id || '') });
    this.renderItems();
  },

  onItemQuery(e) {
    this.setData({ itemQuery: e.detail.value });
    this.renderItems();
  },

  // 弹窗改价：留空恢复全局价，保存即时生效，不需要额外「保存」按钮
  editItemPrice(e) {
    if (this.data.itemSaving) return;
    var id = Number(e.currentTarget.dataset.id);
    var it = null;
    (this._priceData || []).forEach(function (r) { if (r.id === id) it = r; });
    if (!it) return;
    var that = this;
    wx.showModal({
      title: '改单价 · ' + it.name,
      editable: true,
      content: String(it.price),
      placeholderText: '留空恢复全局价',
      confirmText: '保存',
      success: function (res) {
        if (!res.confirm) return;
        var raw = String(res.content == null ? '' : res.content).trim();
        if (raw === '') {
          if (it.custom) that.saveItemPrice(it, null);
          return;
        }
        var n = Number(raw);
        if (!isFinite(n) || n <= 0 || n > 100000) {
          wx.showToast({ title: '单价需大于 0，留空恢复全局价', icon: 'none' });
          return;
        }
        n = Math.round(n * 100) / 100;
        if (Math.abs(n - Number(it.price)) < 0.005) return;
        that.saveItemPrice(it, n);
      }
    });
  },

  resetItemPrice(e) {
    var id = Number(e.currentTarget.dataset.id);
    var it = null;
    (this._priceData || []).forEach(function (r) { if (r.id === id) it = r; });
    if (!it || !it.custom || this.data.itemSaving) return;
    var that = this;
    wx.showModal({
      title: '恢复全局价',
      content: '「' + it.name + '」恢复为全局价 ' + it.base + ' 元/' + it.unit + '？',
      success: function (res) {
        if (res.confirm) that.saveItemPrice(it, null);
      }
    });
  },

  saveItemPrice(it, price) {
    var that = this;
    this.setData({ itemSaving: true });
    wx.showLoading({ title: '保存中...', mask: true });
    api.setItemPrice(it.id, price).then(function () {
      wx.hideLoading();
      var rows = that._priceData || [];
      for (var i = 0; i < rows.length; i++) {
        if (rows[i].id === it.id) {
          rows[i].price = price === null ? rows[i].base : price;
          rows[i].custom = price === null ? 0 : 1;
          break;
        }
      }
      that.setData({ itemSaving: false });
      that.renderItems();
      that.syncRoomPrices();
      wx.showToast({ title: price === null ? '已恢复全局价，之后的新报价按全局价算' : that.scopeToast(true), icon: 'none' });
    }, function (e) {
      wx.hideLoading();
      that.setData({ itemSaving: false });
      wx.showToast({ title: (e && e.message) || '保存失败', icon: 'none' });
    });
  },

  // 方案编辑器已读取的价目同步改价，避免刷新列表丢掉尚未保存的勾选
  syncRoomPrices() {
    var map = {};
    (this._priceData || []).forEach(function (r) { map[r.id] = r.price; });
    ((this._roomData) || []).forEach(function (room) {
      (room.cats || []).forEach(function (cat) {
        (cat.items || []).forEach(function (item) {
          if (map[item.id] != null) item.price = map[item.id];
        });
      });
    });
    if (this.data.keepLoaded) this.renderKeep();
  },

  // 导出价目表：把已读取的服务端价目（this._roomData）摊成一张可转发的单价参考表
  exportPriceSheet() {
    if (!this.data.isAdmin) {
      wx.showToast({ title: '当前账号无调价权限', icon: 'none' });
      return;
    }
    var rooms = this._roomData || [];
    if (!rooms.length) {
      wx.showToast({ title: '请先读取云端价目', icon: 'none' });
      return;
    }
    var comp = getApp().getCompany();
    var tplCfg = quoteTpl.get();
    var dt = new Date();
    var stamp = '' + dt.getFullYear() + ('0' + (dt.getMonth() + 1)).slice(-2) + ('0' + dt.getDate()).slice(-2);
    var sheet = priceSheet.build({
      brand: comp.brand || '',
      priceVersion: priceUtil.PRICE_VERSION,
      date: dt.toLocaleDateString(),
      fontSize: quoteTpl.bodyPt(tplCfg.fontSize),
      rooms: rooms
    });
    wx.showLoading({ title: '生成表格...', mask: true });
    xlsx.exportFile('单项报价参考表-' + stamp + '.xlsx', [sheet], function (r) {
      wx.hideLoading();
      if (r.ok) wx.showToast({ title: '已生成，可右上角转发', icon: 'none' });
      else wx.showToast({ title: r.msg || '导出失败', icon: 'none' });
    });
  },

  save() {
    if (!this.data.isAdmin) {
      wx.showToast({ title: '当前账号无调价权限', icon: 'none' });
      return;
    }
    if (this.data.busy) return;
    var nums = this.data.rows.map(function (r) { return Number(r.val); });
    if (nums.some(function (n) { return !isFinite(n) || n <= 0; })) {
      wx.showToast({ title: '请输入有效数字', icon: 'none' });
      return;
    }
    if (nums[0] < 0.5 || nums[0] > 2 || nums[1] < 0.5 || nums[1] > 2 || nums[2] < 0.5 || nums[2] > 2) {
      wx.showToast({ title: '档次系数需在 0.5~2', icon: 'none' });
      return;
    }
    if (nums[3] < 1 || nums[3] > 3) { wx.showToast({ title: '全包系数需在 1~3', icon: 'none' }); return; }
    if (nums[4] < 1 || nums[4] > 2) { wx.showToast({ title: '旧房上浮需在 1~2', icon: 'none' }); return; }
    if (nums[5] < 1 || nums[5] > 1.5) { wx.showToast({ title: '管理费需在 1~1.5', icon: 'none' }); return; }

    var that = this;
    var cfg = {
      grade_factor: { eco: nums[0], mid: nums[1], lux: nums[2] },
      full_ratio: nums[3],
      old_surcharge: nums[4],
      mgmt_fee: nums[5]
    };
    var seq = [
      ['grade_factor', cfg.grade_factor],
      ['full_ratio', cfg.full_ratio],
      ['old_surcharge', cfg.old_surcharge],
      ['mgmt_fee', cfg.mgmt_fee]
    ];
    this.setData({ busy: true });
    wx.showLoading({ title: '保存中...', mask: true });
    var run = function (i) {
      if (i >= seq.length) {
        wx.hideLoading();
        that.setData({ busy: false });
        that.render(cfg, '云端生效');
        wx.showToast({ title: that.scopeToast(false), icon: 'none' });
        return;
      }
      api.setQuoteConfig(seq[i][0], seq[i][1]).then(function () {
        run(i + 1);
      }, function (e) {
        var msg = (e && e.message) || '保存失败';
        var finish = function (text) {
          wx.hideLoading();
          that.setData({ busy: false });
          wx.showToast({ title: text, icon: 'none' });
        };
        // 写到一半失败时前面的 key 已进云端，按本次保存前的基准值写回去，
        // 不能让线上停在「新系数 + 旧系数」混搭的状态。
        if (!i) { finish(msg); return; }
        var baseNums = (that._coefBase || []).map(Number);
        var canRollback = baseNums.length === 6 &&
          baseNums.every(function (n) { return isFinite(n); });
        if (!canRollback) { finish(msg + '，部分系数已写入云端，请重试保存'); return; }
        var backSeq = [
          ['grade_factor', { eco: baseNums[0], mid: baseNums[1], lux: baseNums[2] }],
          ['full_ratio', baseNums[3]],
          ['old_surcharge', baseNums[4]],
          ['mgmt_fee', baseNums[5]]
        ];
        var back = function (j) {
          if (j < 0) { finish(msg + '，已回滚此前改动'); return; }
          api.setQuoteConfig(backSeq[j][0], backSeq[j][1]).then(function () {
            back(j - 1);
          }, function () {
            finish(msg + '，部分系数已写入云端，请重试保存');
          });
        };
        back(i - 1);
      });
    };
    run(0);
  },

  onShareAppMessage() {
    return require('../../utils/share.js').appCard('报价口径 · 装修报价怎么算');
  }
});
