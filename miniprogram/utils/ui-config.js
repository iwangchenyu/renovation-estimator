// 界面入口配置。默认值写在代码里（L1），装修公司可在「界面设置」里改显隐/顺序/名称，
// 改动存本机；开启公司配置上云后由管理员保存并下发给同公司成员。
var QUICK = {
  company: {
    cols: 2,
    items: [
      { key: 'sites', name: '工地进度', desc: '管理所有工地', icon: '/assets/ic-site.png' },
      { key: 'history', name: '装修项目', desc: '客户档案归档', icon: '/assets/ic-project.png' },
      { key: 'cloudSync', name: '云端同步', desc: '跨设备备份', icon: '/assets/ic-sync.png' },
      { key: 'migration', name: '数据迁移', desc: '导出/导入备份', icon: '/assets/ic-migrate.png' }
    ]
  },
  designer: {
    cols: 2,
    items: [
      { key: 'sites', name: '工地进度', desc: '跟进多个工地', icon: '/assets/ic-site.png' },
      { key: 'history', name: '装修项目', desc: '施工节点记录', icon: '/assets/ic-project.png' },
      { key: 'cloudSync', name: '云端同步', desc: '跨设备备份', icon: '/assets/ic-sync.png' },
      { key: 'migration', name: '数据迁移', desc: '导出/导入备份', icon: '/assets/ic-migrate.png' }
    ]
  },
  owner: {
    cols: 2,
    items: [
      { key: 'sites', name: '我家工地', desc: '查看施工进度', icon: '/assets/ic-site.png' },
      { key: 'privacy', name: '隐私政策', desc: '数据如何使用', icon: '/assets/ic-privacy.png' },
      { key: 'phone', name: '联系客服', desc: '电话咨询', icon: '/assets/ic-phone.png' },
      { key: 'about', name: '关于我们', desc: '公司介绍', icon: '/assets/ic-about.png' }
    ]
  }
};

// 与快捷区不重复的设置类入口（快捷区已放工地/项目/同步/迁移）
var MENU = {
  company: [
    { key: 'company', name: '公司信息', icon: '/assets/ic-about.png' },
    { key: 'team', name: '团队成员', desc: '邀请同事、管理权限', icon: '/assets/ic-team.png' },
    { key: 'watermark', name: '水印设置', icon: '/assets/ic-watermark.png' },
    { key: 'album', name: '项目相册', desc: '按小区汇总照片、存到手机', icon: '/assets/ic-camera.png' },
    { key: 'pricing', name: '报价口径', desc: '报价系数与本机单价', icon: '/assets/ic-price.png' },
    { key: 'quoteTpl', name: '报价单模板', desc: '标题、条款备注与导出样式', icon: '/assets/ic-text.png' },
    { key: 'marketing', name: '营销内容', desc: '图文与朋友圈分享', icon: '/assets/ic-album.png' },
    { key: 'uiSettings', name: '界面设置', icon: '/assets/ic-ui.png' }
  ],
  designer: [
    { key: 'team', name: '团队成员', desc: '查看公司同事', icon: '/assets/ic-team.png' },
    { key: 'watermark', name: '水印设置', icon: '/assets/ic-watermark.png' },
    { key: 'album', name: '项目相册', desc: '按小区汇总照片、存到手机', icon: '/assets/ic-camera.png' },
    { key: 'marketing', name: '营销内容', desc: '图文与朋友圈分享', icon: '/assets/ic-album.png' },
    { key: 'uiSettings', name: '界面设置', icon: '/assets/ic-ui.png' }
  ],
  owner: [
    { key: 'album', name: '项目相册', desc: '师傅分享的照片汇总', icon: '/assets/ic-camera.png' }
  ]
};

// 通用入口按角色裁掉快捷区已有的项，避免同屏两个「联系客服」
var COMMON = {
  company: [
    { key: 'help', name: '帮助中心', desc: '按任务找答案、写反馈', icon: '/assets/ic-text.png' },
    { key: 'brand', name: '品牌参考', icon: '/assets/tool-brand.png' },
    { key: 'about', name: '关于我们', icon: '/assets/ic-about.png' },
    { key: 'privacy', name: '隐私政策', icon: '/assets/ic-privacy.png' },
    { key: 'phone', name: '联系客服', icon: '/assets/ic-phone.png' }
  ],
  designer: [
    { key: 'help', name: '帮助中心', desc: '按任务找答案、写反馈', icon: '/assets/ic-text.png' },
    { key: 'brand', name: '品牌参考', icon: '/assets/tool-brand.png' },
    { key: 'about', name: '关于我们', icon: '/assets/ic-about.png' },
    { key: 'privacy', name: '隐私政策', icon: '/assets/ic-privacy.png' },
    { key: 'phone', name: '联系客服', icon: '/assets/ic-phone.png' }
  ],
  owner: [
    { key: 'help', name: '帮助中心', desc: '怎么看工地、怎么存照片', icon: '/assets/ic-text.png' },
    { key: 'brand', name: '品牌参考', icon: '/assets/tool-brand.png' }
  ]
};

var STORE_KEY = 'ui-config-override';
var GROUPS = ['quick', 'menu', 'common'];
var NAME_MAX = 6;
// 界面设置入口不能隐藏：否则把设置类入口关到只剩别的项后，就再也进不来恢复。
// 云端同步与数据迁移同理：它们是数据出问题后唯一的自救通道，
// 一旦被隐藏，用户只剩「重装小程序」或「认了」两个选项。
var LOCKED = { uiSettings: 1, cloudSync: 1, migration: 1 };

function isLocked(key) { return !!LOCKED[key]; }

function readAll() {
  try {
    var o = wx.getStorageSync(STORE_KEY);
    return (o && typeof o === 'object') ? o : {};
  } catch (e) { return {}; }
}

function writeAll(o) {
  try {
    wx.setStorageSync(STORE_KEY, o);
    return true;
  } catch (e) { return false; }
}

function baseGroup(role, group) {
  if (group === 'quick') return (QUICK[role] || QUICK.company).items;
  if (group === 'menu') return MENU[role] || [];
  return COMMON[role] || COMMON.company;
}

// 按本机配置重排/隐藏/改名。升级新增的入口自动补到末尾，不会被旧配置吞掉。
function resolve(role, group) {
  var base = baseGroup(role, group);
  var ov = (readAll()[role] || {})[group] || {};
  var byKey = {};
  base.forEach(function (it) { byKey[it.key] = it; });
  var order = (ov.order && ov.order.length ? ov.order : base.map(function (i) { return i.key; }))
    .filter(function (k) { return !!byKey[k]; });
  base.forEach(function (i) { if (order.indexOf(i.key) < 0) order.push(i.key); });
  var hidden = ov.hidden || [];
  var names = ov.names || {};
  var out = [];
  order.forEach(function (k) {
    if (hidden.indexOf(k) >= 0 && !isLocked(k)) return;
    var it = Object.assign({}, byKey[k]);
    if (names[k]) it.name = names[k];
    out.push(it);
  });
  return out;
}

// 设置页用：包含被隐藏的项，附带当前名称与显隐状态
function editable(role, group) {
  var base = baseGroup(role, group);
  var ov = (readAll()[role] || {})[group] || {};
  var byKey = {};
  base.forEach(function (it) { byKey[it.key] = it; });
  var order = (ov.order && ov.order.length ? ov.order : base.map(function (i) { return i.key; }))
    .filter(function (k) { return !!byKey[k]; });
  base.forEach(function (i) { if (order.indexOf(i.key) < 0) order.push(i.key); });
  var hidden = ov.hidden || [];
  var names = ov.names || {};
  return order.map(function (k) {
    return {
      key: k,
      name: names[k] || byKey[k].name,
      defName: byKey[k].name,
      hidden: !isLocked(k) && hidden.indexOf(k) >= 0,
      locked: isLocked(k)
    };
  });
}

function saveGroup(role, group, order, hidden, names) {
  if (GROUPS.indexOf(group) < 0) return false;
  var all = readAll();
  var roleCfg = all[role] || {};
  var cleanNames = {};
  Object.keys(names || {}).forEach(function (k) {
    var v = String(names[k] || '').trim();
    if (v && v !== (baseGroup(role, group).filter(function (i) { return i.key === k; })[0] || {}).name) {
      cleanNames[k] = v.slice(0, NAME_MAX);
    }
  });
  roleCfg[group] = {
    order: order,
    hidden: (hidden || []).filter(function (k) { return !isLocked(k); }),
    names: cleanNames
  };
  all[role] = roleCfg;
  return writeAll(all);
}

function resetGroup(role, group) {
  var all = readAll();
  var roleCfg = all[role] || {};
  delete roleCfg[group];
  all[role] = roleCfg;
  return writeAll(all);
}

function resetRole(role) {
  var all = readAll();
  delete all[role];
  return writeAll(all);
}

function hasOverride(role) {
  var cfg = readAll()[role] || {};
  return GROUPS.some(function (g) { return !!cfg[g]; });
}

// 我的页直接要的三块内容
function get(role) {
  var r = QUICK[role] ? role : 'company';
  return {
    quick: { cols: QUICK[r].cols, items: resolve(r, 'quick') },
    menu: resolve(r, 'menu'),
    common: resolve(r, 'common')
  };
}

module.exports = {
  QUICK: QUICK,
  MENU: MENU,
  COMMON: COMMON,
  GROUPS: GROUPS,
  NAME_MAX: NAME_MAX,
  get: get,
  resolve: resolve,
  editable: editable,
  saveGroup: saveGroup,
  resetGroup: resetGroup,
  resetRole: resetRole,
  hasOverride: hasOverride
};
