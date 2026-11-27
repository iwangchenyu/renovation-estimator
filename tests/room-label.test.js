// 报价房名对齐量房：价目空间是按类型合并的，展示时要还原实际房名与面积。
const test = require('node:test');
const assert = require('node:assert/strict');

const common = require('../miniprogram/utils/common.js');

test('同类型多间：展示名列出实际房名与面积，类型仍保留', function () {
  const map = common.roomTypeLabels([
    { name: '主卧', l: 4, w: 3.2, floorArea: 12.8 },
    { name: '次卧', l: 3.3, w: 3, floorArea: 9.9 }
  ]);
  assert.deepEqual(map['卧室'], [
    { name: '主卧', area: 12.8 },
    { name: '次卧', area: 9.9 }
  ]);
  assert.equal(common.roomTypeLabel('卧室', map), '卧室（主卧 12.8㎡、次卧 9.9㎡）');
});

test('单间名与类型不同：带出实际房名', function () {
  const map = common.roomTypeLabels([{ name: '玄关', l: 2, w: 1.5 }]);
  assert.equal(common.roomTypeLabel('餐厅', map), '餐厅（玄关 3㎡）');
});

test('房名就是类型名时不重复，没量房数据时退回类型名', function () {
  assert.equal(common.roomTypeLabel('客厅', common.roomTypeLabels([{ name: '客厅', floorArea: 20 }])), '客厅');
  assert.equal(common.roomTypeLabel('卧室', {}), '卧室');
  assert.equal(common.roomTypeLabel('卧室', null), '卧室');
});

test('同名房只出现一次，避免「卧室、卧室」', function () {
  const map = common.roomTypeLabels([
    { name: '卧室', floorArea: 10 },
    { name: '卧室', floorArea: 12 }
  ]);
  assert.equal(common.roomTypeLabel('卧室', map), '卧室');
});
