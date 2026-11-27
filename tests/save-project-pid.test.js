// saveProject 的 pid 闸门：幽灵 pid 不许写进本机项目列表，写完要回读确认真的在。
// 实测（2026-11 走查）：无效 pid 也能「保存成功」，页面报「已存入项目」，
// 但列表里要么没有这条（同步开着被云端整表覆盖），要么留一条永远找不回的幽灵档案。
const test = require('node:test');
const assert = require('node:assert/strict');

let store = {};
let dropListWrite = false;
global.wx = {
  getStorageSync: (k) => (store[k] === undefined ? '' : store[k]),
  setStorageSync: (k, v) => {
    if (dropListWrite && k === 'project-list') return;
    store[k] = JSON.parse(JSON.stringify(v));
  },
  removeStorageSync: (k) => { delete store[k]; },
  getStorageInfoSync: () => ({ keys: Object.keys(store) }),
  getSystemInfoSync: () => ({ windowWidth: 390, platform: 'devtools' }),
  getLaunchOptionsSync: () => ({ scene: 1089 }),
  onShow() {}, onHide() {}, onError() {}, onUnhandledRejection() {},
  request() {}, showToast() {}, showModal() {}, hideLoading() {}, showLoading() {},
  setNavigationBarColor() {}, getUpdateManager: () => ({ onUpdateReady() {}, applyUpdate() {} }),
  getNetworkType: (o) => { if (o && o.success) o.success({ networkType: 'wifi' }); },
  onNetworkStatusChange() {}, offNetworkStatusChange() {},
  getFileSystemManager: () => ({ readFile() {}, writeFile() {}, unlink() {}, accessSync: () => true, statSync: () => ({ size: 0 }) }),
  env: { USER_DATA_PATH: '/tmp/userdata' }
};
global.Page = () => {};
global.Component = () => {};
let appObj = null;
global.App = (o) => { appObj = o; };
global.getApp = () => appObj;
require('../miniprogram/app.js');
assert.ok(appObj, 'app.js 没把 App 配置交出来');
appObj.syncToCloud = () => {};

function reset(over) {
  store = {};
  dropListWrite = false;
  Object.assign(store, over || {});
}

test('空 pid 的记录：saveProject 换新 pid，存成能找回的档案', function () {
  reset();
  const p = { name: '客户1118', rooms: [] };
  assert.equal(appObj.saveProject(p), true);
  const list = store['project-list'];
  assert.equal(list.length, 1);
  assert.match(String(list[0].pid), /^P[0-9a-z]+$/, 'pid 必须是 newPid 的形状，否则页面与列表都对不上号');
  assert.equal(appObj.getProject(list[0].pid).name, '客户1118');
});

test('链接带进来的幽灵 pid：不写进本机列表，换成有效 pid 落档', function () {
  reset();
  const p = { pid: 'P-NOT-EXIST-9', name: '演练客户', rooms: [] };
  assert.equal(appObj.saveProject(p), true);
  const list = store['project-list'];
  assert.equal(list.length, 1);
  assert.match(String(list[0].pid), /^P[0-9a-z]+$/, '幽灵 pid 不该原样留在列表里');
  assert.equal(list.some((x) => x.pid === 'P-NOT-EXIST-9'), false);
  assert.equal(appObj.getProject('P-NOT-EXIST-9').name, '演练客户', '本次会话里按旧链接也该读到自己刚存的那份');
});

test('列表里已存在的旧 pid：保持原样，不换号（云同步按 pid 认身份）', function () {
  reset({
    'project-list': [{ pid: 'legacy-001', name: '老档案', rooms: [] }]
  });
  const p = { pid: 'legacy-001', name: '老档案改过', rooms: [] };
  assert.equal(appObj.saveProject(p), true);
  assert.equal(store['project-list'].length, 1, '不能因为 pid 形状不合就多出一条');
  assert.equal(store['project-list'][0].pid, 'legacy-001');
  assert.equal(store['project-list'][0].name, '老档案改过');
});

test('写完回读不到：如实返回 false，别报「已存入项目」', function () {
  reset();
  dropListWrite = true;
  assert.equal(appObj.saveProject({ pid: 'Pabc123def', name: '写了个寂寞', rooms: [] }), false);
});

test('同一个幽灵 pid 连续保存两次：只留一条档案，页面还能读回它', function () {
  reset();
  const a = { pid: 'P-GHOST-1', name: '演练客户', rooms: [] };
  assert.equal(appObj.saveProject(a), true);
  const b = { pid: 'P-GHOST-1', name: '演练客户改过', rooms: [] };
  assert.equal(appObj.saveProject(b), true);
  const list = store['project-list'];
  assert.equal(list.length, 1, '换号后必须认得同一个别名，否则每存一次多一条');
  assert.equal(list[0].name, '演练客户改过');
  assert.match(String(list[0].pid), /^P[0-9a-z]+$/, '落档的必须是有效 pid，不能是链接里的幽灵串');
  assert.equal(appObj.getProject('P-GHOST-1').name, '演练客户改过', '本次会话里页面按旧 pid 也该读得到');
});
