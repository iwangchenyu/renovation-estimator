var uiConfig = require('../../utils/ui-config.js');
var common = require('../../utils/common.js');
var photoRefs = require('../../utils/photo-refs.js');

// 本地文件总配额 200MB（微信小程序文件系统上限），超过后 saveFile 会失败、照片变白图
var FILE_LIMIT = 200 * 1024 * 1024;

function fmtKb(kb) {
  kb = Number(kb) || 0;
  return kb >= 1024 ? (kb / 1024).toFixed(1) + 'MB' : Math.round(kb) + 'KB';
}

function fmtBytes(bytes) {
  bytes = Number(bytes) || 0;
  if (bytes <= 0) return '0KB';
  if (bytes >= 1048576) return (bytes / 1048576).toFixed(1) + 'MB';
  return Math.max(1, Math.round(bytes / 1024)) + 'KB';
}

// fs.stat 的返回结构在基础库/开发者工具之间不一致：
// 有的直接给 Stats，有的包在 res.stats 里；isFile 有的是方法、有的是布尔，
// 老版本只有 mode。拿不到明确类型时按普通文件处理（目录名不会命中图片扩展名）。
function statFileSize(res) {
  var st = (res && res.stats) || res;
  if (!st) return null;
  var isFile = true;
  if (typeof st.isFile === 'function') isFile = st.isFile();
  else if (typeof st.isFile === 'boolean') isFile = st.isFile;
  else if (typeof st.isDirectory === 'function') isFile = !st.isDirectory();
  else if (Number(st.mode)) isFile = (Number(st.mode) & 61440) === 32768;
  if (!isFile) return null;
  return typeof st.size === 'number' ? st.size : 0;
}

var ROLE_DESC = {
  company: '我是装修公司：管理名下所有工地，上传施工进度，生成宣传素材。',
  designer: '我是设计师：跟进多个工地现场，拍照留档，记录施工节点。',
  owner: '我是业主：查看自家工地进度，随时了解装修到了哪一步。'
};

// 发布版取真实版本号；开发版/体验版拿不到版本号时如实标注，别写死
function appVersionText() {
  var ver = '';
  try {
    var info = wx.getAccountInfoSync();
    ver = (info && info.miniProgram && info.miniProgram.version) || '';
  } catch (e) {}
  return ver ? 'v' + String(ver).replace(/^v/i, '') : '开发版';
}

Page({
  data: {
    role: 'company',
    roleDesc: ROLE_DESC.company,
    projectCount: 0, siteCount: 0, photoCount: 0,
    syncBound: false,
    brand: '', company: '', phone: '', versionText: '',
    // 存储用量
    storagePct: 0, storageText: '统计中', storageWarn: false,
    filePct: 0, fileText: '统计中', fileCount: 0, fileWarn: false,
    orphanCount: 0, orphanText: '0KB', scanned: false,
    shareOwner: false,
    quick: [], quickCols: 3, menuWork: [], menuCommon: uiConfig.COMMON.company,
    // 入口分组与小节折叠
    sections: [], storageOpen: false, sumText: '统计中', sumWarn: ''
  },

  onShow() {
    var bar = typeof this.getTabBar === 'function' && this.getTabBar();
    if (bar) bar.setData({ selected: 1 });
    var role = wx.getStorageSync("user-role") || 'company';
    // 从分享链接进来的业主会话也要如实显示为业主：
    // 否则这里仍显示「装修公司」，而实际所有编辑入口都被全局守卫拦着
    if (getApp().isOwnerMode()) role = 'owner';
    var shareOwner = getApp().isShareOwner();
    var api = require('../../utils/api.js');
    var company = getApp().getCompany();
    var quick = this.quickItems(role);
    var cfg = uiConfig.get(role);
    this.setData({
      role: role,
      roleDesc: ROLE_DESC[role] || ROLE_DESC.company,
      shareOwner: shareOwner,
      // 清理面板那行文案要用：开了同步就不该劝用户"去备份"，而是"已开启，去查看"
      syncBound: api.syncWanted(),
      brand: company.brand,
      company: company.company,
      phone: company.phone,
      versionText: (company.brand ? company.brand + ' ' : '') + appVersionText(),
      quick: quick.items,
      quickCols: quick.cols,
      menuWork: cfg.menu,
      menuCommon: cfg.common,
      sections: this.buildSections(cfg)
    });

    // 业主视图不展示本机统计与存储运维，也就不必扫一遍文件
    if (shareOwner) return;

    var list = getApp().migrateProjects();
    var sites = 0, photos = 0;
    list.forEach(function (p) {
      var c = p.construction || {};
      var started = false;
      Object.keys(c).forEach(function (k) {
        var arr = Array.isArray(c[k]) ? c[k] : [];
        if (arr.length) started = true;
        photos += arr.length;
      });
      (p.rooms || []).forEach(function (r) {
        photos += (r.photos || []).length;
      });
      // 与工地页同口径：有照片或手工标记过节点算开工，竣工节点完成则不再算在施工地
      common.NODE_KEYS.forEach(function (k) {
        if (common.nodeDone(p, k)) started = true;
      });
      if (started && !common.nodeDone(p, 'finish')) sites++;
    });
    this.setData({ projectCount: list.length, siteCount: sites, photoCount: photos });
    this.scanStorage();
  },

  // —— 存储用量：Storage 键值 + 本地照片文件 ——
  // 与「清空当前」同一套引用口径：项目档案 + 量房草稿 + 业主分享缓存。
  // 漏扫任何一处都会把还在用的照片当孤儿删掉。
  collectUsedPaths() {
    return photoRefs.collectStorageRefs();
  },

  scanStorage() {
    var that = this;
    var curKb = 0, limitKb = 10240;
    try {
      var info = wx.getStorageInfoSync();
      if (info) {
        curKb = info.currentSize || 0;
        limitKb = info.limitSize || 10240;
      }
    } catch (e) {}
    var pct = limitKb > 0 ? Math.min(100, Math.round(curKb / limitKb * 100)) : 0;
    this.setData({
      storagePct: pct,
      storageText: fmtKb(curKb) + ' / ' + fmtKb(limitKb),
      storageWarn: pct >= 80
    });
    that.updateStorageSum();

    var used = this.collectUsedPaths();
    var fs = wx.getFileSystemManager ? wx.getFileSystemManager() : null;
    var dir = wx.env && wx.env.USER_DATA_PATH;
    if (!fs || !dir) {
      that.setData({ scanned: true, fileText: '不可用', fileCount: 0, orphanCount: 0 });
      that._orphanFiles = [];
      that.updateStorageSum();
      return;
    }
    // wx.getSavedFileList 自 2.20.1 起废弃，改读用户文件目录再逐个取大小。
    // 只统计图片：导出 xlsx、备份 json 也在这个目录，不能算成照片，更不能被清理。
    fs.readdir({
      dirPath: dir,
      success(res) {
        var names = (res.files || []).filter(function (n) {
          return n !== '.' && n !== '..' && photoRefs.isPhotoPath(n);
        });
        var files = [];
        var pending = names.length;
        var finish = function () {
          var total = 0, orphan = [], orphanSize = 0;
          files.forEach(function (f) {
            total += f.size || 0;
            if (!used[f.filePath]) {
              orphanSize += f.size || 0;
              orphan.push(f);
            }
          });
          that._orphanFiles = orphan;
          var fp = Math.min(100, Math.round(total / FILE_LIMIT * 100));
          that.setData({
            scanned: true,
            fileCount: files.length,
            filePct: fp,
            fileText: fmtBytes(total),
            fileWarn: fp >= 75,
            orphanCount: orphan.length,
            orphanText: fmtBytes(orphanSize)
          });
          that.updateStorageSum();
        };
        if (!pending) { finish(); return; }
        names.forEach(function (name) {
          var path = dir + '/' + name;
          fs.stat({
            path: path,
            success(st) {
              var size = statFileSize(st);
              if (size !== null) files.push({ filePath: path, size: size });
            },
            complete() {
              pending--;
              if (pending === 0) finish();
            }
          });
        });
      },
      fail() {
        that.setData({ scanned: true, fileText: '不可用', fileCount: 0, orphanCount: 0 });
        that._orphanFiles = [];
        that.updateStorageSum();
      }
    });
  },

  // 折叠态的一行摘要：缓存 + 照片占用 + 张数，警示（可清理 / 接近上限）也要出现在这一行，
  // 否则"折叠"就等于把最该看见的提醒收进了要点开的地方。
  updateStorageSum() {
    var d = this.data;
    var cache = String(d.storageText || '').split(' / ')[0] || '—';
    var photo = d.fileText === '不可用' ? '照片文件不可读' : '照片 ' + d.fileText + ' · ' + (d.fileCount || 0) + ' 张照片';
    var warn = '';
    if (d.orphanCount) warn = d.orphanCount + ' 张照片可清理（' + d.orphanText + '）';
    else if (d.fileWarn) warn = '照片接近 200MB 上限';
    this.setData({
      sumText: (d.scanned ? '缓存 ' + cache + ' · ' + photo : '存储占用统计中'),
      sumWarn: warn
    });
  },

  toggleStorage() {
    wx.vibrateShort({ type: 'light' });
    this.setData({ storageOpen: !this.data.storageOpen });
  },

  cleanStorage() {
    var that = this;
    wx.vibrateShort({ type: 'light' });
    if (!this.data.scanned) {
      wx.showToast({ title: '正在扫描，请稍候', icon: 'none' });
      return;
    }
    var items = [];
    if (this.data.orphanCount) {
      items.push('清理未引用照片（' + this.data.orphanCount + '个 · ' + this.data.orphanText + '）');
    }
    items.push(this.data.syncBound ? '已开启云同步，去备份' : '开启云同步，避免照片丢失');
    items.push('存储说明');
    wx.showActionSheet({
      itemList: items,
      success(res) {
        var t = items[res.tapIndex] || '';
        if (t.indexOf('清理未引用照片') === 0) that.cleanOrphan();
        else if (t.indexOf('云同步') >= 0) that.goSync();
        else that.showStorageTip();
      },
      fail() { /* 用户点了取消，不算错误 */ }
    });
  },

  cleanOrphan() {
    var that = this;
    // 删除前再收集一次引用：扫描后用户可能又存了草稿或项目，不能按旧结果误删
    var used = this.collectUsedPaths();
    var orphans = (this._orphanFiles || []).filter(function (f) {
      return f && photoRefs.isPhotoPath(f.filePath) && !used[f.filePath];
    });
    if (!orphans.length) {
      wx.showToast({ title: '没有可清理的文件', icon: 'none' });
      return;
    }
    var totalBytes = 0;
    orphans.forEach(function (f) { totalBytes += f.size || 0; });
    wx.showModal({
      title: '清理未引用照片',
      content: '这 ' + orphans.length + ' 个本地照片文件已不在任何项目中（共 ' +
        fmtBytes(totalBytes) + '）。删除后无法恢复，确定清理吗？',
      confirmText: '删除',
      confirmColor: require('../../utils/theme.js').current().vars['--danger-color'],
      success(res) {
        if (!res.confirm) return;
        wx.showLoading({ title: '清理中...', mask: true });
        var fs = wx.getFileSystemManager();
        var paths = orphans.map(function (f) { return f.filePath; });
        var BATCH = 20;
        var ok = 0, failed = 0;
        function next(start) {
          if (start >= paths.length) {
            wx.hideLoading();
            var msg = '已清理 ' + ok + ' 个文件';
            if (failed) msg += '，' + failed + ' 个未删除';
            wx.showToast({ title: msg, icon: failed ? 'none' : 'success' });
            that._orphanFiles = [];
            that.scanStorage();
            return;
          }
          var batch = paths.slice(start, start + BATCH);
          var pending = batch.length;
          batch.forEach(function (fp) {
            fs.unlink({
              filePath: fp,
              success() { ok++; },
              fail() { failed++; },
              complete() {
                pending--;
                if (pending === 0) next(start + BATCH);
              }
            });
          });
        }
        next(0);
      }
    });
  },

  showStorageTip() {
    wx.showModal({
      title: '存储说明',
      content: '微信小程序为每个小程序分配约 10MB 的缓存空间和 200MB 的本地文件空间。\n\n' +
        '缓存数据存放项目档案等文本信息；本地文件存放你拍摄的留档照片。\n\n' +
        '照片占满 200MB 后，新拍的照片只能存成临时文件，下次冷启动会变成白图。' +
        '建议开启云端同步，把照片传到服务器后再清理本地。',
      showCancel: false,
      confirmText: '知道了'
    });
  },

  // 「我的 · 云端同步」是 app.js 两处提示语（换微信后重新开启、关闭同步）指向的唯一路径，
  // 所以它必须真的能把用户送到开关面前。同步本身只在同步页实现一遍：
  // 这里原来另写了一份推拉与缺口播报，文案和那边不一致，还漏掉了公司配置的上云。
  goSync() {
    wx.vibrateShort({ type: 'light' });
    wx.navigateTo({ url: '/pages/sync/sync' });
  },

  // 快捷入口按配置生成；云同步那格显示的是"上一次同步的结果"，
  // 用户在这一格要判断的是备份还新不新、云端有没有缺口，不是本机数据量。
  quickItems(role) {
    var api = require('../../utils/api.js');
    var syncStatus = require('../../utils/sync-status.js');
    var quick = uiConfig.get(role).quick;
    var last = wx.getStorageSync('last-sync') || '';
    var problem = api.syncWanted() ? syncStatus.get() : null;
    var items = quick.items.map(function (it) {
      if (it.key !== 'cloudSync') return it;
      // 只看用户有没有同意，不看令牌新不新鲜：令牌过期时同步会自动续期，
      // 这时写「未登录」会让人白跑一趟登录页，而功能其实一直在备份。
      var desc = !api.syncWanted()
        ? (api.isBound() ? '已关闭 · 去设置' : '未开启 · 去设置')
        : (problem ? '上次同步没完成 · 去处理' : (last || it.desc));
      return Object.assign({}, it, { desc: desc });
    });
    return { cols: quick.cols, items: items };
  },

  // 入口分组：十几个入口一路平铺，找「水印设置」要滚 2.5 屏，按数据/配置/帮助分三段。
  // 这里只搬运 cfg 已经算好的顺序、改名与显隐，不重新排序——
  // 「界面设置」里自定义的东西必须原样带进分组，否则用户的改名和隐藏会失效。
  buildSections(cfg) {
    var DATA_KEYS = ['album', 'marketing'];
    var dataItems = [], configItems = [];
    (cfg && cfg.menu || []).forEach(function (it) {
      (DATA_KEYS.indexOf(it.key) >= 0 ? dataItems : configItems).push(it);
    });
    return [
      { title: '我的数据', items: dataItems },
      { title: '公司与配置', items: configItems },
      { title: '关于与帮助', items: (cfg && cfg.common) || [] }
    ].filter(function (s) { return s.items.length; });
  },

  setRole(e) {
    // 分享会话里的业主不能改身份：这里一旦写入 company 并 endOwnerSession，
    // 客户就拿到了整套师傅视图，冷启动后也回不来。
    if (getApp().isShareOwner()) {
      wx.showToast({ title: '业主视图仅可查看', icon: 'none' });
      return;
    }
    var r = e.currentTarget.dataset.r;
    wx.vibrateShort({ type: 'light' });
    wx.setStorageSync("user-role", r);
    // 切回师傅身份要清掉分享会话，否则全局守卫仍按业主拦截所有编辑页
    if (r !== 'owner') getApp().endOwnerSession();
    var quick = this.quickItems(r);
    var cfg = uiConfig.get(r);
    this.setData({
      role: r,
      roleDesc: ROLE_DESC[r] || ROLE_DESC.company,
      quick: quick.items,
      quickCols: quick.cols,
      menuWork: cfg.menu,
      menuCommon: cfg.common,
      sections: this.buildSections(cfg)
    });
  },

  // 入口统一走配置里的 key，避免 wxml 里散落十几个 bindtap
  onAction(e) {
    var key = e.currentTarget.dataset.k;
    var fn = {
      sites: this.goSites,
      history: this.goHistory,
      cloudSync: this.goSync,
      migration: this.goMigration,
      company: this.goCompany,
      team: this.goTeam,
      watermark: this.setBrand,
      album: this.goAlbum,
      pricing: this.goPricing,
      quoteTpl: this.goQuoteTpl,
      marketing: this.goMarketing,
      uiSettings: this.goUiSettings,
      brand: this.goBrand,
      help: this.goHelp,
      about: this.goAbout,
      privacy: this.goPrivacy,
      phone: this.callPhone
    }[key];
    if (fn) fn.call(this, e);
  },

  goSites() {
    wx.vibrateShort({ type: 'light' });
    wx.navigateTo({ url: '/pages/sites/sites' });
  },
  goHistory() {
    wx.vibrateShort({ type: 'light' });
    wx.navigateTo({ url: '/pages/history/history' });
  },
  goMigration() {
    wx.vibrateShort({ type: 'light' });
    wx.navigateTo({ url: '/pages/migration/migration' });
  },
  setBrand() {
    wx.vibrateShort({ type: 'light' });
    wx.navigateTo({ url: '/pages/watermark/watermark' });
  },
  goAlbum() {
    wx.vibrateShort({ type: 'light' });
    wx.navigateTo({ url: '/pages/album/album' });
  },
  goBrand() {
    wx.vibrateShort({ type: 'light' });
    wx.navigateTo({ url: '/pages/brand/brand' });
  },
  goAbout() {
    wx.vibrateShort({ type: 'light' });
    wx.navigateTo({ url: '/pages/about/about' });
  },
  goHelp() {
    wx.vibrateShort({ type: 'light' });
    wx.navigateTo({ url: '/pages/help/help' });
  },
  goCompany() {
    wx.vibrateShort({ type: 'light' });
    wx.navigateTo({ url: '/pages/company/company' });
  },
  goTeam() {
    wx.vibrateShort({ type: 'light' });
    wx.navigateTo({ url: '/pages/team/team' });
  },
  goPricing() {
    wx.vibrateShort({ type: 'light' });
    wx.navigateTo({ url: '/pages/pricing/pricing' });
  },
  goQuoteTpl() {
    wx.vibrateShort({ type: 'light' });
    wx.navigateTo({ url: '/pages/quote-tpl/quote-tpl' });
  },
  goMarketing() {
    wx.vibrateShort({ type: 'light' });
    wx.navigateTo({ url: '/marketing/index/index' });
  },
  goUiSettings() {
    wx.vibrateShort({ type: 'light' });
    wx.navigateTo({ url: '/pages/ui-settings/ui-settings' });
  },
  goPrivacy() {
    wx.vibrateShort({ type: 'light' });
    wx.navigateTo({ url: '/pages/privacy/privacy' });
  },
  callPhone() {
    wx.vibrateShort({ type: 'medium' });
    var phone = this.data.phone || getApp().getCompany().phone;
    if (!phone) {
      wx.showToast({ title: '请先在公司信息中设置电话', icon: 'none' });
      return;
    }
    wx.makePhoneCall({ phoneNumber: phone });
  },

  onShareAppMessage() {
    return require('../../utils/share.js').appCard();
  }
})
