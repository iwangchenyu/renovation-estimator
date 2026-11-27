var aboutContent = require('../../utils/about-content.js');

// 图标按位次循环：条目由各家自己填，数量不固定，图标只做视觉区分
var ADV_ICONS = ['/assets/ic-team.png', '/assets/ic-price.png', '/assets/ic-brand.png', '/assets/ic-camera.png'];
var Q_ICONS = ['/assets/ic-material.png', '/assets/ic-quality.png', '/assets/ic-warranty.png'];

function withIcons(list, icons) {
  return list.map(function (it, i) {
    return { t: it.t, d: it.d, icon: icons[i % icons.length] };
  });
}

Page({
  data: {
    brand: '',
    slogan: '',
    phone: '',
    phoneFmt: '',
    isOwner: false,
    stats: { years: '', projects: '', addons: '' },
    hasStats: false,
    intro: '', hasIntro: false,
    adv: [], hasAdv: false,
    flow: [], hasFlow: false,
    quality: [], hasQuality: false,
    service: '', hasService: false,
    hours: '', hasHours: false
  },

  onLoad() {
    var c = getApp().getCompany();
    var st = c.stats || {};
    var v = aboutContent.resolve(c);
    this.setData({
      brand: c.brand,
      slogan: c.slogan,
      phone: c.phone,
      isOwner: getApp().isOwnerMode(),
      phoneFmt: String(c.phone || '').replace(/(\d{3})(\d{4})(\d{4})/, '$1-$2-$3'),
      // 业绩数字未配置时不展示。原先是硬编码的 12+ / 800+ / 0，
      // 所有师傅共用同一套，与实际不符时构成虚假宣传。
      stats: {
        years: st.years || '',
        projects: st.projects || '',
        addons: st.addons || ''
      },
      hasStats: !!(st.years || st.projects || st.addons),
      intro: v.intro, hasIntro: v.hasIntro,
      adv: withIcons(v.adv, ADV_ICONS), hasAdv: v.hasAdv,
      flow: v.flow, hasFlow: v.hasFlow,
      quality: withIcons(v.quality, Q_ICONS), hasQuality: v.hasQuality,
      service: v.service, hasService: v.hasService,
      hours: v.hours, hasHours: v.hasHours
    });
    wx.setNavigationBarTitle({ title: '关于我们' });
  },

  callPhone() {
    var phone = this.data.phone || getApp().getCompany().phone;
    if (!phone) {
      wx.showToast({ title: '请先在公司信息中设置电话', icon: 'none' });
      return;
    }
    wx.makePhoneCall({ phoneNumber: phone });
  },
  goPrivacy() {
    wx.navigateTo({ url: '/pages/privacy/privacy' });
  },
  goCompany() {
    wx.navigateTo({ url: '/pages/company/company' });
  },
  // 反馈原先只有「拨打电话」一条路：问题说不清，也留不下文字。
  // 统一走帮助中心的反馈框，可写可复制，客服电话仍在那里。
  feedback() {
    wx.navigateTo({ url: '/pages/help/help?fb=1' });
  },

  onShow() {
    require('../../utils/share.js').enableShare(true);
  },

  onShareAppMessage() {
    return require('../../utils/share.js').appCard('量房、报价、材料，一部手机算清楚');
  },

  onShareTimeline() {
    // 原来写死「自有师傅班组 · 闭口报价」，那是各家公司自己的承诺，不该由模板替他们说
    return require('../../utils/share.js').timelineCard();
  }
})
