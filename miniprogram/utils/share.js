// 分享链路的公共部分：业主可见项目列表 + 分享落地页路径。
// project / construction 两个入口页共用同一份，避免规则各写一份之后走偏。

var LIST_KEY = 'shared-projects';
var TOKEN_KEY = 'shared-token-map';
var MY_TOKEN_KEY = 'my-share-token-map';
var MY_FB_KEY = 'owner-feedback-map';
var LIST_MAX = 20;
// 剩余有效期不足 24 小时就当过期：分享链接是给业主慢慢看的，
// 别让业主第二天打开才发现失效。同时吸收客户端与服务端的时间偏差。
var MY_TOKEN_MIN_TTL = 86400;

// 分享令牌按项目分别存。原来只存了「最后一次打开的那个」，
// 业主有多个工地（或师傅先后分享过多个）时，回头点旧的那个会因为
// token 与 pid 对不上而刷新失败、只能看缓存。
// 用数组而不是对象：pid 是纯数字时对象的 key 会被当数字重排，
// 截掉旧条目时可能删错。
function saveShareToken(pid, token) {
  if (!pid || !token) return;
  try {
    var list = wx.getStorageSync(TOKEN_KEY) || [];
    var hit = false;
    for (var i = 0; i < list.length; i++) {
      if (list[i] && list[i].pid === pid) { list[i].token = token; hit = true; break; }
    }
    if (!hit) list.push({ pid: pid, token: token });
    wx.setStorageSync(TOKEN_KEY, list.slice(-LIST_MAX));
  } catch (e) {}
}

function getShareToken(pid) {
  if (!pid) return '';
  try {
    var list = wx.getStorageSync(TOKEN_KEY) || [];
    for (var i = 0; i < list.length; i++) {
      if (list[i] && list[i].pid === pid) return list[i].token || '';
    }
  } catch (e) {}
  return '';
}

// 按项目取令牌，取不到再退回旧的单槽（只认 pid 对得上的那条）。
// 施工页 onLoad 与 onShow 都要用，各写一份容易走偏。
function resolveShareToken(pid) {
  var tk = getShareToken(pid);
  if (tk) return tk;
  try {
    if (wx.getStorageSync('shared-share-pid') === pid) {
      return wx.getStorageSync('shared-share-token') || '';
    }
  } catch (e) {}
  return '';
}

// 业主视角的数据来源：只认「师傅通过分享链接给过我」的项目。
// 不能读本机 project-list —— 师傅切到「业主」身份演示时，
// 那样会看到全部客户档案（姓名/电话/地址），等于毫无隔离。
function saveSharedProject(p) {
  if (!p || !p.pid) return;
  try {
    var list = wx.getStorageSync(LIST_KEY) || [];
    var idx = -1;
    for (var i = 0; i < list.length; i++) {
      if (list[i] && list[i].pid === p.pid) { idx = i; break; }
    }
    if (idx >= 0) list[idx] = p; else list.push(p);
    // 只留最近 20 个，避免越积越多
    wx.setStorageSync(LIST_KEY, list.slice(-LIST_MAX));
  } catch (e) {}
}

// 令牌失效/被撤销：本机还留着上次拉到的快照，业主换个入口（我的工地、项目详情）
// 照样看得到，等于撤销没生效。清掉这条令牌写下的缓存和业主可见列表里的这个项目；
// 师傅重新分享后，新链接会把它们重新写回来。
function dropSharedAccess(pid, token) {
  if (!pid) return;
  try {
    var one = wx.getStorageSync('shared-project');
    if (one && one.pid === pid) {
      wx.removeStorageSync('shared-project');
      if (!token || wx.getStorageSync('shared-share-token') === token) {
        wx.removeStorageSync('shared-share-token');
        wx.removeStorageSync('shared-share-pid');
      }
    }
    var tokens = wx.getStorageSync(TOKEN_KEY) || [];
    wx.setStorageSync(TOKEN_KEY, tokens.filter(function (t) {
      return !(t && t.pid === pid && (!token || t.token === token));
    }));
    var list = wx.getStorageSync(LIST_KEY) || [];
    wx.setStorageSync(LIST_KEY, list.filter(function (p) { return !(p && p.pid === pid); }));
  } catch (e) {}
}

function loadOwnerProject(pid) {
  try {
    var list = wx.getStorageSync(LIST_KEY) || [];
    for (var i = 0; i < list.length; i++) {
      if (list[i] && list[i].pid === pid) return list[i];
    }
  } catch (e) {}
  return null;
}

// 列表级复核。撤销分享原来只有详情页拿到 401 才清缓存：业主只要不点进详情，
// 「我的工地」和小区相册里客户名、地址、全部工地照片照样在，等于撤销没生效。
// 这里在联网时按令牌逐个复核，被撤销/项目已删的立刻从本机清掉。
// 断网、超时、服务端 5xx 一律保留缓存——离线看上次快照是明确要的功能，
// 不能因为一次请求失败就把业主的工地清空。
var VERIFY_KEY = 'shared-verify-at';
var VERIFY_INTERVAL = 5 * 60 * 1000;
// 一次最多复核这么多条，几十个工地一起发请求既慢又没必要
var VERIFY_MAX = 8;
var verifying = null;

function verifySharedAccess(force) {
  var idle = { changed: false, removed: [] };
  if (verifying) return verifying;
  if (!require('./photo.js').isNetOk()) return Promise.resolve(idle);
  var last = 0;
  try { last = Number(wx.getStorageSync(VERIFY_KEY)) || 0; } catch (e) {}
  if (!force && Date.now() - last < VERIFY_INTERVAL) return Promise.resolve(idle);

  var list = [];
  try { list = wx.getStorageSync(LIST_KEY) || []; } catch (e) {}
  if (!Array.isArray(list) || !list.length) {
    try { wx.setStorageSync(VERIFY_KEY, Date.now()); } catch (e) {}
    return Promise.resolve(idle);
  }

  var api = require('./api.js');
  var removed = [];
  var changed = false;
  var chain = Promise.resolve();
  list.slice(-VERIFY_MAX).forEach(function (item) {
    chain = chain.then(function () {
      var pid = item && item.pid;
      if (!pid) return;
      var token = resolveShareToken(pid);
      // 没令牌就无从复核，也刷新不了；留着等师傅重新分享时覆盖
      if (!token) return;
      return api.getSharedProject(token).then(function (p) {
        if (!p || !p.pid) return;
        var before = JSON.stringify(loadOwnerProject(pid) || null);
        saveSharedProject(p);
        if (JSON.stringify(p) !== before) changed = true;
      }, function (e) {
        var code = e && e.code;
        // 401 令牌失效/被撤销，400 项目已被师傅删掉：两种都不该再留在本机
        if (code === 'share-401' || code === 'share-400') {
          dropSharedAccess(pid, token);
          removed.push(pid);
          changed = true;
        }
      });
    });
  });

  verifying = chain.then(function () {
    try { wx.setStorageSync(VERIFY_KEY, Date.now()); } catch (e) {}
    verifying = null;
    return { changed: changed, removed: removed };
  }, function () {
    verifying = null;
    return { changed: changed, removed: removed };
  });
  return verifying;
}

// 师傅侧：自己发出的分享令牌缓存。
// 分享必须同步返回链接，所以进页面就要有令牌；但每次进详情页都向服务端
// 要一条新链接既浪费请求又会撞限流（share_project 是 60 秒 20 次）。
// 令牌本身是无状态签名串，重新生成并不会让业主手里的旧链接失效，
// 所以本地缓存一份即可，只在没有或快过期时才重发。
function saveMyToken(pid, token, expires) {
  if (!pid || !token || !expires) return;
  try {
    var list = wx.getStorageSync(MY_TOKEN_KEY) || [];
    var hit = false;
    for (var i = 0; i < list.length; i++) {
      if (list[i] && list[i].pid === pid) {
        list[i].token = token; list[i].exp = Number(expires) || 0; hit = true; break;
      }
    }
    if (!hit) list.push({ pid: pid, token: token, exp: Number(expires) || 0 });
    wx.setStorageSync(MY_TOKEN_KEY, list.slice(-LIST_MAX));
  } catch (e) {}
}

function getMyToken(pid) {
  if (!pid) return '';
  try {
    var list = wx.getStorageSync(MY_TOKEN_KEY) || [];
    var now = Math.floor(Date.now() / 1000);
    for (var i = 0; i < list.length; i++) {
      if (list[i] && list[i].pid === pid) {
        var exp = Number(list[i].exp) || 0;
        if (!exp || exp - now < MY_TOKEN_MIN_TTL) return '';
        return list[i].token || '';
      }
    }
  } catch (e) {}
  return '';
}

function clearMyToken(pid) {
  if (!pid) return;
  try {
    var list = wx.getStorageSync(MY_TOKEN_KEY) || [];
    var next = [];
    for (var i = 0; i < list.length; i++) {
      if (list[i] && list[i].pid !== pid) next.push(list[i]);
    }
    wx.setStorageSync(MY_TOKEN_KEY, next);
  } catch (e) {}
}

// 业主自己提交过的表态（确认报价 / 疑问）。
// 业主是免登录的，服务端那边只按项目记、不按人记，
// 所以「我上次说了什么」只能存在业主自己手机里，用于回看。
function saveMyFeedback(pid, fb) {
  if (!pid || !fb) return;
  try {
    var list = wx.getStorageSync(MY_FB_KEY) || [];
    var item = { pid: pid, kind: fb.kind || '', text: fb.text || '', at: fb.at || Date.now() };
    var hit = false;
    for (var i = 0; i < list.length; i++) {
      if (list[i] && list[i].pid === pid) { list[i] = item; hit = true; break; }
    }
    if (!hit) list.push(item);
    wx.setStorageSync(MY_FB_KEY, list.slice(-LIST_MAX));
  } catch (e) {}
}

function getMyFeedback(pid) {
  if (!pid) return null;
  try {
    var list = wx.getStorageSync(MY_FB_KEY) || [];
    for (var i = 0; i < list.length; i++) {
      if (list[i] && list[i].pid === pid) return list[i];
    }
  } catch (e) {}
  return null;
}

// 分享落地页默认走 project：业主第一眼要看到的是量房 + 报价，
// 而不是还空着的施工留档（量房/报价阶段那里没有内容，业主打开只看到空白）。
function projectPath(pid, token) {
  return '/pages/project/project?pid=' + encodeURIComponent(pid) +
    '&view=owner&shared=1&share=' + encodeURIComponent(token);
}

// 施工留档直达链接：只在已经开工、业主想看进度时用
function constructionPath(pid, token) {
  return '/pages/construction/construction?pid=' + encodeURIComponent(pid) +
    '&role=owner&share=' + encodeURIComponent(token);
}

// 通用转发卡片：页面没定义 onShareAppMessage 时，微信会把右上角「发送给朋友」置灰。
// 统一落到首页且不带 pid/token——接收方看到的是自己的小程序实例，
// 带上本机项目 id 只会串到对方自己的项目上。
var TAGLINE = '量房、报价、材料，一部手机算清楚';

function brandTitle(title) {
  var t = title || TAGLINE;
  try {
    var brand = getApp().getCompany().brand;
    if (brand) t = brand + ' · ' + t;
  } catch (e) {}
  return t;
}

// 不传 imageUrl 时微信会现场截当前页当封面，截图里带着本机正在编辑的
// 客户名、甚至水印页还没保存的照片。统一用静态封面，别让私有数据跟着卡片走。
var COVER = '/assets/share-cover.png';

function appCard(title, imageUrl) {
  return {
    title: brandTitle(title),
    path: '/pages/index/index',
    imageUrl: imageUrl || COVER
  };
}

// 朋友圈卡片：路径固定是当前页，改不了，所以只给没有客户资料的页面开。
// 项目/工地这类页一旦发朋友圈，点进来就是别人的客户档案入口。
// query 只放公开内容的编号（如营销图文的 id），不要带 pid/token。
function timelineCard(title, imageUrl, query) {
  return { title: brandTitle(title), query: query || '', imageUrl: imageUrl || COVER };
}

// 朋友圈打开走「单页模式」(scene 1154)：没有 tabBar、跳转受限，
// 不能像正常打开那样弹引导弹窗，否则整屏被遮住。
function isTimelinePreview() {
  try {
    var opt = wx.getLaunchOptionsSync ? wx.getLaunchOptionsSync() : null;
    return !!(opt && opt.scene === 1154);
  } catch (e) {
    return false;
  }
}

// 菜单项不同基础库默认不一致，显式声明；timeline 只在允许的页面传 true
function enableShare(timeline) {
  try {
    wx.showShareMenu({
      withShareTicket: true,
      menus: timeline ? ['shareAppMessage', 'shareTimeline'] : ['shareAppMessage']
    });
  } catch (e) {}
}

module.exports = {
  COVER: COVER,
  TAGLINE: TAGLINE,
  brandTitle: brandTitle,
  appCard: appCard,
  timelineCard: timelineCard,
  isTimelinePreview: isTimelinePreview,
  enableShare: enableShare,
  saveSharedProject: saveSharedProject,
  dropSharedAccess: dropSharedAccess,
  loadOwnerProject: loadOwnerProject,
  verifySharedAccess: verifySharedAccess,
  saveShareToken: saveShareToken,
  getShareToken: getShareToken,
  resolveShareToken: resolveShareToken,
  saveMyToken: saveMyToken,
  getMyToken: getMyToken,
  clearMyToken: clearMyToken,
  saveMyFeedback: saveMyFeedback,
  getMyFeedback: getMyFeedback,
  projectPath: projectPath,
  constructionPath: constructionPath
};
