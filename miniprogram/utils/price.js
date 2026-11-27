// 报价口径版本：服务端价格表调整后同步递增，历史报价据此回溯。
var PRICE_VERSION = '2026.11.8';

// 与服务端 server/api.php 的分项口径保持一致：
// 中档半包原始成本 ≈ 620 元/㎡（建面）+ 每户固定项约 1.05 万，
// 再乘管理费 1.05、旧房上浮 1.1、档次系数，全包再 ×1.6。
// 这组数按线上分项表在 80–160㎡ 区间拟合，误差 0.2% 以内；
// 2026.11 价格表把防水/瓷砖/防水保护调到 2608 实测价后重新拟合。
// 2026.11.1 与 2026.11.6 只新增选配项且不进默认方案，拟合系数不变。
var BASE_HALF_RATE = 620;
var BASE_HALF_FIXED = 10496;
var MGMT_FEE = 1.05;
var OLD_SURCHARGE = 1.1;
var FULL_RATIO = 1.6;
var GRADE_FACTOR = { eco: 0.85, mid: 1, lux: 1.25 };
// 壁布没有价目行：全包按此单价进主材，管理员可在「报价口径」改云端值；
// 云端配 0 表示不自动计价，仍按选样另计。
var WALLCLOTH_PRICE = 45;
var WALLCLOTH_PRICE_MAX = 1000;
// 量房录的是套内地面面积，服务端按建筑面积计价；按 80% 得房率换算
var INNER_TO_BUILD = 1.25;
// 离线兜底时第二卫的追加成本（服务端单个卫生间约 8 千）
var EXTRA_BATH_RAW = 8000;


// 把 "约1.2万~1.5万" / "¥12,300" / "1.2千" 解析成金额区间
function parseAmount(text) {
  var s = String(text == null ? '' : text)
    .replace(/[约¥,\s]/g, '')
    .replace(/元/g, '');
  if (!s) return { l: 0, h: 0 };
  var parts = s.split('~');
  function one(part) {
    var m = String(part || '').match(/^([\d.]+)(万|千)?/);
    if (!m) return 0;
    var n = parseFloat(m[1]) || 0;
    if (m[2] === '万') n *= 10000;
    else if (m[2] === '千') n *= 1000;
    return Math.round(n);
  }
  var l = one(parts[0]);
  var h = parts.length > 1 ? one(parts[1]) : l;
  return { l: l, h: h };
}

module.exports = {
  PRICE_VERSION: PRICE_VERSION,
  BASE_HALF_RATE: BASE_HALF_RATE,
  BASE_HALF_FIXED: BASE_HALF_FIXED,
  MGMT_FEE: MGMT_FEE,
  OLD_SURCHARGE: OLD_SURCHARGE,
  FULL_RATIO: FULL_RATIO,
  GRADE_FACTOR: GRADE_FACTOR,
  WALLCLOTH_PRICE: WALLCLOTH_PRICE,
  WALLCLOTH_PRICE_MAX: WALLCLOTH_PRICE_MAX,
  INNER_TO_BUILD: INNER_TO_BUILD,
  EXTRA_BATH_RAW: EXTRA_BATH_RAW,
  parseAmount: parseAmount
};
