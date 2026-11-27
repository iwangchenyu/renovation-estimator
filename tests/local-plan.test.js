// 局部翻新单价覆盖：存储合并逻辑一旦写错，报价页会静默按旧价算。
// 用内存 Map 顶替 wx storage，不依赖小程序运行时。
const test = require('node:test');
const assert = require('node:assert/strict');

const store = new Map();
global.wx = {
  getStorageSync: function (k) { return store.has(k) ? store.get(k) : ''; },
  setStorageSync: function (k, v) { store.set(k, v); },
  removeStorageSync: function (k) { store.delete(k); }
};

const localPlan = require('../miniprogram/utils/local-plan.js');

test('默认价目等于 DEFAULT_PLAN', function () {
  store.clear();
  const plan = localPlan.getPlan();
  assert.equal(plan.kitchen.wl, localPlan.DEFAULT_PLAN.kitchen.wl);
  assert.equal(plan.wall.wh, localPlan.DEFAULT_PLAN.wall.wh);
  assert.equal(localPlan.hasOverride(), false);
});

test('报价只含四类空间翻新项目', function () {
  assert.deepEqual(localPlan.ORDER, ['kitchen', 'bath', 'wall', 'floor']);
  const plan = localPlan.getPlan();
  assert.deepEqual(Object.keys(plan), localPlan.ORDER);
});

test('改单价只覆盖传入字段并四舍五入', function () {
  store.clear();
  assert.equal(localPlan.setPrices('kitchen', { wl: 350.6 }), true);
  const plan = localPlan.getPlan();
  assert.equal(plan.kitchen.wl, 351);
  assert.equal(plan.kitchen.wh, localPlan.DEFAULT_PLAN.kitchen.wh);
  assert.equal(localPlan.hasOverride('kitchen'), true);
  assert.equal(localPlan.hasOverride('bath'), false);
});

test('非法值不写入', function () {
  store.clear();
  localPlan.setPrices('kitchen', { wl: -1, wh: 'abc' });
  const plan = localPlan.getPlan();
  assert.equal(plan.kitchen.wl, localPlan.DEFAULT_PLAN.kitchen.wl);
  assert.equal(plan.kitchen.wh, localPlan.DEFAULT_PLAN.kitchen.wh);
  assert.equal(localPlan.setPrices('unknown', { wl: 1 }), false);
});

test('reset 恢复默认', function () {
  store.clear();
  localPlan.setPrices('bath', { wl: 300, wh: 500 });
  assert.notEqual(localPlan.getPlan().bath.wl, localPlan.DEFAULT_PLAN.bath.wl);
  localPlan.reset();
  assert.equal(localPlan.getPlan().bath.wl, localPlan.DEFAULT_PLAN.bath.wl);
  assert.equal(localPlan.hasOverride(), false);
});
