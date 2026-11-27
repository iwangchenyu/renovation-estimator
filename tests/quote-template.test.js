// 报价单模板：本地配置读写与归一化、tpl 参数驱动标题/字号/条款/厨卫阳分列，布局变化不影响总价守恒。
const test = require('node:test');
const assert = require('node:assert/strict');

const store = new Map();
global.wx = {
  getStorageSync: function (k) { return store.has(k) ? store.get(k) : ''; },
  setStorageSync: function (k, v) { store.set(k, v); },
  removeStorageSync: function (k) { store.delete(k); }
};

const tpl = require('../miniprogram/utils/quote-template.js');
const sheet = require('../miniprogram/utils/quote-sheet.js');

function item(name, qty, price, subtotal, desc) {
  return { name: name, unit: '顶地', qty: qty, price: price, subtotal: subtotal, desc: desc || '' };
}

// 带厨房与卫生间的样本，用来验证厨卫阳分列开关
function sample() {
  return [
    {
      name: '厨房',
      categories: [
        { name: '墙面项目', items: [item('墙面贴瓷砖', 10.3, 86, 886)] },
        { name: '地面项目', items: [item('地面贴瓷砖', 4.1, 86, 353)] }
      ]
    },
    {
      name: '卫生间',
      categories: [
        { name: '墙面项目', items: [item('墙面贴瓷砖', 8, 86, 688)] },
        { name: '地面项目', items: [item('地面刷防水', 5, 80, 400)] }
      ]
    },
    {
      name: '客厅',
      categories: [
        { name: '地面项目', items: [item('地面贴瓷砖', 14.8, 86, 1273)] }
      ]
    },
    {
      name: '其他',
      categories: [
        { name: '其他项目', items: [item('材料运费', 1, 760, 760)] }
      ]
    }
  ];
}

function directOf(rooms) {
  let sum = 0;
  rooms.forEach(function (room) {
    if (room.name === '其他') return;
    room.categories.forEach(function (cat) { cat.items.forEach(function (it) { sum += it.subtotal; }); });
  });
  return sum;
}
function otherOf(rooms) {
  let sum = 0;
  rooms.forEach(function (room) {
    if (room.name !== '其他') return;
    room.categories.forEach(function (cat) { cat.items.forEach(function (it) { sum += it.subtotal; }); });
  });
  return sum;
}

function build(over) {
  const rooms = sample();
  const direct = directOf(rooms);
  const half = Math.round(Math.round((direct + otherOf(rooms)) * 1.1) * 1.05);
  const total = Math.round(half * 1.6);
  const inp = Object.assign({
    brand: '西安王师傅', projectName: '测试项目', area: 89, inner: 52.2,
    old: true, mode: 'full', grade: 'mid', rooms: rooms,
    halfTotal: half, total: total, date: '2026/10/31'
  }, over || {});
  const out = sheet.build(inp);
  return { out: out, direct: direct, half: half, total: total };
}

function feeSum(out) {
  const idx = out.rows.findIndex(function (r) { return String(r[0] && r[0].v).indexOf('费用部分') >= 0; });
  assert.ok(idx > 0);
  let sum = 0;
  for (let i = idx + 2; i < out.rows.length; i++) {
    const row = out.rows[i];
    if (!row[0] || row[0].s === 'section') break;
    if (row[4] && row[4].s === 'money-bold') break;
    if (row[4] && row[4].s === 'money') sum += Number(row[4].v) || 0;
  }
  return sum;
}

function sectionTitles(out) {
  return out.rows.filter(function (r) { return r[0] && r[0].s === 'section'; })
    .map(function (r) { return String(r[0].v); });
}

// —— 配置层 ——

test('normalize：非法值回落默认，标题截断 30 字', function () {
  const n = tpl.normalize({ title: 'x'.repeat(50), fontSize: 'xxx', terms: false, wetSplit: 'no' });
  assert.equal(n.title.length, 30);
  assert.equal(n.fontSize, 'md');
  assert.equal(n.terms, false);
  assert.equal(n.wetSplit, true); // 只有显式 false 才关
});

test('normalize(null) 等于默认值', function () {
  assert.deepEqual(tpl.normalize(null), tpl.DEFAULTS);
});

test('set/get 往返一致，bodyPt 映射三档字号', function () {
  const saved = tpl.set({ title: '测试报价单', fontSize: 'lg', terms: false, wetSplit: true });
  assert.deepEqual(tpl.get(), saved);
  assert.equal(tpl.bodyPt('sm'), 10);
  assert.equal(tpl.bodyPt('md'), 12);
  assert.equal(tpl.bodyPt('lg'), 14);
  assert.equal(tpl.bodyPt('bogus'), 12);
});

test('title：自定义标题优先，留空按品牌生成，无品牌回落装修报价表', function () {
  assert.equal(tpl.title('西安王师傅', { title: '精装报价单' }), '精装报价单');
  assert.equal(tpl.title('西安王师傅', { title: '  ' }), '西安王师傅装修报价表');
  assert.equal(tpl.title('王师傅装修', { title: '' }), '王师傅装修报价表');
  assert.equal(tpl.title('', { title: '' }), '装修报价表');
});

// —— 出表层 ——

test('tpl.title 覆盖表头，留空按品牌生成', function () {
  assert.equal(build({ tpl: { title: '王师傅精装报价单' } }).out.rows[0][0].v, '王师傅精装报价单');
  assert.equal(build({ tpl: {} }).out.rows[0][0].v, '西安王师傅装修报价表');
});

test('opts.fontSize 跟随 bodyPt，默认 12', function () {
  assert.equal(build({ fontSize: 14 }).out.opts.fontSize, 14);
  assert.equal(build({}).out.opts.fontSize, 12);
});

test('terms:false 去掉商务条款章节，总价守恒不变', function () {
  const on = build({ tpl: { terms: true } });
  const off = build({ tpl: { terms: false } });
  assert.ok(sectionTitles(on.out).some(function (t) { return t.indexOf('商务条款') >= 0; }));
  assert.equal(sectionTitles(off.out).some(function (t) { return t.indexOf('商务条款') >= 0; }), false);
  assert.equal(feeSum(off.out), off.total);
  assert.equal(off.out.stat.total, on.out.stat.total);
});

test('wetSplit:false 厨卫阳合并为一章，金额守恒不变', function () {
  const split = build({ tpl: { wetSplit: true } });
  const merged = build({ tpl: { wetSplit: false } });
  const st = sectionTitles(split.out);
  assert.ok(st.some(function (t) { return t.indexOf('厨房改造项目') >= 0; }));
  assert.ok(st.some(function (t) { return t.indexOf('卫生间改造项目') >= 0; }));
  const mt = sectionTitles(merged.out);
  assert.ok(mt.some(function (t) { return t.indexOf('厨卫阳改造项目') >= 0; }));
  assert.equal(mt.some(function (t) { return t.indexOf('厨房改造项目') >= 0; }), false);
  assert.equal(mt.some(function (t) { return t.indexOf('卫生间改造项目') >= 0; }), false);
  assert.equal(merged.out.stat.total, split.out.stat.total);
  assert.equal(feeSum(merged.out), merged.total);
});

// —— 保修年限：模板不替任何一家公司许下质保承诺 ——

function textOf(out) {
  return out.rows.map(function (r) {
    return r.map(function (c) { return c && c.v != null ? String(c.v) : ''; }).join('|');
  }).join('\n');
}

function termRow(out, label) {
  return out.rows.filter(function (r) { return r[1] && r[1].v === label; })[0] || null;
}

test('warranty 默认留空、非字符串回落空、超 60 字截断', function () {
  assert.equal(tpl.normalize({}).warranty, '');
  assert.equal(tpl.normalize({ warranty: 123 }).warranty, '');
  assert.equal(tpl.normalize({ warranty: 'x'.repeat(80) }).warranty.length, 60);
  assert.equal(tpl.warranty({ warranty: '  装饰5年  ' }), '装饰5年');
  assert.equal(tpl.warranty({ warranty: '   ' }), '');
});

test('留空时报价单不出现保修行，备注里也没有任何年限承诺', function () {
  const out = build({}).out;
  assert.equal(termRow(out, '保修'), null);
  assert.ok(textOf(out).indexOf('保修范围与年限以合同约定为准') >= 0);
  assert.ok(!/装饰5年|瓦工3年|水电5年|墙面质保1年/.test(textOf(out)));
  assert.equal(tpl.NOTE_DEFAULTS.length, 12, '默认备注仍是 12 条');
  tpl.NOTE_DEFAULTS.forEach(function (n) {
    assert.ok(!/\d+\s*年/.test(n), '备注不该写死年限：' + n);
  });
});

test('公司填了保修年限：保修行插在付款方式与变更增项之间', function () {
  const out = build({ tpl: { warranty: '装饰5年 · 瓦工3年 · 水电5年' } }).out;
  const row = termRow(out, '保修');
  assert.ok(row, '填了就要出现');
  assert.equal(row[2].v, '装饰5年 · 瓦工3年 · 水电5年');
  const i = out.rows.indexOf(row);
  assert.equal(out.rows[i - 1][1].v, '付款方式');
  assert.equal(out.rows[i + 1][1].v, '变更与增项');
});

test('备注里的公司名跟着品牌走，不再印别家公司的全称', function () {
  const named = textOf(build({ brand: '暮云装饰' }).out);
  assert.ok(named.indexOf('归暮云装饰所有') >= 0);
  assert.ok(named.indexOf('西安王师傅装修工程有限公司') < 0);
  assert.ok(textOf(build({ brand: '' }).out).indexOf('归乙方所有') >= 0);
});

// —— 商务条款与合同备注：不再把一家的口径印到别家报价单上 ——

test('条款字段缺失回落默认，显式留空是「这一行不要」', function () {
  const n = tpl.normalize({});
  assert.equal(n.duration, tpl.TERM_DEFAULTS.duration);
  assert.equal(n.payment, tpl.TERM_DEFAULTS.payment);
  assert.equal(n.change, tpl.TERM_DEFAULTS.change);
  assert.equal(n.tax, tpl.TERM_DEFAULTS.tax);
  const empty = tpl.normalize({ duration: '', payment: '', change: '', tax: '' });
  assert.equal(empty.duration, '');
  assert.equal(empty.payment, '');
  assert.equal(empty.change, '');
  assert.equal(empty.tax, '');
  assert.equal(tpl.normalize({ payment: 123 }).payment, tpl.TERM_DEFAULTS.payment);
  assert.equal(tpl.normalize({ payment: 'x'.repeat(200) }).payment.length, 80);
  assert.equal(tpl.normalize({ change: 'x'.repeat(200) }).change.length, 120);
});

test('备注数组：非数组回落默认，最多 12 条、每条 300 字', function () {
  assert.deepEqual(tpl.normalize({}).notes, tpl.NOTE_DEFAULTS);
  assert.deepEqual(tpl.normalize({ notes: 'x' }).notes, tpl.NOTE_DEFAULTS);
  const many = [];
  for (let i = 0; i < 20; i++) many.push('第' + i + '条');
  const n = tpl.normalize({ notes: many });
  assert.equal(n.notes.length, 12);
  assert.equal(tpl.normalize({ notes: ['x'.repeat(500)] }).notes[0].length, 300);
  assert.deepEqual(tpl.normalize({ notes: [null, undefined, 7] }).notes, ['', '', '7']);
  // 归一化不能改到入参上
  const src = ['甲'];
  tpl.normalize({ notes: src }).notes.push('乙');
  assert.deepEqual(src, ['甲']);
});

test('termRows：留空的条款整行不出现，顺序仍是工期→付款→保修→变更', function () {
  assert.deepEqual(tpl.termRows({}).map(function (r) { return r[0]; }),
    ['工期', '付款方式', '变更与增项']);
  assert.deepEqual(tpl.termRows({ warranty: '装饰5年' }).map(function (r) { return r[0]; }),
    ['工期', '付款方式', '保修', '变更与增项']);
  assert.deepEqual(tpl.termRows({ duration: '', payment: '', change: '' }), []);
  assert.deepEqual(tpl.termRows({ duration: '', payment: '  签合同全款  ' })[0], ['付款方式', '签合同全款']);
});

test('单个项目自己填的工期优先于模板工期', function () {
  assert.deepEqual(tpl.termRows({}, '约30天')[0], ['工期', '约30天']);
  assert.deepEqual(tpl.termRows({ duration: '' }, '约30天')[0], ['工期', '约30天']);
  assert.deepEqual(tpl.termRows({ duration: '约60天' }, '  ')[0], ['工期', '约60天']);
});

test('noteRows：替换 {公司}、丢掉空条、没品牌时用乙方', function () {
  const rows = tpl.noteRows({}, '暮云装饰');
  assert.equal(rows.length, 12);
  assert.ok(rows[11].indexOf('归暮云装饰所有') >= 0);
  assert.ok(rows.join('').indexOf('{公司}') < 0, '占位符必须被替换掉');
  assert.ok(tpl.noteRows({}, '').join('').indexOf('归乙方所有') >= 0);
  const trimmed = tpl.noteRows({ notes: ['甲', '', '  ', '乙'] }, 'X');
  assert.deepEqual(trimmed, ['甲', '乙']);
  assert.deepEqual(tpl.noteRows({ notes: [] }, 'X'), []);
});

test('taxRate 从税金文案里取，取不到就不印系数', function () {
  assert.equal(tpl.taxRate({}), 0.116);
  assert.equal(tpl.taxRate({ tax: '不含税，开发票加 9%' }), 0.09);
  assert.equal(tpl.taxRate({ tax: '含税' }), null);
  assert.equal(tpl.taxRate({ tax: '' }), null);
});

// {} 是「公司没配过」，不是「公司把税金口径清空了」，两者不能混
test('tax 传原始配置与归一化配置结果一致', function () {
  assert.equal(tpl.tax({}), tpl.TERM_DEFAULTS.tax);
  assert.equal(tpl.tax(tpl.normalize({})), tpl.TERM_DEFAULTS.tax);
  assert.equal(tpl.tax({ tax: '' }), '');
  assert.equal(tpl.tax({ tax: '  含税  ' }), '含税');
  assert.equal(tpl.tax({ tax: 123 }), tpl.TERM_DEFAULTS.tax);
});

test('公司改过的条款与备注印到 Excel 上，默认口径不再出现', function () {
  const out = build({
    brand: '暮云装饰',
    tpl: {
      duration: '约30天', payment: '签合同全款', change: '增减项按实结算',
      tax: '不含税，开发票加 9%',
      notes: ['本报价材料为：伟星水管。', '甲方减项不得超过合同总价5%。', '解释权归{公司}所有。']
    }
  }).out;
  const text = textOf(out);
  assert.equal(termRow(out, '工期')[2].v, '约30天');
  assert.equal(termRow(out, '付款方式')[2].v, '签合同全款');
  assert.equal(termRow(out, '变更与增项')[2].v, '增减项按实结算');
  assert.ok(text.indexOf('伟星水管') >= 0);
  assert.ok(text.indexOf('甲方减项不得超过合同总价5%') >= 0);
  assert.ok(text.indexOf('解释权归暮云装饰所有') >= 0);
  // 别家的口径一个都不该留下
  assert.ok(text.indexOf('日丰水管') < 0);
  assert.ok(text.indexOf('11.6%') < 0);
  assert.ok(text.indexOf('减项款额30%') < 0);
  assert.ok(text.indexOf('约45~60天') < 0);
  assert.ok(text.indexOf('签合同50%') < 0);
});

test('备注清空后序号重排，仍是连续的 1..N', function () {
  const out = build({ tpl: { notes: ['甲', '', '乙', '丙'] } }).out;
  const start = out.rows.findIndex(function (r) { return r[0] && r[0].s === 'note-free' && r[0].v === 1; });
  assert.ok(start > 0);
  const notes = out.rows.slice(start, start + 3);
  assert.deepEqual(notes.map(function (r) { return r[0].v; }), [1, 2, 3]);
  assert.deepEqual(notes.map(function (r) { return r[1].v; }), ['甲', '乙', '丙']);
});

test('税金留空则费用部分不印税金行，总计不受影响', function () {
  const on = build({});
  const off = build({ tpl: { tax: '' } });
  const taxRow = function (out) {
    return out.rows.filter(function (r) { return r[1] && r[1].v === '税金'; })[0] || null;
  };
  assert.ok(taxRow(on.out), '默认要有税金行');
  assert.equal(taxRow(on.out)[3].v, 0.116);
  assert.equal(taxRow(off.out), null);
  assert.equal(off.out.stat.total, on.out.stat.total);
  assert.equal(feeSum(off.out), off.total);
  assert.equal(feeSum(on.out), on.total);
});

test('条款与备注全部清空：商务条款章节仍在，总价守恒不变', function () {
  const c = build({
    tpl: { duration: '', payment: '', change: '', warranty: '', tax: '', notes: [] }
  });
  assert.ok(sectionTitles(c.out).some(function (t) { return t.indexOf('商务条款') >= 0; }));
  assert.equal(termRow(c.out, '工期'), null);
  assert.equal(feeSum(c.out), c.total);
  assert.equal(c.out.stat.total, c.total);
});
