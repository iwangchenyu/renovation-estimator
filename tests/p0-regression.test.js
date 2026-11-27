// P0 回归：上传回写认项目不认页面、拆除数量不能整项删掉、做法改动要带时间戳。
const test = require('node:test');
const assert = require('node:assert/strict');

const store = {};
global.wx = {
  getStorageSync: (k) => (store[k] === undefined ? '' : store[k]),
  setStorageSync: (k, v) => { store[k] = v; },
  removeStorageSync: (k) => { delete store[k]; },
  vibrateShort() {}, showToast() {}, showModal() {}, hideLoading() {},
  getFileSystemManager: () => ({ unlink() {} })
};

let projects = {};
global.getApp = () => ({
  getCompany: () => ({ brand: '', phone: '' }),
  getProject: (pid) => (projects[pid] ? JSON.parse(JSON.stringify(projects[pid])) : null),
  saveProject: (p) => { projects[p.pid] = JSON.parse(JSON.stringify(p)); return true; },
  setCurrentProject() {}
});

global.Page = (obj) => { global.__page = obj; };
require('../miniprogram/pages/measure/measure.js');
const measure = global.__page;
require('../miniprogram/pages/quote/quote.js');
const quote = global.__page;

const demoUtil = require('../miniprogram/utils/demo.js');

// uploadRoomPhotos 在调用时才 require api，这里换成可控的上传桩
const apiPath = require.resolve('../miniprogram/utils/api.js');
let uploadImpl = () => Promise.resolve('');
require.cache[apiPath] = {
  id: apiPath, filename: apiPath, loaded: true,
  exports: { isSyncOn: () => true, syncWanted: () => true, uploadPhoto: (...a) => uploadImpl(...a), getToken: () => '' }
};

function ctx(data) {
  return {
    data: data,
    setData(patch) { Object.assign(this.data, patch); },
    recalc() {}, markDirty() {}, patchRoom() {}
  };
}

function room(over) {
  return Object.assign({
    id: 1, name: '客厅', type: '客厅', l: '4', w: '3', h: '2.75',
    photos: [], photoMeta: {}, issues: [], updatedAt: 1000,
    floorArea: '12.0', wallArea: '36.0', valid: true
  }, over || {});
}

test('上传途中清空重录：URL 回写原项目，不把新房间树灌进去', async function () {
  projects = { p1: { pid: 'p1', sumFloor: '12.0', sumWall: '36.0', rooms: [room({ photos: ['wxfile://a.jpg'] })] } };
  let release;
  const gate = new Promise((r) => { release = r; });
  uploadImpl = () => gate.then(() => 'https://cdn/a.jpg');

  const c = ctx({ pid: 'p1', rooms: [room({ photos: ['wxfile://a.jpg'] })], sumFloor: '12.0', sumWall: '36.0' });
  const done = measure.uploadRoomPhotos.call(c, 'p1');
  // 用户点了「清空」，页面已经是另一份空数据
  c.setData({ pid: '', rooms: [room({ id: 99, photos: [] })], sumFloor: '0.0', sumWall: '0.0' });
  release();
  await done;

  assert.equal(projects.p1.rooms.length, 1);
  assert.equal(projects.p1.rooms[0].id, 1, '原项目的房间不能被新单的空房间替换');
  assert.equal(projects.p1.rooms[0].photos[0], 'https://cdn/a.jpg');
  assert.equal(projects.p1.sumFloor, '12.0', '合计不能被新单的 0 覆盖');
  assert.equal(projects.p1.rooms[0].photoMeta['https://cdn/a.jpg'].local, 'wxfile://a.jpg');
});

test('上传途中报价页改了同一间房：只换照片路径，现场数据保留', async function () {
  projects = { p1: { pid: 'p1', rooms: [room({ photos: ['wxfile://a.jpg'] })] } };
  let release;
  const gate = new Promise((r) => { release = r; });
  uploadImpl = () => gate.then(() => 'https://cdn/a.jpg');

  const c = ctx({ pid: 'p1', rooms: [room({ photos: ['wxfile://a.jpg'] })], sumFloor: '12.0', sumWall: '36.0' });
  const done = measure.uploadRoomPhotos.call(c, 'p1');
  projects.p1.rooms[0].demo = { wall: { on: true, qty: 12, auto: false } };
  projects.p1.rooms[0].updatedAt = 5000;
  release();
  await done;

  assert.deepEqual(projects.p1.rooms[0].demo, { wall: { on: true, qty: 12, auto: false } });
  assert.equal(projects.p1.rooms[0].photos[0], 'https://cdn/a.jpg');
  assert.ok(projects.p1.rooms[0].updatedAt > 5000, '换过照片的房间要重新标时间');
});

test('没有本地照片要传时不动项目', async function () {
  projects = { p1: { pid: 'p1', rooms: [room({ photos: ['https://cdn/a.jpg'], updatedAt: 7 })] } };
  uploadImpl = () => Promise.resolve('https://cdn/never.jpg');
  const c = ctx({ pid: 'p1', rooms: [room({ photos: ['https://cdn/a.jpg'] })] });
  assert.equal(await measure.uploadRoomPhotos.call(c, 'p1'), 'noop');
  assert.equal(projects.p1.rooms[0].updatedAt, 7);
});

test('报价页手输拆除数量：该项保留并写成手动数量', function () {
  const r = room({ name: '客厅', demo: { partition: { on: true, qty: 0, auto: false } } });
  const key = Object.keys(demoUtil.PARTS).filter((k) => demoUtil.PARTS[k].src === 'manual')[0];
  r.demo = {};
  r.demo[key] = { on: true, qty: 0, auto: false };
  projects = { p1: { pid: 'p1', rooms: [r] } };

  const c = ctx({ pid: 'p1', mat: {}, records: [], detailAreas: {} });
  c.recRoom = () => ({ p: projects.p1, r: projects.p1.rooms[0], ri: 0 });
  c.afterRecChange = function (p) { projects.p1 = JSON.parse(JSON.stringify(p)); };
  quote.onRecDemoQty.call(c, { currentTarget: { dataset: { ri: 0, k: key } }, detail: { value: '12.5' } });

  const saved = projects.p1.rooms[0].demo[key];
  assert.ok(saved, '输数量不能把整个拆除项删掉');
  assert.equal(saved.qty, 12.5);
  assert.equal(saved.auto, false);
  assert.equal(saved.raw, '12.5');
});

test('报价页手输拆除数量超上限被夹住，空输入记 0', function () {
  const key = Object.keys(demoUtil.PARTS).filter((k) => demoUtil.PARTS[k].src === 'manual')[0];
  projects = { p1: { pid: 'p1', rooms: [room({ demo: { [key]: { on: true, qty: 1, auto: false } } })] } };
  const c = ctx({ pid: 'p1' });
  c.recRoom = () => ({ p: projects.p1, r: projects.p1.rooms[0], ri: 0 });
  c.afterRecChange = function (p) { projects.p1 = JSON.parse(JSON.stringify(p)); };

  quote.onRecDemoQty.call(c, { currentTarget: { dataset: { ri: 0, k: key } }, detail: { value: '999999' } });
  assert.equal(projects.p1.rooms[0].demo[key].qty, 9999);
  quote.onRecDemoQty.call(c, { currentTarget: { dataset: { ri: 0, k: key } }, detail: { value: '' } });
  assert.equal(projects.p1.rooms[0].demo[key].qty, 0);
  assert.ok(projects.p1.rooms[0].demo[key], '清空数量仍保留该项，由师傅自己取消勾选');
});

['setFloorFinish', 'setWallFinish', 'toggleRepair', 'setJoint'].forEach(function (name) {
  test('量房 ' + name + ' 改动后房间时间戳前进，跨设备合并不会丢', function () {
    const isRepair = name === 'toggleRepair';
    const r = room({
      name: isRepair ? '客厅' : '厨房', type: isRepair ? '客厅' : '厨房',
      updatedAt: 1000, finishVer: demoUtil.FINISH_VER,
      wallFinish: isRepair ? 'paint' : ''
    });
    const c = ctx({ rooms: [r] });
    const args = { currentTarget: { dataset: { idx: 0, k: '' } }, detail: {} };
    if (name === 'setFloorFinish') {
      args.currentTarget.dataset.k = demoUtil.finishesFor('厨房').floor[0].k;
    } else if (name === 'setWallFinish') {
      args.currentTarget.dataset.k = demoUtil.finishesFor('厨房').wall[0].k;
    } else if (name === 'setJoint') {
      r.floorFinish = 'tile';
      args.currentTarget.dataset.k = 'grout';
    }
    measure[name].call(c, args);
    assert.ok(c.data.rooms[0].updatedAt > 1000, name + ' 必须调 touchRoom');
  });
});