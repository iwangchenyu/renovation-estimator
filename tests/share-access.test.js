// 撤销分享后的本机缓存清理。原来只有详情页拿到 401 才清缓存：
// 业主只要不点进详情，「我的工地」和小区相册里客户名、地址、全部照片照样在。
// 这里锁定列表级复核的判定：撤销/项目已删要清，断网与服务端异常必须保留。
const test = require('node:test');
const assert = require('node:assert/strict');

const store = {};
global.wx = {
  getStorageSync: (k) => (store[k] === undefined ? '' : store[k]),
  setStorageSync: (k, v) => { store[k] = JSON.parse(JSON.stringify(v)); },
  removeStorageSync: (k) => { delete store[k]; },
  showToast() {}
};

// 网络探测与云端响应都做成可控桩：这里测的是 share.js 的判定，不是网络探测本身
let netOk = true;
const photoPath = require.resolve('../miniprogram/utils/photo.js');
require.cache[photoPath] = {
  id: photoPath, filename: photoPath, loaded: true,
  exports: { isNetOk: () => netOk }
};

let calls = [];
let respond = () => Promise.resolve({ pid: 'p1', name: '云端最新' });
const apiPath = require.resolve('../miniprogram/utils/api.js');
require.cache[apiPath] = {
  id: apiPath, filename: apiPath, loaded: true,
  exports: {
    getSharedProject: (token) => { calls.push(token); return respond(token); }
  }
};

const share = require('../miniprogram/utils/share.js');

function seed(entries) {
  Object.keys(store).forEach((k) => { delete store[k]; });
  store['shared-projects'] = entries.map((e) => ({ pid: e.pid, name: e.name || '缓存快照' }));
  store['shared-token-map'] = entries.filter((e) => e.token).map((e) => ({ pid: e.pid, token: e.token }));
  calls = [];
  netOk = true;
  respond = (token) => Promise.resolve({ pid: token === 'tk2' ? 'p2' : 'p1', name: '云端最新' });
}

function err(code) {
  const e = new Error(code);
  e.code = code;
  return e;
}

const pids = () => (store['shared-projects'] || []).map((p) => p.pid);

test('撤销分享：列表级复核清掉项目与令牌，别的工地不受影响', async function () {
  seed([{ pid: 'p1', token: 'tk1' }, { pid: 'p2', token: 'tk2' }]);
  respond = (token) => (token === 'tk1'
    ? Promise.reject(err('share-401'))
    : Promise.resolve({ pid: 'p2', name: '还在' }));

  const r = await share.verifySharedAccess(true);
  assert.deepEqual(r.removed, ['p1']);
  assert.equal(r.changed, true);
  assert.deepEqual(pids(), ['p2'], '被撤销的不能再留在业主可见列表里');
  assert.equal(share.getShareToken('p1'), '', '令牌也要一起清');
  assert.equal(share.getShareToken('p2'), 'tk2');
  assert.deepEqual(calls, ['tk1', 'tk2']);
});

test('项目已被师傅删掉（400）同样清掉缓存', async function () {
  seed([{ pid: 'p1', token: 'tk1' }]);
  respond = () => Promise.reject(err('share-400'));
  const r = await share.verifySharedAccess(true);
  assert.deepEqual(r.removed, ['p1']);
  assert.deepEqual(pids(), []);
});

test('断网时不发请求，缓存原样保留', async function () {
  seed([{ pid: 'p1', token: 'tk1' }]);
  netOk = false;
  const r = await share.verifySharedAccess(true);
  assert.deepEqual(calls, [], '离线不该发请求');
  assert.equal(r.changed, false);
  assert.deepEqual(pids(), ['p1'], '离线看上次快照是明确要的功能');
});

test('网络错误与服务端异常保留缓存，不能把业主的工地清空', async function () {
  seed([{ pid: 'p1', token: 'tk1' }]);
  respond = () => Promise.reject(err('network'));
  let r = await share.verifySharedAccess(true);
  assert.deepEqual(pids(), ['p1']);
  assert.equal(r.changed, false);

  respond = () => Promise.reject(err('share-500'));
  r = await share.verifySharedAccess(true);
  assert.deepEqual(pids(), ['p1']);
  assert.deepEqual(r.removed, []);
});

test('复核成功顺带把快照刷新到最新', async function () {
  seed([{ pid: 'p1', token: 'tk1', name: '旧快照' }]);
  respond = () => Promise.resolve({ pid: 'p1', name: '云端最新', addr: '新地址' });
  const r = await share.verifySharedAccess(true);
  assert.equal(r.changed, true);
  assert.equal(share.loadOwnerProject('p1').name, '云端最新');
  assert.equal(share.loadOwnerProject('p1').addr, '新地址');
});

test('五分钟内不重复复核，下拉刷新可强制', async function () {
  seed([{ pid: 'p1', token: 'tk1' }]);
  await share.verifySharedAccess(true);
  const n = calls.length;
  assert.ok(n > 0);

  await share.verifySharedAccess();
  assert.equal(calls.length, n, '节流期内不该再发请求');

  await share.verifySharedAccess(true);
  assert.equal(calls.length, n + 1, '下拉刷新要能强制复核');
});

test('复核进行中再调共用同一轮，不重复发请求', async function () {
  seed([{ pid: 'p1', token: 'tk1' }]);
  let release;
  const gate = new Promise((r) => { release = r; });
  respond = () => gate;

  const a = share.verifySharedAccess(true);
  const b = share.verifySharedAccess(true);
  assert.equal(a, b, '同一轮复核共用一个 Promise');
  release({ pid: 'p1', name: 'x' });
  await a;
  assert.deepEqual(calls, ['tk1']);
});

test('没有令牌的条目跳过，不拿别的项目令牌去复核', async function () {
  seed([{ pid: 'p1', token: '' }, { pid: 'p2', token: 'tk2' }]);
  await share.verifySharedAccess(true);
  assert.deepEqual(calls, ['tk2']);
  assert.deepEqual(pids(), ['p1', 'p2'], '无从复核的条目先留着，等师傅重新分享时覆盖');
});

test('空列表不发请求，也要记下复核时间', async function () {
  seed([]);
  const r = await share.verifySharedAccess(true);
  assert.deepEqual(calls, []);
  assert.equal(r.changed, false);
  assert.ok(Number(store['shared-verify-at']) > 0);
});

test('resolveShareToken 先按项目取，旧单槽只认 pid 对得上的那条', function () {
  seed([{ pid: 'p1', token: 'tk1' }, { pid: 'p2', token: 'tk2' }]);
  assert.equal(share.resolveShareToken('p2'), 'tk2');

  store['shared-share-pid'] = 'p1';
  store['shared-share-token'] = 'legacy';
  assert.equal(share.resolveShareToken('p1'), 'tk1', '按项目存的优先');
  assert.equal(share.resolveShareToken('p3'), '', 'pid 对不上不能用旧单槽');

  store['shared-token-map'] = [];
  assert.equal(share.resolveShareToken('p1'), 'legacy', '按项目没有时退回旧单槽');
});