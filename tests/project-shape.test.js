// 项目记录里 quote / sumFloor / sumWall 三个字段此前不在形态闸门内（走查 #11）：
// 微信聊天里手改过或截断过的备份，报价写成「已报价」这种字符串、面积合计写成 {v:80}
// 都能一路进库并提示「导入成功」，之后客户档案显示 [object Object]㎡、
// 项目详情的报价区一片空白，用户以为是报价丢了。
// 这里同时钉住导入侧（inspect 挡）与读取侧（repair 归位）两条边界。
const test = require('node:test');
const assert = require('node:assert/strict');

const shape = require('../miniprogram/utils/project-shape.js');

function base() {
  return {
    pid: 'P-1', name: '王先生', rooms: [{ name: '客厅', photos: [] }],
    construction: {}, sumFloor: '80.0', sumWall: '200.0'
  };
}

/* ---------------- 导入闸门：inspect ---------------- */

test('报价记录写成字符串要判不合格', function () {
  const p = base(); p.quote = '已报价';
  assert.match(shape.inspect(p), /报价/);
});

test('报价记录写成数字或数组也要判不合格', function () {
  const p1 = base(); p1.quote = 1;
  const p2 = base(); p2.quote = [];
  assert.match(shape.inspect(p1), /报价/);
  assert.match(shape.inspect(p2), /报价/);
});

test('地面合计写成对象要判不合格', function () {
  const p = base(); p.sumFloor = { v: 80 };
  assert.match(shape.inspect(p), /地面/);
});

test('计价墙面合计写成数组要判不合格', function () {
  const p = base(); p.sumWall = ['200'];
  assert.match(shape.inspect(p), /墙面/);
});

test('正常的面积写法不被误伤：数字、小数、空串、缺失都放行', function () {
  [[], ['80.0'], [80], [0], [''], [null]].forEach(function (pair) {
    const p = base();
    if (pair.length) p.sumFloor = pair[0];
    assert.equal(shape.inspect(p), '', 'sumFloor=' + JSON.stringify(pair[0]) + ' 不该被判不合格');
  });
});

test('量房页会把 quote 写成 null，这种没有报价的合法状态不能被挡住', function () {
  const p = base(); p.quote = null;
  assert.equal(shape.inspect(p), '');
  const q = base(); q.quote = { sheet: [], summary: '全包 8 万' };
  assert.equal(shape.inspect(q), '');
});

/* ---------------- 读取兜底：repair ---------------- */

test('已经躺在存储里的字符串报价按没有报价处理', function () {
  const p = base(); p.quote = '已报价';
  assert.deepEqual(shape.repair(p).quote, {});
});

test('已经躺在存储里的对象面积归位成 0.0', function () {
  const p = base(); p.sumFloor = { v: 80 }; p.sumWall = [200];
  const fixed = shape.repair(p);
  assert.equal(fixed.sumFloor, '0.0');
  assert.equal(fixed.sumWall, '0.0');
});

test('repair 不碰正常记录，也不改 updatedAt', function () {
  const p = base();
  p.quote = { summary: '全包 8 万' };
  p.updatedAt = '2026-11-18 10:00';
  const before = JSON.stringify(p);
  assert.equal(JSON.stringify(shape.repair(p)), before);
});

test('repairList 逐条归位，脏记录仍留在列表里（用户才删得掉）', function () {
  const bad = base(); bad.pid = 'P-BAD'; bad.quote = '已报价';
  const list = shape.repairList([bad, base()]);
  assert.equal(list.length, 2);
  assert.deepEqual(list[0].quote, {});
  assert.equal(list[1].quote, undefined);
});
