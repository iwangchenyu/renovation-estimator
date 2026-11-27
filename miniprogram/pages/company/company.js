var phoneUtil = require('../../utils/phone.js');
var api = require('../../utils/api.js');
var companySettings = require('../../utils/company-settings.js');
var aboutContent = require('../../utils/about-content.js');

Page({
  data: {
    brand: '', company: '', phone: '', city: '', slogan: '',
    // 业绩数字改为可填项：默认留空，填了才在「关于我们」展示。
    // 原先硬编码「12+年 / 800+工地 / 0增项」，所有师傅共用一套，属虚假宣传风险。
    years: '', projects: '', addons: '',
    // 品牌库里的「本工地采用」标按这一行匹配，留空则不显示任何标
    brands: '',
    // 「关于我们」正文同样交回各家自己填，默认收起，不占满整屏
    aboutOpen: false,
    aboutIntro: '', aboutAdv: '', aboutFlow: '', aboutQuality: '', aboutService: '', aboutHours: '',
    bound: false,
    canEdit: true,
    checking: false,
    // 权限还没读到 ≠ 你没权限：两者文案不同，前者能自己解决（重新读取），
    // 后者要去找管理员。混成一句会把人指给帮不上忙的人。
    permError: false,
    // 本机改动与云端的差额：未上传几条 / 刚补传过几条，页头一行说清
    cloudNotice: '',
    cloudRetry: false,
    dirty: false
  },

  onLoad() {
    if (getApp().guardOwnerPage()) return;
    // 返回拦截的当前状态与改动基线，都由 fill/markDirty 维护
    this._base = '';
    this._guarded = false;
    this._enterAt = Date.now();
    this.fill();
    this.refreshPerm();
    this.refreshCloudTip();
  },

  onShow() {
    // 从云同步页返回后绑定状态可能变化
    this.refreshPerm();
    this.refreshCloudTip();
  },

  fill() {
    var c = getApp().getCompany();
    var st = c.stats || {};
    var ab = aboutContent.form(c);
    this.setData({
      brand: c.brand || '', company: c.company || '', phone: c.phone || '',
      city: c.city || '', slogan: c.slogan || '',
      years: st.years || '', projects: st.projects || '', addons: st.addons || '',
      brands: c.brands || '',
      aboutIntro: ab.intro, aboutAdv: ab.adv, aboutFlow: ab.flow,
      aboutQuality: ab.quality, aboutService: ab.service, aboutHours: ab.hours
    });
    // 本机档案与云端拉回来的配置都以此刻的值为基线，见 resetBaseline
    this.resetBaseline();
  },

  formValues() {
    var d = this.data;
    return {
      brand: d.brand, company: d.company, phone: d.phone, city: d.city, slogan: d.slogan,
      years: d.years, projects: d.projects, addons: d.addons, brands: d.brands,
      aboutIntro: d.aboutIntro, aboutAdv: d.aboutAdv, aboutFlow: d.aboutFlow,
      aboutQuality: d.aboutQuality, aboutService: d.aboutService, aboutHours: d.aboutHours
    };
  },

  // fill 之后以此刻表单值为基线：不把刚加载的内容当成用户改动，
  // 否则一进页面返回就被拦一次。
  resetBaseline() {
    this._base = JSON.stringify(this.formValues());
    this.setData({ dirty: false });
    this.syncLeaveGuard(false);
  },

  markDirty() {
    var dirty = JSON.stringify(this.formValues()) !== this._base;
    this.setData({ dirty: dirty });
    this.syncLeaveGuard(dirty);
  },

  // 公司资料是手动保存的，改完直接返回就丢了，所以用系统返回拦截兜底
  syncLeaveGuard(dirty) {
    if (!wx.enableAlertBeforeUnload) return;
    if (dirty === this._guarded) return;
    this._guarded = dirty;
    if (dirty) wx.enableAlertBeforeUnload({ message: '公司资料改动还没保存，离开后改动将丢失。' });
    else wx.disableAlertBeforeUnload();
  },

  // 公司资料属于公司级配置：开启云同步后只有管理员能改，普通成员只读。
  refreshPerm() {
    var bound = api.isBound();
    if (!bound) {
      this.setData({ bound: false, canEdit: true, checking: false, permError: false });
      return;
    }
    if (companySettings.lastSync()) {
      this.setData({ bound: true, canEdit: companySettings.isAdmin(), checking: false, permError: false });
      return;
    }
    var that = this;
    this.setData({ bound: true, canEdit: false, checking: true, permError: false });
    companySettings.pull(true).then(function () {
      that.fill();
      that.setData({ canEdit: companySettings.isAdmin(), checking: false, permError: false });
      // pull 里可能替用户补传过配置，读完权限顺手把这条说清楚
      that.refreshCloudTip();
    }, function () {
      // 拉不到就维持只读，但要说清是「没读到」并给出重新读取，
      // 挂在「管理员统一维护」上会让人白跑一趟去找帮不上忙的人
      that.setData({ checking: false, permError: true });
    });
  },

  // 公司级配置的上传状态要说得见：本机有改动没上去、或刚被 pull() 自动补传过，
  // 都不能一句不提——后者会让师傅以为只有这台手机变了，实际同事那边跟着变。
  refreshCloudTip() {
    var n = companySettings.pendingCount();
    if (n) {
      this.setData({ cloudNotice: '本机有 ' + n + ' 项公司配置未上传，同事那边还是旧值', cloudRetry: true });
      return;
    }
    var up = companySettings.lastUpload();
    if (up.at && up.at >= (this._enterAt || 0)) {
      this.setData({ cloudNotice: '刚自动补传了 ' + up.n + ' 项公司配置，全公司生效', cloudRetry: false });
      return;
    }
    this.setData({ cloudNotice: '', cloudRetry: false });
  },

  retryCloud() {
    var that = this;
    companySettings.flushPending().then(function (n) {
      var left = companySettings.pendingCount();
      wx.showToast({
        title: left ? ('仍有 ' + left + ' 项没传上去，检查网络后再试') : (n ? '已上传 ' + n + ' 项' : '没有待上传的改动'),
        icon: 'none'
      });
      that.refreshCloudTip();
    });
  },

  onBrand(e) { this.setData({ brand: e.detail.value }); this.markDirty(); },
  onCompany(e) { this.setData({ company: e.detail.value }); this.markDirty(); },
  onPhone(e) { this.setData({ phone: e.detail.value }); this.markDirty(); },
  onCity(e) { this.setData({ city: e.detail.value }); this.markDirty(); },
  onSlogan(e) { this.setData({ slogan: e.detail.value }); this.markDirty(); },
  onYears(e) { this.setData({ years: e.detail.value }); this.markDirty(); },
  onProjects(e) { this.setData({ projects: e.detail.value }); this.markDirty(); },
  onAddons(e) { this.setData({ addons: e.detail.value }); this.markDirty(); },
  onBrands(e) { this.setData({ brands: e.detail.value }); this.markDirty(); },

  toggleAbout() { this.setData({ aboutOpen: !this.data.aboutOpen }); },
  onAboutIntro(e) { this.setData({ aboutIntro: e.detail.value }); this.markDirty(); },
  onAboutAdv(e) { this.setData({ aboutAdv: e.detail.value }); this.markDirty(); },
  onAboutFlow(e) { this.setData({ aboutFlow: e.detail.value }); this.markDirty(); },
  onAboutQuality(e) { this.setData({ aboutQuality: e.detail.value }); this.markDirty(); },
  onAboutService(e) { this.setData({ aboutService: e.detail.value }); this.markDirty(); },
  onAboutHours(e) { this.setData({ aboutHours: e.detail.value }); this.markDirty(); },

  save() {
    if (this.data.permError) {
      wx.showToast({ title: '公司配置还没读到，请先重新读取', icon: 'none' });
      return;
    }
    if (!this.data.canEdit) {
      wx.showToast({ title: '公司信息由管理员维护', icon: 'none' });
      return;
    }
    var d = this.data;
    if (!d.brand) { wx.showToast({ title: '请填公司简称', icon: 'none' }); return; }
    var phone = phoneUtil.normalizePhone(d.phone);
    if (!phoneUtil.isValidPhone(phone)) {
      wx.showToast({ title: '请填 7–12 位客服电话', icon: 'none' });
      return;
    }
    // 在原有配置上合并，不要整体替换 —— 否则会丢掉 watermark 等不在本页编辑的字段
    var cfg = Object.assign({}, getApp().getCompany(), {
      brand: d.brand, company: d.company, phone: phone,
      city: d.city, slogan: d.slogan,
      brands: String(d.brands || '').trim().slice(0, 120),
      stats: {
        years: String(d.years || '').trim(),
        projects: String(d.projects || '').trim(),
        addons: String(d.addons || '').trim()
      },
      about: aboutContent.toStore({
        intro: d.aboutIntro, adv: d.aboutAdv, flow: d.aboutFlow,
        quality: d.aboutQuality, service: d.aboutService, hours: d.aboutHours
      })
    });
    if (!getApp().setCompany(cfg)) {
      wx.showToast({ title: '保存失败', icon: 'none' });
      return;
    }
    // 已分享出去的项目带着旧的电话快照：同步刷新本机所有项目，
    // 否则业主继续看到改之前的联系方式。
    try {
      var snap = {
        brand: cfg.brand || '', company: cfg.company || '', phone: cfg.phone || '',
        slogan: cfg.slogan || '', city: cfg.city || ''
      };
      var list = wx.getStorageSync('project-list') || [];
      var stamp = new Date().toISOString();
      var changed = false;
      list.forEach(function (p) {
        var c = p.company || {};
        if (c.brand === snap.brand && c.company === snap.company && c.phone === snap.phone &&
            c.slogan === snap.slogan && c.city === snap.city) return;
        p.company = snap;
        // 增量上推按 updatedAt 挑项目：不标时间，这次改的电话就推不到云端，
        // 业主最长要等 24 小时的强制全量才能看到新号码。
        p.updatedAt = stamp;
        changed = true;
      });
      if (changed) {
        wx.setStorageSync('project-list', list);
        getApp().syncToCloud();
      }
    } catch (e) {}
    companySettings.pushKeyReport('profile');
    this.setData({ phone: phone });
    // 已落盘就撤掉返回拦截，否则用户点返回还要再确认一次"没保存"
    this.resetBaseline();
    wx.showToast({ title: '已保存', icon: 'success' });
    setTimeout(function () { wx.navigateBack(); }, 800);
  },

  onShareAppMessage() {
    return require('../../utils/share.js').appCard();
  }
})
