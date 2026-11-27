var api = require('../../utils/api.js');
var companySettings = require('../../utils/company-settings.js');
var share = require('../../utils/share.js');

function expiryText(s) {
  var m = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})/.exec(String(s || ''));
  if (!m) return '';
  return Number(m[2]) + '月' + Number(m[3]) + '日 ' + m[4] + ':' + m[5];
}

function normalizeCode(v) {
  return String(v || '').trim().toUpperCase();
}

Page({
  data: {
    code: '',
    loading: false,
    error: '',
    info: null,
    joining: false
  },

  onLoad(options) {
    if (getApp().guardOwnerPage()) return;
    var code = normalizeCode(options && options.code);
    this.setData({ code: code });
    if (code) this.check(code);
  },

  onShow() {
    share.enableShare(false);
  },

  onCode(e) {
    this.setData({ code: normalizeCode(e.detail.value) });
  },

  submitCode() {
    this.check(this.data.code);
  },

  goMine() {
    wx.reLaunch({ url: '/pages/mine/mine' });
  },

  check(code) {
    var that = this;
    code = normalizeCode(code);
    this.setData({ code: code });
    if (!/^[A-Z2-9]{8}$/.test(code)) {
      this.setData({ info: null, error: '邀请码为 8 位字母或数字，请核对后重试' });
      return;
    }
    this.setData({ loading: true, error: '', info: null });
    // 邀请码查询同样需要登录令牌；静默登录失败时让用户重试，不弹授权
    api.ensureToken(false).then(function () {
      return api.getInviteInfo(code);
    }).then(function (res) {
      if (!res || !res.ok) throw new Error((res && res.msg) || '邀请码已失效');
      that.setData({
        loading: false,
        info: Object.assign({}, res, {
          expText: expiryText(res.expires)
        })
      });
    }).catch(function (e) {
      that.setData({
        loading: false,
        error: (e && e.code === 'network')
          ? '网络不可用，请稍后重试'
          : ((e && e.message) || '邀请码已失效')
      });
    });
  },

  join() {
    var that = this;
    if (this.data.joining || !this.data.info || this.data.info.joined) return;
    this.setData({ joining: true });
    api.joinCompany(this.data.code).then(function (res) {
      var admin = Number(res && res.is_admin) === 1;
      // 换公司：清掉上一家的公司级配置，按新公司重新下发；个人主题不重置
      companySettings.resetLocal();
      return companySettings.pull(true).catch(function () {}).then(function () { return admin; });
    }).then(function (admin) {
      that.setData({ joining: false });
      wx.showModal({
        title: '已加入' + (that.data.info.brand || '公司'),
        content: admin
          ? '你已成为管理员，可以修改公司资料、报价口径与界面配置。'
          : '公司资料、水印、报价口径与界面配置已同步到本机。',
        showCancel: false,
        confirmText: '知道了',
        success() { wx.reLaunch({ url: '/pages/mine/mine' }); }
      });
    }).catch(function (e) {
      that.setData({ joining: false });
      var msg = (e && e.message) || '加入失败，请稍后重试';
      if (e && e.code === 'http-409') {
        wx.showModal({
          title: '请先退出当前公司',
          content: msg + '。退出后会回到个人空间，再加入新公司。',
          confirmText: '去团队页',
          success(res) {
            if (res.confirm) wx.navigateTo({ url: '/pages/team/team' });
          }
        });
        return;
      }
      wx.showToast({ title: msg, icon: 'none' });
    });
  },

  onShareAppMessage() {
    var info = this.data.info;
    if (info && !info.joined) {
      return {
        title: '加入' + (info.brand || '我的团队') + '，一起量房报价',
        path: '/pages/join/join?code=' + this.data.code,
        imageUrl: share.COVER
      };
    }
    return share.appCard('装修团队协作 · 共用公司资料与报价口径');
  }
});
