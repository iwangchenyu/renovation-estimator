var data = require('../data.js');
var share = require('../../utils/share.js');

Page({
  data: {
    items: data.ITEMS,
    aiNote: data.AI_NOTE,
    preview: false
  },

  onLoad() {
    wx.setNavigationBarTitle({ title: '营销内容' });
    this.setData({ preview: share.isTimelinePreview() });
  },

  onShow() {
    share.enableShare(true);
  },

  openItem(e) {
    // 单页模式下没有页面栈，跳转会静默失败，只能引导回小程序
    if (this.data.preview) {
      wx.showToast({ title: '请点「前往小程序」查看全文', icon: 'none' });
      return;
    }
    wx.vibrateShort({ type: 'light' });
    wx.navigateTo({ url: '/marketing/detail/detail?id=' + e.currentTarget.dataset.id });
  },

  onShareAppMessage() {
    var brand = '';
    try { brand = getApp().getCompany().brand || ''; } catch (e) {}
    return {
      title: (brand ? brand + ' · ' : '') + '老房翻新施工笔记',
      path: '/marketing/index/index',
      imageUrl: data.ITEMS[0].card
    };
  },

  onShareTimeline() {
    return share.timelineCard('老房翻新施工笔记', data.ITEMS[0].card);
  }
});
