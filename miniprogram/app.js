App({
  globalData: {
    brand: '',
    company: '',
    measureArea: 0,
    measureDetail: null,
    quoteArea: 0,
    quoteDetailAreas: null,
    quoteGrade: '',
    curProjectId: '',
    // 跨页传递用（替代直接读写 globalData 字段）：带 pid 和写入时间，
    // 避免 A、B 两个页面同时取同一个值互相清空。见 setHandoff / takeHandoff
    handoff: {},
    // 业主会话：见 beginOwnerSession / isOwnerMode
    owner: { active: false, pid: '', token: '', via: '' }
  },

  // ===== 业主（owner）会话 =====
  // 师傅和业主共用同一个小程序、同一套页面。原来每个页面各自读一次 URL 参数
  // 判断身份，业主只要绕过分享链接直接进 history（师傅的全部客户档案：
  // 姓名/电话/地址）或量房/报价页，就立刻变回可编辑的师傅视图。
  // 这里收敛成全局会话：从分享链接进入即置位，整次使用期间都是只读业主视图；
  // 冷启动后自然失效，师傅在同一台手机切回「师傅」身份也会清除。
  //
  // 业主视图下禁止进入的页面 —— 全是「师傅生产数据」的页面。
  // history 最敏感：那里是全部客户的姓名/电话/地址。
  // 品牌页已是纯知识内容，不再含项目数据，业主也可从「我的」进入。
  MASTER_ONLY_PAGES: [
    '/pages/history/history',
    '/pages/measure/measure',
    '/pages/quote/quote',
    '/pages/material/material',
    '/pages/company/company',
    '/pages/sync/sync',
    '/pages/watermark/watermark',
    '/pages/pricing/pricing',
    '/pages/quote-tpl/quote-tpl',
    '/pages/ui-settings/ui-settings',
    '/pages/migration/migration',
    '/pages/team/team',
    '/pages/join/join'
  ],

  isOwnerMode() {
    if (this.globalData.owner && this.globalData.owner.active) return true;
    // 师傅在自己手机上预览业主视图（「我的」里切换身份）
    try { return wx.getStorageSync('user-role') === 'owner'; } catch (e) { return false; }
  },

  // 区分「业主从分享链接进来」和「师傅自己切到业主预览」：
  // 前者绝不能给出切回师傅的入口，否则客户一点就拿到全部客户档案。
  isShareOwner() {
    return !!(this.globalData.owner && this.globalData.owner.active);
  },

  beginOwnerSession(info) {
    info = info || {};
    this.globalData.owner = {
      active: true,
      pid: info.pid || '',
      token: info.token || '',
      via: info.via || 'share'
    };
  },

  endOwnerSession() {
    this.globalData.owner = { active: false, pid: '', token: '', via: '' };
  },

  // 跳转层拦截：入口隐藏挡不住分享路径和返回栈，所有 navigateTo/redirectTo/reLaunch 都过这一道。
  guardOwnerNav(url) {
    if (!this.isOwnerMode()) return false;
    var base = String(url || '').split('?')[0];
    if (this.MASTER_ONLY_PAGES.indexOf(base) < 0) return false;
    wx.showToast({
      title: this.isShareOwner() ? '业主视图仅可查看' : '业主视图为只读，可在「我的」切回师傅',
      icon: 'none'
    });
    return true;
  },

  // 页面级第二道：直接冷启动进页面时不经过跳转层，onLoad 里再兜一次。
  guardOwnerPage() {
    if (!this.isOwnerMode()) return false;
    wx.reLaunch({ url: '/pages/sites/sites' });
    return true;
  },

  // 跨页传值：原来各页面直接读写 globalData.measureDetail 之类，
  // 读的那方用完立刻清空 —— 量房同时跳报价和材料时，后一个页面拿到的就是 null。
  // 改成带 pid + 时间戳的暂存：值不因被读一次就消失，pid 不匹配或超过 10 分钟才失效。
  setHandoff(key, value, pid) {
    this.globalData.handoff = this.globalData.handoff || {};
    this.globalData.handoff[key] = {
      v: value,
      pid: pid || '',
      at: Date.now()
    };
  },

  takeHandoff(key, pid) {
    var h = (this.globalData.handoff || {})[key];
    if (!h) return null;
    if (Date.now() - h.at > 10 * 60 * 1000) return null;
    // 空 pid 不是「谁都能用」：量房页还没归属项目时写的 handoff，
    // 不能被某个具体项目的报价页吃进去，否则别户的面积会算进这一户。
    if (String(pid || '') !== String(h.pid || '')) return null;
    return h.v;
  },

  clearHandoff(key) {
    if (!this.globalData.handoff) return;
    if (key) delete this.globalData.handoff[key];
    else this.globalData.handoff = {};
  },

  // 当前正在做的项目：首页进工具时带上 pid，避免只进草稿。
  // 同时写入 storage，冷启动后还能续上。
  setCurrentProject(pid) {
    this.globalData.curProjectId = pid || '';
    try { wx.setStorageSync('cur-project-id', pid || ''); } catch (e) {}
  },
  getCurrentProjectId() {
    var pid = this.globalData.curProjectId || '';
    if (!pid) {
      try { pid = wx.getStorageSync('cur-project-id') || ''; } catch (e) {}
    }
    if (pid && !this.getProject(pid)) {
      this.setCurrentProject('');
      return '';
    }
    if (pid) this.globalData.curProjectId = pid;
    return pid;
  },

  // 公司配置：从 storage 读取；未配置时用中性占位，电话留空避免误拨
  getCompany() {
    var def = {
      brand: '装修助手',
      company: '我的装修公司',
      phone: '',
      city: '',
      slogan: '量房 · 报价 · 施工留档'
    };
    try {
      var c = wx.getStorageSync('company-config');
      if (c && typeof c === 'object') {
        return Object.assign(def, c);
      }
    } catch (e) {}
    return def;
  },

  setCompany(cfg) {
    try {
      wx.setStorageSync('company-config', cfg);
      return true;
    } catch (e) { return false; }
  },

  // 页面栈兜底：小程序最多 10 层，全项目 40 处 navigateTo，
  // 工具页互跳（量房→报价→材料→品牌→…）很容易叠满。
  // 满了之后 navigateTo 会静默失败，表现为「按钮点了没反应」。
  // 与其改 40 个调用点，不如在这里统一降级：接近上限时改走 redirectTo。
  patchNavigate() {
    var MAX_PAGES = 10;
    var TAB_PAGES = ['/pages/index/index', '/pages/mine/mine'];
    var app = this;
    var origNavigateTo = wx.navigateTo;
    var origRedirectTo = wx.redirectTo;
    var origSwitchTab = wx.switchTab;
    var origReLaunch = wx.reLaunch;
    function baseUrl(opt) {
      var u = (opt && opt.url) ? String(opt.url) : '';
      return u.split('?')[0];
    }
    wx.navigateTo = function (opt) {
      if (app.guardOwnerNav(opt && opt.url)) return;
      try {
        var pages = typeof getCurrentPages === 'function' ? getCurrentPages() : [];
        if (pages.length >= MAX_PAGES - 1) {
          var url = baseUrl(opt);
          // tabBar 页面不能用 redirectTo，改走 switchTab
          if (TAB_PAGES.indexOf(url) >= 0) {
            return origSwitchTab.call(wx, { url: url });
          }
          return origRedirectTo.call(wx, opt);
        }
      } catch (e) {}
      return origNavigateTo.call(wx, opt);
    };
    // 业主会话期间，redirectTo / reLaunch 同样要拦：
    // 兜底跳回列表页的分支（如 project 的「返回」）正是走 reLaunch，漏了就有洞。
    wx.redirectTo = function (opt) {
      if (app.guardOwnerNav(opt && opt.url)) return;
      return origRedirectTo.call(wx, opt);
    };
    wx.reLaunch = function (opt) {
      if (app.guardOwnerNav(opt && opt.url)) return;
      return origReLaunch.call(wx, opt);
    };
  },

  // 全局异常兜底：线上白屏、Promise 未捕获、跳页失败，原先一个都看不到。
  patchErrorHandlers() {
    wx.onError(function (msg) {
      try {
        var logs = wx.getStorageSync('error-logs') || [];
        logs.unshift({ t: Date.now(), m: String(msg).slice(0, 500) });
        wx.setStorageSync('error-logs', logs.slice(0, 20));
      } catch (e) {}
    });
    if (typeof wx.onUnhandledRejection === 'function') {
      wx.onUnhandledRejection(function (res) {
        try {
          var logs = wx.getStorageSync('error-logs') || [];
          logs.unshift({ t: Date.now(), m: 'unhandled: ' + String(res && res.reason).slice(0, 500) });
          wx.setStorageSync('error-logs', logs.slice(0, 20));
        } catch (e) {}
      });
    }
    if (typeof wx.onPageNotFound === 'function') {
      wx.onPageNotFound(function (res) {
        try {
          var logs = wx.getStorageSync('error-logs') || [];
          logs.unshift({ t: Date.now(), m: 'page-not-found: ' + String(res && res.path).slice(0, 300) });
          wx.setStorageSync('error-logs', logs.slice(0, 20));
        } catch (e) {}
        wx.switchTab({ url: '/pages/index/index' });
      });
    }
  },

  // 版本更新：不接这个，服务端协议升级后用户手里的旧包永远收不到新版本
  checkUpdate() {
    if (typeof wx.getUpdateManager !== 'function') return;
    var um = wx.getUpdateManager();
    um.onCheckForUpdate(function () { /* 结果不用回显，有新版本由 onUpdateReady 弹窗 */ });
    um.onUpdateReady(function () {
      wx.showModal({
        title: '更新提示',
        content: '新版本已就绪，重启即可使用。',
        confirmText: '重启',
        success(res) { if (res.confirm) um.applyUpdate(); }
      });
    });
  },

  onLaunch() {
    // 主题先于页面初始化：page-meta 的 page-style 由下面的 Page 包装注入
    require('./utils/theme.js').init();
    require('./utils/theme.js').applyChrome();
    // 云同步只在用户显式同意后启用；先自愈老版本误翻的同意状态
    var api = require('./utils/api.js');
    api.healLegacySyncConsent();
    // 旧版水印配置合并进 company-config.watermark
    require('./utils/brand.js').migrate();
    // 网络状态监听：离线时照片改读本地副本，不再显示白图
    require('./utils/photo.js').initNetworkWatch();
    this.patchNavigate();
    this.patchErrorHandlers();
    this.checkUpdate();
    this.initCloud();
  },

  // 进小程序就静默登录：换取令牌用于公司配置与报价口径；失败不打扰，仍可离线使用。
  // 每天首启强制重新登录一次，才能发现"这台手机换了微信"——令牌本身能留 30 天。
  initCloud() {
    var self = this;
    var api = require('./utils/api.js');
    var afterLogin = function () {
      if (api.accountSwitched() && !self.isOwnerMode()) self.noticeAccountSwitched();
      // 公司配置随公司下发：后台拉一次，失败不打扰，下次启动重试
      if (!self.isOwnerMode()) require('./utils/company-settings.js').pull().catch(function () {});
      // 只看用户同意与否：令牌过期时 pushAll 内部的 401 自动重登才有机会跑起来
      if (api.syncWanted()) self.startAutoSync();
    };
    api.ensureToken(api.ownerCheckDue()).then(afterLogin, function () {
      // 离线时沿用本机仍有效的令牌；身份确认留到下次启动重试
      if (api.isBound()) afterLogin();
    });
  },

  // 同一台设备换了微信：自动同步已在 api 层暂停，这里只提示一次。
  noticeAccountSwitched() {
    if (this._switchNotified) return;
    this._switchNotified = true;
    wx.showModal({
      title: '微信账号已更换',
      content: '当前微信与上次登录的不同。为避免把上一位微信的项目上传到当前账号，云同步已暂停，本机数据未上传。可在「我的 · 云端同步」确认后重新开启。',
      confirmText: '去查看',
      cancelText: '知道了',
      success(res) { if (res.confirm) wx.navigateTo({ url: '/pages/sync/sync' }); }
    });
  },

  // 首次自动同步：先推本机存量（含照片），再拉回其他设备的更新。
  // 每次冷启动最多跑一次，避免和页面保存触发的推送叠加。
  // 结果一定要落到存储里：失败时这里没有任何界面，不记下来用户就永远看不到「没备份上」。
  startAutoSync() {
    if (this._autoSyncStarted) return;
    this._autoSyncStarted = true;
    var api = require('./utils/api.js');
    var status = require('./utils/sync-status.js');
    api.pushAll().then(function (pushRes) {
      if (!pushRes || !pushRes.ok) {
        throw new Error((pushRes && pushRes.message) || '上传失败');
      }
      // 缺图 / 超大 / 没过内容安全检测都算没完成：项目推上去了不等于云端是齐的
      var gaps = [];
      if (pushRes.photoFailed > 0) gaps.push('照片缺' + pushRes.photoFailed + '张');
      if (Array.isArray(pushRes.tooLarge) && pushRes.tooLarge.length) {
        gaps.push('项目未传' + pushRes.tooLarge.length + '个');
      }
      if (Array.isArray(pushRes.blocked) && pushRes.blocked.length) {
        gaps.push('内容未过检' + pushRes.blocked.length + '个');
      }
      return api.pullMerge().then(function (pullRes) {
        if (!pullRes || !pullRes.ok) {
          throw new Error((pullRes && pullRes.message) || '拉取失败');
        }
        if (gaps.length) { status.mark(gaps.join('，') + '未上传'); return; }
        try {
          wx.setStorageSync('last-sync', require('./utils/common.js').formatNow());
        } catch (e) {}
        status.clear();
      });
    }).catch(function (e) {
      status.mark((e && e.message) || '同步失败');
    });
  },

  // 首次上传前询问一次；选择结果会记住，之后不再打扰。
  askSyncConsent() {
    if (this._askingSyncConsent) return;
    this._askingSyncConsent = true;
    var self = this;
    wx.showModal({
      title: '开启云同步',
      content: '登录后，项目资料（含客户姓名、电话、地址和照片）会自动保存到云端，换手机也能找回。可随时在「我的 · 云端同步」关闭。',
      confirmText: '开启',
      cancelText: '暂不开启',
      success(res) {
        self._askingSyncConsent = false;
        var api = require('./utils/api.js');
        if (res.confirm) {
          api.setSyncConsent('on');
          self.startAutoSync();
        } else {
          api.setSyncConsent('off');
        }
      },
      fail() { self._askingSyncConsent = false; }
    });
  },

  // 保存任意项目后调用：仅已开启云同步时上推。
  // 连续保存合并成一次，避免离线时每次保存都排一个超时请求。
  syncToCloud() {
    try {
      var api = require('./utils/api.js');
      // 这里不再用 isSyncOn 把关：令牌一过期它就恒为 false，整个长会话就此不再同步，
      // 而 post 遇到 401 本会自动重登续期。门禁只看用户有没有同意。
      if (!api.syncWanted()) {
        // 首次保存时问一次；业主只读会话里不上传本机数据
        if (!api.syncConsent() && !this.isOwnerMode()) this.askSyncConsent();
        return;
      }
      if (this._syncTimer) clearTimeout(this._syncTimer);
      var that = this;
      this._syncTimer = setTimeout(function () {
        that._syncTimer = null;
        api.pushAll();
      }, 1200);
    } catch (e) {}
  },

  onHide() {
    if (this._syncTimer) {
      clearTimeout(this._syncTimer);
      this._syncTimer = null;
      try {
        var api = require('./utils/api.js');
        if (api.syncWanted()) api.pushAll();
      } catch (e) {}
    }
  },

  newPid() { return 'P' + Date.now().toString(36) + Math.floor(Math.random() * 10000); },

  // 报价/材料页可能还没量房：先建一个最小项目，把结果存进去，
  // 后续在项目里再补量房、施工。没有这一步，工具页算完就随页面丢了。
  createProject(name) {
    var now = new Date();
    var p2 = function (n) { return n < 10 ? '0' + n : String(n); };
    var date = now.getFullYear() + '-' + p2(now.getMonth() + 1) + '-' + p2(now.getDate());
    var p = {
      pid: this.newPid(),
      name: name || ('客户' + date.replace(/-/g, '')),
      phone: '', addr: '', date: date, time: p2(now.getHours()) + ':' + p2(now.getMinutes()),
      layout: '',
      rooms: [], sumFloor: '', sumWall: '', totalRooms: 0, incompleteRooms: 0,
      quote: null, material: null,
      construction: {}, constructionMeta: {}, constructionState: {},
      sectionTimes: {}
    };
    return this.saveProject(p) ? p.pid : '';
  },

  saveProject(p) {
    try {
      p.updatedAt = new Date().toISOString();
      // 业主端读不到师傅手机上的 company-config：随项目存一份服务方快照，
      // 分享页才能显示「谁在给我装修、怎么联系」。本机还没配电话时，
      // 不要用占位值覆盖云端已有的快照。
      var comp = this.getCompany();
      if (comp && comp.phone) {
        p.company = {
          brand: comp.brand || '',
          company: comp.company || '',
          phone: comp.phone || '',
          slogan: comp.slogan || '',
          city: comp.city || ''
        };
      }
      var list = wx.getStorageSync("project-list") || [];
      if (!Array.isArray(list)) list = [];
      var idx = -1;
      for (var i = 0; i < list.length; i++) { if (list[i].pid === p.pid) { idx = i; break; } }
      // pid 闸门：历史记录、分享链接、别的设备带进来的假 pid（形状不合、本机又没这条档案）
      // 原样写下去只有两种坏结果——同步开着时被云端整表合并抹掉（页面报「已存入项目」但列表里没有），
      // 或在本机永久留一条永远找不回的幽灵档案。这里换成有效 pid 落档，并用别名记住这次换号，
      // 免得页面还挂着旧 pid、每存一次就多一条。已在列表里的旧编号保持不动（云同步按 pid 认身份）。
      if (idx < 0 && !/^P[0-9a-z]+$/.test(String(p.pid || ''))) {
        var alias = this._pidAlias || (this._pidAlias = {});
        if (!alias[p.pid]) alias[p.pid] = this.newPid();
        p.pid = alias[p.pid];
        for (var a = 0; a < list.length; a++) { if (list[a].pid === p.pid) { idx = a; break; } }
      }
      if (idx >= 0) list[idx] = p; else list.unshift(p);
      wx.setStorageSync("project-list", list);
      // 写完回读一次：存储写满时 setStorageSync 不抛错，只有再读才知道真落盘了
      var back = wx.getStorageSync("project-list") || [];
      var found = false;
      for (var j = 0; j < back.length; j++) { if (back[j].pid === p.pid) { found = true; break; } }
      if (!found) return false;
      this.syncToCloud();
      return true;
    } catch (e) { return false; }
  },

  getProject(pid) {
    try {
      var shape = require('./utils/project-shape.js');
      // 幽灵 pid 这次会话被换成了有效编号（见 saveProject），页面还按旧 pid 来读时要认得
      if (this._pidAlias && this._pidAlias[pid]) pid = this._pidAlias[pid];
      var list = wx.getStorageSync("project-list") || [];
      for (var i = 0; i < list.length; i++) { if (list[i].pid === pid) return shape.repair(list[i]); }
    } catch (e) {}
    return null;
  },

  // 删除项目：本地记录、照片、关联草稿一起清；云端删除失败时保留墓碑，联网后补删。
  // projectHint 用于撤销窗口内已从列表移除、但仍需清理照片的场景。
  deleteProject(pid, projectHint) {
    var api = require('./utils/api.js');
    var list = wx.getStorageSync('project-list') || [];
    var project = projectHint || null;
    var rest = [];
    list.forEach(function (p) {
      if (p.pid === pid) project = p;
      else rest.push(p);
    });
    wx.setStorageSync('project-list', rest);

    collectProjectFiles(project).forEach(function (path) {
      if (path && path.indexOf('https://') !== 0) {
        wx.getFileSystemManager().unlink({ filePath: path, fail: function () { /* 删不掉就留着，不影响项目数据 */ } });
      }
    });

    ['measure-draft', 'quote-state', 'material-state'].forEach(function (key) {
      var d = wx.getStorageSync(key);
      if (d && d.pid === pid) wx.removeStorageSync(key);
    });
    wx.removeStorageSync('material-state:' + pid);

    var quotes = wx.getStorageSync('quote-list') || [];
    if (Array.isArray(quotes)) {
      var kept = quotes.filter(function (q) { return q.pid !== pid; });
      if (kept.length !== quotes.length) {
        if (kept.length) wx.setStorageSync('quote-list', kept);
        else wx.removeStorageSync('quote-list');
      }
    }

    return api.deleteProject(pid);
  },

  // 兼容旧数据：把历史量房单迁移为项目；只执行一次，避免删除后复活。
  // 返回前逐条归位脏字段，但脏记录本身留着——列表看不见就等于删不掉。
  migrateProjects() {
    try {
      var shape = require('./utils/project-shape.js');
      var list = wx.getStorageSync("project-list") || [];
      if (wx.getStorageSync('migrated-v1') || list.length > 0) {
        wx.setStorageSync('migrated-v1', 1);
        return shape.repairList(list);
      }
      var old = wx.getStorageSync("measure-list") || [];
      var projects = old.map(function (r) {
        return {
          pid: 'P' + (r.date || '') + (r.time || '').replace(/[^0-9]/g, '') + Math.floor(Math.random() * 100),
          name: r.name, phone: r.phone, addr: r.addr, date: r.date, time: r.time,
          layout: r.layout, lat: r.lat, lng: r.lng,
          rooms: r.rooms, sumFloor: r.sumFloor, sumWall: r.sumWall,
          quote: null, material: null
        };
      });
      if (projects.length) wx.setStorageSync("project-list", projects);
      wx.setStorageSync('migrated-v1', 1);
      return projects;
    } catch (e) { return []; }
  }
});

// 每个页面在 onLoad/onShow 自动拿到 themeStyle，WXML 顶部只需一行 page-meta。
// 放在 App() 之后，保证全局 Page 被替换时 app 已完成注册。
(function wrapPageTheme() {
  var theme = require('./utils/theme.js');
  var rawPage = Page;
  Page = function (options) {
    options = options || {};
    var rawLoad = options.onLoad;
    var rawShow = options.onShow;
    var rawUnload = options.onUnload;
    var offTheme = null;

    options.onLoad = function (query) {
      this.setData({
        themeStyle: theme.style(),
        themeId: theme.getEffective(),
        themeAccent: theme.current().vars['--accent-color']
      });
      theme.applyChrome();
      var that = this;
      offTheme = theme.subscribe(function (id) {
        that.setData({
          themeStyle: theme.style(id),
          themeId: id,
          themeAccent: theme.tokens(id).vars['--accent-color']
        });
        theme.applyChrome(id);
      });
      if (rawLoad) rawLoad.call(this, query);
    };

    options.onShow = function () {
      var id = theme.getEffective();
      if (this.data && this.data.themeId !== id) {
        this.setData({
          themeStyle: theme.style(id),
          themeId: id,
          themeAccent: theme.tokens(id).vars['--accent-color']
        });
      }
      theme.applyChrome(id);
      if (rawShow) rawShow.call(this);
    };

    options.onUnload = function () {
      if (offTheme) { offTheme(); offTheme = null; }
      if (rawUnload) rawUnload.call(this);
    };

    return rawPage(options);
  };
})();

function collectProjectFiles(p) {
  var out = [];
  if (!p || typeof p !== 'object') return out;
  // 先归位再收照片：rooms 是对象的脏记录也要能删干净，不能在这儿抛异常
  p = require('./utils/project-shape.js').repair(p);
  (p.rooms || []).forEach(function (r) {
    (r.photos || []).forEach(function (ph) { if (typeof ph === 'string') out.push(ph); });
  });
  var c = p.construction || {};
  Object.keys(c).forEach(function (k) {
    (c[k] || []).forEach(function (ph) { if (typeof ph === 'string') out.push(ph); });
  });
  return out;
}
