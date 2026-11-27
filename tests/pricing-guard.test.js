// 批六回归：离开提醒要盖住系数与默认方案；系数串行保存中途失败按基准回滚，不留半新半旧的云端。
const test = require('node:test');
const assert = require('node:assert/strict');

const store = {};
let alerts = [];
let toasts = [];
global.wx = {
  getStorageSync: (k) => store[k],
  setStorageSync: (k, v) => { store[k] = v; },
  removeStorageSync: (k) => { delete store[k]; },
  enableAlertBeforeUnload: (opt) => { alerts.push({ on: true, message: opt && opt.message }); },
  disableAlertBeforeUnload: () => { alerts.push({ on: false }); },
  showToast: (opt) => { toasts.push(opt); },
  showLoading: () => {},
  hideLoading: () => {},
  showModal: (opt) => { if (opt.success) opt.success({ confirm: true }); }
};
global.getApp = () => ({ guardOwnerPage: () => false, getCompany: () => ({ brand: '', phone: '' }) });
global.Page = (obj) => { global.__pricingPage = obj; };
require('../miniprogram/pages/pricing/pricing.js');
const page = global.__pricingPage;
const api = require('../miniprogram/utils/api.js');

let calls = [];
let impl = () => Promise.resolve({ ok: 1 });
api.setQuoteConfig = (key, value) => {
  calls.push({ key: key, value: value });
  return impl(key, value, calls.length);
};
let roomsResp = { rooms: [] };
api.getRoomItems = () => Promise.resolve(roomsResp);

function reset() {
  calls = [];
  alerts = [];
  toasts = [];
  impl = () => Promise.resolve({ ok: 1 });
  roomsResp = { rooms: [] };
}

function ctx(over) {
  const c = Object.assign({}, page, {
    data: JSON.parse(JSON.stringify(page.data)),
    setData(patch) { Object.assign(this.data, patch); }
  });
  Object.assign(c.data, over || {});
  return c;
}

function adminCtx() {
  const c = ctx({ isAdmin: true });
  page.render.call(c, page.baseConfig(), '云端生效');
  return c;
}

function keepCtx() {
  const c = ctx({ isAdmin: true, activeRoomId: 1 });
  c._roomData = [{
    id: 1, name: '厨房',
    cats: [{ id: 11, name: '拆改', items: [{ name: '拆墙', price: 30, unit: '㎡', desc: '' }] }]
  }];
  c._keep = { 1: {} };
  page.renderKeep.call(c);
  return c;
}

function guardOn() { return alerts.length > 0 && alerts[alerts.length - 1].on === true; }
function lastToast() { return toasts.length ? toasts[toasts.length - 1].title : ''; }
function flush() { return new Promise((r) => setTimeout(r, 20)); }
function input(i, value) {
  return { currentTarget: { dataset: { i: i } }, detail: { value: value } };
}

test('六类未保存改动任一存在都拦返回，清干净才放行', function () {
  ['coefDirty', 'keepDirty', 'planDirty', 'matDirty', 'waterDirty', 'wallDirty'].forEach(function (flag) {
    reset();
    const c = ctx();
    const patch = {};
    patch[flag] = true;
    c.setData(patch);
    page.syncLeaveGuard.call(c);
    assert.ok(guardOn(), flag + ' 要触发离开提醒');
    assert.match(alerts[alerts.length - 1].message, /还没保存/);
    patch[flag] = false;
    c.setData(patch);
    page.syncLeaveGuard.call(c);
    assert.ok(!guardOn(), flag + ' 清掉后要放行');
  });
});

test('离开提醒幂等：同样脏状态反复同步只启用一次', function () {
  reset();
  const c = ctx({ coefDirty: true });
  page.syncLeaveGuard.call(c);
  page.syncLeaveGuard.call(c);
  page.syncLeaveGuard.call(c);
  assert.equal(alerts.filter((a) => a.on).length, 1);
});

test('改系数触发提醒，改回原值自动放行', function () {
  reset();
  const c = adminCtx();
  page.onInput.call(c, input(3, '1.8'));
  assert.equal(c.data.coefDirty, true);
  assert.ok(guardOn());
  page.onInput.call(c, input(3, c._coefBase[3]));
  assert.equal(c.data.coefDirty, false);
  assert.ok(!guardOn());
});

test('render 重置基准并解除提醒', function () {
  reset();
  const c = adminCtx();
  page.onInput.call(c, input(3, '1.8'));
  assert.ok(guardOn());
  page.render.call(c, page.baseConfig(), '云端生效');
  assert.equal(c.data.coefDirty, false);
  assert.ok(!guardOn());
});

test('恢复默认系数后无改动不拦返回', function () {
  reset();
  const c = adminCtx();
  page.onInput.call(c, input(3, '1.8'));
  assert.ok(guardOn());
  page.resetCoef.call(c);
  assert.equal(c.data.coefDirty, false);
  assert.equal(c.data.rows[3].val, '1.60');
  assert.ok(!guardOn());
});

test('勾选默认方案项目触发离开提醒', function () {
  reset();
  const c = keepCtx();
  page.toggleKeepItem.call(c, { currentTarget: { dataset: { name: '拆墙' } } });
  assert.equal(c.data.keepDirty, true);
  assert.ok(guardOn());
});

test('批量勾选当前筛选结果触发离开提醒', function () {
  reset();
  const c = keepCtx();
  page.selectVisible.call(c, { currentTarget: { dataset: { v: '1' } } });
  assert.equal(c.data.keepDirty, true);
  assert.ok(guardOn());
});

test('重新读取云端价目后清掉脏标记并放行', async function () {
  reset();
  const c = ctx({ keepDirty: true });
  page.syncLeaveGuard.call(c);
  assert.ok(guardOn());
  roomsResp = { rooms: [{ id: 1, name: '厨房', cats: [] }] };
  page.loadKeep.call(c);
  await flush();
  assert.equal(c.data.keepLoaded, true);
  assert.equal(c.data.keepDirty, false);
  assert.ok(!guardOn());
});

test('默认方案保存成功解除提醒，失败保持拦截', async function () {
  reset();
  const c = keepCtx();
  page.toggleKeepItem.call(c, { currentTarget: { dataset: { name: '拆墙' } } });
  page.saveKeep.call(c);
  await flush();
  assert.equal(calls.length, 1);
  assert.equal(calls[0].key, 'default_keep');
  assert.deepEqual(calls[0].value, { 厨房: ['拆墙'] });
  assert.equal(c.data.keepDirty, false);
  assert.ok(!guardOn());

  reset();
  const c2 = keepCtx();
  page.toggleKeepItem.call(c2, { currentTarget: { dataset: { name: '拆墙' } } });
  impl = () => Promise.reject(new Error('网络异常'));
  page.saveKeep.call(c2);
  await flush();
  assert.equal(c2.data.keepDirty, true, '失败不能清脏标记');
  assert.ok(guardOn());
  assert.equal(lastToast(), '网络异常');
});

test('无权限或超范围时不发起任何云端写入', function () {
  reset();
  const c = adminCtx();
  c.setData({ isAdmin: false });
  page.save.call(c);
  assert.equal(calls.length, 0);
  assert.equal(lastToast(), '当前账号无调价权限');

  reset();
  const c2 = adminCtx();
  page.onInput.call(c2, input(3, '5'));
  page.save.call(c2);
  assert.equal(calls.length, 0);
  assert.equal(lastToast(), '全包系数需在 1~3');
});

test('保存成功：四个 key 顺序写入，基准更新且解除提醒', async function () {
  reset();
  const c = adminCtx();
  page.onInput.call(c, input(3, '1.8'));
  page.save.call(c);
  await flush();
  assert.deepEqual(calls.map((x) => x.key), ['grade_factor', 'full_ratio', 'old_surcharge', 'mgmt_fee']);
  assert.equal(calls[1].value, 1.8);
  assert.equal(c.data.busy, false);
  assert.equal(c.data.coefDirty, false);
  assert.equal(c._coefBase[3], '1.80', '保存成功后基准要更新为新值');
  assert.ok(!guardOn());
  // 整句文案由 pricing-ux.test.js 钉；这里只管「成功必须有反馈，且说清进的是云端」
  assert.match(lastToast(), /云端/, '保存成功的提示要说明生效范围：' + lastToast());
});

test('第一个 key 就失败：不回滚，脏标记与提醒保留', async function () {
  reset();
  const c = adminCtx();
  page.onInput.call(c, input(3, '1.8'));
  impl = (key) => key === 'grade_factor' ? Promise.reject(new Error('网络异常')) : Promise.resolve({ ok: 1 });
  page.save.call(c);
  await flush();
  assert.equal(calls.length, 1);
  assert.equal(lastToast(), '网络异常');
  assert.equal(c.data.busy, false);
  assert.equal(c.data.coefDirty, true);
  assert.ok(guardOn());
});

test('第三个 key 失败：前两个按基准倒序回滚，提示已回滚', async function () {
  reset();
  const c = adminCtx();
  page.onInput.call(c, input(3, '1.8'));
  const base = c._coefBase.slice();
  let failed = false;
  impl = (key) => {
    if (key === 'old_surcharge' && !failed) {
      failed = true;
      return Promise.reject(new Error('网络异常'));
    }
    return Promise.resolve({ ok: 1 });
  };
  page.save.call(c);
  await flush();
  assert.deepEqual(calls.map((x) => x.key),
    ['grade_factor', 'full_ratio', 'old_surcharge', 'full_ratio', 'grade_factor']);
  assert.equal(calls[3].value, Number(base[3]), '回滚写回保存前的基准值');
  assert.deepEqual(calls[4].value, { eco: Number(base[0]), mid: Number(base[1]), lux: Number(base[2]) });
  assert.equal(lastToast(), '网络异常，已回滚此前改动');
  assert.equal(c.data.busy, false);
  assert.equal(c.data.coefDirty, true, '失败不 render，改动仍可重试');
  assert.ok(guardOn());
});

test('回滚也失败：如实提示部分系数已在云端', async function () {
  reset();
  const c = adminCtx();
  page.onInput.call(c, input(3, '1.8'));
  impl = (key) => {
    if (key === 'old_surcharge') return Promise.reject(new Error('网络异常'));
    if (key === 'full_ratio' && calls.length > 3) return Promise.reject(new Error('回滚失败'));
    return Promise.resolve({ ok: 1 });
  };
  page.save.call(c);
  await flush();
  assert.equal(calls.length, 4, '回滚失败即停，不再继续写');
  assert.equal(lastToast(), '网络异常，部分系数已写入云端，请重试保存');
  assert.equal(c.data.busy, false);
  assert.equal(c.data.coefDirty, true);
});

test('基准缺失时中途失败：不盲目回滚，如实提示', async function () {
  reset();
  const c = adminCtx();
  page.onInput.call(c, input(3, '1.8'));
  c._coefBase = [];
  impl = (key) => key === 'old_surcharge' ? Promise.reject(new Error('网络异常')) : Promise.resolve({ ok: 1 });
  page.save.call(c);
  await flush();
  assert.equal(calls.length, 3, '没有可信基准就不写回');
  assert.equal(lastToast(), '网络异常，部分系数已写入云端，请重试保存');
  assert.equal(c.data.busy, false);
});