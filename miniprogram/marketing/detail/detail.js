var data = require('../data.js');
var share = require('../../utils/share.js');

Page({
  data: {
    id: '01',
    no: '01',
    title: '',
    headline: '',
    cover: '',
    card: '',
    note: '',
    topics: [],
    blocks: [],
    brand: '',
    aiNote: data.AI_NOTE,
    preview: false
  },

  onLoad(query) {
    var item = data.byId(query && query.id) || data.ITEMS[0];
    var brand = '';
    try { brand = getApp().getCompany().brand || ''; } catch (e) {}
    this.setData({
      id: item.id,
      no: item.no,
      title: item.title,
      headline: item.headline,
      cover: item.cover,
      card: item.card,
      note: item.note,
      topics: item.topics,
      blocks: item.body.map(function (b, i) {
        return { t: b.t, v: b.v, i: i };
      }),
      brand: brand,
      // 朋友圈单页模式：没有 tabBar 和页面跳转，底部工具条用不了
      preview: share.isTimelinePreview()
    });
    wx.setNavigationBarTitle({ title: item.title });
  },

  onShow() {
    share.enableShare(true);
  },

  copyText() {
    var item = data.byId(this.data.id);
    if (!item) return;
    wx.setClipboardData({
      data: data.plainText(item),
      success() {
        wx.showToast({ title: '文案已复制', icon: 'success' });
      }
    });
  },

  saveCover() {
    var that = this;
    wx.getImageInfo({
      src: that.data.cover,
      success(res) {
        wx.saveImageToPhotosAlbum({
          filePath: res.path,
          success() {
            wx.showToast({ title: '已保存到相册', icon: 'success' });
          },
          fail(err) {
            if (err && /auth|deny|cancel/i.test(err.errMsg || '')) {
              wx.showModal({
                title: '需要相册权限',
                content: '保存主图需要允许访问相册，去设置里打开后再试。',
                confirmText: '去设置',
                success(r) { if (r.confirm) wx.openSetting(); }
              });
              return;
            }
            wx.showToast({ title: '保存失败，请重试', icon: 'none' });
          }
        });
      },
      fail() {
        wx.showToast({ title: '图片读取失败', icon: 'none' });
      }
    });
  },

  onShareAppMessage() {
    var item = data.byId(this.data.id) || data.ITEMS[0];
    return {
      title: share.brandTitle(item.title) || item.title,
      path: '/marketing/detail/detail?id=' + item.id,
      imageUrl: item.card
    };
  },

  onShareTimeline() {
    var item = data.byId(this.data.id) || data.ITEMS[0];
    return share.timelineCard(item.title, item.card, 'id=' + item.id);
  }
});
