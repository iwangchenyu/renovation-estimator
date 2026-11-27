// 手工改价：结果页总价重算，且原始分项被回写，导出的明细表不会还是旧价。
const test = require('node:test');
const assert = require('node:assert/strict');

global.wx = { vibrateShort() {}, showToast() {}, showModal() {} };
global.getApp = () => ({ getCompany: () => ({ brand: '' }), getProject: () => null });
global.Page = (obj) => { global.__quotePage = obj; };
require('../miniprogram/pages/quote/quote.js');
const page = global.__quotePage;

function rawCase() {
  return {
    _calcRooms: [
      { name: '厨房', categories: [
        { name: '墙面项目', items: [
          { name: '墙面贴瓷砖', qty: 21.6, price: 86, subtotal: 1858 },
          { name: '墙面刷防水', qty: 5, price: 80, subtotal: 400 }
        ] }
      ] }
    ],
    _calcMain: [
      { name: '美缝', qty: 123.2, price: 25, subtotal: 3080 }
    ]
  };
}

function cases() {
  const c = rawCase();
  c.data = {
    quoteKind: 'remote',
    calcVer: 2,
    calcFactor: 1.5,
    detailRows: [
      { n: '厨房·墙面贴瓷砖', v: '约1728元', g: 'work', l: 1728, h: 1728, adjusted: true, gi: [0, 0, 0] },
      { n: '厨房·墙面刷防水', v: '约400元', g: 'work', l: 400, h: 400, gi: [0, 0, 1] },
      { n: '美缝', v: '约3080元', g: 'main', l: 3080, h: 3080, mk: 0 }
    ]
  };
  c._calcMeta = { halfTotal: 3000, mainTotal: 3080, total: 6080 };
  c.setData = function (patch) { c.lastPatch = patch; };
  c.archiveQuote = function () {};
  c.persistEdits = function () {};
  c.quoteSheet = page.quoteSheet;
  return c;
}

test('改价回写到对应分项，同名其他项目不受影响', function () {
  const c = rawCase();
  page.syncEditsToSheet.call(c, [
    { g: 'work', l: 1728, h: 1728, adjusted: true, gi: [0, 0, 0] }
  ]);
  const items = c._calcRooms[0].categories[0].items;
  assert.equal(items[0].subtotal, 1728);
  assert.equal(items[0].price, 80);
  assert.equal(items[1].subtotal, 400);
  assert.equal(items[1].price, 80);
});

test('未调整的行不动，主材按 mk 回写', function () {
  const c = rawCase();
  page.syncEditsToSheet.call(c, [
    { g: 'work', l: 1858, h: 1858, gi: [0, 0, 0] },
    { g: 'main', l: 2800, h: 2800, adjusted: true, mk: 0 }
  ]);
  assert.equal(c._calcRooms[0].categories[0].items[0].price, 86);
  assert.equal(c._calcMain[0].subtotal, 2800);
  assert.equal(c._calcMain[0].price, 22.73);
});

test('v2 重算：半包 = 人工 × 系数，总价 = 半包 + 主材，并刷新导出所用总额', function () {
  const c = cases();
  c.syncEditsToSheet = page.syncEditsToSheet;
  c.wan = page.wan;
  c.groupRows = function () { return {}; };
  page.recalcDetail.call(c);
  // 人工 1728 + 400 = 2128，×1.5 = 3192；总价 3192 + 3080 = 6272
  assert.equal(c._calcMeta.halfTotal, 3192);
  assert.equal(c._calcMeta.mainTotal, 3080);
  assert.equal(c._calcMeta.total, 6272);
  assert.equal(c.lastPatch.mainRange, '约0.6万');
  assert.equal(c.lastPatch.halfRange, '约0.3万');
  // 导出的原始分项同步为改后金额
  assert.equal(c._calcRooms[0].categories[0].items[0].subtotal, 1728);
});

test('半包报价改明细后仍是半包，不翻成全包也不多出一行半包参考', function () {
  const c = cases();
  c.data.calcIsFull = false;
  c.data.detailRows = [
    { n: '厨房·墙面贴瓷砖', v: '约1728元', g: 'work', l: 1728, h: 1728, adjusted: true, gi: [0, 0, 0] },
    { n: '厨房·墙面刷防水', v: '约400元', g: 'work', l: 400, h: 400, gi: [0, 0, 1] }
  ];
  c.syncEditsToSheet = page.syncEditsToSheet;
  c.wan = page.wan;
  c.groupRows = function () { return {}; };
  page.recalcDetail.call(c);
  assert.equal(c.lastPatch.isFullMode, false);
  assert.equal(c.lastPatch.subRange, '');
  // 2128 × 1.5 = 3192，半包没有主材行，总价即半包
  assert.equal(c._calcMeta.total, 3192);
  assert.equal(c.lastPatch.mainRange, c.lastPatch.halfRange);
});

test('存档整份替换：本次算过的原始分项随 payload 一起带走', function () {
  const c = cases();
  c._calcSupplied = [{ room: '厨房', name: '橱柜', qty: 3, unit: '米' }];
  c._calcPending = ['洁具选样'];
  global.getApp = () => ({ getProject: () => null });
  const out = page.buildQuotePayload.call(c);
  assert.deepEqual(out.sheet.rooms, c._calcRooms);
  assert.deepEqual(out.sheet.mainItems, c._calcMain);
  assert.deepEqual(out.sheet.supplied, c._calcSupplied);
  assert.deepEqual(out.sheet.pending, ['洁具选样']);
  assert.equal(out.sheet.meta, c._calcMeta);
});

test('回显存档后直接改价：没重算也要保住已存的明细单来源', function () {
  const sheet = { rooms: [{ name: '厨房' }], mainItems: [], supplied: [], pending: [], meta: { total: 6080 } };
  global.getApp = () => ({ getProject: () => ({ pid: 'p1', quote: { sheet } }) });
  const c = { data: { pid: 'p1', quoteKind: 'remote' }, quoteSheet: page.quoteSheet };
  assert.equal(page.buildQuotePayload.call(c).sheet, sheet);
});

test('本地估算没有原始分项：不写 sheet，也不把上次远程报价的明细单混进来', function () {
  const stale = { rooms: [{ name: '厨房' }], mainItems: [], supplied: [], pending: [], meta: { total: 6080 } };
  global.getApp = () => ({ getProject: () => ({ pid: 'p1', quote: { kind: 'remote', sheet: stale } }) });
  const c = { data: { pid: 'p1', quoteKind: 'local' }, _calcRooms: null, _calcMeta: null, quoteSheet: page.quoteSheet };
  assert.equal(page.buildQuotePayload.call(c).sheet, undefined);
});

test('改价静默落库不再抹掉 6 列明细单', function () {
  const c = cases();
  c.data.pid = 'p1';
  c.syncEditsToSheet = page.syncEditsToSheet;
  c.wan = page.wan;
  c.groupRows = function () { return {}; };
  c.buildQuotePayload = page.buildQuotePayload;
  let archived = null;
  c.archiveQuote = function (q) { archived = q; };
  global.getApp = () => ({ getProject: () => null });
  page.recalcDetail.call(c);
  assert.ok(archived.sheet, '静默存档应带上原始分项');
  assert.equal(archived.sheet.rooms[0].categories[0].items[0].subtotal, 1728);
  assert.equal(archived.sheet.meta.total, 6272);
});
