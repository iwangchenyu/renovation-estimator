var help = require('../../utils/help-content.js');
var timeUtil = require('../../utils/time.js');
var shareUtil = require('../../utils/share.js');

// 发布版取真实版本号，开发版/体验版拿不到就如实标注（与「我的」页一致）
function versionText() {
  var ver = '';
  try {
    var info = wx.getAccountInfoSync();
    ver = (info && info.miniProgram && info.miniProgram.version) || '';
  } catch (e) {}
  return ver ? 'v' + String(ver).replace(/^v/i, '') : '开发版';
}

function deviceText() {
  var d = {};
  var b = {};
  try { d = wx.getDeviceInfo ? wx.getDeviceInfo() : {}; } catch (e) {}
  try { b = wx.getAppBaseInfo ? wx.getAppBaseInfo() : {}; } catch (e) {}
  return [
    d.model || '', d.system || '',
    b.SDKVersion ? '基础库 ' + b.SDKVersion : '',
    b.version ? '微信 ' + b.version : ''
  ].filter(function (s) { return !!s; }).join(' · ');
}

Page({
  data: {
    keyword: '',
    searching: false,
    sections: [],
    matched: 0,
    isOwner: false,
    phone: '',
    phoneFmt: '',
    kinds: help.FEEDBACK_KINDS,
    kind: help.FEEDBACK_KINDS[0],
    body: '',
    bodyLen: 0,
    fbMax: help.FEEDBACK_MAX
  },

  onLoad(query) {
    var q = query || {};
    var c = getApp().getCompany();
    var phone = String(c.phone || '');
    this._open = {};
    this._kwTimer = null;
    // 别的页面可以带 ?id=xxx 直接落到某条答案，或 ?q=关键词 直接搜
    var hit = q.id ? help.find(q.id) : null;
    if (hit) this._open[hit.id] = true;
    this.setData({
      isOwner: getApp().isOwnerMode(),
      phone: phone,
      phoneFmt: phone.replace(/(\d{3})(\d{4})(\d{4})/, '$1-$2-$3'),
      keyword: q.q ? String(q.q) : ''
    });
    this.render();
    wx.setNavigationBarTitle({ title: '帮助中心' });
    // ?id=xxx 落到某条答案；?fb=1 直接落到反馈框（关于我们的「意见反馈」走这条）
    var target = hit ? '#q-' + hit.id : (q.fb ? '#fb-card' : '');
    if (target) {
      setTimeout(function () {
        wx.pageScrollTo({ selector: target, offsetTop: -16, duration: 200 });
      }, 60);
    }
  },

  onUnload() {
    if (this._kwTimer) { clearTimeout(this._kwTimer); this._kwTimer = null; }
  },

  render() {
    var searching = !!String(this.data.keyword || '').trim();
    var open = this._open || {};
    var isOwner = this.data.isOwner;
    var n = 0;
    var sections = help.search(this.data.keyword, isOwner).map(function (sec) {
      return {
        id: sec.id,
        name: sec.name,
        items: sec.items.map(function (it) {
          n++;
          return {
            id: it.id, q: it.q, a: it.a, go: it.go || null,
            // 搜索时全部展开，否则命中了还要再点一次才看得到答案
            open: searching || !!open[it.id]
          };
        })
      };
    });
    this.setData({ sections: sections, matched: n, searching: searching });
  },

  onKeyword(e) {
    var that = this;
    var v = e.detail.value;
    this.setData({ keyword: v });
    if (this._kwTimer) clearTimeout(this._kwTimer);
    this._kwTimer = setTimeout(function () {
      that._kwTimer = null;
      that.render();
    }, 200);
  },

  clearKeyword() {
    if (this._kwTimer) { clearTimeout(this._kwTimer); this._kwTimer = null; }
    this.setData({ keyword: '' });
    this.render();
  },

  toggle(e) {
    var id = e.currentTarget.dataset.id;
    if (!id) return;
    if (this._open[id]) delete this._open[id];
    else this._open[id] = true;
    this.render();
  },

  go(e) {
    var ds = e.currentTarget.dataset;
    var url = ds.url;
    if (!url) return;
    wx.vibrateShort({ type: 'light' });
    // tabBar 页只能用 switchTab，navigateTo 会静默失败
    if (ds.tab) wx.switchTab({ url: url });
    else wx.navigateTo({ url: url });
  },

  setKind(e) {
    this.setData({ kind: e.currentTarget.dataset.k });
  },

  onBody(e) {
    var v = e.detail.value;
    this.setData({ body: v, bodyLen: String(v || '').length });
  },

  // 反馈没有后端通道：写清楚 → 复制 → 交给客服。
  // 不谎称「已提交」，也不把客户资料塞进诊断信息。
  copyFeedback() {
    var body = String(this.data.body || '').trim();
    if (!body) {
      wx.showToast({ title: '先写一下遇到的问题或建议', icon: 'none' });
      return;
    }
    var txt = help.feedbackText({
      kind: this.data.kind,
      body: body,
      version: versionText(),
      device: deviceText(),
      role: this.data.isOwner ? '业主视图' : '师傅视图',
      at: timeUtil.formatDateTime(Date.now(), true)
    });
    wx.vibrateShort({ type: 'light' });
    wx.setClipboardData({
      data: txt,
      success() {
        wx.showModal({
          title: '反馈内容已复制',
          content: '还没有发送。请把复制的内容粘贴给客服微信，或拨打客服电话说明。',
          showCancel: false,
          confirmText: '知道了'
        });
      },
      fail() { wx.showToast({ title: '复制失败，请重试', icon: 'none' }); }
    });
  },

  callPhone() {
    var phone = this.data.phone || getApp().getCompany().phone;
    if (!phone) {
      wx.showToast({ title: '师傅还没设置客服电话', icon: 'none' });
      return;
    }
    wx.makePhoneCall({ phoneNumber: String(phone) });
  },

  onShareAppMessage() {
    return shareUtil.appCard('帮助中心 · 按任务找答案');
  }
})