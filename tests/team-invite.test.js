// 批五回归：重新生成邀请码会作废全部旧码，手里有有效码时必须先确认。
const test = require('node:test');
const assert = require('node:assert/strict');

const store = {};
const modals = [];
global.wx = {
  getStorageSync: (k) => (store[k] === undefined ? '' : store[k]),
  setStorageSync: (k, v) => { store[k] = v; },
  removeStorageSync: (k) => { delete store[k]; },
  showModal(o) { modals.push(o); },
  showLoading() {}, hideLoading() {}, showToast() {}, vibrateShort() {}
};
global.getApp = () => ({ guardOwnerPage: () => false });
global.Page = (obj) => { global.__teamPage = obj; };
require('../miniprogram/pages/team/team.js');
const team = global.__teamPage;
const api = require('../miniprogram/utils/api.js');
const theme = require('../miniprogram/utils/theme.js');

let apiCalls = [];
api.createCompanyInvite = function (name) {
  apiCalls.push(name);
  return Promise.resolve({ ok: 1 });
};

function ctx(activeInvite) {
  return {
    data: { activeInvite: activeInvite || null, myName: '王师傅' },
    setData(patch) { Object.assign(this.data, patch); },
    load() { this.loaded = true; },
    createInvite: team.createInvite,
    runCreateInvite: team.runCreateInvite
  };
}

function flush() {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

test('没有有效邀请码：直接生成，不弹确认', async function () {
  modals.length = 0; apiCalls = [];
  const c = ctx(null);
  team.createInvite.call(c);
  await flush();
  assert.equal(modals.length, 0);
  assert.deepEqual(apiCalls, ['王师傅']);
  assert.equal(c.loaded, true);
  assert.equal(c._inviting, false);
});

test('已有有效邀请码：先弹确认，未确认前不调服务端', async function () {
  modals.length = 0; apiCalls = [];
  const c = ctx({ code: 'OLD123' });
  team.createInvite.call(c);
  assert.equal(modals.length, 1);
  assert.equal(modals[0].title, '重新生成邀请码');
  assert.ok(modals[0].content.includes('作废'), '要说明旧码立即作废');
  assert.equal(modals[0].confirmColor, theme.current().vars['--danger-color']);
  assert.equal(apiCalls.length, 0);
  assert.equal(c._inviting, true);
  // 弹窗期间重复点击不再弹第二个
  team.createInvite.call(c);
  assert.equal(modals.length, 1);
});

test('取消确认：不生成，锁释放后可再次操作', async function () {
  modals.length = 0; apiCalls = [];
  const c = ctx({ code: 'OLD123' });
  team.createInvite.call(c);
  modals[0].success({ confirm: false });
  await flush();
  assert.equal(apiCalls.length, 0);
  assert.equal(c._inviting, false);
  team.createInvite.call(c);
  assert.equal(modals.length, 2, '取消后可以重新发起');
});

test('确认后生成新码并刷新列表', async function () {
  modals.length = 0; apiCalls = [];
  const c = ctx({ code: 'OLD123' });
  team.createInvite.call(c);
  modals[0].success({ confirm: true });
  await flush();
  assert.deepEqual(apiCalls, ['王师傅']);
  assert.equal(c.loaded, true);
  assert.equal(c._inviting, false);
});

test('弹窗接口异常也释放锁', function () {
  modals.length = 0; apiCalls = [];
  const c = ctx({ code: 'OLD123' });
  team.createInvite.call(c);
  modals[0].fail();
  assert.equal(c._inviting, false);
  assert.equal(apiCalls.length, 0);
});