// 报价明细表：章节归类、金额守恒（总计必须等于小程序总价）、合并单元格合法性。
const test = require('node:test');
const assert = require('node:assert/strict');

const sheet = require('../miniprogram/utils/quote-sheet.js');
const xlsx = require('../miniprogram/utils/xlsx.js');

function item(name, qty, price, subtotal, desc) {
  return { name: name, unit: '顶地', qty: qty, price: price, subtotal: subtotal, desc: desc || '' };
}

// 结构对齐 api.php calc_quote 的返回：rooms[].categories[].items[]
function sample() {
  return [
    {
      name: '厨房',
      categories: [
        { name: '顶面项目', items: [item('铝扣板吊顶', 4.1, 160, 656)] },
        { name: '墙面项目', items: [
          item('墙面贴瓷砖', 10.3, 86, 886),
          item('瓷砖拆除', 10.3, 40, 412),
          item('拆除门洞', 1, 450, 450)
        ] },
        { name: '地面项目', items: [
          item('地面贴瓷砖', 4.1, 86, 353),
          item('地面刷防水', 5, 80, 400)
        ] }
      ]
    },
    {
      name: '客厅',
      categories: [
        { name: '顶面项目', items: [
          item('批腻子刷乳胶漆', 14.8, 45, 666),
          item('石膏板吊平顶', 14.8, 160, 1334, '50国标轻钢龙骨')
        ] },
        { name: '墙面项目', items: [
          item('批腻子刷乳胶漆', 20, 35, 700),
          item('腻子铲除', 20, 10, 200)
        ] },
        { name: '地面项目', items: [
          item('地面瓷砖拆除', 14.8, 40, 592),
          item('瓷砖填缝剂填缝', 14.8, 10, 148),
          item('地面贴瓷砖', 14.8, 86, 260, '海螺水泥中砂')
        ] }
      ]
    },
    {
      name: '其他',
      categories: [
        { name: '其他项目', items: [
          item('材料运费', 1, 760, 760, '乙方材料电梯搬运上楼760'),
          item('完工垃圾费(项)', 1, 650, 650),
          item('开关面板安装费', 1, 650, 650)
        ] }
      ]
    }
  ];
}

// 分项直接费 = 除「其他项目」以外的所有分项合计
function directOf(rooms) {
  let sum = 0;
  rooms.forEach(function (room) {
    if (room.name === '其他') return;
    room.categories.forEach(function (cat) {
      cat.items.forEach(function (it) { sum += it.subtotal; });
    });
  });
  return sum;
}

function otherOf(rooms) {
  let sum = 0;
  rooms.forEach(function (room) {
    if (room.name !== '其他') return;
    room.categories.forEach(function (cat) {
      cat.items.forEach(function (it) { sum += it.subtotal; });
    });
  });
  return sum;
}

function sectionTitles(out) {
  return out.rows.filter(function (r) { return r[0] && r[0].s === 'section'; })
    .map(function (r) { return String(r[0].v); });
}

function feeSum(out) {
  const idx = out.rows.findIndex(function (r) { return String(r[0] && r[0].v).indexOf('费用部分') >= 0; });
  assert.ok(idx > 0, '必须有费用部分章节');
  let sum = 0;
  for (let i = idx + 2; i < out.rows.length; i++) {
    const row = out.rows[i];
    if (!row[0] || row[0].s === 'section') break;
    if (row[4] && row[4].s === 'money-bold') break;
    if (row[4] && row[4].s === 'money') sum += Number(row[4].v) || 0;
  }
  return sum;
}

function fullCase(over) {
  const rooms = sample();
  const direct = directOf(rooms);
  const base = direct + otherOf(rooms);
  const old = over && over.old === false ? false : true;
  const s1 = Math.round(base * (old ? 1.1 : 1));
  const s2 = Math.round(s1 * 1.05);
  const half = over && over.half ? over.half : s2;
  let total;
  if (over && over.total) total = over.total;
  else if (over && over.mainItems) {
    total = half + over.mainItems.reduce(function (n, m) { return n + Math.round(m.subtotal || 0); }, 0);
  } else total = Math.round(half * 1.6);
  const inp = {
    brand: '西安王师傅',
    projectName: '测试项目',
    area: 89,
    inner: 52.2,
    old: old,
    mode: over && over.mode ? over.mode : 'full',
    grade: 'mid',
    rooms: rooms,
    mainItems: over && over.mainItems,
    halfTotal: half,
    total: total,
    date: '2026/10/30'
  };
  if (over) {
    ['supplied', 'pending', 'customer', 'duration', 'terms'].forEach(function (k) {
      if (over[k] !== undefined) inp[k] = over[k];
    });
  }
  const out = sheet.build(inp);
  return { out: out, direct: direct, half: half, total: total, base: base };
}

test('金额守恒：各章节合计 + 主材 = 工程直接费，费用行相加 = 总价', function () {
  const c = fullCase();
  assert.equal(c.out.stat.direct, c.direct);
  assert.equal(c.out.stat.main, c.total - c.half);
  assert.equal(c.out.stat.grandDirect, c.direct + c.total - c.half);

  const titles = sectionTitles(c.out);
  const sums = {};
  titles.forEach(function (t) {
    if (t.indexOf('费用部分') > 0) return;
    const start = c.out.rows.findIndex(function (r) { return r[0] && r[0].s === 'section' && String(r[0].v) === t; });
    let sum = 0;
    for (let i = start + 2; i < c.out.rows.length; i++) {
      const row = c.out.rows[i];
      if (!row[0] || row[0].s === 'section') break;
      if (row[4] && row[4].s === 'money') sum += Number(row[4].v) || 0;
    }
    sums[t] = sum;
  });
  let all = 0;
  Object.keys(sums).forEach(function (k) { all += sums[k]; });
  assert.equal(all, c.direct + (c.total - c.half));

  assert.equal(feeSum(c.out), c.total);
});

test('章节顺序与编号：墙面顶面 → 厨房 → 客厅卧室地面 → 拆除 → 主材 → 费用', function () {
  const c = fullCase();
  const titles = sectionTitles(c.out);
  assert.deepEqual(titles, [
    '一、墙面顶面项目',
    '二、厨房改造项目',
    '三、客厅卧室地面部分',
    '四、拆除新建项目',
    '五、主材及其他',
    '六、费用部分',
    '七、商务条款'
  ]);
});

test('拆除项进拆除章并带房间前缀，其他项目只出现在费用部分', function () {
  const c = fullCase();
  const titles = sectionTitles(c.out);
  const demoIdx = titles.indexOf('四、拆除新建项目');
  const start = c.out.rows.findIndex(function (r) { return r[0] && r[0].s === 'section' && String(r[0].v) === titles[demoIdx]; });
  const demoBody = [];
  for (let i = start + 2; i < c.out.rows.length; i++) {
    const row = c.out.rows[i];
    if (!row[0] || row[0].s === 'section') break;
    if (row[0] && typeof row[0].v === 'number') demoBody.push(String(row[1].v));
  }
  assert.deepEqual(demoBody.sort(), ['客厅·地面瓷砖拆除', '客厅·腻子铲除', '厨房·拆除门洞', '厨房·瓷砖拆除'].sort());

  const chapters = [];
  c.out.rows.forEach(function (r) {
    if (r[0] && r[0].s === 'section') { chapters.push({ on: true }); return; }
  });
  const fees = c.out.rows.map(function (r) { return String(r[1] && r[1].v); });
  assert.ok(fees.indexOf('材料运费') > 0);
  assert.ok(fees.indexOf('完工垃圾费(项)') > 0);
  assert.ok(fees.indexOf('开关面板安装费') > 0);
  // 其他项目不能混进有金额的明细章节
  const bodyNames = [];
  let inFee = false;
  c.out.rows.forEach(function (r) {
    if (r[0] && r[0].s === 'section') inFee = String(r[0].v).indexOf('费用部分') >= 0;
    if (!inFee && r[0] && typeof r[0].v === 'number') bodyNames.push(String(r[1].v));
  });
  assert.equal(bodyNames.indexOf('材料运费'), -1);
});

test('同名同价合并、同名不同价分列', function () {
  const c = fullCase();
  const names = c.out.rows.map(function (r) { return String(r[1] && r[1].v); });
  assert.ok(names.indexOf('顶面·批腻子刷乳胶漆') > 0);
  assert.ok(names.indexOf('墙面·批腻子刷乳胶漆') > 0);
});

test('半包模式不出现主材章节，总计等于半包价', function () {
  const c = fullCase({ mode: 'half', total: 0 });
  assert.equal(c.out.stat.main, 0);
  assert.equal(c.out.stat.total, c.half);
  const hasMain = sectionTitles(c.out).some(function (t) { return t.indexOf('主材') > 0; });
  assert.equal(hasMain, false);
  assert.equal(feeSum(c.out), c.half);
});

test('服务端口径被改过时用残差补齐，总计仍等于总价', function () {
  const c = fullCase({ half: 99999, total: 159998 });
  assert.equal(c.out.stat.total, 159998);
  assert.equal(feeSum(c.out), 159998);
});

test('全包主材按 4 行明细出表，合计等于明细金额之和', function () {
  const main = [
    { name: '厨房卫生间阳台墙地砖', qty: 56, price: 85, subtotal: 4760, desc: '含瓷砖粘接剂' },
    { name: '客厅卧室地面地砖', qty: 70, price: 75, subtotal: 5250, desc: '' },
    { name: '美缝', qty: 123, price: 25, subtotal: 3075, desc: '' },
    { name: '开关插座', qty: 1, price: 1000, subtotal: 1000, desc: '' }
  ];
  const c = fullCase({ mainItems: main });
  assert.equal(c.out.stat.main, 14085);
  assert.equal(c.out.stat.grandDirect, c.direct + 14085);
  assert.equal(feeSum(c.out), c.total);

  const names = c.out.rows.map(function (r) { return String(r[1] && r[1].v); });
  main.forEach(function (m) { assert.ok(names.indexOf(m.name) > 0, m.name + ' 应出现在主材章节'); });
});

test('水电改造单独成章，不混进费用部分', function () {
  const rooms = sample();
  rooms.push({
    name: '其他',
    categories: [
      { name: '其他项目', items: [item('材料运费', 1, 760, 760)] },
      { name: '水电改造', items: [item('水电改造', 1, 2500, 2500)] }
    ]
  });
  const base = directOf(rooms) + otherOf(rooms);
  const half = Math.round(Math.round(Math.round(base * 1.1) * 1.05));
  const out = sheet.build({
    brand: '西安王师傅', projectName: '测试项目', area: 89, inner: 52.2,
    old: true, mode: 'half', grade: 'mid', rooms: rooms,
    halfTotal: half, total: half, date: '2026/10/30'
  });
  assert.ok(sectionTitles(out).indexOf('五、水电项目') > 0);
  const names = out.rows.map(function (r) { return String(r[1] && r[1].v); });
  assert.equal(names.filter(function (n) { return n === '水电改造'; }).length, 1);
  assert.equal(feeSum(out), half);
});

test('合并区域都在表格范围内', function () {
  const c = fullCase();
  const maxRow = c.out.rows.length;
  c.out.opts.merges.forEach(function (ref) {
    const m = /^([A-Z]+)(\d+):([A-Z]+)(\d+)$/.exec(ref);
    assert.ok(m, '合并区域格式错误: ' + ref);
    assert.ok(Number(m[2]) <= maxRow && Number(m[4]) <= maxRow, '合并区域越界: ' + ref);
    assert.ok(Number(m[2]) <= Number(m[4]), '合并区域倒序: ' + ref);
  });
  assert.ok(c.out.opts.merges.length > 10);
  // 12 条合同备注按 1–12 连续出现，后面才是签字栏与版本行
  const noteStart = c.out.rows.findIndex(function (r) {
    return r[0] && r[0].s === 'note-free' && r[0].v === 1;
  });
  assert.ok(noteStart > 0, '必须找到第 1 条备注');
  const notes = c.out.rows.slice(noteStart, noteStart + 12);
  assert.equal(notes.length, 12);
  notes.forEach(function (r, i) {
    assert.equal(r[0].v, i + 1);
    assert.equal(r[1].s, 'note-free');
  });
});

test('合并计价的卧室：按 type 归章，按 display 展示实际房名', function () {
  const rooms = [{
    name: '卧室（主卧 12.8㎡、次卧 9.9㎡）',
    type: '卧室',
    display: '卧室（主卧 12.8㎡、次卧 9.9㎡）',
    categories: [
      { name: '地面项目', items: [item('地面贴瓷砖', 22.7, 86, 1952)] },
      { name: '墙面项目', items: [item('腻子铲除', 68, 10, 680)] }
    ]
  }];
  const half = Math.round(Math.round(Math.round((1952 + 680) * 1.1) * 1.05));
  const out = sheet.build({
    brand: '西安王师傅', projectName: '测试项目', area: 89, inner: 52.2,
    old: true, mode: 'half', grade: 'mid', rooms: rooms,
    halfTotal: half, total: half, date: '2026/10/30'
  });
  const titles = sectionTitles(out);
  assert.ok(titles.some(function (t) { return t.indexOf('客厅卧室地面') >= 0; }), '地面项应进客厅卧室地面章');
  const names = out.rows.map(function (r) { return String(r[1] && r[1].v); });
  assert.ok(names.indexOf('地面贴瓷砖') >= 0);
  assert.ok(names.indexOf('卧室（主卧 12.8㎡、次卧 9.9㎡）·腻子铲除') >= 0, '拆除前缀应带实际房名');
});

test('xlsx 引擎：命名样式与打印设置写进工作表 XML', function () {
  const c = fullCase();
  const text = Buffer.from(xlsx.build([c.out])).toString('utf8');
  assert.equal(text.slice(0, 2), 'PK');
  assert.ok(text.indexOf('<pageSetup paperSize="9"') > 0);
  assert.ok(text.indexOf('fitToPage="1"') > 0);
  assert.ok(text.indexOf('s="3"') > 0, '标题样式应写成 s="3"');
  assert.ok(text.indexOf('customHeight="1"') > 0);
  assert.ok(text.indexOf('#,##0.00') > 0);
});

test('xlsx 引擎：老的数组/加粗写法仍然可用', function () {
  const text = Buffer.from(xlsx.build([{
    name: '报价单',
    rows: [['装修报价单'], ['类别', '费用项目', '金额（元）'], ['施工', '贴砖', 1234.5]],
    opts: { boldRows: { 0: 1 }, numberCols: { 2: 1 }, merges: ['A1:C1'] }
  }])).toString('utf8');
  assert.ok(text.indexOf('<c r="A1" t="inlineStr" s="1">') > 0);
  assert.ok(text.indexOf('<c r="C3" s="2"><v>1234.5</v></c>') > 0);
  assert.ok(text.indexOf('<mergeCell ref="A1:C1"/>') > 0);
});


test('客户版：客户信息、甲供清单、待确认、商务条款与签字栏齐全', function () {
  const c = fullCase({
    supplied: [
      { room: '卫生间', name: '马桶', unit: '套', qty: 1 },
      { room: '厨房', name: '地漏', unit: '个', qty: 2 }
    ],
    pending: ['卫生间·花洒'],
    customer: { name: '王先生', phone: '13800000000', addr: '西安市雁塔区' },
    duration: '约50~60天'
  });
  const texts = c.out.rows.map(function (r) {
    return r.map(function (cell) { return String(cell && cell.v != null ? cell.v : ''); }).join('|');
  });
  const all = texts.join('\n');
  assert.ok(all.indexOf('客户：王先生　电话：13800000000　地址：西安市雁塔区') >= 0);
  assert.ok(sectionTitles(c.out).indexOf('七、甲供清单（业主自购，不计入报价）') >= 0);
  assert.ok(all.indexOf('业主自购') >= 0);
  assert.ok(all.indexOf('待确认单价：卫生间·花洒') >= 0);
  assert.ok(sectionTitles(c.out).indexOf('八、商务条款') >= 0);
  assert.ok(all.indexOf('约50~60天') >= 0);
  assert.ok(all.indexOf('签合同50%') >= 0);
  assert.ok(all.indexOf('甲方（签字）：') >= 0);
  assert.ok(all.indexOf('乙方（签字）：') >= 0);
  // 甲供/待确认不金额化：总计仍是原总价
  assert.equal(c.out.stat.total, c.total);
});
