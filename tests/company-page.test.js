// 公司信息页：权限读取失败要说清是「没读到」而不是「你没权限」；
// 手输的改动没保存就返回要有拦截——这两页都是公司级配置，丢了影响所有同事。
const test = require('node:test');
const assert = require('node:assert/strict');

const store = {};
const toasts = [];
const modalShows = [];
const guards = [];
let backs = 0;

let bound = true;
let cached = true;
let admin = false;
let pullFails = false;
let pullCalls = 0;
let reports = [];

global.wx = {
  getStorageSync: (k) => (store[k] === undefined ? '' : store[k]),
  setStorageSync: (k, v) => { store[k] = v; },
  removeStorageSync: (k) => { delete store[k]; },
  showToast: (o) => { toasts.push((o && o.title) || ''); },
  showModal: (o) => { modalShows.push(o); if (o.success) o.success({ confirm: false }); },
  showLoading() {}, hideLoading() {}, hideToast() {}, vibrateShort() {},
  navigateBack() { backs++; },
  enableAlertBeforeUnload: (o) => { guards.push(o.message); },
  disableAlertBeforeUnload: () => { guards.push('off'); }
};

const apiPath = require.resolve('../miniprogram/utils/api.js');
require.cache[apiPath] = {
  id: apiPath, filename: apiPath, loaded: true,
  exports: { isBound: () => bound, syncWanted: () => bound }
};

const csPath = require.resolve('../miniprogram/utils/company-settings.js');
require.cache[csPath] = {
  id: csPath, filename: csPath, loaded: true,
  exports: {
    lastSync: () => cached,
    isAdmin: () => admin,
    // 本文件只关心权限与脏态，上传状态行统一给「本机没有待上传」
    pendingCount: () => 0,
    lastUpload: () => ({ n: 0, at: 0 }),
    flushPending: () => Promise.resolve(0),
    pull: () => {
      pullCalls++;
      if (pullFails) return Promise.reject(new Error('网络不给力'));
      admin = true;
      return Promise.resolve({ ok: true });
    },
    pushKeyReport: (k) => { reports.push(k); }
  }
};

let company = { brand: '王师傅', company: 'XX装饰', phone: '13800000000', city: '西安' };
let setCompanyCalls = [];
global.getApp = () => ({
  guardOwnerPage: () => false,
  getCompany: () => JSON.parse(JSON.stringify(company)),
  setCompany: (c) => { setCompanyCalls.push(c); company = c; return true; },
  syncToCloud() {}
});

global.Page = (obj) => { global.__company = obj; };
require('../miniprogram/pages/company/company.js');
const page = global.__company;

function ctx(extra) {
  return Object.assign(Object.create(page), {
    data: Object.assign({}, page.data, extra || {}),
    setData(patch) { Object.assign(this.data, patch); },
    _base: '', _guarded: false, _pendings: []
  });
}

function reset() {
  Object.keys(store).forEach((k) => { delete store[k]; });
  toasts.length = 0; modalShows.length = 0; guards.length = 0; reports.length = 0;
  backs = 0; pullCalls = 0;
  bound = true; cached = true; admin = false; pullFails = false;
  company = { brand: '王师傅', company: 'XX装饰', phone: '13800000000', city: '西安' };
  setCompanyCalls = [];
}

const settle = async () => { for (let i = 0; i < 8; i++) await new Promise((r) => setImmediate(r)); };
const input = (v) => ({ detail: { value: v } });

/* ---------------- 权限三态 ---------------- */

test('没绑定公司时本机就能改，不给只读提示', function () {
  reset();
  bound = false;
  const c = ctx();
  page.refreshPerm.call(c);
  assert.equal(c.data.canEdit, true);
  assert.equal(c.data.permError, false, '没绑定不是读取失败');
  assert.equal(c.data.checking, false);
});

test('云端配置在本地有缓存时按管理员判定，普通成员只读', function () {
  reset();
  cached = true; admin = false;
  const c = ctx();
  page.refreshPerm.call(c);
  assert.equal(c.data.canEdit, false);
  assert.equal(c.data.permError, false, '这是真的没权限，不是没读到');
  assert.equal(pullCalls, 0, '有缓存不必再拉');
});

test('读取失败要说「没读到」，不能伪装成管理员只读', async function () {
  reset();
  cached = false; pullFails = true;
  const c = ctx();
  page.refreshPerm.call(c);
  assert.equal(c.data.checking, true, '拉取中要先显示读取中');
  await settle();
  assert.equal(c.data.permError, true);
  assert.equal(c.data.canEdit, false, '不确定身份时不放开编辑');
  assert.equal(c.data.checking, false);
});

test('失败后重新读取成功，错误态要清掉并按管理员放开', async function () {
  reset();
  cached = false; pullFails = true;
  const c = ctx();
  page.refreshPerm.call(c);
  await settle();
  assert.equal(c.data.permError, true);

  pullFails = false;
  page.refreshPerm.call(c);
  await settle();
  assert.equal(c.data.permError, false);
  assert.equal(c.data.canEdit, true, '拉回来后本人是管理员，就该能改');
});

test('读取失败时保存要说去重新读取，不能让人去找管理员', function () {
  reset();
  page.save.call(ctx({ canEdit: false, permError: true, brand: '王师傅' }));
  assert.equal(toasts.length, 1);
  assert.match(toasts[0], /重新读取/);
  assert.ok(!/管理员/.test(toasts[0]), '这句会把人指给帮不上忙的人');
  assert.deepEqual(setCompanyCalls, []);
});

/* ---------------- 未保存拦截 ---------------- */

test('改动没保存就返回要拦一下', function () {
  reset();
  const c = ctx();
  page.fill.call(c);
  assert.equal(c.data.dirty, false);
  page.onBrand.call(c, input('王师傅家装'));
  assert.equal(c.data.dirty, true);
  assert.match(guards[guards.length - 1], /还没保存/);
});

test('改回原值就不算改动，拦截要撤掉', function () {
  reset();
  const c = ctx();
  page.fill.call(c);
  page.onBrand.call(c, input('改成别的'));
  page.onBrand.call(c, input('王师傅'));
  assert.equal(c.data.dirty, false);
  assert.equal(guards[guards.length - 1], 'off');
});

test('只展开「关于我们」折叠不算改动', function () {
  reset();
  const c = ctx();
  page.fill.call(c);
  page.toggleAbout.call(c);
  assert.equal(c.data.dirty, false);
  assert.deepEqual(guards, []);
});

test('保存成功后撤掉拦截再返回，不让人白点一次确认', async function () {
  reset();
  cached = true; admin = true;
  const c = ctx();
  page.onLoad.call(c);
  await settle();
  page.onBrand.call(c, input('王师傅家装'));
  assert.equal(c.data.dirty, true);
  page.save.call(c);
  assert.equal(c.data.dirty, false);
  assert.equal(guards[guards.length - 1], 'off');
  assert.deepEqual(setCompanyCalls.map((x) => x.brand), ['王师傅家装']);
  await new Promise((r) => setTimeout(r, 900));
  assert.equal(backs, 1);
});

test('云端拉回配置会重置基线，不该把覆盖进来的内容当成用户改动', async function () {
  reset();
  cached = false;
  const c = ctx();
  page.onLoad.call(c);
  await settle();
  assert.equal(c.data.dirty, false, 'fill 之后要把最新值当基线');
  assert.deepEqual(guards.filter((g) => g !== 'off'), []);
});
