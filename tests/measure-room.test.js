// 批四回归：换房间类型要重算面积/更换项/做法，厨房门模式不能跨单残留，窗尺寸要能录小于 1m。
const test = require('node:test');
const assert = require('node:assert/strict');

const store = {};
global.wx = {
  getStorageSync: (k) => (store[k] === undefined ? '' : store[k]),
  setStorageSync: (k, v) => { store[k] = v; },
  removeStorageSync: (k) => { delete store[k]; },
  vibrateShort() {}, showToast() {}, showModal() {}, hideLoading() {},
  showActionSheet() {}, pageScrollTo() {}, navigateTo() {},
  getFileSystemManager: () => ({ unlink() {} })
};

let projects = {};
global.getApp = () => ({
  guardOwnerPage: () => false,
  getCompany: () => ({ brand: '', phone: '' }),
  newPid: () => 'p-new',
  getProject: (pid) => (projects[pid] ? JSON.parse(JSON.stringify(projects[pid])) : null),
  saveProject: (p) => { projects[p.pid] = JSON.parse(JSON.stringify(p)); return true; }
});

global.Page = (obj) => { global.__measurePage = obj; };
require('../miniprogram/pages/measure/measure.js');
const measure = global.__measurePage;
require('../miniprogram/pages/quote/quote.js');
const quote = global.__measurePage;
const demoUtil = require('../miniprogram/utils/demo.js');

function setPath(obj, key, val) {
  const m = /^([^[]+)\[(\d+)\]$/.exec(key);
  if (m) { obj[m[1]][Number(m[2])] = val; return; }
  const parts = key.split('.');
  let cur = obj;
  for (let i = 0; i < parts.length - 1; i++) cur = cur[parts[i]];
  cur[parts[parts.length - 1]] = val;
}

function room(over) {
  return Object.assign({
    id: 1, name: '客厅', type: '客厅', custom: '', l: '4', w: '3', h: '2.75',
    photos: [], photoMeta: {}, issues: [], windows: [], updatedAt: 1000
  }, over || {});
}

function kitchen(over) {
  return room(Object.assign({ name: '厨房', type: '厨房', doorQty: '2' }, over || {}));
}

function ctx(data) {
  return {
    data: Object.assign({ rooms: [], roomTypes: measure.data.roomTypes, pid: '', localMap: {} }, data),
    patchKeys: [],
    setData(patch) {
      this.patchKeys.push(Object.keys(patch));
      Object.keys(patch).forEach((k) => setPath(this.data, k, patch[k]));
    },
    markDirty() { this.dirty = true; },
    refreshBrand() {}, syncLocText() {}, syncLocalMap() {},
    flushSave() {}, watchPhotoSource() {},
    recalc: measure.recalc,
    patchRoom: measure.patchRoom,
    applyMeasureData: measure.applyMeasureData
  };
}

function typeIdx(name) {
  return measure.data.roomTypes.indexOf(name);
}

function chipKeys(r) {
  return (r.repChips || []).map((x) => x.k);
}

function doorChip(r) {
  return (r.repChips || []).filter((x) => x.k === 'door')[0] || null;
}

function doorRow(r) {
  return (r.repRows || []).filter((x) => x.k === 'door')[0] || null;
}

// 每个厨房门测试都从确定的模式起步，避免模块级变量被上一个测试带偏
function loadSlide() {
  delete store['measure-draft'];
  const c = ctx({ rooms: [kitchen()] });
  measure.onLoad.call(c, {});
  return c;
}

function swingProject() {
  projects = {
    p1: {
      pid: 'p1', updatedAt: 1000,
      quoteSetup: { mat: { kitchenDoor: 'swing' } },
      rooms: [kitchen()]
    }
  };
}

test('换房间类型：墙面按新口径重算，合计跟着变', function () {
  const c = ctx({ rooms: [room()] });
  c.recalc();
  assert.equal(c.data.rooms[0].wallArea, '36.0', '干区墙面＝地面×3');
  assert.equal(c.data.sumWall, '36.0');

  measure.onRoomType.call(c, { currentTarget: { dataset: { idx: 0 } }, detail: { value: typeIdx('厨房') } });
  // 厨卫阳墙面＝周长×2.4＝(4+3)×2×2.4
  assert.equal(c.data.rooms[0].wallArea, '33.6');
  assert.equal(c.data.sumWall, '33.6');
  assert.equal(c.data.rooms[0].name, '厨房');
  assert.ok(c.data.rooms[0].updatedAt > 1000, '换类型要带时间戳');
  assert.equal(c.dirty, true);
});

test('换房间类型：更换项与设备行跟着换，只推这一间房', function () {
  const c = ctx({ rooms: [room({ doorQty: '1' }), room({ id: 2, name: '主卧', type: '主卧' })] });
  c.recalc();
  assert.deepEqual(chipKeys(c.data.rooms[0]), ['door', 'window']);
  assert.equal(doorRow(c.data.rooms[0]).label, '木门');
  assert.deepEqual(c.data.rooms[0].devChips, []);

  c.patchKeys = [];
  measure.onRoomType.call(c, { currentTarget: { dataset: { idx: 0 } }, detail: { value: typeIdx('卫生间') } });
  assert.equal(doorRow(c.data.rooms[0]).label, '平开门');
  assert.ok(c.data.rooms[0].devChips.some((x) => x.k === 'toilet'), '卫生间要出现马桶等设备');
  assert.equal(c.data.rooms[1].name, '主卧', '别的房间不受影响');
  // 逐字输入的性能约定：路径级写入，不整树 setData
  assert.ok(c.patchKeys.some((keys) => keys.indexOf('rooms[0]') >= 0));
  assert.ok(c.patchKeys.every((keys) => keys.indexOf('rooms') < 0));
});

test('换到厨房：推拉模式下逐间门行不出现，橱柜行出现', function () {
  loadSlide();
  const c = ctx({ rooms: [room()] });
  measure.onRoomType.call(c, { currentTarget: { dataset: { idx: 0 } }, detail: { value: typeIdx('厨房') } });
  assert.deepEqual(chipKeys(c.data.rooms[0]), ['window', 'cabinet']);
});

test('换房间类型：失效的旧做法不再进摘要与报价口径', function () {
  const c = ctx({ rooms: [room({ floorFinish: 'wood', wallFinish: 'wallcloth' })] });
  measure.onRoomType.call(c, { currentTarget: { dataset: { idx: 0 } }, detail: { value: typeIdx('厨房') } });
  const r = c.data.rooms[0];
  // 原始选择留着（切回客厅还能恢复），但生效口径按湿区默认贴砖
  assert.deepEqual(demoUtil.finishState(r), { floor: 'tile', wall: 'tile', floorSet: false, wallSet: false });
  assert.deepEqual(demoUtil.finishOf(r), {});
  assert.doesNotMatch(r.finishSummary || '', /木地板|壁布/);
});

test('报价页现场记录：老口径房间换过类型后不再写失效的木地板/壁布', function () {
  projects = {
    p1: {
      pid: 'p1', quoteSetup: {},
      rooms: [room({ name: '厨房', type: '厨房', floorFinish: 'wood', wallFinish: 'wallcloth' })]
    }
  };
  const c = {
    data: JSON.parse(JSON.stringify(quote.data)),
    setData(patch) { Object.assign(this.data, patch); },
    refreshMatView() {}
  };
  c.data.pid = 'p1';
  quote.loadRecords.call(c);
  assert.equal(c.data.records.length, 1);
  assert.doesNotMatch(c.data.records[0].finishText, /木地板|壁布/);
});

test('新口径房间换类型：失效的木地板按「不动」上报', function () {
  const c = ctx({ rooms: [room({ finishVer: demoUtil.FINISH_VER, floorFinish: 'wood', wallFinish: 'paint' })] });
  measure.onRoomType.call(c, { currentTarget: { dataset: { idx: 0 } }, detail: { value: typeIdx('厨房') } });
  assert.deepEqual(demoUtil.finishOf(c.data.rooms[0]), { floor: 'none', wall: 'none' });
});

test('自定义房名同样决定干湿区：填「厨房」后墙面与更换项重算', function () {
  const c = ctx({ rooms: [room({ name: '自定义', type: '自定义', custom: '' })] });
  c.recalc();
  assert.equal(c.data.rooms[0].wallArea, '36.0');

  measure.onCustomName.call(c, { currentTarget: { dataset: { idx: 0 } }, detail: { value: '厨房' } });
  assert.equal(c.data.rooms[0].name, '厨房');
  assert.equal(c.data.rooms[0].wallArea, '33.6');
  assert.equal(c.data.sumWall, '33.6');
  assert.ok(chipKeys(c.data.rooms[0]).indexOf('cabinet') >= 0);
  assert.ok(c.data.rooms[0].updatedAt > 1000);
});

test('带 pid 的项目选平开：厨房逐间门行按平开门(樘)出现', function () {
  swingProject();
  delete store['measure-draft'];
  const c = ctx({ rooms: [] });
  measure.onLoad.call(c, { pid: 'p1' });
  assert.equal(c.data.pid, 'p1');
  assert.equal(doorRow(c.data.rooms[0]).label, '平开门');
  assert.equal(c.data.repCount, 1);
});

test('上一单是平开，新单不带 pid：厨房门行回到推拉口径', function () {
  swingProject();
  delete store['measure-draft'];
  measure.onLoad.call(ctx({ rooms: [] }), { pid: 'p1' });

  delete store['measure-draft'];
  const c = ctx({ rooms: [kitchen()] });
  measure.onLoad.call(c, {});
  assert.equal(doorChip(c.data.rooms[0]), null, '模块级门模式必须归默认，不能沿用上一单');
  assert.equal(c.data.repCount, 0);
});

test('不带 pid 的草稿属于平开项目：门模式跟随那份项目', function () {
  loadSlide();
  swingProject();
  store['measure-draft'] = { pid: 'p1', rooms: [kitchen()], updatedAt: 2000 };
  const c = ctx({ rooms: [] });
  measure.onLoad.call(c, {});
  assert.equal(doorRow(c.data.rooms[0]).label, '平开门');
});

test('onShow：报价卡切了厨房门模式，量房页逐间门行跟着变', function () {
  projects = { p1: { pid: 'p1', updatedAt: 1000, quoteSetup: { mat: { kitchenDoor: 'slide' } }, rooms: [kitchen()] } };
  delete store['measure-draft'];
  const c = ctx({ rooms: [] });
  measure.onLoad.call(c, { pid: 'p1' });
  assert.equal(doorChip(c.data.rooms[0]), null);

  projects.p1.quoteSetup.mat.kitchenDoor = 'swing';
  measure.onShow.call(c);
  assert.equal(doorRow(c.data.rooms[0]).label, '平开门');
});

function winCtx(win) {
  const c = ctx({ rooms: [room({ name: '主卧', type: '主卧', windows: [win || { w: '', h: '' }], repOn: { window: true } })] });
  c.recalc();
  return c;
}

function typeWin(c, f, value) {
  measure.onWinDim.call(c, { currentTarget: { dataset: { idx: 0, i: 0, f: f } }, detail: { value: value } });
}

test('窗宽逐字输入 0 → 0. → 0.8：中间态不清空，小于 1m 能录进去', function () {
  const c = winCtx();
  typeWin(c, 'w', '0');
  assert.equal(c.data.rooms[0].windows[0].w, '0');
  typeWin(c, 'w', '0.');
  assert.equal(c.data.rooms[0].windows[0].w, '0.');
  typeWin(c, 'w', '0.8');
  assert.equal(c.data.rooms[0].windows[0].w, '0.8');
  typeWin(c, 'h', '1.5');
  assert.equal(c.data.rooms[0].windows[0].h, '1.5');
  assert.equal(c.data.rooms[0].winQty, '1.2', '0.8×1.5＝1.2㎡ 计入窗面积');
});

test('窗尺寸超上限按上限截，非法字符清空', function () {
  const c = winCtx();
  typeWin(c, 'w', '25');
  assert.equal(c.data.rooms[0].windows[0].w, '20');
  typeWin(c, 'h', '12');
  assert.equal(c.data.rooms[0].windows[0].h, '10');
  typeWin(c, 'w', 'abc');
  assert.equal(c.data.rooms[0].windows[0].w, '');
  typeWin(c, 'w', '1.2.3');
  assert.equal(c.data.rooms[0].windows[0].w, '');
  typeWin(c, 'w', '');
  assert.equal(c.data.rooms[0].windows[0].w, '');
});

test('报价页现场核对改窗尺寸：与量房页同口径', function () {
  const r = room({ name: '主卧', type: '主卧', windows: [{ w: '', h: '' }], repOn: { window: true } });
  projects = { p1: { pid: 'p1', rooms: [r] } };
  const c = {
    data: { pid: 'p1' },
    recRoom: () => ({ p: projects.p1, r: projects.p1.rooms[0], ri: 0 }),
    afterRecChange(p) { projects.p1 = JSON.parse(JSON.stringify(p)); }
  };
  const args = (f, value) => ({ currentTarget: { dataset: { i: 0, f: f } }, detail: { value: value } });
  quote.onRecWinDim.call(c, args('w', '0'));
  quote.onRecWinDim.call(c, args('w', '0.'));
  quote.onRecWinDim.call(c, args('w', '0.8'));
  quote.onRecWinDim.call(c, args('h', '1.5'));
  assert.deepEqual(projects.p1.rooms[0].windows[0], { w: '0.8', h: '1.5' });
  quote.onRecWinDim.call(c, args('w', '30'));
  assert.equal(projects.p1.rooms[0].windows[0].w, '20');
  quote.onRecWinDim.call(c, args('w', 'x'));
  assert.equal(projects.p1.rooms[0].windows[0].w, '');
});

// ===== 量房再存一次：报价侧写进项目的数据不能被白名单抹掉 =====

function saveCtx() {
  const c = ctx({
    pid: 'p1', name: '客户A', date: '2026-11-11',
    phone: '', addr: '', surveyor: '', time: '', layout: '', lat: '', lng: '',
    rooms: [kitchen()], incompleteRooms: 0
  });
  // 真实方法总是返回 Promise（调用方要 .then 接住回写结果），桩不能返回 undefined
  c.uploadRoomPhotos = function () { return Promise.resolve('noop'); };
  return c;
}

test('量房再存一次：报价口径与逐项改价原样留着', function () {
  const edits = [{ gi: null, mk: null, n: '厨房·墙面贴瓷砖', amount: 1858 }];
  projects = {
    p1: {
      pid: 'p1', updatedAt: 1000,
      quoteSetup: { mat: { kitchenDoor: 'swing' } },
      quoteEdits: edits,
      quote: { total: 12000 },
      rooms: [kitchen()]
    }
  };
  assert.equal(measure.saveRecordSilent.call(saveCtx()), true);
  assert.deepEqual(projects.p1.quoteSetup, { mat: { kitchenDoor: 'swing' } });
  assert.deepEqual(projects.p1.quoteEdits, edits);
  assert.deepEqual(projects.p1.quote, { total: 12000 });

  // 用户看得见的后果：重进量房页厨房门还是平开，不会被悄悄改回推拉
  delete store['measure-draft'];
  const c = ctx({ rooms: [] });
  measure.onLoad.call(c, { pid: 'p1' });
  assert.equal(doorRow(c.data.rooms[0]).label, '平开门');
});

test('老项目没有报价口径：再存一次不报错，门模式仍是默认推拉', function () {
  projects = { p1: { pid: 'p1', updatedAt: 1000, rooms: [kitchen()] } };
  assert.equal(measure.saveRecordSilent.call(saveCtx()), true);
  assert.equal(projects.p1.quoteSetup, null);
  assert.equal(projects.p1.quoteEdits, null);

  delete store['measure-draft'];
  const c = ctx({ rooms: [] });
  measure.onLoad.call(c, { pid: 'p1' });
  assert.equal(doorChip(c.data.rooms[0]), null);
});