// 冷启动自动同步的结果必须留下可见状态：失败时原来整条链一句都不说，
// 用户以为「开了同步就有备份」，实际本机数据一次都没上去过。
const test = require('node:test');
const assert = require('node:assert/strict');

const store = {};
let pushImpl = () => Promise.resolve({ ok: true });
let pullImpl = () => Promise.resolve({ ok: true });

global.wx = {
  getStorageSync: (k) => (store[k] === undefined ? '' : JSON.parse(JSON.stringify(store[k]))),
  setStorageSync: (k, v) => { store[k] = JSON.parse(JSON.stringify(v)); },
  removeStorageSync: (k) => { delete store[k]; },
  getStorageInfoSync: () => ({ keys: [] }),
  showToast() {}, showModal() {}, showLoading() {}, hideLoading() {},
  navigateTo() {}, switchTab() {}, reLaunch() {}, redirectTo() {},
  getFileSystemManager: () => ({ unlink() {}, readFile() {}, writeFile() {}, access: () => {} }),
  env: { USER_DATA_PATH: 'wxfile://usr' },
  getAccountInfoSync: () => ({ miniProgram: { version: '1.0.0' } }),
  getNetworkType: (o) => { if (o && o.success) o.success({ networkType: 'wifi' }); },
  onNetworkStatusChange() {}, offNetworkStatusChange() {}, onWindowResize() {}, offWindowResize() {},
  onError() {}, onUnhandledRejection() {}, onPageNotFound() {},
  getUpdateManager: () => ({ onCheckForUpdate() {}, onUpdateReady() {}, applyUpdate() {} }),
  setNavigationBarColor() {}, setTabBarStyle() {}, request() {}, vibrateShort() {},
  makePhoneCall() {}, previewImage() {}, canvasToTempFilePath() {}, createCanvasContext: () => ({}),
  getImageInfo: (o) => { if (o.success) o.success({ path: o.src, width: 100, height: 100 }); },
  getSystemInfoSync: () => ({ windowWidth: 390 })
};

const apiPath = require.resolve('../miniprogram/utils/api.js');
require.cache[apiPath] = {
  id: apiPath, filename: apiPath, loaded: true,
  exports: {
    syncWanted: () => true,
    isBound: () => true,
    pushAll: () => pushImpl(),
    pullMerge: () => pullImpl(),
    healLegacySyncConsent() {},
    accountSwitched: () => false,
    ensureToken: () => Promise.resolve({}),
    ownerCheckDue: () => false,
    isSyncOn: () => true,
    syncConsent: () => 'on'
  }
};

let appObj = null;
global.App = (o) => { appObj = o; };
global.Page = (o) => o;
global.getCurrentPages = () => [];
require('../miniprogram/app.js');

function app() { return Object.create(appObj); }
const settle = async () => { for (let i = 0; i < 10; i++) await new Promise((r) => setImmediate(r)); };

function reset() {
  Object.keys(store).forEach((k) => { delete store[k]; });
  pushImpl = () => Promise.resolve({ ok: true });
  pullImpl = () => Promise.resolve({ ok: true });
}

test('自动同步推失败：记下原因，「我的」才有的可露', async function () {
  reset();
  pushImpl = () => Promise.resolve({ ok: false, message: '服务器忙' });
  app().startAutoSync();
  await settle();
  assert.equal(store['sync-problem'].m, '服务器忙');
  assert.equal(store['last-sync'], undefined, '没同步成功不写上次同步时间');
});

test('自动同步整体抛异常：同样要留下失败状态', async function () {
  reset();
  pushImpl = () => Promise.reject(new Error('网络不给力'));
  app().startAutoSync();
  await settle();
  assert.equal(store['sync-problem'].m, '网络不给力');
});

test('拉取失败也算没完成：推上去不等于两端对齐', async function () {
  reset();
  pullImpl = () => Promise.resolve({ ok: false, message: '拉取失败' });
  app().startAutoSync();
  await settle();
  assert.equal(store['sync-problem'].m, '拉取失败');
});

test('内容没全传上去：留下缺了什么，别报成干净的一次同步', async function () {
  reset();
  pushImpl = () => Promise.resolve({ ok: true, photoFailed: 2, tooLarge: ['p9'] });
  app().startAutoSync();
  await settle();
  assert.ok(store['sync-problem']);
  assert.match(store['sync-problem'].m, /照片缺2张/);
  assert.match(store['sync-problem'].m, /项目未传1个/);
});

test('自动同步干净完成：写下时间并清掉旧的失败状态', async function () {
  reset();
  store['sync-problem'] = { t: 1, m: '上次失败' };
  app().startAutoSync();
  await settle();
  assert.ok(store['last-sync'], '干净完成才刷新上次同步时间');
  assert.equal(store['sync-problem'], undefined);
});
