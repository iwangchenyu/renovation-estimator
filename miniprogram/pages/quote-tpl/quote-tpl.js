var quoteTpl = require('../../utils/quote-template.js');
var api = require('../../utils/api.js');
var companySettings = require('../../utils/company-settings.js');

var FONT_LABELS = [
  { k: 'sm', label: '小' },
  { k: 'md', label: '标准' },
  { k: 'lg', label: '大' }
];

// 编辑器固定给 12 个格子：清空的条目导出时不印，序号自动重排
function noteSlots(notes) {
  var out = [];
  for (var i = 0; i < quoteTpl.NOTE_MAX; i++) {
    out.push({ k: i, text: String(notes[i] == null ? '' : notes[i]) });
  }
  return out;
}

Page({
  data: {
    title: '',
    titlePh: '装修报价表',
    fonts: FONT_LABELS,
    fontSize: 'md',
    terms: true,
    wetSplit: true,
    warranty: '',
    duration: '',
    payment: '',
    change: '',
    tax: '',
    noteList: [],
    dirty: false,
    // 示例预览：标题按实际生效值显示，字号/条款/分列跟着选择走
    pvTitle: '装修报价表',
    pvTitleFs: 34,
    pvBodyFs: 24,
    pvMetaFs: 22,
    pvGroups: ['厨房', '卫生间', '阳台'],
    pvItems: ['墙顶面基层处理', '地砖铺贴'],
    pvWarranty: '',
    pvNoteCount: 12,
    bound: false,
    canEdit: true,
    checking: false
  },

  onLoad() {
    if (getApp().guardOwnerPage()) return;
    this.load();
    this.refreshPerm();
  },

  onShow() {
    this.refreshPerm();
  },

  // 模板随公司下发：开启云同步后只有管理员能改，成员只读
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
      that.load();
      that.setData({ canEdit: companySettings.isAdmin(), checking: false });
    }, function () {
      that.setData({ checking: false });
    });
  },

  onUnload() {
    if (wx.disableAlertBeforeUnload) wx.disableAlertBeforeUnload();
  },

  load() {
    var cfg = quoteTpl.get();
    this._base = JSON.stringify(cfg);
    this.setData({
      title: cfg.title,
      titlePh: cfg.title ? '' : '装修报价表',
      fontSize: cfg.fontSize,
      terms: cfg.terms,
      wetSplit: cfg.wetSplit,
      warranty: cfg.warranty,
      duration: cfg.duration,
      payment: cfg.payment,
      change: cfg.change,
      tax: cfg.tax,
      noteList: noteSlots(cfg.notes),
      dirty: false
    });
    this.renderPreview();
    this.syncLeaveGuard(false);
  },

  renderPreview() {
    var brand = '';
    try { brand = getApp().getCompany().brand || ''; } catch (e) {}
    var cfg = this.current();
    var base = cfg.fontSize === 'sm' ? 22 : (cfg.fontSize === 'lg' ? 28 : 24);
    this.setData({
      pvTitle: quoteTpl.title(brand, cfg),
      pvTitleFs: base + 10,
      pvBodyFs: base,
      pvMetaFs: Math.max(18, base - 2),
      pvGroups: cfg.wetSplit ? ['厨房', '卫生间', '阳台'] : ['厨卫阳（合并）'],
      pvWarranty: quoteTpl.warranty(cfg),
      pvNoteCount: quoteTpl.noteRows(cfg, brand).length
    });
  },

  current() {
    return {
      title: this.data.title,
      fontSize: this.data.fontSize,
      terms: this.data.terms,
      wetSplit: this.data.wetSplit,
      warranty: this.data.warranty,
      duration: this.data.duration,
      payment: this.data.payment,
      change: this.data.change,
      tax: this.data.tax,
      notes: this.data.noteList.map(function (n) { return n.text; })
    };
  },

  markDirty() {
    var dirty = JSON.stringify(this.current()) !== this._base;
    this.setData({ dirty: dirty });
    this.renderPreview();
    this.syncLeaveGuard(dirty);
  },

  // 模板是手动保存，返回时拦一下，免得改完忘了点保存
  syncLeaveGuard(dirty) {
    if (!wx.enableAlertBeforeUnload) return;
    if (dirty === this._guarded) return;
    this._guarded = dirty;
    if (dirty) wx.enableAlertBeforeUnload({ message: '模板改动还没保存，离开后将丢失。' });
    else wx.disableAlertBeforeUnload();
  },

  onTitle(e) {
    if (!this.data.canEdit) return;
    this.setData({ title: String(e.detail.value || '').slice(0, 30) });
    this.markDirty();
  },

  onWarranty(e) {
    if (!this.data.canEdit) return;
    this.setData({ warranty: String(e.detail.value || '').slice(0, 60) });
    this.markDirty();
  },

  onDuration(e) {
    if (!this.data.canEdit) return;
    this.setData({ duration: String(e.detail.value || '').slice(0, 60) });
    this.markDirty();
  },

  onPayment(e) {
    if (!this.data.canEdit) return;
    this.setData({ payment: String(e.detail.value || '').slice(0, 80) });
    this.markDirty();
  },

  onChange(e) {
    if (!this.data.canEdit) return;
    this.setData({ change: String(e.detail.value || '').slice(0, 120) });
    this.markDirty();
  },

  onTax(e) {
    if (!this.data.canEdit) return;
    this.setData({ tax: String(e.detail.value || '').slice(0, 60) });
    this.markDirty();
  },

  onNote(e) {
    if (!this.data.canEdit) return;
    var i = Number(e.currentTarget.dataset.i);
    var list = this.data.noteList.slice();
    if (!list[i]) return;
    list[i] = { k: i, text: String(e.detail.value || '').slice(0, quoteTpl.NOTE_LEN) };
    this.setData({ noteList: list });
    this.markDirty();
  },

  // 备注是法律文案，改乱了得能一键回到出厂版本，不必连标题字号一起重置
  resetNotes() {
    if (!this.data.canEdit) return;
    var that = this;
    wx.showModal({
      title: '恢复默认备注',
      content: '12 条合同备注会回到模板自带的文案，标题、字号与商务条款不动。',
      success: function (res) {
        if (!res.confirm) return;
        that.setData({ noteList: noteSlots(quoteTpl.NOTE_DEFAULTS) });
        that.markDirty();
      }
    });
  },

  pickFont(e) {
    if (!this.data.canEdit) return;
    var k = e.currentTarget.dataset.k;
    if (k === this.data.fontSize) return;
    wx.vibrateShort({ type: 'light' });
    this.setData({ fontSize: k });
    this.markDirty();
  },

  onTerms(e) {
    if (!this.data.canEdit) return;
    this.setData({ terms: !!e.detail.value });
    this.markDirty();
  },

  onWetSplit(e) {
    if (!this.data.canEdit) return;
    this.setData({ wetSplit: !!e.detail.value });
    this.markDirty();
  },

  save() {
    if (!this.data.canEdit) {
      wx.showToast({ title: '模板由管理员维护', icon: 'none' });
      return;
    }
    var cfg = quoteTpl.set(this.current());
    this._base = JSON.stringify(cfg);
    this.setData({
      dirty: false,
      title: cfg.title,
      titlePh: cfg.title ? '' : '装修报价表',
      warranty: cfg.warranty,
      duration: cfg.duration,
      payment: cfg.payment,
      change: cfg.change,
      tax: cfg.tax,
      noteList: noteSlots(cfg.notes)
    });
    this.renderPreview();
    this.syncLeaveGuard(false);
    companySettings.pushKeyReport('tpl');
    wx.showToast({ title: '已保存', icon: 'success' });
  },

  resetAll() {
    if (!this.data.canEdit) {
      wx.showToast({ title: '模板由管理员维护', icon: 'none' });
      return;
    }
    var that = this;
    wx.showModal({
      title: '恢复默认',
      content: '标题、字号、商务条款、合同备注、分列与保修都会回到默认值。',
      success: function (res) {
        if (!res.confirm) return;
        var cfg = quoteTpl.set(quoteTpl.DEFAULTS);
        that._base = JSON.stringify(cfg);
        that.setData({
          title: cfg.title,
          titlePh: '装修报价表',
          fontSize: cfg.fontSize,
          terms: cfg.terms,
          wetSplit: cfg.wetSplit,
          warranty: cfg.warranty,
          duration: cfg.duration,
          payment: cfg.payment,
          change: cfg.change,
          tax: cfg.tax,
          noteList: noteSlots(cfg.notes),
          dirty: false
        });
        that.renderPreview();
        that.syncLeaveGuard(false);
        companySettings.pushKeyReport('tpl');
        wx.showToast({ title: '已恢复', icon: 'none' });
      }
    });
  },

  onShareAppMessage() {
    return require('../../utils/share.js').appCard();
  }
});
