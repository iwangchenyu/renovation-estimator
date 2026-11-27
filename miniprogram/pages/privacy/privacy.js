var privacy = require('../../utils/privacy.js');

Page({
  data: {
    phone: '',
    brand: '',
    wipeMsg: ''
  },

  onLoad() {
    var c = getApp().getCompany();
    this.setData({ phone: c.phone, brand: c.brand });
    wx.setNavigationBarTitle({ title: '隐私政策' });
  },

  openContract() {
    privacy.openContract();
  },

  // 自助删除云端全部数据：个保法要求提供便捷的删除途径，
  // 原先只有「致电客服」一条路不满足要求。只清云端，本机数据不动。
  wipeCloud() {
    if (this._wiping) return;
    var that = this;
    var api = require('../../utils/api.js');
    if (!api.isBound()) {
      wx.showToast({ title: '未开启云同步，云端无数据', icon: 'none' });
      return;
    }
    wx.showModal({
      title: '删除云端全部数据',
      content: '将删除您在 app.mqs.net 上的全部项目、照片与分享链接，不可恢复。本机数据不受影响。确定继续？',
      confirmText: '删除',
      confirmColor: require('../../utils/theme.js').current().vars['--danger-color'],
      success(res) {
        if (!res.confirm) return;
        that._wiping = true;
        that.setData({ wipeMsg: '正在删除...' });
        wx.showLoading({ title: '删除中...', mask: true });
        api.wipeAccount().then(function (r) {
          wx.hideLoading();
          that._wiping = false;
          if (!r.ok) {
            that.setData({ wipeMsg: '' });
            wx.showToast({ title: r.message || '删除失败，请稍后重试', icon: 'none' });
            return;
          }
          var msg = '已删除云端 ' + r.projects + ' 个项目、' + r.photos + ' 张照片';
          that.setData({ wipeMsg: msg });
          wx.showToast({ title: '云端数据已删除', icon: 'success' });
        });
      }
    });
  },

  onShareAppMessage() {
    return require('../../utils/share.js').appCard('隐私政策 · 数据如何使用');
  }
})
