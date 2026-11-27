// 单项报价参考表：每空间一章、单价取价目原值、默认列标记、空表说明、合并区域合法、字号传导。
const test = require('node:test');
const assert = require('node:assert/strict');

const priceSheet = require('../miniprogram/utils/price-sheet.js');
const xlsx = require('../miniprogram/utils/xlsx.js');

function rooms() {
  return [
    {
      id: 1, name: '厨房', cats: [
        { id: 11, name: '拆除', items: [{ name: '拆旧橱柜', price: 60, unit: '延米', desc: '含清运', keep: true }] },
        { id: 12, name: '水电', items: [{ name: '水电改造', price: 45, unit: '㎡', desc: '', keep: false }] }
      ]
    },
    {
      id: 2, name: '卫生间', cats: [
        { id: 21, name: '泥瓦', items: [{ name: '墙地砖铺贴', price: 85, unit: '㎡', desc: '含粘接剂', keep: true }] }
      ]
    }
  ];
}

function build(over) {
  return priceSheet.build(Object.assign({
    brand: '西安王师傅', priceVersion: '2026.11.2', date: '2026/11/01',
    fontSize: 12, rooms: rooms()
  }, over || {}));
}

function sectionRows(out) {
  return out.rows.filter(function (r) { return r[0] && r[0].s === 'section'; });
}

test('每间空间一章，章标题带中文序号与空间名', function () {
  const secs = sectionRows(build()).map(function (r) { return String(r[0].v); });
  assert.equal(secs.length, 2);
  assert.ok(secs[0].indexOf('一、') === 0 && secs[0].indexOf('厨房') >= 0);
  assert.ok(secs[1].indexOf('二、') === 0 && secs[1].indexOf('卫生间') >= 0);
});

test('单价列取价目原值，不做任何系数换算', function () {
  const out = build();
  const moneyVals = out.rows.filter(function (r) {
    return r[3] && r[3].s === 'money';
  }).map(function (r) { return Number(r[3].v); });
  assert.deepEqual(moneyVals, [60, 45, 85]);
});

test('默认列：进入默认方案的项标「是」，其余留空', function () {
  const out = build();
  const bodyRows = out.rows.filter(function (r) { return r[0] && typeof r[0].v === 'number'; });
  assert.equal(bodyRows.length, 3);
  // 顺序：拆旧橱柜(keep) / 水电改造(非keep) / 墙地砖(keep)
  assert.equal(bodyRows[0][5].v, '是');
  assert.equal(bodyRows[1][5].v, '');
  assert.equal(bodyRows[2][5].v, '是');
});

test('分类/项目/备注写入对应列，stat 统计项数与空间数', function () {
  const out = build();
  assert.equal(out.stat.items, 3);
  assert.equal(out.stat.rooms, 2);
  const first = out.rows.find(function (r) { return r[0] && r[0].v === 1; });
  assert.equal(first[1].v, '拆除');
  assert.equal(first[1].s, 'body-left');
  assert.equal(first[2].v, '拆旧橱柜');
  assert.equal(first[6].v, '含清运');
  assert.equal(first[6].s, 'note');
});

test('价目为空时给读取说明，不出任何章', function () {
  const out = build({ rooms: [] });
  assert.equal(sectionRows(out).length, 0);
  assert.equal(out.stat.items, 0);
  const texts = out.rows.map(function (r) {
    return r.map(function (c) { return String(c && c.v != null ? c.v : ''); }).join('');
  }).join('');
  assert.ok(texts.indexOf('价目表为空') >= 0);
});

test('空项目空间被跳过，不计入章数', function () {
  const out = build({ rooms: [{ id: 9, name: '阳台', cats: [{ id: 1, name: '拆除', items: [] }] }] });
  assert.equal(sectionRows(out).length, 0);
  assert.equal(out.stat.rooms, 1);
});

test('合并区域都在表格范围内且含标题/表头合并', function () {
  const out = build();
  const maxRow = out.rows.length;
  out.opts.merges.forEach(function (ref) {
    const m = /^([A-Z]+)(\d+):([A-Z]+)(\d+)$/.exec(ref);
    assert.ok(m, '合并区域格式错误: ' + ref);
    assert.ok(Number(m[2]) <= maxRow && Number(m[4]) <= maxRow, '越界: ' + ref);
    assert.ok(Number(m[2]) <= Number(m[4]), '倒序: ' + ref);
  });
  assert.ok(out.opts.merges.indexOf('A1:G1') >= 0);
  assert.ok(out.opts.merges.indexOf('A2:G2') >= 0);
});

test('字号传导到 opts 并写进 xlsx 样式', function () {
  const out = build({ fontSize: 14 });
  assert.equal(out.opts.fontSize, 14);
  const xml = Buffer.from(xlsx.build([out])).toString('latin1');
  assert.equal(xml.slice(0, 2), 'PK');
  assert.ok(xml.indexOf('<sz val="14"/>') > 0, '正文字号应写入样式');
  assert.ok(xml.indexOf('<sz val="22"/>') > 0, '标题字号应随正文缩放');
});

test('备注过长时抬高行高以便打印完整', function () {
  const longDesc = '这是一段非常长的备注说明'.repeat(6);
  const out = build({
    rooms: [{ id: 1, name: '客厅', cats: [{ id: 1, name: '其他', items: [{ name: 'X', price: 1, unit: '项', desc: longDesc, keep: false }] }] }]
  });
  const rowIdx = out.rows.findIndex(function (r) { return r[6] && r[6].v === longDesc; });
  assert.ok(rowIdx >= 0);
  assert.ok(out.opts.rowHeights[rowIdx] > 22, '长备注行应高于默认行高');
});
