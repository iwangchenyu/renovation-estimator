// 主材与设备默认单价（元）：只作报价页里的起始单价，现场还能按项目临时改。
// 默认值随版本发布，装修公司可在「报价口径」里改，改后存本机覆盖。
// 与局部翻新单价同一套存储思路：报价页每次进入重新读取，不写进项目数据。
// max 与服务端 mat_plan / switch_panel 的截断口径对齐，避免本机存了发不出去的价。
var ITEMS = [
  { k: 'doorWood', g: '门', label: '木门', unit: '樘', def: 1200, max: 50000 },
  { k: 'doorAlloy', g: '门', label: '平开门', unit: '樘', def: 800, max: 50000 },
  { k: 'doorSlide', g: '门', label: '推拉门', unit: '㎡', def: 500, max: 50000 },
  { k: 'window', g: '门窗', label: '窗户', unit: '㎡', def: 380, max: 5000 },
  { k: 'toilet', g: '洁具设备', label: '马桶', unit: '套', def: 1500, max: 50000 },
  { k: 'basin', g: '洁具设备', label: '洗手池', unit: '套', def: 1200, max: 50000 },
  { k: 'shower', g: '洁具设备', label: '花洒', unit: '套', def: 1000, max: 50000 },
  { k: 'heater', g: '洁具设备', label: '浴霸', unit: '台', def: 1200, max: 50000 },
  { k: 'floorDrain', g: '洁具设备', label: '地漏', unit: '个', def: 80, max: 50000 },
  { k: 'valve', g: '洁具设备', label: '阀门', unit: '个', def: 60, max: 50000 },
  { k: 'switch', g: '开关与水电', label: '开关面板', unit: '个', def: 60, max: 500 },
  { k: 'waterStrong', g: '开关与水电', label: '强电点位', unit: '点', def: 120, max: 5000 },
  { k: 'waterWeak', g: '开关与水电', label: '弱电点位', unit: '点', def: 150, max: 5000 },
  { k: 'waterPipe', g: '开关与水电', label: '水路点位', unit: '点', def: 260, max: 5000 }
];

var ORDER = ITEMS.map(function (it) { return it.k; });
var DEFAULTS = {};
var MAX_OF = {};
ITEMS.forEach(function (it) { DEFAULTS[it.k] = it.def; MAX_OF[it.k] = it.max; });

var STORE_KEY = 'mat-price-override';

function readOverride() {
  try {
    var o = wx.getStorageSync(STORE_KEY);
    return (o && typeof o === 'object') ? o : {};
  } catch (e) { return {}; }
}

// 存储只认正数；写坏或超上限的值读的时候自动退回/截到上限
function pick(o, k) {
  var n = Number(o[k]);
  if (!isFinite(n) || n <= 0) return DEFAULTS[k];
  n = Math.round(n * 100) / 100;
  return n > MAX_OF[k] ? MAX_OF[k] : n;
}

// 报价页用的分组结构，和原先 MAT_PRICE 的形状保持一致，少改调用点
function get() {
  var o = readOverride();
  return {
    door: { wood: pick(o, 'doorWood'), alloy: pick(o, 'doorAlloy'), slide: pick(o, 'doorSlide') },
    window: pick(o, 'window'),
    dev: {
      toilet: pick(o, 'toilet'),
      basin: pick(o, 'basin'),
      shower: pick(o, 'shower'),
      heater: pick(o, 'heater'),
      floorDrain: pick(o, 'floorDrain'),
      valve: pick(o, 'valve')
    },
    switch: pick(o, 'switch'),
    water: { strong: pick(o, 'waterStrong'), weak: pick(o, 'waterWeak'), pipe: pick(o, 'waterPipe') }
  };
}

// 平铺的 单价键→值，给「报价口径」列表回显
function flat() {
  var o = readOverride();
  var out = {};
  ORDER.forEach(function (k) { out[k] = pick(o, k); });
  return out;
}

// 保存整页单价：等于默认值的行不写覆盖，恢复默认后不留脏数据
function setAll(patch) {
  var ov = {};
  var src = patch && typeof patch === 'object' ? patch : {};
  ORDER.forEach(function (k) {
    if (src[k] == null) return;
    var n = Number(src[k]);
    if (!isFinite(n) || n <= 0) return;
    n = Math.round(n * 100) / 100;
    if (n > MAX_OF[k]) n = MAX_OF[k];
    if (n !== DEFAULTS[k]) ov[k] = n;
  });
  try {
    wx.setStorageSync(STORE_KEY, ov);
    return true;
  } catch (e) { return false; }
}

function reset() {
  try { wx.removeStorageSync(STORE_KEY); } catch (e) {}
}

function hasOverride() {
  return Object.keys(readOverride()).length > 0;
}

module.exports = {
  ITEMS: ITEMS,
  ORDER: ORDER,
  DEFAULTS: DEFAULTS,
  MAX_OF: MAX_OF,
  get: get,
  flat: flat,
  setAll: setAll,
  reset: reset,
  hasOverride: hasOverride
};
