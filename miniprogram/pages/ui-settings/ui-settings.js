var uiConfig = require('../../utils/ui-config.js');
var theme = require('../../utils/theme.js');
var api = require('../../utils/api.js');
var companySettings = require('../../utils/company-settings.js');

var ROLES = [
  { k: 'company', label: '装修公司' },
  { k: 'designer', label: '设计师' },
  { k: 'owner', label: '业主' }
];

var GROUPS = [
  { k: 'quick', title: '快捷入口', desc: '「我的」顶部的宫格入口' },
  { k: 'menu', title: '设置入口', desc: '公司信息、水印、报价等' },
  { k: 'common', title: '通用入口', desc: '帮助、品牌参考、关于、隐私、客服' }
];

Page({
  data: {
    role: 'company',
    roles: ROLES,
    groups: GROUPS,
    items: {},
    dirty: false,
    hasOverride: false,
    nameMax: uiConfig.NAME_MAX,
    themes: [],
    themeId: '',
    themeAuto: true,
    accentColor: '',
    bound: false,
    canEdit: true,
    checking: false
  },

  onLoad() {
    if (getApp().guardOwnerPage()) return;
    // 默认编辑当前身份；业主也能进来看，只是通常不需要改
    var role = wx.getStorageSync('user-role') || 'company';
    this.setData({ role: role });
    this.load(role);
    this.loadTheme();
    this.refreshPerm();
  },

  onShow() {
    // 跟随系统时，停留在本页切到深色也要同步选中态
    this.loadTheme();
    this.refreshPerm();
  },

  // 入口配置随公司下发，只有管理员能改；主题是个人偏好，不受此限
  refreshPerm() {
    var bound = api.isBound();
    if (!bound) {
      this.setData({ bound: false, canEdit: true, checking: false });
      return;
    }
    if (companySettings.lastSync()) {
      this.setData({ bound: true, canEdit: companySettings.isAdmin(), checking: false });
      return;
    }
    var that = this;
    this.setData({ bound: true, canEdit: false, checking: true });
    companySettings.pull(true).then(function () {
      that.load(that.data.role);
      that.setData({ canEdit: companySettings.isAdmin(), checking: false });
    }, function () {
      that.setData({ checking: false });
    });
  },

  loadTheme() {
    var themes = theme.THEME_IDS.map(function (id) {
      var t = theme.tokens(id);
      return { id: id, name: t.name, en: t.en, swatch: t.swatch };
    });
    this.setData({
      themes: themes,
      themeId: theme.getEffective(),
      themeAuto: theme.getPreference() === 'auto',
      accentColor: theme.current().vars['--accent-color']
    });
  },

  setTheme(e) {
    var id = e.currentTarget.dataset.id;
    if (id === this.data.themeId && !this.data.themeAuto) return;
    wx.vibrateShort({ type: 'light' });
    theme.setPreference(id);
    this.setData({ themeId: theme.getEffective(), themeAuto: false });
  },

  toggleAuto(e) {
    if (e.detail.value) {
      theme.setPreference('auto');
    } else {
      // 关掉跟随系统就固定在当前看到的那一套
      theme.setPreference(theme.getEffective());
    }
    this.setData({ themeId: theme.getEffective(), themeAuto: !!e.detail.value });
  },

  load(role) {
    var items = {};
    GROUPS.forEach(function (g) { items[g.k] = uiConfig.editable(role, g.k); });
    this.setData({ items: items, dirty: false, hasOverride: uiConfig.hasOverride(role) });
  },

  setRole(e) {
    var role = e.currentTarget.dataset.k;
    if (role === this.data.role) return;
    if (this.data.dirty) {
      var that = this;
      wx.showModal({
        title: '还有未保存的改动',
        content: '切换身份会丢弃当前改动，确定切换吗？',
        success: function (res) { if (res.confirm) that.switchRole(role); }
      });
      return;
    }
    this.switchRole(role);
  },

  switchRole(role) {
    wx.vibrateShort({ type: 'light' });
    this.setData({ role: role });
    this.load(role);
  },

  patch(group, list) {
    var d = { dirty: true };
    d['items.' + group] = list;
    this.setData(d);
  },

  // 开关只给换状态，不让把整块入口关空
  toggleShow(e) {
    if (!this.data.canEdit) return;
    var g = e.currentTarget.dataset.g;
    var i = Number(e.currentTarget.dataset.i);
    var list = (this.data.items[g] || []).slice();
    if (!list[i]) return;
    if (list[i].locked) {
      wx.showToast({ title: '界面设置入口不能隐藏', icon: 'none' });
      var resetLocked = {};
      resetLocked['items.' + g] = list;
      this.setData(resetLocked);
      return;
    }
    var on = !!e.detail.value;
    var willShow = list.filter(function (it, idx) { return idx === i ? on : !it.hidden; }).length;
    if (!willShow) {
      wx.showToast({ title: '至少保留一个入口', icon: 'none' });
      // 数据没变，但开关已经动了，重新下发一次让界面回到实际状态
      var reset = {};
      reset['items.' + g] = list;
      this.setData(reset);
      return;
    }
    list[i] = Object.assign({}, list[i], { hidden: !on });
    this.patch(g, list);
  },

  move(e) {
    if (!this.data.canEdit) return;
    var g = e.currentTarget.dataset.g;
    var i = Number(e.currentTarget.dataset.i);
    var dir = Number(e.currentTarget.dataset.dir);
    var list = (this.data.items[g] || []).slice();
    var j = i + dir;
    if (!list[i] || j < 0 || j >= list.length) return;
    var t = list[i]; list[i] = list[j]; list[j] = t;
    this.patch(g, list);
  },

  onName(e) {
    if (!this.data.canEdit) return;
    var g = e.currentTarget.dataset.g;
    var i = Number(e.currentTarget.dataset.i);
    var list = (this.data.items[g] || []).slice();
    if (!list[i]) return;
    var v = String(e.detail.value || '').slice(0, this.data.nameMax);
    list[i] = Object.assign({}, list[i], { name: v });
    this.patch(g, list);
  },

  save() {
    if (!this.data.canEdit) {
      wx.showToast({ title: '入口配置由管理员维护', icon: 'none' });
      return;
    }
    var role = this.data.role;
    var items = this.data.items;
    GROUPS.forEach(function (g) {
      var list = items[g.k] || [];
      var order = list.map(function (x) { return x.key; });
      var hidden = list.filter(function (x) { return x.hidden; }).map(function (x) { return x.key; });
      var names = {};
      list.forEach(function (x) {
        var n = String(x.name || '').trim();
        if (n && n !== x.defName) names[x.key] = n;
      });
      uiConfig.saveGroup(role, g.k, order, hidden, names);
    });
    companySettings.pushKeyReport('ui');
    this.setData({ dirty: false, hasOverride: uiConfig.hasOverride(role) });
    wx.showToast({ title: '已保存', icon: 'success' });
  },

  resetGroup(e) {
    if (!this.data.canEdit) return;
    var g = e.currentTarget.dataset.g;
    var that = this;
    wx.showModal({
      title: '恢复默认',
      content: '这一组入口的名称、顺序、显隐都会回到默认值。',
      success: function (res) {
        if (!res.confirm) return;
        uiConfig.resetGroup(that.data.role, g);
        companySettings.pushKeyReport('ui');
        that.load(that.data.role);
        wx.showToast({ title: '已恢复', icon: 'none' });
      }
    });
  },

  resetAll() {
    if (!this.data.canEdit) return;
    var that = this;
    wx.showModal({
      title: '全部恢复默认',
      content: '当前身份的所有入口配置都会回到默认值。',
      success: function (res) {
        if (!res.confirm) return;
        uiConfig.resetRole(that.data.role);
        companySettings.pushKeyReport('ui');
        that.load(that.data.role);
        wx.showToast({ title: '已恢复', icon: 'none' });
      }
    });
  },

  onShareAppMessage() {
    return require('../../utils/share.js').appCard();
  }
});
