// 水电起步价：起步价 2500 含 10 点，超出按强电→弱电→水路各自单价加收。
const test = require('node:test');
const assert = require('node:assert/strict');

const store = {};
global.wx = {
  getStorageSync: (k) => store[k],
  setStorageSync: (k, v) => { store[k] = v; },
  removeStorageSync: (k) => { delete store[k]; }
};
const waterPrice = require('../miniprogram/utils/water-price.js');

function w(k, qty, price) { return { k, qty: String(qty), price: String(price) }; }

test('默认起步价 2500 含 10 点', function () {
  waterPrice.reset();
  const st = waterPrice.getStart();
  assert.deepEqual(st, { price: 2500, points: 10 });
});

test('0 个点位仍按起步价包干', function () {
  const r = waterPrice.quote([], waterPrice.DEFAULTS);
  assert.equal(r.hasPoints, false);
  assert.equal(r.total, 2500);
});

test('10 点以内（强弱混合）只收起步价', function () {
  const r = waterPrice.quote([w('strong', 8, 120), w('weak', 2, 150)], waterPrice.DEFAULTS);
  assert.equal(r.used, 10);
  assert.equal(r.extraPoints, 0);
  assert.equal(r.total, 2500);
});

test('超出点位按强电→弱电→水路顺序加收', function () {
  const r = waterPrice.quote([
    w('strong', 12, 120), w('weak', 1, 150), w('pipe', 3, 260)
  ], waterPrice.DEFAULTS);
  // 前 10 点：强电 10；超出：强电 2×120 + 弱电 1×150 + 水路 3×260
  assert.equal(r.extraPoints, 6);
  assert.equal(r.extraAmount, 1170);
  assert.equal(r.total, 3670);
  assert.deepEqual(r.extras.map((x) => [x.k, x.qty, x.amount]), [
    ['strong', 2, 240], ['weak', 1, 150], ['pipe', 3, 780]
  ]);
});

test('强电先计入，剩余点数才落到水路', function () {
  const r = waterPrice.quote([w('strong', 8, 120), w('pipe', 5, 260)], waterPrice.DEFAULTS);
  assert.equal(r.extraPoints, 3);
  assert.equal(r.total, 2500 + 3 * 260);
  assert.deepEqual(r.extras.map((x) => x.k), ['pipe']);
});

test('起步价与含点数可按本机口径调整', function () {
  waterPrice.setStart({ price: 3000, points: 5 });
  const st = waterPrice.getStart();
  assert.deepEqual(st, { price: 3000, points: 5 });
  const r = waterPrice.quote([w('pipe', 6, 260)], st);
  assert.equal(r.total, 3260);
  waterPrice.setStart({ price: 2500, points: 10 });
  assert.equal(waterPrice.hasOverride(), false, '回到默认值应清掉覆盖');
  waterPrice.reset();
});

test('超出点位缺单价时标记待确认，不静默计入金额', function () {
  const r = waterPrice.quote([w('pipe', 13, 0)], waterPrice.DEFAULTS);
  assert.equal(r.unpricedExtra, true);
  assert.equal(r.extraPoints, 3);
  assert.equal(r.extraAmount, 0);
  assert.equal(r.total, 2500);
});
