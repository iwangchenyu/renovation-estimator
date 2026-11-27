// 报价明细分组：拆除/墙面顶面/厨卫阳/客厅卧室地面/水电/主材/其他费用。
// 行内只存旧四类 g，展示组按「房间·项目名」现算；历史报价存的旧写法也要认。
const test = require('node:test');
const assert = require('node:assert/strict');

const groups = require('../miniprogram/utils/quote-groups.js');

test('远程行：按房间前缀与关键词归组', function () {
  var rows = [
    { n: '厨房·拆除原地面砖', g: 'remove' },
    { n: '客厅·拆除原地面砖', g: 'remove' },
    { n: '厨房·水电改造', g: 'work' },
    { n: '其他·水电改造', g: 'work' },
    { n: '厨房·地面铺砖', g: 'work' },
    { n: '卫生间·防水涂刷', g: 'work' },
    { n: '阳台·地面铺砖', g: 'work' },
    { n: '客厅·墙顶面基层处理', g: 'work' },
    { n: '卧室·地面铺砖', g: 'work' },
    { n: '客厅·地砖美缝', g: 'work' },
    { n: '全屋地砖', g: 'main' },
    { n: '其他·垃圾清运费', g: 'work' }
  ];
  var g = groups.groupRows(rows, '主材（全包含）');
  assert.equal(g.remove.length, 2);
  assert.equal(g.water.length, 2);
  assert.equal(g.kitchen.length, 1);
  assert.equal(g.bath.length, 1);
  assert.equal(g.balcony.length, 1);
  assert.equal(g.wall.length, 1);
  assert.equal(g.floor.length, 2);
  assert.equal(g.main.length, 1);
  assert.equal(g.other.length, 1);
});

test('本地估算行：空间名整行匹配，旧中文 g 值兼容', function () {
  var rows = [
    { n: '厨房改造', g: 'work' },
    { n: '卫浴改造×2间', g: 'work' },
    { n: '墙面翻新', g: 'work' },
    { n: '地面铺砖', g: 'work' },
    { n: '厨房拆除', g: '拆除' },
    { n: '水电改造', g: 'work' },
    { n: '厨房主材', g: '主材' },
    { n: '管理费(5%)', g: '其他' }
  ];
  var g = groups.groupRows(rows, '主材（全包含）');
  assert.equal(g.kitchen.length, 1);
  assert.equal(g.bath.length, 1);
  assert.equal(g.wall.length, 1);
  assert.equal(g.floor.length, 1);
  assert.equal(g.remove.length, 1);
  assert.equal(g.water.length, 1);
  assert.equal(g.main.length, 1);
  assert.equal(g.other.length, 1);
});

test('拆除让位扣减属 g=other，不混入拆除组', function () {
  assert.equal(groups.keyOf({ n: '拆除让位扣减', g: 'other' }), 'other');
  assert.equal(groups.keyOf({ n: '拆除让位扣减', g: '其他' }), 'other');
  assert.equal(groups.keyOf({ n: '厨房·拆除原地面砖', g: 'remove' }), 'remove');
});

test('list 带标签/圆点/折叠态，主材标签用传入标题', function () {
  var g = groups.groupRows([{ n: '全屋地砖', g: 'main' }], '主材更换（我方报价）');
  var main = g.list.filter(function (x) { return x.key === 'main'; })[0];
  assert.equal(main.label, '主材更换（我方报价）');
  assert.equal(main.open, true);
  assert.equal(main.rows.length, 1);
  assert.equal(g.list.length, 9);
  assert.equal(g.list[0].key, 'remove');
  assert.equal(g.list[g.list.length - 1].key, 'other');
});
