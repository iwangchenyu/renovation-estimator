var api = require('../../utils/api.js');
var companySettings = require('../../utils/company-settings.js');
var syncStatus = require('../../utils/sync-status.js');

Page({
  data: {
    bound: false,
    syncOn: false,
    switched: false,
    agreed: false,
    lastSync: ''
  },

  onShow() {
    if (getApp().guardOwnerPage()) return;
    this.setData({
      bound: api.isBound(),
      // 开关显示的是"用户要不要同步"，不是令牌新不新鲜：
      // 令牌过期时 push 会自动续期，这里跟着令牌走会把开着的功能显示成关闭
      syncOn: api.syncWanted(),
      switched: api.accountSwitched(),
      lastSync: wx.getStorageSync('last-sync') || ''
    });
  },

  onAgreeChange(e) {
    var v = e.detail.value || [];
    this.setData({ agreed: v.length > 0 });
  },

  openPrivacy() {
    wx.navigateTo({ url: '/pages/privacy/privacy' });
  },

  // 手动备份不在这页：把去「数据迁移」的路放在首屏，省得用户退回「我的」再翻
  goMigration() {
    wx.vibrateShort({ type: 'light' });
    wx.navigateTo({ url: '/pages/migration/migration' });
  },

  deleteCloudTip() {
    wx.showModal({
      title: '删除云端数据',
      content: '在「历史项目」中删除某个项目时，本机会同时删除对应云端项目与照片。关闭同步不会删除云端数据。',
      showCancel: false
    });
  },

  wechatBind() {
    if (!this.data.agreed) {
      wx.showToast({ title: '请先阅读并同意隐私政策', icon: 'none' });
      return;
    }
    var that = this;
    if (!this.data.bound) wx.showLoading({ title: '微信登录中...', mask: true });
    var enable = this.data.bound ? Promise.resolve(true) : api.enableSync();
    enable.then(function (ok) {
      wx.hideLoading();
      if (!ok) {
        wx.showToast({ title: '登录失败，请检查网络', icon: 'none' });
        return;
      }
      api.setSyncConsent('on');
      api.clearAccountSwitched();
      that.setData({ bound: api.isBound(), syncOn: true, switched: false });
      that.syncNow();
    });
  },

  syncNow() {
    if (!api.syncWanted()) {
      wx.showToast({ title: '请先开启云同步', icon: 'none' });
      return;
    }
    var that = this;
    wx.showLoading({ title: '同步中...', mask: true });
    api.pushAll().then(function (pushRes) {
      if (!pushRes || !pushRes.ok) {
        throw new Error((pushRes && pushRes.message) || '上传失败');
      }
      // 记录被内容安全拦截的项目数，稍后提示用户
      that._blockedCount = Array.isArray(pushRes.blocked) ? pushRes.blocked.length : 0;
      // 补传失败的照片：项目本身推上去了，但云端是缺图的，不能只报"同步完成"
      that._photoFailed = pushRes.photoFailed || 0;
      // 单个就超过云端体积上限、分片也救不回来的项目
      that._tooLarge = Array.isArray(pushRes.tooLarge) ? pushRes.tooLarge.length : 0;
      return api.pullMerge();
    }).then(function (pullRes) {
      wx.hideLoading();
      if (!pullRes || !pullRes.ok) {
        throw new Error((pullRes && pullRes.message) || '拉取失败');
      }
      // 公司配置独立于项目同步：失败只留在本机待传，不影响项目同步结果
      companySettings.syncAll().catch(function () {});
      // 缺图、漏项目、没过内容安全检测都不算"同步完成"：业主和其他设备此刻看不到这些内容
      var gaps = [];
      if (that._photoFailed > 0) gaps.push('照片缺' + that._photoFailed + '张');
      if (that._tooLarge > 0) gaps.push('项目未传' + that._tooLarge + '个');
      if (that._blockedCount > 0) gaps.push('内容未过检' + that._blockedCount + '个');
      var ts = formatNow();
      wx.setStorageSync('last-sync', ts);
      that.setData({ lastSync: ts });
      if (gaps.length) {
        // 留一条状态给「我的」那格：toast 一闪而过，用户过后就不知道云端还缺东西
        syncStatus.mark(gaps.join('，') + '未上传');
        var msg = '已同步，' + gaps.join('，');
        wx.showToast({ title: msg, icon: 'none' });
      } else {
        syncStatus.clear();
        var done = '同步完成';
        if (pullRes.added) done += '，新增' + pullRes.added + '个项目';
        if (pullRes.updated) done += '，更新' + pullRes.updated + '个项目';
        wx.showToast({ title: done, icon: 'success' });
      }
      // 被拦下的项目、没传上去的照片、超大项目都单独提示
      if (that._blockedCount > 0 || gaps.length) {
        var lines = [];
        if (that._blockedCount > 0) {
          lines.push('有 ' + that._blockedCount + ' 个项目的文字内容未通过微信内容安全检测，'
            + '已保留在本机、未上传到云端。请修改其中的客户姓名、小区名或备注后重新同步。');
        }
        if (that._photoFailed > 0) {
          lines.push(that._photoFailed + ' 张照片没传上去（多为超过 5MB 或格式不支持），'
            + '本机还能看到，但业主和其他设备打不开。下次同步会自动重试。');
        }
        if (that._tooLarge > 0) {
          lines.push(that._tooLarge + ' 个项目单个体积超过了云端上限，没能上传。'
            + '本机还能打开，业主那边看不到。请删掉该项目里过多的历史照片或记录后重试。');
        }
        setTimeout(function () {
          wx.showModal({
            title: '同步不完整',
            content: lines.join('\n'),
            showCancel: false
          });
        }, 1500);
      }
    }).catch(function (e) {
      wx.hideLoading();
      syncStatus.mark((e && e.message) || '同步失败，请检查网络后重试');
      wx.showToast({ title: (e && e.message) || '同步失败，请检查网络后重试', icon: 'none' });
    });
  },

  doUnbind() {
    var that = this;
    wx.showModal({
      title: '关闭云同步',
      content: '关闭后不再上传或拉取项目，本机项目与云端数据都保留，登录状态也不会退出。确定关闭？',
      success(res) {
        if (res.confirm) {
          api.disableSync();
          that.setData({ syncOn: false, agreed: false });
          wx.showToast({ title: '已关闭云同步', icon: 'success' });
        }
      }
    });
  },

  onShareAppMessage() {
    return require('../../utils/share.js').appCard('云端同步 · 换手机也能找回项目');
  }
});

var formatNow = require('../../utils/common.js').formatNow;
