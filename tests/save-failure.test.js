// 批五回归：saveProject 返回 false（存储写满/写异常）时，调用点不能装作已经写进去了。
// 这 5 处原来都把返回值丢掉，用户在页面上看到的「已保存」是假的。
const test = require('node:test');
const assert = require('node:assert/strict');

const store = {};
const toasts = [];
global.wx = {
  getStorageSync: (k) => (store[k] === undefined ? '' : store[k]),
  setStorageSync: (k, v) => { store[k] = v; },
  removeStorageSync: (k) => { delete store[k]; },
  vibrateShort() {}, showToast(o) { toasts.push(o.title); },
  showModal(o) { if (o.success) o.success({ confirm: true }); },
  hideLoading() {}, showLoading() {}, pageScrollTo() {},
  navigateTo() {}, switchTab() {}, reLaunch() {},
  getFileSystemManager: () => ({ unlink() {} })
};

const clone = (v) => (v === undefined || v === null ? v : JSON.parse(JSON.stringify(v)));
let saveOk = true;
let projects = {};
global.getApp = () => ({
  guardOwnerPage: () => false,
  getCompany: () => ({ brand: '', phone: '' }),
  newPid: () => 'p-new',
  isOwnerMode: () => false,
  getProject: (pid) => clone(projects[pid]),
  saveProject: (p) => {
    if (!saveOk) return false;
    projects[p.pid] = clone(p);
    return true;
  },
  setCurrentProject() {}, syncToCloud() {},
  setHandoff() {}, clearHandoff() {}, takeHandoff: () => null
});

global.Page = (obj) => { global.__page = obj; };
require('../miniprogram/pages/measure/measure.js');
const measure = global.__page;
require('../miniprogram/pages/quote/quote.js');
const quote = global.__page;

// uploadRoomPhotos 在调用时才 require api，这里换成可控的上传桩
const apiPath = require.resolve('../miniprogram/utils/api.js');
let uploadImpl = () => Promise.resolve('');
require.cache[apiPath] = {
  id: apiPath, filename: apiPath, loaded: true,
  exports: {
    isSyncOn: () => true, syncWanted: () => true, getToken: () => '',
    uploadPhoto: (...a) => uploadImpl(...a), ensureToken: () => Promise.resolve('')
  }
};

function room(over) {
  return Object.assign({
    id: 1, name: '客厅', type: '客厅', l: '4', w: '3', h: '2.75',
    photos: [], photoMeta: {}, issues: [], windows: [], updatedAt: 1000,
    floorArea: '12.0', wallArea: '36.0', valid: true
  }, over || {});
}

function mctx(data) {
  return {
    data: data,
    setData(patch) { Object.assign(this.data, patch); },
    recalc() {}, markDirty() {}, patchRoom() {}
  };
}

function qctx(over) {
  const self = {
    data: Object.assign(clone(quote.data), { pid: 'p1', mat: {}, setup: {}, records: [], detailRows: [] }, over || {}),
    setData(patch) { Object.assign(this.data, patch); },
    refreshMatView() {}, wan: (n) => String(n), calcWithLogin() { self.calcCalls++; }
  };
  self.calcCalls = 0;
  return self;
}

test('量房照片传完但落库失败：uploadRoomPhotos 如实返回 failed', async function () {
  projects = { p1: { pid: 'p1', rooms: [room({ photos: ['wxfile://a.jpg'] })] } };
  uploadImpl = () => Promise.resolve('https://cdn/a.jpg');
  saveOk = false;
  const c = mctx({ pid: 'p1', rooms: [room({ photos: ['wxfile://a.jpg'] })] });
  assert.equal(await measure.uploadRoomPhotos.call(c, 'p1'), 'failed', '没写进项目就不能报成功');

  saveOk = true;
  uploadImpl = () => Promise.resolve('https://cdn/b.jpg');
  projects = { p1: { pid: 'p1', rooms: [room({ photos: ['wxfile://b.jpg'] })] } };
  const c2 = mctx({ pid: 'p1', rooms: [room({ photos: ['wxfile://b.jpg'] })] });
  assert.equal(await measure.uploadRoomPhotos.call(c2, 'p1'), 'saved');
  assert.equal(projects.p1.rooms[0].photos[0], 'https://cdn/b.jpg');
});

test('报价页改现场数据落库失败：当场提示重试', function () {
  projects = { p1: { pid: 'p1', rooms: [room()] } };
  const c = qctx();
  toasts.length = 0;
  saveOk = false;
  quote.afterRecChange.call(c, clone(projects.p1), 0);
  assert.deepEqual(toasts, ['保存失败，请重试'], '写库失败要让用户当场知道这次改动没落地');

  toasts.length = 0;
  saveOk = true;
  quote.afterRecChange.call(c, clone(projects.p1), 0);
  assert.deepEqual(toasts, [], '保存成功不打扰');
});

test('报价口径落库失败：当场提示重试', function () {
  projects = { p1: { pid: 'p1', rooms: [room()] } };
  const c = qctx({ mat: { kitchenDoor: 'swing', win: { qty: 3, price: 200, supply: 'b' }, doors: [], dev: [], water: [] } });
  toasts.length = 0;
  saveOk = false;
  quote.saveSetup.call(c);
  assert.deepEqual(toasts, ['保存失败，请重试']);

  toasts.length = 0;
  saveOk = true;
  quote.saveSetup.call(c);
  assert.deepEqual(toasts, []);
  assert.equal(projects.p1.quoteSetup.mat.kitchenDoor, 'swing');
});

test('清改价记录没写进去：不重算，免得金额被覆盖后无从恢复', function () {
  const edits = [{ gi: null, mk: null, n: '客厅·墙面贴瓷砖', amount: 1858 }];
  projects = { p1: { pid: 'p1', quoteEdits: edits, rooms: [room()] } };
  const c = qctx();
  toasts.length = 0;
  saveOk = false;
  quote.calcAfterReadiness.call(c);
  assert.equal(c.calcCalls, 0, '改价记录还在库里时不能重算覆盖');
  assert.deepEqual(toasts, ['保存失败，请重试']);
  assert.deepEqual(projects.p1.quoteEdits, edits);

  toasts.length = 0;
  saveOk = true;
  quote.calcAfterReadiness.call(c);
  assert.equal(c.calcCalls, 1);
  assert.equal(projects.p1.quoteEdits, undefined);
  assert.deepEqual(toasts, []);
});

test('改价落库失败：说清这次改价没保存', function () {
  projects = { p1: { pid: 'p1', rooms: [room()] } };
  const c = qctx({ detailRows: [{ adjusted: true, n: '客厅·墙面贴瓷砖', l: 1858, gi: null, mk: null }] });
  toasts.length = 0;
  saveOk = false;
  quote.persistEdits.call(c);
  assert.deepEqual(toasts, ['改价未保存，请重试']);

  toasts.length = 0;
  saveOk = true;
  quote.persistEdits.call(c);
  assert.deepEqual(toasts, []);
  assert.deepEqual(projects.p1.quoteEdits, [{ gi: null, mk: null, n: '客厅·墙面贴瓷砖', amount: 1858 }]);
});
