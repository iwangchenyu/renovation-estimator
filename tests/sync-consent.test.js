// 云同步同意：静默登录不等于同意；老版本误翻成 on 的要退回「未询问」重新征求。
const test = require('node:test');
const assert = require('node:assert/strict');

const store = {};
const futureExpire = () => Math.floor(Date.now() / 1000) + 3600;

global.wx = {
  getStorageSync: (k) => (store[k] === undefined ? '' : store[k]),
  setStorageSync: (k, v) => { store[k] = v; },
  removeStorageSync: (k) => { delete store[k]; },
  login(o) { o.success({ code: 'CODE' }); },
  request(o) {
    o.success({
      statusCode: 200,
      data: { ok: 1, token: 'T1', expires: futureExpire(), uid: 'u1' }
    });
  }
};

const api = require('../miniprogram/utils/api.js');

function reset() {
  Object.keys(store).forEach((k) => { delete store[k]; });
}

function asLoggedIn() {
  store['sync-token'] = 'T1';
  store['sync-expire'] = futureExpire();
}

test('静默登录成功不产生同步同意', async function () {
  reset();
  await api.ensureToken(true);

  assert.ok(api.getToken(), '令牌应已写入');
  assert.equal(api.isBound(), true);
  assert.equal(api.syncConsent(), '', '登录不得替用户决定同不同意');
  assert.equal(api.isSyncOn(), false, '未同意就不能推数据');
  assert.equal(store.sync_type, undefined, 'sync_type 是死状态，不该再落盘');
  assert.equal(store.sync_account, undefined);
});

test('老版本误翻的 on 在自愈后退回未询问', function () {
  reset();
  // 复现修复前的落盘结果：登录过 → sync_type 被写 → 下次冷启动被判成已同意
  asLoggedIn();
  store['sync-enabled'] = 'on';
  store['sync_type'] = 'openid';
  assert.equal(api.isSyncOn(), true, '这正是修复前会自动上云的状态');

  api.healLegacySyncConsent();

  assert.equal(api.syncConsent(), '');
  assert.equal(api.isSyncOn(), false);
  assert.equal(store.sync_type, undefined, '残留键要一并清掉');
});

test('用户显式开启后，自愈不得把他关掉', function () {
  reset();
  asLoggedIn();
  api.setSyncConsent('on');

  api.healLegacySyncConsent();

  assert.equal(api.syncConsent(), 'on');
  assert.equal(api.isSyncOn(), true);
});

test('用户显式关闭后不再被追问', function () {
  reset();
  api.setSyncConsent('off');

  assert.equal(api.syncConsent(), 'off');
  assert.equal(api.syncConsentAnswered(), true, 'answered 为真时 app 不再弹询问');
  assert.equal(api.isSyncOn(), false);
});

test('未登录时同步一律关闭', function () {
  reset();
  api.setSyncConsent('on');

  assert.equal(api.isBound(), false);
  assert.equal(api.isSyncOn(), false, '没有令牌就不能同步，同意过也不行');
});
