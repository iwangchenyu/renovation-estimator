// 主材与设备明细表：三章结构、我方报价合计守恒、甲供与待确认不计金额、合并区域合法、字号传导。
const test = require('node:test');
const assert = require('node:assert/strict');

const mainSheet = require('../miniprogram/utils/main-sheet.js');
const xlsx = require('../miniprogram/utils/xlsx.js');

function mains() {
  return [
    { name: '厨房卫生间阳台墙地砖', qty: 56, unit: '㎡', price: 85, subtotal: 4760, desc: '含瓷砖粘接剂' },
    { name: '木门（含安装）', qty: 2, unit: '樘', price: 1200, subtotal: 2400, desc: '按报价前确认的门型单价' },
    { name: '开关面板（公牛）', qty: 36, unit: '个', price: 42, subtotal: 1512, desc: '按报价前确认的点位与单价' }
  ];
}

function supplied() {
  return [
    { room: '卫生间', name: '马桶', unit: '套', qty: 2 },
    { room: '厨房', name: '地漏', unit: '个', qty: 3 }
  ];
}

function build(over) {
  return mainSheet.build(Object.assign({
    brand: '西安王师傅', projectName: '测试项目', mode: 'full', old: true,
    priceVersion: '2026.11.2', date: '2026/11/01',
    mainItems: mains(), supplied: supplied(), pending: ['卫生间·花洒']
  }, over || {}));
}

function sectionTitles(out) {
  return out.rows.filter(function (r) { return r[0] && r[0].s === 'section'; })
    .map(function (r) { return String(r[0].v); });
}

test('三章齐全：我方报价 / 业主自购 / 待确认', function () {
  const t = sectionTitles(build());
  assert.ok(t.some(function (x) { return x.indexOf('我方报价主材与设备') >= 0; }));
  assert.ok(t.some(function (x) { return x.indexOf('业主自购') >= 0; }));
  assert.ok(t.some(function (x) { return x.indexOf('待确认单价') >= 0; }));
});

test('我方报价章逐行带数量单价，合计等于各行金额之和', function () {
  const out = build();
  assert.equal(out.stat.main, 4760 + 2400 + 1512);
  // 合计行：金额列（第 6 列）为 money-bold 且等于 stat.main
  const totalRow = out.rows.find(function (r) {
    return r[1] && r[1].s === 'total-label';
  });
  assert.ok(totalRow, '必须有合计行');
  assert.equal(Number(totalRow[5].v), out.stat.main);
  assert.equal(totalRow[5].s, 'money-bold');
  // 主材行金额列相加 = 合计
  let sum = 0;
  out.rows.forEach(function (r) {
    if (r[5] && r[5].s === 'money') sum += Number(r[5].v) || 0;
  });
  assert.equal(sum, out.stat.main);
});

test('甲供与待确认行不金额化：单价/金额留空', function () {
  const out = build();
  const start = out.rows.findIndex(function (r) { return r[0] && r[0].s === 'section' && String(r[0].v).indexOf('业主自购') >= 0; });
  assert.ok(start >= 0);
  let checked = 0;
  for (let i = start + 2; i < out.rows.length; i++) {
    const r = out.rows[i];
    if (!r[0] || r[0].s === 'section') break;
    if (typeof r[0].v !== 'number') continue;
    assert.equal(r[4].v, '');
    assert.equal(r[5].v, '');
    checked++;
  }
  assert.equal(checked, 2, '甲供两行都应被检查');
});

test('半包且无主材时给口径说明，不出空章', function () {
  const out = build({ mode: 'half', mainItems: [], supplied: [], pending: [] });
  assert.equal(sectionTitles(out).length, 0);
  const texts = out.rows.map(function (r) {
    return r.map(function (c) { return String(c && c.v != null ? c.v : ''); }).join('');
  }).join('');
  assert.ok(texts.indexOf('半包不含主材') >= 0);
  assert.equal(out.stat.main, 0);
});

test('合并区域都在表格范围内且不越界', function () {
  const out = build();
  const maxRow = out.rows.length;
  out.opts.merges.forEach(function (ref) {
    const m = /^([A-Z]+)(\d+):([A-Z]+)(\d+)$/.exec(ref);
    assert.ok(m, '合并区域格式错误: ' + ref);
    assert.ok(Number(m[2]) <= maxRow && Number(m[4]) <= maxRow, '越界: ' + ref);
    assert.ok(Number(m[2]) <= Number(m[4]), '倒序: ' + ref);
  });
  // 表头与表尾说明各合并一次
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

test('表名清理非法字符并截断', function () {
  const out = build({ projectName: 'a/b:c*d?e[f]g'.repeat(6) });
  assert.ok(out.name.length <= 31);
  assert.equal(/[\\/:*?[\]]/.test(out.name), false);
});
