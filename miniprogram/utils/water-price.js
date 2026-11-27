// 水电改造按户起步价：起步价含 N 个点位，超出部分按「强电→弱电→水路」顺序、
// 各自点位单价加收。金额与含点数可在「我的 → 报价口径」改，存本机覆盖。
// 与服务端 api.php 的 calc_ver>=7 口径保持一致；0 点仍按起步价包干。
var DEFAULTS = { price: 2500, points: 10 };
var STORE_KEY = 'water-start';
var MAX_PRICE = 20000;
var MAX_POINTS = 200;

// 顺序即混算顺序：前 N 点先记强电，再弱电，最后水路
var CATS = [
  { k: 'strong', label: '强电点位' },
  { k: 'weak', label: '弱电点位' },
  { k: 'pipe', label: '水路点位' }
];

function readOverride() {
  try {
    var o = wx.getStorageSync(STORE_KEY);
    return o && typeof o === 'object' ? o : {};
  } catch (e) { return {}; }
}

function sanitize(p) {
  var src = p && typeof p === 'object' ? p : {};
  var price = Number(src.price);
  if (!isFinite(price) || price <= 0) price = DEFAULTS.price;
  price = Math.round(price * 100) / 100;
  if (price > MAX_PRICE) price = MAX_PRICE;
  var points = Number(src.points);
  if (!isFinite(points) || points < 0) points = DEFAULTS.points;
  points = Math.round(points);
  if (points > MAX_POINTS) points = MAX_POINTS;
  return { price: price, points: points };
}

function getStart() {
  return sanitize(readOverride());
}

// 全等于默认值时删掉覆盖，恢复默认后不留脏数据
function setStart(patch) {
  var next = sanitize(patch);
  try {
    if (next.price === DEFAULTS.price && next.points === DEFAULTS.points) wx.removeStorageSync(STORE_KEY);
    else wx.setStorageSync(STORE_KEY, next);
    return true;
  } catch (e) { return false; }
}

function reset() {
  try { wx.removeStorageSync(STORE_KEY); } catch (e) {}
}

function hasOverride() {
  var o = readOverride();
  return o.price != null || o.points != null;
}

// water: [{ k, qty, price }]；返回合计、超出点位明细与各类是否缺价
function quote(water, start) {
  var st = sanitize(start || getStart());
  var byCat = {};
  CATS.forEach(function (c) {
    byCat[c.k] = { k: c.k, label: c.label, qty: 0, price: 0, extra: 0, amount: 0 };
  });
  var used = 0;
  (water || []).forEach(function (w) {
    var c = w && byCat[w.k];
    if (!c) return;
    var q = parseFloat(w.qty) || 0;
    if (q <= 0) return;
    var p = parseFloat(w.price) || 0;
    c.qty += q;
    if (p > 0) c.price = p;
    used += q;
  });
  var includedLeft = st.points;
  var extraRaw = 0;
  var extraPoints = 0;
  var unpricedExtra = false;
  var extras = [];
  CATS.forEach(function (cat) {
    var c = byCat[cat.k];
    // 先按顺序把前 N 点记进起步价，剩下的才算超出
    var included = Math.min(c.qty, includedLeft);
    includedLeft -= included;
    var ex = c.qty - included;
    c.extra = ex;
    c.amount = Math.round(ex * c.price);
    if (ex <= 0) return;
    extraPoints += ex;
    extraRaw += ex * c.price;
    if (c.price <= 0) unpricedExtra = true;
    extras.push({ k: c.k, label: c.label, qty: ex, price: c.price, amount: c.amount });
  });
  var base = st.price;
  var extraAmount = Math.round(extraRaw);
  return {
    price: base,
    points: st.points,
    used: Math.round(used * 10) / 10,
    hasPoints: used > 0,
    extraPoints: Math.round(extraPoints * 10) / 10,
    extraAmount: extraAmount,
    unpricedExtra: unpricedExtra,
    extras: extras,
    byCat: byCat,
    total: used > 0 ? Math.round(base + extraRaw) : base
  };
}

module.exports = {
  DEFAULTS: DEFAULTS,
  CATS: CATS,
  MAX_PRICE: MAX_PRICE,
  MAX_POINTS: MAX_POINTS,
  getStart: getStart,
  setStart: setStart,
  reset: reset,
  hasOverride: hasOverride,
  quote: quote
};
