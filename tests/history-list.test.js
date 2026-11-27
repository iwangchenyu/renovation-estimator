// 客户档案列表：按报价排序却要看不见报价、电话能搜到却看不见也拨不出去，
// 师傅在列表页就得挨个点开项目确认，这两条都是白点。
const test = require('node:test');
const assert = require('node:assert/strict');

const store = {};
const toasts = [];
const dialed = [];
const navs = [];
let projects = [];

global.wx = {
  getStorageSync: (k) => (store[k] === undefined ? '' : store[k]),
  setStorageSync: (k, v) => { store[k] = v; },
  removeStorageSync: (k) => { delete store[k]; },
  showToast: (o) => { toasts.push((o && o.title) || ''); },
  showLoading() {}, hideLoading() {}, vibrateShort() {},
  makePhoneCall: (o) => { dialed.push(o.phoneNumber); },
  navigateTo: (o) => { navs.push(o.url); },
  showModal: (o) => { if (o.success) o.success({ confirm: false }); },
  showActionSheet() {}
};

global.getApp = () => ({
  guardOwnerPage: () => false,
  isOwnerMode: () => false,
  migrateProjects: () => projects
});
global.Page = (obj) => { global.__history = obj; };
require('../miniprogram/pages/history/history.js');
const page = global.__history;

function ctx(extra) {
  return Object.assign(Object.create(page), {
    data: Object.assign({}, page.data, extra || {}),
    setData(patch) { Object.assign(this.data, patch); },
    _pendings: []
  });
}

function reset() {
  Object.keys(store).forEach((k) => { delete store[k]; });
  toasts.length = 0; dialed.length = 0; navs.length = 0;
  projects = [];
}

const tap = (dataset) => ({ currentTarget: { dataset: dataset } });
const row = (pid) => {
  const c = ctx();
  page.refreshList.call(c);
  return c.data.list.filter((it) => it.pid === pid)[0];
};

/* ---------------- 报价金额可见 ---------------- */

test('列表里直接看得见报价区间，按报价排序时才有依据', function () {
  reset();
  projects = [{ pid: 'a', name: '张先生', date: '2026-11-01', time: '10:00', rooms: [],
    quote: { mainRange: '12万 ~ 15万' } }];
  assert.equal(row('a').quoteText, '12万 ~ 15万');
});

test('只有一档金额也照实显示，不硬凑区间', function () {
  reset();
  projects = [{ pid: 'b', name: '李女士', date: '2026-11-01', time: '10:00', rooms: [],
    quote: { fullRange: '18.5万' } }];
  assert.equal(row('b').quoteText, '18.5万');
});

test('不到一万的报价说成元，不写成 0.x 万', function () {
  reset();
  projects = [{ pid: 'c', name: '小活', date: '2026-11-01', time: '10:00', rooms: [],
    quote: { halfRange: '3000' } }];
  assert.equal(row('c').quoteText, '3000元');
});

test('没报价的项目留空，不显示「0万」这种假数据', function () {
  reset();
  projects = [
    { pid: 'd', name: '还没报价', date: '2026-11-01', time: '10:00', rooms: [] },
    { pid: 'e', name: '空对象', date: '2026-11-01', time: '10:00', rooms: [], quote: {} }
  ];
  assert.equal(row('d').quoteText, '');
  assert.equal(row('e').quoteText, '');
});

/* ---------------- 电话可见可拨 ---------------- */

test('列表里带着电话，师傅不用再点进项目找号码', function () {
  reset();
  projects = [{ pid: 'f', name: '王哥', phone: '13800000000', date: '2026-11-01', time: '10:00', rooms: [] }];
  assert.equal(row('f').phone, '13800000000');
});

test('点卡片上的电话直接拨打，不用先进项目详情', function () {
  reset();
  page.callPhone.call(ctx(), tap({ phone: '13800001111' }));
  assert.deepEqual(dialed, ['13800001111']);
  assert.deepEqual(toasts, []);
});

test('没留电话时说明原因，不拨空号', function () {
  reset();
  page.callPhone.call(ctx(), tap({ phone: '' }));
  assert.deepEqual(dialed, []);
  assert.equal(toasts.length, 1);
  assert.match(toasts[0], /没留电话/);
});

test('脏数据里电话不是字符串也不报错', function () {
  reset();
  projects = [{ pid: 'g', name: '怪数据', phone: 13800002222, date: '2026-11-01', time: '10:00', rooms: [] }];
  const it = row('g');
  assert.equal(typeof it.phone, 'string');
  page.callPhone.call(ctx(), tap({ phone: it.phone }));
  assert.deepEqual(dialed, ['13800002222']);
});
