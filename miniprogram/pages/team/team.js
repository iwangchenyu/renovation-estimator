var api = require('../../utils/api.js');
var companySettings = require('../../utils/company-settings.js');
var share = require('../../utils/share.js');
var theme = require('../../utils/theme.js');

function firstChar(name) {
  var s = String(name || '').trim();
  return s ? s.slice(0, 1) : '员';
}

function dateText(s) {
  var m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(s || ''));
  return m ? m[1] + '-' + m[2] + '-' + m[3] : '';
}

function expiryText(s) {
  var m = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})/.exec(String(s || ''));
  if (!m) return '';
  return Number(m[2]) + '月' + Number(m[3]) + '日 ' + m[4] + ':' + m[5];
}

Page({
  data: {
    bound: false,
    loading: true,
    error: '',
    company: '',
    brand: '',
    companyName: '',
    isAdmin: false,
    myName: '',
    myInitial: '员',
    members: [],
    activeInvite: null,
    canLeave: false
  },

  onShow() {
    if (getApp().guardOwnerPage()) return;
    share.enableShare(false);
    this.load();
  },

  load() {
    var that = this;
    if (!api.isBound()) {
      this.setData({ bound: false, loading: false, error: '' });
      return;
    }
    this.setData({ bound: true, loading: true, error: '' });
    // 先按公司下发一次配置，团队页的管理员身份与公司名以服务端为准
    companySettings.pull(true).catch(function () {}).then(function () {
      return api.getCompanyTeam();
    }).then(function (res) {
      if (!res || !res.ok) throw new Error((res && res.msg) || '读取失败');
      var members = (res.members || []).map(function (m) {
        return {
          uid: m.uid,
          name: m.name || '未命名成员',
          initial: firstChar(m.name),
          admin: !!m.admin,
          me: !!m.me,
          joined: dateText(m.joined)
        };
      });
      var inv = (res.invites || [])[0] || null;
      that.setData({
        loading: false,
        error: '',
        company: res.company || '',
        brand: res.brand || '',
        companyName: res.company_name || '',
        isAdmin: Number(res.is_admin) === 1,
        myName: res.name || '',
        myInitial: firstChar(res.name),
        members: members,
        canLeave: members.length > 1 && res.company !== 'default',
        activeInvite: inv ? {
          code: inv.code,
          uses: Number(inv.uses) || 0,
          max: Number(inv.max) || 0,
          expires: inv.expires,
          expiresText: expiryText(inv.expires)
        } : null
      });
    }).catch(function (e) {
      that.setData({ loading: false, error: (e && e.message) || '网络不可用，请稍后重试' });
    });
  },

  goSync() {
    wx.navigateTo({ url: '/pages/sync/sync' });
  },

  editName() {
    var that = this;
    wx.showModal({
      title: '我的昵称',
      editable: true,
      // editable 弹窗里 content 会作为输入框初值，直接放当前昵称方便修改；
      // 之前放「当前昵称：xxx」再点确定，会把整句写进昵称。
      content: this.data.myName || '',
      placeholderText: this.data.myName ? '输入新的昵称' : '同事看到的名字',
      success(res) {
        if (!res.confirm) return;
        var name = String(res.content || '').trim();
        if (!name) {
          wx.showToast({ title: '昵称不能为空', icon: 'none' });
          return;
        }
        wx.showLoading({ title: '保存中...', mask: true });
        api.updateMyName(name).then(function () {
          wx.hideLoading();
          wx.showToast({ title: '已更新', icon: 'success' });
          that.load();
        }).catch(function (e) {
          wx.hideLoading();
          wx.showToast({ title: (e && e.message) || '保存失败', icon: 'none' });
        });
      }
    });
  },

  toggleAdmin(e) {
    var d = e.currentTarget.dataset;
    var next = !d.admin;
    var that = this;
    wx.showModal({
      title: next ? '设为管理员' : '取消管理员',
      content: next
        ? '将允许「' + d.name + '」修改公司资料、报价口径与界面配置。'
        : '将收回「' + d.name + '」的公司配置权限，对方仍可查看。',
      success(res) {
        if (!res.confirm) return;
        wx.showLoading({ title: '处理中...', mask: true });
        api.setMemberAdmin(d.uid, next).then(function () {
          wx.hideLoading();
          wx.showToast({ title: next ? '已设为管理员' : '已取消管理员', icon: 'success' });
          that.load();
        }).catch(function (err) {
          wx.hideLoading();
          wx.showToast({ title: (err && err.message) || '操作失败', icon: 'none' });
        });
      }
    });
  },

  removeMember(e) {
    var d = e.currentTarget.dataset;
    var that = this;
    wx.showModal({
      title: '移出成员',
      content: '将「' + d.name + '」移出后，对方回到自己的个人空间，不再看到本公司配置。项目数据不受影响。',
      confirmText: '移出',
      confirmColor: theme.current().vars['--danger-color'],
      success(res) {
        if (!res.confirm) return;
        wx.showLoading({ title: '处理中...', mask: true });
        api.removeMember(d.uid).then(function () {
          wx.hideLoading();
          wx.showToast({ title: '已移出', icon: 'success' });
          that.load();
        }).catch(function (err) {
          wx.hideLoading();
          wx.showToast({ title: (err && err.message) || '操作失败', icon: 'none' });
        });
      }
    });
  },

  createInvite() {
    var that = this;
    if (this._inviting) return;
    // 服务端生成新码会作废本公司全部旧码，手里还有有效码时必须先确认
    if (this.data.activeInvite) {
      this._inviting = true;
      wx.showModal({
        title: '重新生成邀请码',
        content: '生成新码后，当前邀请码立即作废，已拿到旧码的同事将无法加入。是否继续？',
        confirmText: '重新生成',
        confirmColor: theme.current().vars['--danger-color'],
        success(res) {
          if (!res.confirm) { that._inviting = false; return; }
          that.runCreateInvite();
        },
        fail() { that._inviting = false; }
      });
      return;
    }
    this.runCreateInvite();
  },

  runCreateInvite() {
    var that = this;
    this._inviting = true;
    wx.showLoading({ title: '生成中...', mask: true });
    api.createCompanyInvite(this.data.myName || '').then(function () {
      wx.hideLoading();
      wx.showToast({ title: '邀请码已生成', icon: 'success' });
      that.load();
    }).catch(function (e) {
      wx.hideLoading();
      wx.showToast({ title: (e && e.message) || '生成失败', icon: 'none' });
    }).then(function () {
      that._inviting = false;
    });
  },

  copyCode(e) {
    var code = e.currentTarget.dataset.code;
    if (!code) return;
    wx.setClipboardData({ data: code });
  },

  revokeInvite(e) {
    var code = e.currentTarget.dataset.code;
    var that = this;
    wx.showModal({
      title: '停用邀请码',
      content: '停用后，已经拿到该邀请码的同事将无法再加入。',
      success(res) {
        if (!res.confirm) return;
        wx.showLoading({ title: '处理中...', mask: true });
        api.revokeCompanyInvite(code).then(function () {
          wx.hideLoading();
          wx.showToast({ title: '已停用', icon: 'success' });
          that.load();
        }).catch(function (err) {
          wx.hideLoading();
          wx.showToast({ title: (err && err.message) || '操作失败', icon: 'none' });
        });
      }
    });
  },

  leaveCompany() {
    wx.showModal({
      title: '退出公司',
      content: '退出后回到个人空间，不再共用当前公司的资料与报价口径。你的项目仍保留在本机与云端。',
      confirmText: '退出',
      confirmColor: theme.current().vars['--danger-color'],
      success(res) {
        if (!res.confirm) return;
        wx.showLoading({ title: '处理中...', mask: true });
        api.leaveCompany().then(function () {
          companySettings.resetLocal();
          return companySettings.pull(true).catch(function () {});
        }).then(function () {
          wx.hideLoading();
          wx.showToast({ title: '已退出公司', icon: 'success' });
          setTimeout(function () {
            wx.reLaunch({ url: '/pages/mine/mine' });
          }, 600);
        }).catch(function (e) {
          wx.hideLoading();
          wx.showToast({ title: (e && e.message) || '退出失败', icon: 'none' });
        });
      }
    });
  },

  onShareAppMessage() {
    var inv = this.data.activeInvite;
    if (inv) {
      return {
        title: '加入' + (this.data.brand || '我的团队') + '，一起量房报价',
        path: '/pages/join/join?code=' + inv.code,
        imageUrl: share.COVER
      };
    }
    return share.appCard('装修团队协作 · 共用公司资料与报价口径');
  }
});
