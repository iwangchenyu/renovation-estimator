// 走查 M5：「我的」页 17 个入口平铺到底，师傅找「水印设置」要滚 2.5 屏；
// 存储占用卡常驻两张进度条 + 一行说明，把真正的入口挤到更下面。
// 这里锁两件事：入口按「我的数据 / 公司与配置 / 关于与帮助」三组归类，一项都不丢；
// 存储卡默认收成一行摘要，但警示必须仍然看得见（折叠不能把「照片快满了」藏起来）。
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const DIR = 'wxfile://usr';
const store = {};
let files = {};

global.wx = {
  getStorageSync: (k) => (store[k] === undefined ? '' : JSON.parse(JSON.stringify(store[k]))),
  setStorageSync: (k, v) => { store[k] = JSON.parse(JSON.stringify(v)); },
  removeStorageSync: (k) => { delete store[k]; },
  getStorageInfoSync: () => ({ currentSize: 2048, limitSize: 10240 }),
  getFileSystemManager: () => ({
    readdir(o) { o.success({ files: Object.keys(files) }); },
    stat(o) {
      o.success({ size: files[o.path.slice(DIR.length + 1)] || 0, isFile: () => true, isDirectory: () => false });
      if (o.complete) o.complete();
    },
    unlink(o) { if (o.success) o.success({}); }
  }),
  env: { USER_DATA_PATH: DIR },
  getAccountInfoSync: () => ({ miniProgram: { version: '1.2.0' } }),
  showToast() {}, showLoading() {}, hideLoading() {}, hideToast() {}, vibrateShort() {},
  showModal(o) { if (o.success) o.success({ confirm: false }); },
  showActionSheet(o) { if (o.success) o.success({ tapIndex: 0 }); },
  navigateTo() {}, makePhoneCall() {}, setTabBarBadge() {}, removeTabBarBadge() {}, addTabBarBadge() {}
};

const apiPath = require.resolve('../miniprogram/utils/api.js');
require.cache[apiPath] = {
  id: apiPath, filename: apiPath, loaded: true,
  exports: { syncWanted: () => true, isBound: () => true, isSyncOn: () => true, pushAll: () => Promise.resolve({ ok: 1 }), pullMerge: () => Promise.resolve({ ok: 1 }) }
};
const themePath = require.resolve('../miniprogram/utils/theme.js');
require.cache[themePath] = {
  id: themePath, filename: themePath, loaded: true,
  exports: { current: () => ({ vars: { '--danger-color': '#C0392B' } }) }
};

let ownerMode = false;
let localProjects = [];
global.getApp = () => ({
  isOwnerMode: () => ownerMode,
  isShareOwner: () => false,
  migrateProjects: () => JSON.parse(JSON.stringify(localProjects)),
  getCompany: () => ({ brand: '测试品牌', company: '测试公司', phone: '13800000000' }),
  endOwnerSession() {}
});

global.Page = (obj) => { global.__mine = obj; };
require('../miniprogram/pages/mine/mine.js');
const page = global.__mine;

function ctx(extra) {
  return Object.assign(Object.create(page), {
    data: Object.assign({}, page.data, extra || {}),
    setData(patch) { Object.assign(this.data, patch); },
    _orphanFiles: []
  });
}

function reset() {
  Object.keys(store).forEach(function (k) { delete store[k]; });
  files = {};
  ownerMode = false;
  localProjects = [];
  wx.env.USER_DATA_PATH = DIR;
}

const settle = async () => { for (let i = 0; i < 8; i++) await new Promise((r) => setImmediate(r)); };
async function load(extra) {
  const c = ctx(extra);
  page.onShow.call(c);
  await settle();
  return c;
}

function keysOf(sections) {
  const out = [];
  (sections || []).forEach(function (s) { s.items.forEach(function (it) { out.push(it.key); }); });
  return out;
}

/* ---------------- 入口分组 ---------------- */

test('装修公司身份的入口按三组归类，标题依次是 我的数据 / 公司与配置 / 关于与帮助', async function () {
  reset();
  const c = await load();
  const titles = c.data.sections.map(function (s) { return s.title; });
  assert.deepEqual(titles, ['我的数据', '公司与配置', '关于与帮助']);
  assert.deepEqual(c.data.sections[0].items.map(function (i) { return i.key; }), ['album', 'marketing'], '照片与营销素材归我的数据');
  assert.deepEqual(c.data.sections[1].items.map(function (i) { return i.key; }),
    ['company', 'team', 'watermark', 'pricing', 'quoteTpl', 'uiSettings']);
  assert.deepEqual(c.data.sections[2].items.map(function (i) { return i.key; }),
    ['help', 'brand', 'about', 'privacy', 'phone']);
});

test('分组只搬运、不吞入口：三组并起来与分组前的菜单条目一一对应', async function () {
  reset();
  const c = await load();
  const before = c.data.menuWork.concat(c.data.menuCommon).map(function (i) { return i.key; });
  const after = keysOf(c.data.sections);
  assert.deepEqual(after.slice().sort(), before.slice().sort(), '有入口在分组时丢了');
  assert.equal(after.length, before.length, '分组里出现了重复项');
});

test('业主视角里没有公司配置项，就不出现那组空标题', async function () {
  reset();
  ownerMode = true;
  const c = await load();
  const titles = c.data.sections.map(function (s) { return s.title; });
  assert.ok(titles.indexOf('公司与配置') < 0, 'owner 没有公司配置入口，不该留空标题：' + titles.join(' / '));
  assert.equal(c.data.sections.length, 2);
});

test('界面设置里改过名或隐藏过的入口，分组后仍用改名后的文案', async function () {
  reset();
  store['ui-config-override'] = { company: { menu: { order: ['album', 'watermark'], names: { album: '照片库' }, hidden: ['marketing'] } } };
  const c = await load();
  const album = c.data.sections[0].items.filter(function (i) { return i.key === 'album'; })[0];
  assert.equal(album.name, '照片库');
  assert.ok(keysOf(c.data.sections).indexOf('marketing') < 0, '被隐藏的入口不该从分组里冒出来');
});

/* ---------------- 存储卡折叠 ---------------- */

test('存储卡默认收成一行摘要，缓存与照片数量都在这一行里', async function () {
  reset();
  files = { 'a.jpg': 1048576, 'b.jpg': 2097152 };
  const c = await load();
  assert.equal(c.data.storageOpen, false, '默认折叠，别把两张进度条常驻在首屏');
  assert.match(c.data.sumText, /缓存/);
  assert.match(c.data.sumText, /3\.0MB/, '照片合计 3MB：' + c.data.sumText);
  assert.match(c.data.sumText, /2 张照片/);
});

test('折叠不能藏掉警示：有可清理照片或接近上限时，摘要行就带上提示', async function () {
  reset();
  files = { 'orphan-1.jpg': 5 * 1048576 };
  let c = await load();
  assert.match(c.data.sumWarn, /可清理/, '孤儿照片要在折叠态就提示：' + c.data.sumWarn);

  reset();
  const big = {};
  for (let i = 1; i <= 30; i++) {
    // 30 张 × 7MB ≈ 210MB，超过 200MB 上限口径；同时都被项目引用，不触发孤儿提示
    big['p' + i + '.jpg'] = 7 * 1048576;
  }
  files = big;
  localProjects = [{
    pid: 'x1', name: '张先生',
    construction: { water: Object.keys(big).map(function (n) { return DIR + '/' + n; }) }
  }];
  c = await load();
  assert.equal(c.data.orphanCount, 0, '测试前提：这些照片都在项目里');
  assert.match(c.data.sumWarn, /上限/, '接近上限要在折叠态提示：' + c.data.sumWarn);
});

test('点摘要行展开明细，明细与清理入口只在展开后可用', async function () {
  reset();
  files = { 'a.jpg': 1024 };
  const c = await load();
  page.toggleStorage.call(c);
  assert.equal(c.data.storageOpen, true);
  page.toggleStorage.call(c);
  assert.equal(c.data.storageOpen, false, '能收回去，不然折叠只是换个位置堆');

  const wxml = fs.readFileSync(path.join(__dirname, '../miniprogram/pages/mine/mine.wxml'), 'utf8');
  assert.match(wxml, /bindtap="toggleStorage"/, '摘要行没有展开入口');
  const detail = /<view class="sc-detail"[\s\S]*?\n  <\/view>/.exec(wxml);
  assert.ok(detail, '缺明细块');
  assert.match(detail[0], /wx:if="\{\{storageOpen\}\}"/, '明细要受折叠状态控制');
  assert.match(wxml, /class="sc-clean"/, '清理入口丢了');
  const cleanIdx = wxml.indexOf('class="sc-clean"');
  const detailIdx = wxml.indexOf('class="sc-detail"');
  assert.ok(detailIdx > 0 && cleanIdx > detailIdx, '清理入口要在明细块内，折叠时不可点');
});

test('入口分组用带标题的小节渲染，不再是一路平铺到页尾', function () {
  const wxml = fs.readFileSync(path.join(__dirname, '../miniprogram/pages/mine/mine.wxml'), 'utf8');
  assert.match(wxml, /wx:for="\{\{sections\}\}"/, '菜单没有按分组渲染');
  assert.match(wxml, /sec-title/, '缺分组标题');
  assert.match(wxml, /class="sc-sum"/, '缺折叠摘要行');
});
