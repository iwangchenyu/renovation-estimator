var phoneUtil = require('../../utils/phone.js');
var brandUtil = require('../../utils/brand.js');
var watermarkUtil = require('../../utils/watermark.js');
var api = require('../../utils/api.js');
var companySettings = require('../../utils/company-settings.js');

var STYLE_LIST = [
  { key: 'record', name: '工程记录', desc: '时间醒目，留档可信' },
  { key: 'card', name: '品牌名片', desc: '品牌突出，适合发圈' },
  { key: 'tag', name: '角落标签', desc: '不挡画面，轻量署名' },
  { key: 'tile', name: '满图平铺', desc: '防裁切，防盗图' }
];

function pad2(n) {
  return n < 10 ? '0' + n : String(n);
}

function clockText() {
  var d = new Date();
  return d.getFullYear() + '/' + pad2(d.getMonth() + 1) + '/' + pad2(d.getDate()) +
    ' ' + pad2(d.getHours()) + ':' + pad2(d.getMinutes());
}

function contactLine(phone, wechat, showContact) {
  if (!showContact) return '';
  var parts = [];
  if (phone) parts.push(phone);
  if (wechat) parts.push('微信 ' + wechat);
  return parts.join(' · ');
}

Page({
  data: {
    name: '', phone: '', wechat: '', addr: '',
    previewDate: '', previewClock: '', contactLine: '', previewLabel: '客厅',
    previewProject: '万科城市之光',
    previewSrc: '/assets/wm-sample.jpg',
    showTime: true, showPlace: true, showContact: true, showProject: false, photoMark: true,
    style: 'record', opacity: 'normal', opacityValue: 0.1,
    styles: STYLE_LIST, fullScreen: false,
    bound: false, canEdit: true, checking: false
  },

  onLoad() {
    if (getApp().guardOwnerPage()) return;
    this.fill();
    this.refreshPerm();
  },

  onShow() {
    // 预览时间跟随当前时刻，停留跨天也不会显示昨天的日期
    this.syncClock();
    this.refreshPerm();
    // 工具页只开放「发送给朋友」：朋友圈单页模式里选图/保存都用不了
    require('../../utils/share.js').enableShare(false);
  },

  onHide() {
    if (this.data.fullScreen) this.setData({ fullScreen: false });
  },

  syncClock() {
    if (this.data.fullScreen) return;
    var now = clockText();
    var t = watermarkUtil.splitTime(now);
    this.setData({ previewDate: t.date, previewClock: t.clock });
  },

  fill() {
    this.apply(brandUtil.getWatermark());
  },

  apply(wm) {
    var now = clockText();
    var t = watermarkUtil.splitTime(now);
    this.setData({
      name: wm.name,
      phone: wm.phone,
      wechat: wm.wechat,
      addr: wm.addr,
      showTime: wm.showTime,
      showPlace: wm.showPlace,
      showContact: wm.showContact,
      showProject: wm.showProject,
      photoMark: wm.photoMark,
      style: wm.style,
      opacity: wm.opacity,
      opacityValue: watermarkUtil.opacityValue(wm),
      contactLine: contactLine(wm.phone, wm.wechat, wm.showContact),
      previewDate: t.date,
      previewClock: t.clock
    });
  },

  // 水印属于公司资料的一部分：云端同步开启后随公司下发，只有管理员能改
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
      that.fill();
      that.setData({ canEdit: companySettings.isAdmin(), checking: false });
    }, function () {
      that.setData({ checking: false });
    });
  },

  syncContact() {
    this.setData({
      contactLine: contactLine(this.data.phone.trim(), this.data.wechat.trim(), this.data.showContact)
    });
  },

  onName(e) { this.setData({ name: e.detail.value }); },
  onPhone(e) { this.setData({ phone: e.detail.value }, this.syncContact); },
  onWechat(e) { this.setData({ wechat: e.detail.value }, this.syncContact); },
  onAddr(e) { this.setData({ addr: e.detail.value }); },

  onTime(e) {
    if (!this.data.canEdit) return;
    this.setData({ showTime: !!e.detail.value });
  },

  onPlace(e) {
    if (!this.data.canEdit) return;
    this.setData({ showPlace: !!e.detail.value });
  },

  onContact(e) {
    if (!this.data.canEdit) return;
    this.setData({ showContact: !!e.detail.value }, this.syncContact);
  },

  onProject(e) {
    if (!this.data.canEdit) return;
    this.setData({ showProject: !!e.detail.value });
  },

  onPhotoMark(e) {
    if (!this.data.canEdit) return;
    this.setData({ photoMark: !!e.detail.value });
  },

  pickStyle(e) {
    if (!this.data.canEdit) return;
    var v = e.currentTarget.dataset.s;
    if (watermarkUtil.STYLES.indexOf(v) < 0) return;
    wx.vibrateShort({ type: 'light' });
    this.setData({ style: v });
  },

  pickOpacity(e) {
    if (!this.data.canEdit) return;
    var v = e.currentTarget.dataset.o;
    if (!watermarkUtil.OPACITY[v]) return;
    wx.vibrateShort({ type: 'light' });
    this.setData({ opacity: v, opacityValue: watermarkUtil.OPACITY[v] });
  },

  // 用师傅自己的现场照片预览，比任何示意图都直观；只在本次会话生效
  pickPreview() {
    var that = this;
    wx.chooseMedia({
      count: 1,
      mediaType: ['image'],
      sourceType: ['album', 'camera'],
      sizeType: ['compressed'],
      success(res) {
        var f = (res.tempFiles || [])[0];
        if (f && f.tempFilePath) that.setData({ previewSrc: f.tempFilePath });
      }
    });
  },

  openFull() {
    wx.vibrateShort({ type: 'light' });
    this.setData({ fullScreen: true });
  },

  closeFull() {
    if (this.data.fullScreen) this.setData({ fullScreen: false });
  },

  useCompany() {
    if (!this.data.canEdit) {
      wx.showToast({ title: '水印由管理员维护', icon: 'none' });
      return;
    }
    wx.vibrateShort({ type: 'light' });
    if (!brandUtil.useCompany()) {
      wx.showToast({ title: '保存失败', icon: 'none' });
      return;
    }
    companySettings.pushKeyReport('profile');
    this.fill();
    wx.showToast({ title: '已跟随公司信息', icon: 'success' });
  },

  save() {
    if (!this.data.canEdit) {
      wx.showToast({ title: '水印由管理员维护', icon: 'none' });
      return;
    }
    wx.vibrateShort({ type: 'light' });
    var name = (this.data.name || '').trim();
    var phone = phoneUtil.normalizePhone(this.data.phone);
    var wechat = (this.data.wechat || '').trim();
    var addr = (this.data.addr || '').trim();
    if (!name) { wx.showToast({ title: '请填写品牌名称', icon: 'none' }); return; }
    if (phone && !phoneUtil.isValidPhone(phone)) {
      wx.showToast({ title: '请填 7–12 位电话，或留空', icon: 'none' });
      return;
    }
    if (wechat && !/^[A-Za-z0-9_-]{4,20}$/.test(wechat)) {
      wx.showToast({ title: '微信号为 4–20 位字母、数字、_ 或 -', icon: 'none' });
      return;
    }
    var next = watermarkUtil.normalize({
      name: name,
      phone: phone,
      wechat: wechat,
      addr: addr,
      showTime: this.data.showTime,
      showPlace: this.data.showPlace,
      showContact: this.data.showContact,
      showProject: this.data.showProject,
      photoMark: this.data.photoMark,
      style: this.data.style,
      opacity: this.data.opacity
    });
    if (!brandUtil.setWatermark(next)) {
      wx.showToast({ title: '保存失败', icon: 'none' });
      return;
    }
    companySettings.pushKeyReport('profile');
    this.apply(next);
    wx.showToast({ title: '水印已保存', icon: 'success' });
    setTimeout(function () { wx.navigateBack(); }, 750);
  },

  onShareAppMessage() {
    return require('../../utils/share.js').appCard('照片加水印 · 量房施工留档更专业');
  }
});
