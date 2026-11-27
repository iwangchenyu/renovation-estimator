// 主材与设备默认单价：门店改价存本机，报价页按它起算；
// 存储合并或截断写错会让报价静默按错价算，这里锁住默认值与覆盖规则。
const test = require('node:test');
const assert = require('node:assert/strict');

const store = new Map();
global.wx = {
  getStorageSync: function (k) { return store.has(k) ? store.get(k) : ''; },
  setStorageSync: function (k, v) { store.set(k, v); },
  removeStorageSync: function (k) { store.delete(k); }
};

const matPrice = require('../miniprogram/utils/mat-price.js');

test('默认价与配置表一致，报价页拿到老 MAT_PRICE 形状', function () {
  store.clear();
  const p = matPrice.get();
  assert.equal(p.door.wood, 1200);
  assert.equal(p.door.alloy, 800);
  assert.equal(p.door.slide, 500);
  assert.equal(p.window, 380);
  assert.equal(p.dev.toilet, 1500);
  assert.equal(p.dev.valve, 60);
  assert.equal(p.switch, 60);
  assert.deepEqual(p.water, { strong: 120, weak: 150, pipe: 260 });
  assert.equal(matPrice.hasOverride(), false);
});

test('保存后只写改动项，等于默认值的行不留覆盖', function () {
  store.clear();
  matPrice.setAll({ doorWood: 1500, window: 380, toilet: 1680 });
  assert.equal(matPrice.get().door.wood, 1500);
  assert.equal(matPrice.get().dev.toilet, 1680);
  assert.equal(matPrice.get().window, 380);
  const ov = store.get('mat-price-override');
  assert.deepEqual(Object.keys(ov).sort(), ['doorWood', 'toilet']);
  assert.equal(matPrice.hasOverride(), true);
});

test('非法值不写入，超上限按服务端口径截断', function () {
  store.clear();
  matPrice.setAll({ doorWood: -1, basin: 'abc', waterPipe: 99999, switch: 900 });
  const p = matPrice.get();
  assert.equal(p.door.wood, 1200);
  assert.equal(p.dev.basin, 1200);
  assert.equal(p.water.pipe, 5000, '水路点位最高 5000');
  assert.equal(p.switch, 500, '开关面板最高 500');
});

test('reset 恢复默认价', function () {
  store.clear();
  matPrice.setAll({ doorSlide: 620 });
  assert.equal(matPrice.get().door.slide, 620);
  matPrice.reset();
  assert.equal(matPrice.get().door.slide, 500);
  assert.equal(matPrice.hasOverride(), false);
});

test('flat 回显与 get 同源', function () {
  store.clear();
  matPrice.setAll({ heater: 1400 });
  const flat = matPrice.flat();
  assert.equal(flat.heater, 1400);
  assert.equal(flat.waterStrong, 120);
  assert.deepEqual(Object.keys(flat).sort(), matPrice.ORDER.slice().sort());
});
