// 全站走查 #5 Major 之一：项目不在本机（被删了、还没同步下来）时，
// 进页面/点分享仍去申请 90 天业主查看令牌——服务端对未知 pid 返 400，白耗限流，用户全程没反馈。
// 令牌预生成本身要保留（微信要求 onShareAppMessage 同步返回），但只对真实存在的项目做。
const test = require('node:test');
const assert = require('node:assert/strict');

const store = {};
const log = { toasts: [], share: [], navs: [] };

global.wx = {
  getStorageSync: (k) => (store[k] === undefined ? '' : store[k]),
  setStorageSync: (k, v) => { store[k] = JSON.parse(JSON.stringify(v)); },
  removeStorageSync: (k) => { delete store[k]; },
  getStorageInfoSync: () => ({ keys: Object.keys(store) }),
  getLaunchOptionsSync: () => ({ scene: 1001 }),
  vibrateShort() {},
  showToast: (o) => { log.toasts.push(o && o.title); },
  showLoading() {}, hideLoading() {}, hideToast() {}, stopPullDownRefresh() {},
  showModal: (o) => { if (o.success) o.success({ confirm: true }); },
  navigateTo: (o) => { log.navs.push(o.url); },
  navigateBack() {}, reLaunch() {}, switchTab() {},
  getImageInfo: (o) => { if (o.success) o.success({ path: o.src, width: 100, height: 100 }); },
  createCanvasContext: () => ({}),
  getSystemInfoSync: () => ({ windowWidth: 390 }),
  getNetworkType: (o) => { if (o && o.success) o.success({ networkType: 'wifi' }); },
  onNetworkStatusChange() {}, offNetworkStatusChange() {}, onWindowResize() {}, offWindowResize() {},
  getFileSystemManager: () => ({ unlink() {}, readFile() {}, writeFile() {}, accessSync: () => true, statSync: () => ({ size: 0 }) }),
  request() {}, setNavigationBarColor() {}, pageScrollTo() {},
  showShareMenu() {}, hideShareMenu() {}, getUpdateManager: () => ({ onUpdateReady() {}, applyUpdate() {} }),
  env: { USER_DATA_PATH: '/tmp/userdata' }
};

const apiPath = require.resolve('../miniprogram/utils/api.js');
let syncOn = true;
require.cache[apiPath] = {
  id: apiPath, filename: apiPath, loaded: true,
  exports: {
    BASE: 'https://example.invalid/api.php',
    isSyncOn: () => syncOn,
    syncWanted: () => syncOn,
    isBound: () => syncOn,
    getToken: () => '',
    pushedAt: () => 0,
    createShare: (pid) => { log.share.push(pid); return Promise.resolve({ share: 'T-' + pid, expires: Date.now() + 90 * 864e5 }); },
    getSharedProject: () => Promise.resolve({ ok: false }),
    uploadPhoto: () => Promise.resolve(''),
    deleteProject: () => Promise.resolve({ ok: true })
  }
};

const REAL = { pid: 'Pmlreal001', name: '本机客户', phone: '13800000000', rooms: [] };
const GHOST = 'Pmlgone999';
const appState = { has: true };

global.getApp = () => ({
  guardOwnerPage: () => false,
  isOwnerMode: () => false,
  isShareOwner: () => false,
  beginOwnerSession() {}, endOwnerSession() {},
  getCompany: () => ({ brand: '王师傅装修', company: 'XX装饰', phone: '029-88886666', slogan: '', city: '西安' }),
  getProject: (pid) => (appState.has && pid === REAL.pid ? JSON.parse(JSON.stringify(REAL)) : null),
  saveProject: () => true,
  setCurrentProject() {}, getCurrentProjectId: () => '',
  setHandoff() {}, takeHandoff: () => null, clearHandoff() {},
  newPid: () => 'Pmlnew001',
  createProject: () => REAL.pid
});

global.Page = (obj) => { global.__p = obj; };
require('../miniprogram/pages/project/project.js');
const project = global.__p;
require('../miniprogram/pages/construction/construction.js');
const construction = global.__p;

function ctx(page, extra) {
  return Object.create(page, {
    data: { value: Object.assign({}, page.data, extra || {}), writable: true },
    setData: {
      writable: true,
      value(patch) {
        Object.keys(patch).forEach((k) => {
          if (k.indexOf('[') >= 0) return;
          this.data[k] = patch[k];
        });
      }
    }
  });
}

function reset() {
  Object.keys(store).forEach((k) => { delete store[k]; });
  log.toasts.length = 0; log.share.length = 0; log.navs.length = 0;
  syncOn = true; appState.has = true;
}

/* ---------------- 客户档案页 ---------------- */

test('档案页：项目在本机时才预生成业主查看令牌', function () {
  reset();
  const c = ctx(project, { company: {} });
  project.onLoad.call(c, { pid: REAL.pid });
  assert.deepEqual(log.share, [REAL.pid], '真实存在的项目照常备好链接');

  reset();
  const g = ctx(project, { company: {} });
  project.onLoad.call(g, { pid: GHOST });
  assert.deepEqual(log.share, [], '项目不在本机，不能替用户去申请 90 天令牌');
});

test('档案页：项目已不在本机时点分享要说清楚，不能让人反复点', function () {
  reset();
  const c = ctx(project, { pid: GHOST, shareToken: '' });
  const r = project.onShareAppMessage.call(c);
  assert.deepEqual(log.share, [], '点分享也不能为不存在的项目申请令牌');
  assert.equal(r.path.indexOf('/pages/project') < 0, true, '拿不到令牌就不给项目链接');
  assert.match(String(log.toasts.join('')), /不在本机|未同步/, '要说清为什么没有链接');
});

test('档案页：令牌还没就绪但项目在本机，仍旧提示准备中', async function () {
  reset();
  const c = ctx(project, { pid: REAL.pid, shareToken: '' });
  project.onShareAppMessage.call(c);
  await new Promise((r) => setTimeout(r, 600));
  assert.deepEqual(log.share, [REAL.pid]);
  assert.match(String(log.toasts.join('')), /准备中/);
});

/* ---------------- 施工工地页 ---------------- */

test('工地页：项目已不在本机时点分享不发令牌请求', function () {
  reset();
  const c = ctx(construction, { pid: GHOST, shareToken: '' });
  const r = construction.onShareAppMessage.call(c);
  assert.deepEqual(log.share, [], '工地页同样不许为死 pid 申请令牌');
  assert.equal(r.path.indexOf('/pages/construction') < 0, true);
  assert.match(String(log.toasts.join('')), /不在本机|未同步/);
});

test('工地页：项目在本机时行为不变，令牌没就绪就补生成', function () {
  reset();
  const c = ctx(construction, { pid: REAL.pid, shareToken: '' });
  construction.onShareAppMessage.call(c);
  assert.deepEqual(log.share, [REAL.pid]);
});
