// 报价前的主材与设备参数：参数拼装、改价落库、估算前完成度、重新估算前提示。
const test = require('node:test');
const assert = require('node:assert/strict');

global.wx = {};
global.getApp = () => ({});
global.Page = (obj) => { global.__quotePage = obj; };
require('../miniprogram/pages/quote/quote.js');
const page = global.__quotePage;

test('开关面板与窗/洁具单价：只传有效值，留空保持价目表默认', function () {
  const ctx = { data: { setup: { switchBrand: ' 公牛G12 ', switchCount: '36', switchPrice: '42.5', windowPrice: '', fixturePrice: '1200' } } };
  const out = page.setupPayload.call(ctx);
  assert.deepEqual(out.switch_panel, { brand: '公牛G12', count: 36, price: 42.5 });
  assert.deepEqual(out.rep_prices, { window: 0, fixture: 1200 });
});

test('开关面板缺数量或单价时不覆盖默认主材行', function () {
  const ctx = { data: { setup: { switchBrand: '公牛', switchCount: '0', switchPrice: '42', windowPrice: '0', fixturePrice: '0' } } };
  assert.deepEqual(page.setupPayload.call(ctx), {});
});

test('手工改价随项目保存，只记改过的行', function () {
  let saved = null;
  global.getApp = () => ({ getProject: () => ({ pid: 'p1' }), saveProject: (p) => { saved = p; return true; } });
  const ctx = {
    data: {
      pid: 'p1',
      detailRows: [
        { adjusted: true, gi: [0, 1, 2], n: '厨房·墙面贴瓷砖', l: 1200 },
        { gi: [0, 0, 0], n: '厨房·墙面刷防水', l: 400 },
        { adjusted: true, mk: 1, n: '美缝', l: 800 }
      ]
    }
  };
  page.persistEdits.call(ctx);
  assert.equal(saved.quoteEdits.length, 2);
  assert.deepEqual(saved.quoteEdits[0], { gi: [0, 1, 2], mk: null, n: '厨房·墙面贴瓷砖', amount: 1200 });
  assert.deepEqual(saved.quoteEdits[1], { gi: null, mk: 1, n: '美缝', amount: 800 });
});

test('重新估算前提示手工改价会被覆盖，确认后清掉再算', function () {
  let modal = null;
  global.wx = { showModal: (o) => { modal = o; }, vibrateShort() {} };
  let project = { pid: 'p1', quoteEdits: [{ amount: 1200 }] };
  let saved = 0;
  global.getApp = () => ({ getProject: () => project, saveProject: () => { saved++; return true; } });
  const ctx = { data: { pid: 'p1' }, calcWithLogin: function () { this.called = true; } };
  page.calcAfterReadiness.call(ctx);
  assert.ok(modal, '应弹出覆盖提示');
  assert.equal(ctx.called, undefined);
  modal.success({ confirm: true });
  assert.equal(ctx.called, true);
  assert.equal(project.quoteEdits, undefined);
  assert.equal(saved, 1);
});

test('估算前完成度：我方报价缺单价先提示，确认后才往下走', function () {
  let modal = null;
  global.wx = { showModal: (o) => { modal = o; }, vibrateShort() {} };
  const ctx = {
    data: {
      mat: { doors: [{ label: '木门', supply: 'b', price: '' }], win: { supply: 'a', price: '' }, dev: [] },
      setup: { switchSupply: 'b', switchCount: '36', switchPrice: '' },
      records: []
    },
    readinessGaps: page.readinessGaps,
    calcAfterReadiness: function () { this.reached = true; }
  };
  page.calc.call(ctx);
  assert.ok(modal, '应弹出完成度提示');
  assert.match(modal.content, /木门/);
  assert.match(modal.content, /开关面板/);
  assert.equal(ctx.reached, undefined);
  modal.success({ confirm: true });
  assert.equal(ctx.reached, true);
});

test('估算前完成度：单价齐全时不弹提示直接往下走', function () {
  let modal = null;
  global.wx = { showModal: (o) => { modal = o; }, vibrateShort() {} };
  const ctx = {
    data: {
      mat: { doors: [{ label: '木门', supply: 'b', price: '800', qty: '2' }], win: { supply: 'b', price: '300', qty: '12' }, dev: [] },
      setup: { switchSupply: 'a' },
      records: []
    },
    readinessGaps: page.readinessGaps,
    calcAfterReadiness: function () { this.reached = true; }
  };
  page.calc.call(ctx);
  assert.equal(modal, null);
  assert.equal(ctx.reached, true);
});

test('估算前完成度：我方报价却缺数量也提示，避免静默按 0 计价', function () {
  const ctx = {
    data: {
      pid: '',
      mat: {
        doors: [{ k: 'wood', label: '木门', supply: 'b', price: '800', qty: '' },
          { k: 'slide', label: '推拉门', supply: 'b', price: '500', qty: '' }],
        win: { supply: 'b', price: '300', qty: '' },
        dev: [{ label: '马桶', supply: 'b', price: '1800', qty: '' }]
      },
      setup: { switchSupply: 'a' },
      records: []
    },
    readinessGaps: page.readinessGaps
  };
  const gaps = page.readinessGaps.call(ctx);
  // 设备没填数量＝未选，不算缺项；数量和单价都齐才进报价
  assert.deepEqual(gaps, ['木门', '推拉门', '窗户总面积']);
});

test('估算前完成度：去补充时展开主材卡并滚到缺项', function () {
  let modal = null;
  const scrolled = [];
  global.wx = {
    showModal: (o) => { modal = o; },
    pageScrollTo: (o) => scrolled.push(o),
    vibrateShort() {}
  };
  const ctx = {
    data: { whMode: 'full', matEdit: false, matFocus: false },
    readinessGaps: () => ['推拉门'],
    focusMatGaps: page.focusMatGaps,
    setData(patch, cb) { Object.assign(this.data, patch); if (cb) cb(); },
    calcAfterReadiness() { this.reached = true; }
  };
  page.calc.call(ctx);
  assert.match(modal.content, /数量或单价/);
  assert.equal(modal.cancelText, '去补充');
  modal.success({ confirm: false, cancel: true });
  assert.equal(ctx.data.matEdit, true, '应展开主材与设备');
  assert.equal(scrolled.length, 1);
  assert.equal(scrolled[0].selector, '.mat-sec');
  assert.equal(ctx.reached, undefined);
});

function matCtx(mat, setup) {
  return {
    data: { mat, setup: setup || { switchSupply: 'b' }, matTiles: [], mainSel: {} },
    _devPicked: {},
    setData(patch) {
      Object.keys(patch).forEach((key) => {
        if (key.indexOf('.') < 0) { this.data[key] = patch[key]; return; }
        const parts = key.split('.');
        let cur = this.data;
        for (let i = 0; i < parts.length - 1; i++) cur = cur[parts[i]];
        cur[parts[parts.length - 1]] = patch[key];
      });
    },
    refreshMatView: page.refreshMatView,
    cloneMat: page.cloneMat,
    scheduleSetupSave() {},
    scheduleDraft() {}
  };
}

test('业主自购不占版面：门窗/设备/开关收进可加入列表', function () {
  const mat = {
    doors: [
      { k: 'wood', label: '木门', unit: '樘', qty: '2', price: '1200', supply: 'b' },
      { k: 'alloy', label: '平开门', unit: '樘', qty: '1', price: '800', supply: 'a' },
      { k: 'slide', label: '推拉门', unit: '㎡', qty: '', price: '500', supply: 'b' }
    ],
    win: { qty: '12', price: '380', supply: 'a' },
    dev: [
      { k: 'toilet', label: '马桶', unit: '套', qty: '1', price: '1500' },
      { k: 'basin', label: '洗手池', unit: '套', qty: '', price: '1200' }
    ],
    water: []
  };
  const ctx = matCtx(mat, { switchSupply: 'a' });
  page.refreshMatView.call(ctx);
  assert.deepEqual(ctx.data.matDoorsOn.map((d) => d.k), ['wood', 'slide']);
  assert.deepEqual(ctx.data.matDoorsOff.map((d) => d.k), ['alloy']);
  assert.equal(ctx.data.matWinOn, false);
  assert.deepEqual(ctx.data.matDevOn.map((d) => d.k), ['toilet']);
  assert.deepEqual(ctx.data.matDevOff.map((d) => d.k), ['basin']);
  assert.equal(ctx.data.matSwitchOn, false);
  assert.match(ctx.data.matMeta, /2 类我方报价/);
});

test('点按钮加入设备，点移除再收回业主自购', function () {
  const mat = {
    doors: [],
    win: { qty: '', price: '380', supply: 'a' },
    dev: [{ k: 'basin', label: '洗手池', unit: '套', qty: '', price: '1200' }],
    water: []
  };
  const ctx = matCtx(mat);
  page.addMatDev.call(ctx, { currentTarget: { dataset: { k: 'basin' } } });
  assert.equal(ctx.data.mat.dev[0].qty, '1');
  assert.deepEqual(ctx.data.matDevOn.map((d) => d.k), ['basin']);
  page.removeMatDev.call(ctx, { currentTarget: { dataset: { k: 'basin' } } });
  assert.equal(ctx.data.mat.dev[0].qty, '');
  assert.deepEqual(ctx.data.matDevOn, []);
  assert.deepEqual(ctx.data.matDevOff.map((d) => d.k), ['basin']);
});

test('点按钮把业主自购门/窗/开关加入我方报价', function () {
  const mat = {
    doors: [{ k: 'alloy', label: '平开门', unit: '樘', qty: '1', price: '800', supply: 'a' }],
    win: { qty: '12', price: '380', supply: 'a' },
    dev: [],
    water: []
  };
  const ctx = matCtx(mat, { switchSupply: 'a' });
  page.setMatSupply.call(ctx, { currentTarget: { dataset: { g: 'door', k: 'alloy', s: 'b' } } });
  page.setMatSupply.call(ctx, { currentTarget: { dataset: { g: 'win', s: 'b' } } });
  page.setSwitchSupply.call(ctx, { currentTarget: { dataset: { s: 'b' } } });
  assert.deepEqual(ctx.data.matDoorsOn.map((d) => d.k), ['alloy']);
  assert.equal(ctx.data.matWinOn, true);
  assert.equal(ctx.data.matSwitchOn, true);
});

test('水电卡按起步价显示：10 点内 2500，超出按类别单价加收', function () {
  const mat = {
    doors: [], win: { qty: '', price: '380', supply: 'a' }, dev: [],
    water: [
      { k: 'strong', label: '强电点位', unit: '点', qty: '8', price: '120' },
      { k: 'weak', label: '弱电点位', unit: '点', qty: '1', price: '150' },
      { k: 'pipe', label: '水路点位', unit: '点', qty: '3', price: '260' }
    ]
  };
  const ctx = matCtx(mat);
  page.refreshMatView.call(ctx);
  // 前 10 点：强电 8 + 弱电 1 + 水路 1；超出：水路 2 × 260
  assert.equal(ctx.data.matWaterTotal, 3020);
  assert.match(ctx.data.matWaterMeta, /共 12 点/);
  assert.match(ctx.data.matWaterMeta, /起步 2500/);
  assert.match(ctx.data.matWaterMeta, /超出 2 点 520 元 = 3020 元/);
});

test('水电点位为空时按户包干起步价', function () {
  const mat = { doors: [], win: { qty: '', price: '380', supply: 'a' }, dev: [], water: [] };
  const ctx = matCtx(mat);
  page.refreshMatView.call(ctx);
  assert.equal(ctx.data.matWaterTotal, 2500);
  assert.match(ctx.data.matWaterMeta, /未填点位 · 按户包干 2500 元/);
});

test('开关面板选业主自购：主材自选里的开关插座同步取消，不再下发点位单价', function () {
  const ctx = matCtx({ doors: [], win: {}, dev: [], water: [] },
    { switchSupply: 'b', switchCount: '36', switchPrice: '42' });
  page.setSwitchSupply.call(ctx, { currentTarget: { dataset: { s: 'a' } } });
  assert.equal(ctx.data.mainSel['开关插座'], false);
  assert.equal(ctx.data.mainSelChips.filter((c) => c.name === '开关插座')[0].on, false);
  assert.equal(ctx.data.matSwitchOn, false);
  assert.equal(page.setupPayload.call(ctx).switch_panel, undefined);
  page.setSwitchSupply.call(ctx, { currentTarget: { dataset: { s: 'b' } } });
  assert.equal(ctx.data.mainSel['开关插座'], true);
  assert.deepEqual(page.setupPayload.call(ctx).switch_panel, { brand: '', count: 36, price: 42 });
});

function mainSelCtx(ms) {
  global.wx = { vibrateShort() {} };
  global.getApp = () => ({ getProject: () => ({ pid: 'p1', rooms: [] }) });
  const ctx = matCtx({ doors: [], win: {}, dev: [], water: [] }, { switchSupply: 'b' });
  ctx.data.pid = 'p1';
  ctx.data.mainSel = ms || {};
  ctx.scheduleSetupSave = function () { this.setupSaved = true; };
  return ctx;
}

test('主材自选取消开关插座：主材卡同步收为业主自购并落库', function () {
  const ctx = mainSelCtx();
  page.toggleMainSel.call(ctx, { currentTarget: { dataset: { name: '开关插座' } } });
  assert.equal(ctx.data.setup.switchSupply, 'a');
  assert.equal(ctx.data.matSwitchOn, false);
  assert.equal(ctx.setupSaved, true);
  page.toggleMainSel.call(ctx, { currentTarget: { dataset: { name: '开关插座' } } });
  assert.equal(ctx.data.setup.switchSupply, 'b');
  assert.equal(ctx.data.matSwitchOn, true);
});

test('取消瓷砖主材不动开关面板口径', function () {
  const ctx = mainSelCtx();
  page.toggleMainSel.call(ctx, { currentTarget: { dataset: { name: '客厅卧室地面地砖' } } });
  assert.equal(ctx.data.setup.switchSupply, 'b');
  assert.equal(ctx.setupSaved, undefined);
});

function recordsCtx(saved, mainSel) {
  global.wx = { vibrateShort() {}, showToast() {}, getStorageSync: () => null };
  const project = { pid: 'p1', rooms: [], quoteSetup: saved };
  global.getApp = () => ({ getProject: () => project });
  const ctx = {
    data: JSON.parse(JSON.stringify(page.data)),
    setData(patch) { Object.assign(this.data, patch); },
    refreshMatView() {}
  };
  ctx.data.pid = 'p1';
  ctx.data.mainSel = mainSel;
  return ctx;
}

test('老数据只在卡里选了业主自购：进页面把主材自选也对齐', function () {
  const ctx = recordsCtx({ switchSupply: 'a' }, {});
  page.loadRecords.call(ctx);
  assert.equal(ctx.data.setup.switchSupply, 'a');
  assert.equal(ctx.data.mainSel['开关插座'], false);
});

test('老数据只在主材自选里取消了开关插座：进页面把卡也对齐', function () {
  const ctx = recordsCtx({}, { '开关插座': false });
  page.loadRecords.call(ctx);
  assert.equal(ctx.data.setup.switchSupply, 'a');
  assert.equal(ctx.data.mainSel['开关插座'], false);
});

test('两处都没排除时保持我方报价', function () {
  const ctx = recordsCtx({}, {});
  page.loadRecords.call(ctx);
  assert.equal(ctx.data.setup.switchSupply, 'b');
  assert.equal(ctx.data.mainSel['开关插座'], true);
});

test('全包主材卡全 0 也发 mat_plan 占位，服务端不再退回逐间更换项', function () {
  const ctx = { data: { whMode: 'full', whWater: true, mat: { doors: [{ k: 'wood', qty: '', price: '1200' }], win: { qty: '', price: '380' }, dev: [{ k: 'toilet', qty: '', price: '1500' }], water: [] } } };
  assert.deepEqual(page.matPayload.call(ctx), {
    doors: [], window: { q: 0, p: 380, s: 'b' }, devices: [], water: []
  });
});

test('半包只发空占位，水电点位照常下发', function () {
  const ctx = { data: { whMode: 'half', whWater: true, mat: { doors: [{ k: 'wood', qty: '2', price: '1200', supply: 'b' }], win: { qty: '12', price: '380', supply: 'b' }, dev: [{ k: 'toilet', qty: '1', price: '1500' }], water: [{ k: 'pipe', qty: '3', price: '260' }] } } };
  assert.deepEqual(page.matPayload.call(ctx), {
    doors: [], window: { q: 0, p: 0, s: 'b' }, devices: [], water: [{ k: 'pipe', q: 3, p: 260 }]
  });
});

// ===== 厨房门模式落库：平开选了又变回推拉，是当场算错钱的 bug =====

function kitchenSaveCtx(kitchenDoor) {
  global.wx = { vibrateShort() {}, showToast() {} };
  const project = {
    pid: 'p1',
    rooms: [{ name: '厨房', type: '厨房', doorQty: '2' }],
    quoteSetup: { mat: { kitchenDoor } }
  };
  let saved = null;
  global.getApp = () => ({
    getProject: () => project,
    saveProject: (p) => { saved = p; return true; }
  });
  const ctx = {
    data: JSON.parse(JSON.stringify(page.data)),
    setData(patch) { Object.assign(this.data, patch); },
    refreshMatView() {}
  };
  ctx.data.pid = 'p1';
  ctx.data.mainSel = {};
  page.loadRecords.call(ctx);
  ctx.saved = () => saved;
  return ctx;
}

test('选了平开：进页面读到平开，保存后落库仍是平开', function () {
  const ctx = kitchenSaveCtx('swing');
  assert.equal(ctx.data.mat.kitchenDoor, 'swing', '进页面应还原成平开');
  page.saveSetup.call(ctx);
  assert.equal(ctx.saved().quoteSetup.mat.kitchenDoor, 'swing',
    '保存不能把平开写回推拉');
});

test('平开落库后重进页面：厨房门按樘进平开门行，不再整樘漏掉', function () {
  const ctx = kitchenSaveCtx('swing');
  page.saveSetup.call(ctx);
  const again = kitchenSaveCtx(ctx.saved().quoteSetup.mat.kitchenDoor);
  const alloy = again.data.mat.doors.filter((d) => d.k === 'alloy')[0];
  assert.equal(alloy.qty, '2', '平开时厨房 2 樘要并进平开门行');
  assert.equal(again.data.mat.doors.filter((d) => d.k === 'slide')[0].qty, '');
});

test('本来就是推拉：保存后还是推拉，不被平开判断带跑', function () {
  const ctx = kitchenSaveCtx('slide');
  page.saveSetup.call(ctx);
  assert.equal(ctx.saved().quoteSetup.mat.kitchenDoor, 'slide');
});

test('没手改过主材也要保住门模式：matEdited=false 时平开不丢', function () {
  const ctx = kitchenSaveCtx('swing');
  ctx.data.matTouched = false;
  page.saveSetup.call(ctx);
  const mat = ctx.saved().quoteSetup.mat;
  assert.equal(mat.kitchenDoor, 'swing');
  assert.equal(mat.doors, null, '未手改时门窗仍按 rooms 重算');
});
