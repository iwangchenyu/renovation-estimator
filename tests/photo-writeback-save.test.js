// 量房页保存成功后会异步补传照片，再把云端 URL 回写进项目（走查 #12）。
// 回写那次 saveProject 可能因存储写满返回 false，原先没人接这个结果：
// 页面停在「已存入项目」，实际这条项目里存的本机路径没换成云端 URL，
// 换手机/云端看到的量房单缺照片，师傅却以为同步好了。
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const MP = path.join(__dirname, '..', 'miniprogram');
let PHOTO;
const measureSrc = fs.readFileSync(path.join(MP, 'pages', 'measure', 'measure.js'), 'utf8');

const store = {};
const toasts = [];
let saveResults = [];
let syncWanted = true;

global.wx = {
  getStorageSync: (k) => (store[k] === undefined ? '' : JSON.parse(JSON.stringify(store[k]))),
  setStorageSync: (k, v) => { store[k] = JSON.parse(JSON.stringify(v)); },
  removeStorageSync: (k) => { delete store[k]; },
  getStorageInfoSync: () => ({ keys: Object.keys(store), currentSize: 1, limitSize: 10240 }),
  getFileSystemManager: () => ({
    readFile(o) { o.fail && o.fail({ errMsg: 'readFile:fail' }); },
    writeFile(o) { o.success && o.success({}); },
    unlink(o) { o.success && o.success({}); },
    access(o) { o.success && o.success({}); }, accessSync() {}, mkdirSync() {}, copyFileSync() {},
    stat(o) { if (o.fail) o.fail({}); }
  }),
  showToast: (o) => toasts.push(String((o && o.title) || '')),
  hideToast() {}, showLoading() {}, hideLoading() {},
  showModal(o) { if (o.success) o.success({ confirm: false }); },
  showActionSheet() {}, vibrateShort() {}, previewImage() {}, setClipboardData() {},
  navigateTo() {}, redirectTo() {}, switchTab() {}, reLaunch() {}, navigateBack() {},
  setNavigationBarTitle() {}, showShareMenu() {}, hideShareMenu() {},
  onError() {}, onUnhandledRejection() {}, onPageNotFound() {},
  getUpdateManager: () => ({ onCheckForUpdate() {}, onUpdateReady() {}, onCommitUpdate() {} }),
  onNetworkStatusChange() {}, getNetworkType(o) { if (o && o.success) o.success({ networkType: 'wifi' }); },
  getSystemInfoSync: () => ({ platform: 'android', windowWidth: 375, screenHeight: 667, statusBarHeight: 24 }),
  getAppBaseInfo: () => ({ SDKVersion: '3.0.0' }),
  getWindowInfo: () => ({ windowWidth: 375, statusBarHeight: 24 }),
  createSelectorQuery: () => ({ in: () => q, select: () => q, selectAll: () => q, boundingClientRect: () => q, exec: () => q }),
  request(o) { if (o.success) o.success({ statusCode: 200, data: { ok: 1 } }); },
  uploadFile(o) { if (o.success) o.success({ statusCode: 200, data: '{"ok":1,"url":"https://cdn/x.jpg"}' }); },
  env: { USER_DATA_PATH: 'wxfile://usr' }
};
const q = { in: () => q, select: () => q, selectAll: () => q, boundingClientRect: () => q, exec: () => q };

// 拦下真实网络层：只留这条链要用的三个方法
const apiPath = require.resolve(path.join(MP, 'utils', 'api.js'));
require.cache[apiPath] = {
  id: apiPath, filename: apiPath, loaded: true,
  exports: {
    syncWanted: () => syncWanted,
    uploadPhoto: (p) => Promise.resolve(String(p).indexOf('wxfile') === 0 ? 'https://cdn/' + p.split('/').pop() : ''),
    isSyncOn: () => false, syncConsent: () => 'off', isBound: () => false,
    getToken: () => '', pushedAt: () => 0, pull: () => Promise.resolve({}), push: () => Promise.resolve({})
  }
};

let pageCfg = null;
global.App = () => {};
global.Page = (o) => { pageCfg = o; };
global.Component = () => {};
const appObj = {
  globalData: {},
  newPid: () => 'P-NEW-1',
  // 与真实存储同语义：读出来的是副本，改完必须走 saveProject 才算落盘
  getProject: (pid) => {
    const hit = (store['project-list'] || []).filter((x) => x.pid === pid)[0];
    return hit ? JSON.parse(JSON.stringify(hit)) : null;
  },
  saveProject: function (p) {
    const ok = saveResults.length ? saveResults.shift() : true;
    if (!ok) return false;
    const list = store['project-list'] || [];
    const i = list.findIndex((x) => x.pid === p.pid);
    const copy = JSON.parse(JSON.stringify(p));
    if (i >= 0) list[i] = copy; else list.push(copy);
    store['project-list'] = list;
    return true;
  },
  syncToCloud: () => {}, markDirty: () => {}
};
global.getApp = () => appObj;
global.getCurrentPages = () => [];

require(path.join(MP, 'pages', 'measure', 'measure.js'));

function ctx(data) {
  const c = Object.assign({}, pageCfg, {
    data: Object.assign({ rooms: [], sumFloor: '0.0', sumWall: '0.0', incompleteRooms: 0 }, data),
    setData(patch) { Object.assign(this.data, patch); },
    selectComponent: () => null, getTabBar: () => null,
    recalc() {}, markDirty() {}, scheduleDraft() {}, saveDraft() { return true; },
    setSaveState() {}, clearDraftFor() {}
  });
  return c;
}

function roomsWith(photo) {
  return [{ id: 1, name: '客厅', type: '客厅', photos: [photo], photoMeta: {}, valid: true, floorArea: '20', wallArea: '50' }];
}

function freshProject(photo) {
  store['project-list'] = [{
    pid: 'P-NEW-1', name: '王先生', phone: '138', addr: '某小区1-101',
    date: '2026-11-18', time: '10:00',
    rooms: JSON.parse(JSON.stringify(roomsWith(photo))),
    sumFloor: '20.0', sumWall: '50.0', construction: {}, constructionMeta: {}, constructionState: {}
  }];
}

const FORM = {
  name: '王先生', phone: '138', addr: '某小区1-101', date: '2026-11-18', time: '10:00',
  layout: '', lat: 0, lng: 0, surveyor: ''
};

test('照片补传的结果必须被接住，不能起了链就不管', function () {
  assert.match(measureSrc, /this\.uploadRoomPhotos\([^)]*\)\s*\.then\(/,
    'saveRecordSilent 里 uploadRoomPhotos 的返回值又被丢掉了');
});

test('回写云端 URL 失败时，状态行要说路径没写回', async function () {
  store['project-list'] = [];
  syncWanted = true;
  // 第一次存项目成功，照片回写那次存储写不下
  saveResults = [true, false];
  toasts.length = 0;
  PHOTO = 'wxfile://usr/a-1.jpg'; freshProject(PHOTO);
  const c = ctx(Object.assign({}, FORM, { pid: '', rooms: JSON.parse(JSON.stringify(roomsWith(PHOTO))) }));
  const ok = await c.saveRecordSilent();
  assert.equal(ok, true, '项目本身要存进去');
  await new Promise((r) => setTimeout(r, 50));
  assert.match(String(c.data.saveStateText), /路径没写回/,
    '回写失败后状态行还是：' + c.data.saveStateText);
});

test('回写成功时状态行保持已存入项目，不误报', async function () {
  store['project-list'] = [];
  syncWanted = true;
  saveResults = [true, true];
  PHOTO = 'wxfile://usr/b-2.jpg'; freshProject(PHOTO);
  const c = ctx(Object.assign({}, FORM, { pid: '', rooms: JSON.parse(JSON.stringify(roomsWith(PHOTO))) }));
  const ok = await c.saveRecordSilent();
  assert.equal(ok, true);
  await new Promise((r) => setTimeout(r, 50));
  assert.equal(c.data.saveStateText, '已存入项目', '实际是：' + c.data.saveStateText);
  const saved = store['project-list'][0];
  assert.equal(saved.rooms[0].photos[0], 'https://cdn/b-2.jpg', '回写要真的落到项目里');
});

test('没开云同步时不算失败，状态行不动', async function () {
  store['project-list'] = [];
  syncWanted = false;
  saveResults = [true];
  PHOTO = 'wxfile://usr/c-3.jpg'; freshProject(PHOTO);
  const c = ctx(Object.assign({}, FORM, { pid: '', rooms: JSON.parse(JSON.stringify(roomsWith(PHOTO))) }));
  const ok = await c.saveRecordSilent();
  assert.equal(ok, true);
  await new Promise((r) => setTimeout(r, 50));
  assert.equal(c.data.saveStateText, '已存入项目', '没开同步却报错：' + c.data.saveStateText);
});

test('这间房没有本机照片时不算失败，状态行不动', async function () {
  store['project-list'] = [];
  syncWanted = true;
  saveResults = [true];
  freshProject('https://cdn/already.jpg');
  const c = ctx(Object.assign({}, FORM, {
    pid: '', rooms: [{ id: 1, name: '客厅', type: '客厅', photos: [], photoMeta: {}, valid: true, floorArea: '20', wallArea: '50' }]
  }));
  const ok = await c.saveRecordSilent();
  assert.equal(ok, true);
  await new Promise((r) => setTimeout(r, 50));
  assert.equal(c.data.saveStateText, '已存入项目', '没照片要传却报错：' + c.data.saveStateText);
});
