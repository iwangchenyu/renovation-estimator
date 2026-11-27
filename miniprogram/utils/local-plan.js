// 局部翻新项目与价目（元）。默认值随版本发布，装修公司可在「报价口径」里改单价，
// 改后的值存本机覆盖，估价时按覆盖后的价目计算。
// wl/wh：每计量单位的人工辅材下限/上限；fl/fh：每处固定下限/上限；
// dl/df：拆除每单位/每处固定；days：工期区间（天）。
// 报价只覆盖按空间卖的四类翻新；门窗、水电、砌墙属另行计价，不进报价单
var ORDER = ['kitchen', 'bath', 'wall', 'floor'];

var DEFAULT_PLAN = {
  kitchen: {
    label: '厨房改造', short: '厨房', dim: '厨房面积', unit: '㎡',
    tip: '墙地砖、橱柜、吊顶、水电点位', main: '橱柜/墙地砖/吊顶', demoName: '厨房拆除',
    wl: 300, wh: 480, fl: 1500, fh: 2500, dl: 45, df: 2000, days: [12, 18]
  },
  bath: {
    label: '卫浴改造', short: '卫浴', dim: '卫浴面积', unit: '㎡',
    tip: '防水、墙地砖、洁具、浴室柜', main: '墙地砖/洁具/浴室柜', demoName: '卫浴拆除',
    wl: 250, wh: 400, fl: 2500, fh: 3500, perBath: true, dl: 45, df: 2500, days: [10, 15]
  },
  wall: {
    label: '墙面翻新', short: '墙面', dim: '墙面展开面积', unit: '㎡',
    tip: '铲墙皮、腻子、乳胶漆', main: '乳胶漆/腻子', demoName: '墙面铲除',
    wl: 58, wh: 72, fl: 0, fh: 0, dl: 10, df: 200, days: [7, 12]
  },
  floor: {
    label: '地面铺砖', short: '地面', dim: '地面面积', unit: '㎡',
    tip: '拆旧、找平、铺砖、美缝', main: '瓷砖/找平辅料', demoName: '地面拆旧',
    wl: 62, wh: 96, fl: 0, fh: 0, dl: 45, df: 1000, days: [8, 12]
  }
};

// 可调的单价字段：不开放 wl/wh 之外的固定项，避免把「按处」的价改乱
var EDIT_FIELDS = ['wl', 'wh', 'fl', 'fh', 'dl', 'df'];

var STORE_KEY = 'local-plan-override';

function readOverride() {
  try {
    var o = wx.getStorageSync(STORE_KEY);
    return (o && typeof o === 'object') ? o : {};
  } catch (e) { return {}; }
}

function writeOverride(o) {
  try {
    wx.setStorageSync(STORE_KEY, o);
    return true;
  } catch (e) { return false; }
}

// 默认价目 + 本机覆盖；覆盖只认数字且不为负，写坏了自动退回默认值
function getPlan() {
  var ov = readOverride();
  var out = {};
  ORDER.forEach(function (k) {
    var item = Object.assign({}, DEFAULT_PLAN[k]);
    var patch = ov[k] || {};
    EDIT_FIELDS.forEach(function (f) {
      var v = Number(patch[f]);
      if (isFinite(v) && v >= 0) item[f] = v;
    });
    if (!item.unit) item.unit = '㎡';
    out[k] = item;
  });
  return out;
}

function getItem(key) {
  var plan = getPlan();
  return plan[key] || null;
}

function setPrices(key, patches) {
  if (!DEFAULT_PLAN[key]) return false;
  var ov = readOverride();
  var cur = ov[key] || {};
  EDIT_FIELDS.forEach(function (f) {
    if (patches[f] == null) return;
    var v = Number(patches[f]);
    if (isFinite(v) && v >= 0) cur[f] = Math.round(v);
  });
  ov[key] = cur;
  return writeOverride(ov);
}

function reset(key) {
  if (!key) {
    try { wx.removeStorageSync(STORE_KEY); } catch (e) {}
    return;
  }
  var ov = readOverride();
  delete ov[key];
  writeOverride(ov);
}

function hasOverride(key) {
  var ov = readOverride();
  if (!key) return Object.keys(ov).length > 0;
  return !!(ov[key] && Object.keys(ov[key]).length);
}

module.exports = {
  ORDER: ORDER,
  DEFAULT_PLAN: DEFAULT_PLAN,
  EDIT_FIELDS: EDIT_FIELDS,
  getPlan: getPlan,
  getItem: getItem,
  setPrices: setPrices,
  reset: reset,
  hasOverride: hasOverride
};
