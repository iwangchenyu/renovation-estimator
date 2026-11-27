// 报价链路的纯函数回归：这些函数不依赖 wx，改口径时先跑这一份。
const test = require('node:test');
const assert = require('node:assert/strict');

const price = require('../miniprogram/utils/price.js');
const quote = require('../miniprogram/utils/quote.js');
const common = require('../miniprogram/utils/common.js');
const demo = require('../miniprogram/utils/demo.js');

test('winArea 汇总每间多扇窗的宽×高', function () {
  assert.equal(demo.winArea({ windows: [{ w: '1.5', h: '1.2' }, { w: '2', h: '1.5' }] }), 4.8);
  assert.equal(demo.winArea({ windows: [{ w: '', h: '1.2' }, { w: '2', h: '' }] }), 0);
  assert.equal(demo.winArea({}), 0);
  assert.equal(demo.winArea(null), 0);
});

test('syncSummary 的更换项摘要随门窗/主材数量变化', function () {
  var r = { name: '主卧', windows: [{ w: '1.5', h: '1.2' }], doorQty: '1' };
  demo.repRows(r);
  demo.syncSummary(r);
  assert.equal(r.repText, '木门 1樘、窗 1.8㎡');
  assert.equal(r.finishSummary, '更换 2 项');
  assert.equal(r.winQty, '1.8', '逐扇尺寸汇总写回 winQty');
  // 门窗勾选即我方报价，数据里残留的业主自购标记不再生效
  r.doorSupply = 'a';
  demo.syncSummary(r);
  assert.equal(r.finishSummary, '更换 2 项');
  assert.equal(r.repText, '木门 1樘、窗 1.8㎡');
  var k = { name: '厨房', cabinetLen: '3', cabinetSupply: 'b' };
  demo.syncSummary(k);
  assert.equal(k.repText, '橱柜（定做） 3米');
  assert.equal(k.finishSummary, '更换 1 项');
});

test('parseAmount 解析万/千/区间/千分位', function () {
  assert.deepEqual(price.parseAmount('约1.2万~1.5万'), { l: 12000, h: 15000 });
  assert.deepEqual(price.parseAmount('¥12,300'), { l: 12300, h: 12300 });
  assert.deepEqual(price.parseAmount('1.2千'), { l: 1200, h: 1200 });
  assert.deepEqual(price.parseAmount('800元'), { l: 800, h: 800 });
  assert.deepEqual(price.parseAmount(''), { l: 0, h: 0 });
  assert.deepEqual(price.parseAmount(null), { l: 0, h: 0 });
});

test('cleanRange 去掉参考前缀和货币符号', function () {
  assert.equal(quote.cleanRange('参考 ¥1.2万~1.5万'), '1.2万~1.5万');
  assert.equal(quote.cleanRange('全包参考：1.2万~1.5万'), '1.2万~1.5万');
  assert.equal(quote.cleanRange(null), '');
});

test('buildQuoteView 兼容旧数据并给出主/次区间', function () {
  assert.equal(quote.buildQuoteView(null), null);
  const v = quote.buildQuoteView({
    summary: '全包参考',
    fullRange: '约1.2万~1.5万',
    halfRange: '约0.8万~1万',
    source: 'remote',
    quoteAt: '2026-10-30 12:00',
    priceVersion: '2026.11.1'
  });
  assert.equal(v.mainLabel, '全包参考（含主材）');
  assert.equal(v.mainRange, '约1.2万~1.5万');
  assert.equal(v.subRange, '约0.8万~1万');
  assert.equal(v.sourceText, '服务端分项估算');
  assert.equal(v.version, '2026.11.1');
});

test('buildQuoteView 半包模式不带次区间；缺区间返回 null', function () {
  const v = quote.buildQuoteView({ summary: '半包参考', halfRange: '参考 0.8万~1万' });
  assert.equal(v.mainLabel, '半包参考（人工+辅材）');
  assert.equal(v.mainRange, '0.8万~1万');
  assert.equal(v.subRange, '');
  assert.equal(quote.buildQuoteView({ summary: '' }), null);
});

test('fromRooms 按房间名归类面积', function () {
  const da = common.fromRooms([
    { name: '厨房', floorArea: '6' },
    { name: '主卫', floorArea: 4 },
    { name: '阳台', floorArea: 3 },
    { name: '客厅', floorArea: 20 },
    { name: '次卧', floorArea: 12 },
    { name: '无面积', floorArea: '' }
  ]);
  assert.equal(da.k, 6);
  assert.equal(da.b, 4);
  assert.equal(da.l, 32);
  assert.equal(da.bal, 3);
  assert.equal(da.bathCount, 1);
  assert.deepEqual(da.rooms, []);
  assert.equal(common.hasArea(da), true);
  assert.equal(common.hasArea({ k: 0, b: 0, l: 0, bal: 0 }), false);
});

test('fromRooms 儿童房/玄关/自定义房名都归到可计价空间', function () {
  // 「其他」在服务端只有按户费用，房间落到这里等于整间零计价
  assert.equal(common.serverRoomType('儿童房'), '卧室');
  assert.equal(common.serverRoomType('玄关'), '餐厅');
  assert.equal(common.serverRoomType('衣帽间'), '餐厅');
  assert.equal(common.serverRoomType('走廊'), '餐厅');
  assert.equal(common.serverRoomType('露台'), '阳台');
  assert.equal(common.serverRoomType('茶室'), '餐厅');
  const da = common.fromRooms([
    { name: '儿童房', floorArea: 10, l: '5', w: '2' },
    { name: '玄关', floorArea: 4, l: '2', w: '2' },
    { name: '茶室', floorArea: 6, l: '3', w: '2' }
  ]);
  assert.deepEqual(da.rooms, [
    { t: '卧室', l: 5, w: 2 },
    { t: '餐厅', l: 2, w: 2 },
    { t: '餐厅', l: 3, w: 2 }
  ]);
});

test('露台按阳台累计 bal，不再落进「其他」漏计价', function () {
  const da = common.fromRooms([{ name: '露台', floorArea: '3.5', l: '1.66', w: '2.11' }]);
  assert.equal(da.bal, 3.5);
  assert.equal(da.l, 0);
});

test('fromRooms 透传逐间尺寸并归并房间类型', function () {
  const da = common.fromRooms([
    { name: '主卧', floorArea: 12, l: '4', w: '3' },
    { name: '书房', floorArea: 8, l: '4', w: '2' },
    { name: '客厅', floorArea: 20, l: '5', w: '4' },
    { name: '主卫', floorArea: 4, l: '2', w: '2' },
    { name: '次卫', floorArea: 3, l: '2', w: '1.5' },
    { name: '厨房', floorArea: 6, l: '3', w: '2' }
  ]);
  assert.deepEqual(da.rooms, [
    { t: '卧室', l: 4, w: 3 },
    { t: '卧室', l: 4, w: 2 },
    { t: '客厅', l: 5, w: 4 },
    { t: '卫生间', l: 2, w: 2 },
    { t: '卫生间', l: 2, w: 1.5 },
    { t: '厨房', l: 3, w: 2 }
  ]);
  assert.equal(da.bathCount, 2);
});

test('fromRooms 逐间带上拆改清单与勾选即我方报价的更换项', function () {
  const da = common.fromRooms([
    {
      name: '厨房', floorArea: 6, l: 3, w: 2, cabinetLen: '3.2',
      demo: {
        tileFloor: { on: true, qty: 6, auto: true },
        tileWall: { on: true, qty: 22, auto: true },
        putty: { on: false, qty: 0 }
      }
    },
    { name: '主卧', floorArea: 12, l: 4, w: 3 }
  ]);
  assert.deepEqual(da.rooms[0], {
    t: '厨房', l: 3, w: 2,
    // 自动量按长宽现算：3×2 的厨房墙砖=周长 10×2.4=24，不用记录里的旧值 22
    demo: [{ k: 'tileFloor', q: 6 }, { k: 'tileWall', q: 24 }],
    cabinet: 3.2,
    rep: [{ k: 'cabinet', q: 3.2, s: 'b' }]
  });
  // 没记拆改/做法/更换的房间不多带字段，老服务端照旧按默认方案算
  assert.deepEqual(da.rooms[1], { t: '卧室', l: 4, w: 3 });
});

test('fromRooms 透传做法与我方报价更换项', function () {
  const da = common.fromRooms([{
    name: '客厅', floorArea: 20, l: 5, w: 4,
    floorFinish: 'wood', wallFinish: 'wallcloth',
    doorQty: '2', doorSupply: 'b', winQty: '4', winSupply: 'b'
  }]);
  assert.deepEqual(da.rooms[0], {
    t: '客厅', l: 5, w: 4,
    floor: 'wood', wall: 'wallcloth',
    rep: [{ k: 'door', q: 2, s: 'b', t: 'wood' }, { k: 'window', q: 4, s: 'b' }]
  });
});

test('fromRooms 湿区只送卫生洁具，做法不外传', function () {
  const da = common.fromRooms([
    {
      name: '主卫', floorArea: 4, l: 2, w: 2,
      floorFinish: 'wood', wallFinish: 'wallcloth',
      fixQty: '4', fixSupply: 'a',
      demo: { toilet: { on: true, qty: 1, auto: true }, shower: { on: true, qty: 1, auto: true } }
    },
    { name: '厨房', floorArea: 6, l: 3, w: 2, cabinetLen: '3.5', cabinetSupply: 'a' }
  ]);
  // 卫生间没有木地板/壁布可选，勾了也不该传到服务端
  assert.deepEqual(da.rooms[0], {
    t: '卫生间', l: 2, w: 2,
    demo: [{ k: 'toilet', q: 1 }, { k: 'shower', q: 1 }],
    rep: [{ k: 'fixture', q: 4, s: 'a' }]
  });
  // 橱柜业主自购：只进主材更换清单，不带老服务端认的 cabinet 数量
  assert.deepEqual(da.rooms[1], {
    t: '厨房', l: 3, w: 2,
    rep: [{ k: 'cabinet', q: 3.5, s: 'a' }]
  });
  assert.equal(da.bathCount, 1);
});

test('fromRooms 只上报选了美缝的贴砖空间', function () {
  const da = common.fromRooms([
    { name: '厨房', floorArea: 6, l: 3, w: 2, floorFinish: 'tile', wallFinish: 'tile', joint: 'seam' },
    { name: '客厅', floorArea: 20, l: 5, w: 4, floorFinish: 'tile', wallFinish: 'paint' },
    { name: '主卧', floorArea: 12, l: 4, w: 3, floorFinish: 'wood', wallFinish: 'paint', joint: 'seam' },
    { name: '次卧', floorArea: 12, l: 4, w: 3, finishVer: 2, floorFinish: 'none', wallFinish: 'paint', joint: 'seam' }
  ]);
  assert.equal(da.rooms[0].joint, 'seam');
  assert.equal(da.rooms[1].joint, undefined, '默认填缝不上报');
  assert.equal(da.rooms[2].joint, undefined, '木地板没有砖缝');
  assert.equal(da.rooms[3].joint, undefined, '地面不动没有砖缝');
});

test('nodeDone 认施工标记，否则看照片', function () {
  assert.equal(common.nodeDone({ constructionState: { water: { done: true } } }, 'water'), true);
  assert.equal(common.nodeDone({ constructionState: { water: { done: false } }, construction: { water: ['a.jpg'] } }, 'water'), false);
  assert.equal(common.nodeDone({ construction: { water: ['a.jpg'] } }, 'water'), true);
  assert.equal(common.nodeDone({}, 'water'), false);
});

test('num 夹紧区间并对非数字回退', function () {
  assert.equal(common.num('1.5', 0, 1), 1);
  assert.equal(common.num(-2, 0, 1), 0);
  assert.equal(common.num('abc', 0.85, 1.25), 0.85);
});

test('门型默认：卫生间/厨房/阳台平开门，其余木门', function () {
  assert.equal(demo.doorTypeOf({ name: '卫生间' }), 'alloy');
  assert.equal(demo.doorTypeOf({ name: '厨房' }), 'alloy');
  assert.equal(demo.doorTypeOf({ name: '阳台' }), 'alloy');
  assert.equal(demo.doorTypeOf({ name: '主卧' }), 'wood');
  assert.equal(demo.doorTypeOf({ name: '卫生间', doorType: 'slide' }), 'slide');
});

test('repRows 的门按门型给标签与单位，并带门型选项', function () {
  var r = { name: '卫生间' };
  var row = demo.repRows(r).filter(function (x) { return x.k === 'door'; })[0];
  assert.equal(row.label, '平开门');
  assert.equal(row.unit, '樘');
  assert.deepEqual(row.doorOpts.map(function (x) { return x.k; }), ['wood', 'alloy', 'slide']);
  assert.equal(row.doorOpts[1].on, true);
  assert.equal(row.doorOpts[0].on, false);
});

test('matDefaults 按门型汇总数量与窗面积，并带上设备', function () {
  var rooms = [
    { name: '主卧', doorQty: '1', doorSupply: 'b', windows: [{ w: '1.5', h: '1.2' }] },
    { name: '卫生间', doorQty: '1', doorSupply: 'a' },
    { name: '厨房', doorQty: '3.5', doorType: 'slide', doorSupply: 'b' }
  ];
  var m = demo.matDefaults(rooms);
  assert.equal(m.doors.wood.qty, 1);
  assert.equal(m.doors.wood.supply, 'b');
  assert.equal(m.doors.alloy.qty, 1);
  // 门窗勾选即我方报价；旧的业主自购标记不再影响主材卡
  assert.equal(m.doors.alloy.supply, 'b');
  assert.equal(m.doors.slide.qty, 3.5);
  assert.equal(m.win.qty, 1.8);
});

test('厨房门模式：推拉不占樘、平开归合金，未传模式保持旧口径', function () {
  assert.equal(demo.doorTypeOf({ name: '厨房' }, 'slide'), null);
  assert.equal(demo.doorTypeOf({ name: '厨房' }, 'swing'), 'alloy');
  assert.equal(demo.doorTypeOf({ name: '厨房' }), 'alloy');
  // 显式门型优先于模式
  assert.equal(demo.doorTypeOf({ name: '厨房', doorType: 'slide' }, 'swing'), 'slide');
});

test('matDefaults 按厨房门模式决定厨房门数归属', function () {
  var rooms = [
    { name: '卫生间', doorQty: '1', doorSupply: 'b' },
    { name: '厨房', doorQty: '2', doorSupply: 'b' }
  ];
  var slide = demo.matDefaults(rooms, 'slide');
  assert.equal(slide.doors.alloy.qty, 1, '推拉模式厨房门不进合金行');
  assert.equal(slide.doors.slide.qty, 0, '推拉面积在卡里录，不来自逐间门数');
  var swing = demo.matDefaults(rooms, 'swing');
  assert.equal(swing.doors.alloy.qty, 3, '平开模式厨房门并入合金行');
});

test('推拉门不限厨房：卧室/阳台录的面积也进主材推拉门行', function () {
  var rooms = [
    { name: '主卧', doorQty: '3.6', doorType: 'slide' },
    { name: '阳台', doorQty: '2.4', doorType: 'slide' },
    { name: '厨房', doorQty: '2' }
  ];
  assert.deepEqual(demo.replacements({ name: '主卧', doorQty: '3.6', doorType: 'slide' })[0],
    { k: 'door', label: '推拉门', unit: '㎡', qty: 3.6, supply: 'b' });
  var slide = demo.matDefaults(rooms, 'slide');
  assert.equal(slide.doors.slide.qty, 6, '卧室与阳台推拉门按㎡累加');
  assert.equal(slide.doors.alloy.qty, 0, '推拉模式下厨房不占樘');
  var swing = demo.matDefaults(rooms, 'swing');
  assert.equal(swing.doors.slide.qty, 6, '厨房切平开不影响其他房间的推拉门');
  assert.equal(swing.doors.alloy.qty, 2, '厨房平开门并入合金行');
});

test('kitchenDoorQty 只累加厨房逐间门数', function () {
  var rooms = [
    { name: '厨房', doorQty: '2' },
    { name: '卫生间', doorQty: '1' },
    { name: '主卧', doorQty: '3' }
  ];
  assert.equal(demo.kitchenDoorQty(rooms), 2);
  assert.equal(demo.isKitchenRoom({ name: '厨房' }), true);
  assert.equal(demo.isKitchenRoom({ name: '卫生间' }), false);
});

test('厨房门选推拉时逐间门行与摘要不再带不计价的樘数', function () {
  var k = { name: '厨房', doorQty: '2' };
  assert.equal(demo.repRows(k, 'slide').filter(function (x) { return x.k === 'door'; }).length, 0);
  assert.equal(demo.repRows(k, 'swing').filter(function (x) { return x.k === 'door'; }).length, 1);
  assert.equal(demo.repRows(k).filter(function (x) { return x.k === 'door'; }).length, 1);
  assert.equal(demo.replacements(k, 'slide').length, 0);
  assert.equal(demo.replacements(k, 'swing')[0].label, '平开门');
  // 非厨房房间不受模式影响
  assert.equal(demo.repRows({ name: '主卧', doorQty: '1' }, 'slide')[0].k, 'door');
});
