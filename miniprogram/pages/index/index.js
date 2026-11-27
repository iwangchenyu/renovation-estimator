var shareUtil = require('../../utils/share.js');
var theme = require('../../utils/theme.js');
var aboutContent = require('../../utils/about-content.js');

Page({
  data: {
    showGuide: false,
    isOwner: false,
    fbHint: null,
    brand: '',
    heroSlogan: '',
    phone: '',
    activePid: '',
    activeName: '',
    promises: [],
    promiseIcons: []
  },

  onLoad() {
    var self = this;
    this.refreshPromiseIcons();
    this._offTheme = theme.subscribe(function () { self.refreshPromiseIcons(); });
  },

  onUnload() {
    if (this._offTheme) { this._offTheme(); this._offTheme = null; }
  },

  // 承诺条的图标是写死颜色的 PNG，按主题取对应染色版本。
  // 文字来自公司自己填的核心优势，图标只作视觉区分，按位次循环。
  refreshPromiseIcons() {
    var id = theme.getEffective();
    this.setData({
      promiseIcons: ['hand', 'star', 'cam', 'free'].map(function (n) {
        return '/assets/pi-' + n + '-' + id + '.png';
      })
    });
  },

  toolUrl(base) {
    var pid = this.data.activePid;
    return pid ? (base + (base.indexOf('?') >= 0 ? '&' : '?') + 'pid=' + encodeURIComponent(pid)) : base;
  },

  // 朋友圈单页模式禁 navigateTo：点了没反还不如直接告诉用户从聊天卡片进小程序
  timelineBlocked() {
    if (!shareUtil.isTimelinePreview()) return false;
    wx.showToast({ title: '朋友圈预览暂不支持跳转，请从聊天卡片进入小程序', icon: 'none' });
    return true;
  },

  goQuote() { if (this.timelineBlocked()) return; wx.vibrateShort({type:'light'}); wx.navigateTo({ url: this.toolUrl('/pages/quote/quote') }) },
  goMaterial() { if (this.timelineBlocked()) return; wx.vibrateShort({type:'light'}); wx.navigateTo({ url: this.toolUrl('/pages/material/material') }) },
  goMeasure() { if (this.timelineBlocked()) return; wx.vibrateShort({type:'light'}); wx.navigateTo({ url: this.toolUrl('/pages/measure/measure') }) },
  goAbout() { if (this.timelineBlocked()) return; wx.vibrateShort({type:'light'}); wx.navigateTo({ url: '/pages/about/about' }) },

  openActive() {
    if (!this.data.activePid) return;
    if (this.timelineBlocked()) return;
    wx.vibrateShort({type:'light'});
    wx.navigateTo({ url: '/pages/project/project?pid=' + encodeURIComponent(this.data.activePid) });
  },

  clearActive() {
    wx.vibrateShort({type:'light'});
    getApp().setCurrentProject('');
    this.setData({ activePid: '', activeName: '' });
  },

  refreshActive() {
    var pid = getApp().getCurrentProjectId();
    var p = pid ? getApp().getProject(pid) : null;
    this.setData({
      activePid: p ? p.pid : '',
      activeName: p ? (p.name || p.addr || '未命名项目') : ''
    });
  },

  callPhone() {
    wx.vibrateShort({type:'medium'});
    var phone = this.data.phone || getApp().getCompany().phone;
    if (!phone) {
      wx.showToast({ title: '请先在公司信息中设置电话', icon: 'none' });
      return;
    }
    wx.makePhoneCall({ phoneNumber: phone });
  },

  onShow() {
    var bar = typeof this.getTabBar === 'function' && this.getTabBar();
    if (bar) bar.setData({ selected: 0 });
    var company = getApp().getCompany();
    // 业主视图：四个工具入口点进去都会被全局守卫拦，不如直接换成「我的工地」
    var isOwner = getApp().isOwnerMode();
    this.setData({
      brand: company.brand,
      // 原先写死「{{city}}旧房翻新 · 免费量房 · 闭口报价」，那是各家自己的承诺
      heroSlogan: company.slogan || shareUtil.TAGLINE,
      phone: company.phone,
      promises: aboutContent.promiseTitles(company, 4),
      isOwner: isOwner
    });
    wx.setNavigationBarTitle({ title: company.brand || '装修助手' });
    // 首页是转发入口，显式打开菜单：朋友圈从微信 8.0 起是主要传播口
    shareUtil.enableShare(true);
    this.refreshActive();
    if (!isOwner) this.loadFeedbackHint();
    var shown = false;
    try { shown = wx.getStorageSync("guide-shown"); } catch (e) {}
    // 朋友圈单页模式里跳转/弹窗都不完整，别用引导弹窗挡住卡片内容
    this.setData({ showGuide: !shown && !isOwner && !shareUtil.isTimelinePreview() });
  },

  // 业主反馈提示：师傅不会主动挨个项目点进去看，
  // 首页给一条直达入口，不然反馈提交了也没人跟进。
  loadFeedbackHint() {
    var that = this;
    require('../../utils/api.js').listFeedback('').then(function (r) {
      var unread = (r.list || []).filter(function (f) { return !f.read; });
      if (!unread.length) {
        that.setData({ fbHint: null });
        return;
      }
      var f = unread[0];
      var p = getApp().getProject(f.pid);
      var who = p ? (p.name || p.addr || '业主') : '业主';
      that.setData({
        fbHint: {
          pid: f.pid,
          text: who + (f.kind === 'confirm' ? ' 确认了报价' : ' 提出了疑问'),
          more: unread.length - 1
        }
      });
    }, function () { /* 反馈没读出来不影响首页其他内容 */ });
  },

  openFeedback() {
    if (!this.data.fbHint) return;
    if (this.timelineBlocked()) return;
    wx.vibrateShort({type:'light'});
    wx.navigateTo({ url: '/pages/project/project?pid=' + encodeURIComponent(this.data.fbHint.pid) });
  },

  goSites() {
    if (this.timelineBlocked()) return;
    wx.vibrateShort({type:'light'});
    wx.navigateTo({ url: '/pages/sites/sites' });
  },

  openGuide() {
    wx.vibrateShort({type:'light'});
    this.setData({ showGuide: true });
  },

  closeGuide() {
    wx.vibrateShort({type:'light'});
    this.setData({ showGuide: false });
    wx.setStorageSync("guide-shown", true);
  },

  startMeasure() {
    if (this.timelineBlocked()) return;
    wx.vibrateShort({type:'medium'});
    this.setData({ showGuide: false });
    wx.setStorageSync("guide-shown", true);
    wx.navigateTo({ url: this.toolUrl('/pages/measure/measure') });
  },

  onShareAppMessage() {
    return shareUtil.appCard();
  },

  onShareTimeline() {
    return shareUtil.timelineCard('量房、报价、材料，一部手机算清楚');
  }
})
