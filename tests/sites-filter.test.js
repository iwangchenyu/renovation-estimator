// 走查 M15：工地进度页原来只按更新时间硬排，工地攒到十几个就找不动了。
// 客户档案页早就有搜索 + 排序，这一页是师傅最常开的页，得用同一套工具。
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const store = {};
const navs = [];

global.wx = {
  getStorageSync: (k) => (store[k] === undefined ? '' : store[k]),
  setStorageSync: (k, v) => { store[k] = v; },
  removeStorageSync: (k) => { delete store[k]; },
  showToast() {}, showLoading() {}, hideLoading() {}, vibrateShort() {},
  navigateTo: (o) => { navs.push(o.url); },
  stopPullDownRefresh() {}, nextTick: (fn) => { fn && fn(); }
};

let projects = [];
global.getApp = () => ({
  guardOwnerPage: () => false,
  isOwnerMode: () => false,
  migrateProjects: () => projects,
  getCompany: () => ({ brand: '', phone: '' })
});
global.Page = (obj) => { global.__sites = obj; };

require('../miniprogram/pages/sites/sites.js');
const page = global.__sites;

function ctx(extra) {
  return Object.assign(Object.create(page), {
    data: Object.assign({}, page.data, extra || {}),
    setData(patch) { Object.assign(this.data, patch); }
  });
}

function site(pid, name, addr, updatedAt, nodes, photos) {
  const cons = {};
  Object.keys(photos).forEach(function (k) { cons[k] = photos[k]; });
  const state = {};
  nodes.forEach(function (k) { state[k] = { done: true }; });
  return { pid: pid, name: name, addr: addr, updatedAt: updatedAt, date: updatedAt.slice(0, 10), construction: cons, constructionState: state };
}

function reset() {
  Object.keys(store).forEach(function (k) { delete store[k]; });
  navs.length = 0;
  projects = [
    site('old-big', '万科 老工地', '3 栋 1202', '2026-09-01 09:00',
      ['demolish', 'water', 'tile'], { demolish: ['a.jpg', 'b.jpg', 'c.jpg'], water: ['d.jpg'] }),
    site('new-small', '保利 新工地', '5 栋 301', '2026-11-10 18:00',
      ['demolish'], { demolish: ['e.jpg'] }),
    site('mid-photo', '金地 照片多', '1 栋 801', '2026-10-05 12:00',
      [], { paint: ['f.jpg', 'g.jpg', 'h.jpg', 'i.jpg', 'j.jpg'] })
  ];
}

function load(extra) {
  const c = ctx(extra);
  page.onShow.call(c);
  return c;
}

const input = (v) => ({ detail: { value: v } });
const chip = (v) => ({ currentTarget: { dataset: { v: v } } });

test('默认按最近更新排，最新的工地在最前', function () {
  reset();
  const c = load();
  assert.deepEqual(c.data.list.map(function (it) { return it.pid; }), ['new-small', 'mid-photo', 'old-big']);
});

test('按照片数排序：留档最多的工地排前面', function () {
  reset();
  const c = load();
  page.setSort.call(c, chip('photo'));
  assert.equal(c.data.sort, 'photo');
  assert.deepEqual(c.data.list.map(function (it) { return it.pid; }), ['mid-photo', 'old-big', 'new-small']);
});

test('按节点进度排序：完工节点最多的排前面', function () {
  reset();
  const c = load();
  page.setSort.call(c, chip('node'));
  assert.deepEqual(c.data.list.map(function (it) { return it.pid; }), ['old-big', 'new-small', 'mid-photo']);
});

test('按客户称呼或地址能搜到工地，搜不到时列表为空而不是留着旧结果', function () {
  reset();
  const c = load();
  page.onSearch.call(c, input('金地'));
  assert.deepEqual(c.data.list.map(function (it) { return it.pid; }), ['mid-photo']);
  page.onSearch.call(c, input('3 栋'));
  assert.deepEqual(c.data.list.map(function (it) { return it.pid; }), ['old-big']);
  page.onSearch.call(c, input('不存在的小区'));
  assert.equal(c.data.list.length, 0, '无匹配时列表要清空');
});

test('清除搜索回到全量，排序仍然生效', function () {
  reset();
  const c = load();
  page.setSort.call(c, chip('photo'));
  page.onSearch.call(c, input('保利'));
  assert.equal(c.data.list.length, 1);
  page.clearSearch.call(c);
  assert.equal(c.data.keyword, '');
  assert.deepEqual(c.data.list.map(function (it) { return it.pid; }), ['mid-photo', 'old-big', 'new-small']);
});

test('重新进页面（onShow）不清掉搜索词与排序，返回时保持原来的筛选视野', function () {
  reset();
  const c = load();
  page.setSort.call(c, chip('node'));
  page.onSearch.call(c, input('工地'));
  page.onShow.call(c);
  assert.equal(c.data.keyword, '工地', 'onShow 会重读存储，但不能顺手把师傅搜的词抹掉');
  assert.equal(c.data.sort, 'node');
  assert.equal(c.data.list.length, 2);
});

test('进度页用上与客户档案同一套工具条：搜索框 + 三个排序档 + 无匹配出口', function () {
  const wxml = fs.readFileSync(path.join(__dirname, '../miniprogram/pages/sites/sites.wxml'), 'utf8');
  assert.match(wxml, /class="tools"/, '缺工具条容器');
  assert.match(wxml, /bindinput="onSearch"/, '缺搜索输入框');
  ['recent', 'photo', 'node'].forEach(function (v) {
    assert.ok(new RegExp('data-v="' + v + '"').test(wxml), '缺排序档 ' + v);
  });
  assert.match(wxml, /bindtap="clearSearch"/, '搜不到时没有清除搜索的出口');
  assert.match(wxml, /没有匹配的工地/, '无匹配状态没有说明文案');
});
