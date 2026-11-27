// 云端同步页：唯一的同步入口（我的页那格只做跳转，开启/关闭/立即同步都在这里）。
// 这些用例原先挂在 mine-page.test.js 的页内同步实现上——那份实现和本页各写了一遍
// 同样的推拉逻辑，文案还不一致。现在收敛到本页，回归也收到这里。
const test = require('node:test');
const assert = require('node:assert/strict');

const store = {};
const toasts = [];
const modals = [];
const calls = [];
let pushRes = { ok: true };
let pullRes = { ok: true };
let pushErr = null;
let companySyncCalls = 0;

let syncWanted = true;
let bound = true;
let switched = false;

const apiPath = require.resolve('../miniprogram/utils/api.js');
require.cache[apiPath] = {
  id: apiPath, filename: apiPath, loaded: true,
  exports: {
    isBound: () => bound,
    isSyncOn: () => syncWanted && bound,
    syncWanted: () => syncWanted,
    accountSwitched: () => switched,
    disableSync: () => { syncWanted = false; calls.push('disable'); },
    setSyncConsent: (v) => { syncWanted = v === 'on'; },
    clearAccountSwitched: () => { switched = false; },
    enableSync: () => { calls.push('enable'); return Promise.resolve(true); },
    pushAll: () => {
      calls.push('push');
      if (pushErr) return Promise.reject(pushErr);
      return Promise.resolve(pushRes);
    },
    pullMerge: () => { calls.push('pull'); return Promise.resolve(pullRes); }
  }
};

const csPath = require.resolve('../miniprogram/utils/company-settings.js');
require.cache[csPath] = {
  id: csPath, filename: csPath, loaded: true,
  exports: {
    syncAll: () => { companySyncCalls++; return Promise.resolve({ ok: true }); },
    pull: () => Promise.resolve({ ok: true })
  }
};

global.wx = {
  getStorageSync: (k) => (store[k] === undefined ? '' : JSON.parse(JSON.stringify(store[k]))),
  setStorageSync: (k, v) => { store[k] = JSON.parse(JSON.stringify(v)); },
  removeStorageSync: (k) => { delete store[k]; },
  showToast: (o) => { toasts.push((o && o.title) || ''); },
  showModal: (o) => {
    modals.push(o);
    if (o.success) o.success({ confirm: true, cancel: false });
  },
  showLoading() {}, hideLoading() {},
  navigateTo() {}, setNavigationBarColor() {},
  getAccountInfoSync: () => ({ miniProgram: { version: '1.0.0' } })
};

global.getApp = () => ({ guardOwnerPage: () => false, isOwnerMode: () => false });
global.Page = (obj) => { global.__syncPage = obj; };
require('../miniprogram/pages/sync/sync.js');
const page = global.__syncPage;

function ctx(extra) {
  return Object.assign(Object.create(page), {
    data: Object.assign({}, page.data, extra || {}),
    setData(patch) { Object.assign(this.data, patch); }
  });
}

function reset() {
  Object.keys(store).forEach((k) => { delete store[k]; });
  toasts.length = 0; modals.length = 0; calls.length = 0;
  pushRes = { ok: true }; pullRes = { ok: true }; pushErr = null;
  companySyncCalls = 0;
  syncWanted = true; bound = true; switched = false;
}

const settle = async () => { for (let i = 0; i < 10; i++) await new Promise((r) => setImmediate(r)); };
// 不完整时的说明弹窗延后 1.5 秒，好让 toast 先走完；测试要等过那个延时
const settleModal = async () => { await settle(); await new Promise((r) => setTimeout(r, 1700)); await settle(); };

/* ---------------- 状态显示 ---------------- */

test('令牌过期但从没关过同步：页面仍显示已开启，给立即同步而不是重新登录', function () {
  reset();
  bound = false;
  const c = ctx();
  page.onShow.call(c);
  assert.equal(c.data.syncOn, true, '开关看的是用户同意，不是令牌新不新鲜');
  assert.equal(c.data.bound, false);
});

/* ---------------- 成功 ---------------- */

test('同步成功记下时间并清掉「上次同步没完成」', async function () {
  reset();
  store['sync-problem'] = { t: 1, m: '上次失败' };
  pullRes = { ok: true, added: 2, updated: 1 };
  const c = ctx();
  page.syncNow.call(c);
  await settle();
  assert.deepEqual(calls, ['push', 'pull']);
  assert.ok(store['last-sync'], '要记下上次同步时间');
  assert.equal(c.data.lastSync, store['last-sync']);
  assert.match(toasts[0], /同步完成/);
  assert.match(toasts[0], /新增2个项目/);
  assert.equal(store['sync-problem'], undefined, '补齐之后就别继续报失败');
  assert.equal(companySyncCalls, 1, '公司配置跟着一起上云');
});

/* ---------------- 不完整 ---------------- */

test('有项目没过内容安全检测：不能说同步完成，要说清留在本机并改哪里', async function () {
  reset();
  pushRes = { ok: true, blocked: ['p1', 'p2'] };
  const c = ctx();
  page.syncNow.call(c);
  await settleModal();
  assert.equal(modals.length, 1);
  assert.match(modals[0].content, /2 个项目/);
  assert.match(modals[0].content, /内容安全检测/);
  assert.match(modals[0].content, /保留在本机/);
  assert.deepEqual(toasts.filter((t) => /同步完成/.test(t)), [], '被拦下了就不是「同步完成」');
});

test('内容没全传上去时要留下「上次同步没完成」给「我的」露出', async function () {
  reset();
  pushRes = { ok: true, photoFailed: 3 };
  const c = ctx();
  page.syncNow.call(c);
  await settleModal();
  assert.ok(store['sync-problem'], '缺 3 张照片这件事不能只响一次 toast');
  assert.match(toasts[0], /照片缺3张/);
  assert.equal(modals.length, 1);
  assert.match(modals[0].content, /3 张照片没传上去/);
  assert.match(modals[0].content, /业主和其他设备打不开/);
});

test('大得连分片都塞不进的项目：报数量并留下失败标记', async function () {
  reset();
  pushRes = { ok: true, tooLarge: ['p7'] };
  const c = ctx();
  page.syncNow.call(c);
  await settleModal();
  assert.equal(modals.length, 1);
  assert.match(modals[0].content, /1 个项目/);
  assert.match(modals[0].content, /体积超过了云端上限/);
  assert.ok(store['sync-problem']);
});

/* ---------------- 失败 ---------------- */

test('上传失败：说清原因，不写同步时间，留下失败标记', async function () {
  reset();
  store['last-sync'] = '11-13 09:00';
  pushRes = { ok: false, message: '服务器忙' };
  const c = ctx();
  page.syncNow.call(c);
  await settle();
  assert.deepEqual(calls, ['push'], '上传没过就不该接着拉取');
  assert.equal(store['last-sync'], '11-13 09:00', '失败不能刷新上次同步时间');
  assert.deepEqual(toasts, ['服务器忙']);
  assert.equal(store['sync-problem'].m, '服务器忙');
});

test('拉取失败同样留下失败标记，文字内容没同步上不等于完成', async function () {
  reset();
  pullRes = { ok: false, message: '拉取失败' };
  const c = ctx();
  page.syncNow.call(c);
  await settle();
  assert.equal(store['last-sync'], undefined);
  assert.equal(store['sync-problem'].m, '拉取失败');
});

test('网络异常 reject 也要留标记，不能只弹一次 toast', async function () {
  reset();
  pushErr = new Error('网络不给力');
  const c = ctx();
  page.syncNow.call(c);
  await settle();
  assert.deepEqual(toasts, ['网络不给力']);
  assert.equal(store['sync-problem'].m, '网络不给力');
});

test('同步没开启时不假装同步，也不写任何状态', async function () {
  reset();
  syncWanted = false;
  store['last-sync'] = '11-13 09:00';
  const c = ctx();
  page.syncNow.call(c);
  await settle();
  assert.deepEqual(calls, []);
  assert.equal(store['sync-problem'], undefined, '没开同步不该报同步失败');
});

/* ---------------- 关闭 ---------------- */

test('关闭云同步要二次确认，确认后只停同步不动本机与云端数据', function () {
  reset();
  const c = ctx({ syncOn: true });
  page.doUnbind.call(c);
  assert.equal(modals.length, 1);
  assert.match(modals[0].content, /本机项目与云端数据都保留/);
  assert.deepEqual(calls, ['disable']);
  assert.equal(c.data.syncOn, false);
});
