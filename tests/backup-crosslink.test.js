// 走查 M6：「云端同步」和「数据迁移」是两套并列的备份心智，重叠到 migration 页要写一条
// 「公司配置与云端同步下发的是同一批内容」来自证清白。页面先不合并（路由、分享链接、
// 界面设置里的 key 都挂着），但每一页首屏必须说清自己管什么、对方管什么，并且一键能过去。
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const store = {};
const toasts = [];
const navs = [];

global.wx = {
  getStorageSync: (k) => (store[k] === undefined ? '' : JSON.parse(JSON.stringify(store[k]))),
  setStorageSync: (k, v) => { store[k] = JSON.parse(JSON.stringify(v)); },
  removeStorageSync: (k) => { delete store[k]; },
  showToast: (o) => { toasts.push((o && o.title) || ''); },
  showModal: (o) => { if (o.success) o.success({ confirm: false, cancel: true }); },
  showLoading() {}, hideLoading() {}, hideToast() {}, vibrateShort() {},
  navigateTo: (o) => { navs.push(o.url); },
  setNavigationBarColor() {},
  getAccountInfoSync: () => ({ miniProgram: { version: '1.0.0' } }),
  chooseMessageFile: (o) => { if (o.fail) o.fail({ errMsg: 'cancel' }); },
  getFileSystemManager: () => ({ readFile(o) { if (o.fail) o.fail({ errMsg: 'readFile:fail' }); } }),
  env: { USER_DATA_PATH: 'wxfile://usr' }
};

global.getApp = () => ({
  guardOwnerPage: () => false,
  isOwnerMode: () => false,
  migrateProjects: () => [],
  getCompany: () => ({ brand: '', company: '', phone: '' }),
  syncToCloud() {}, setCurrentProject() {}, getCurrentProjectId: () => ''
});

function loadPage(rel, slot) {
  global.Page = (obj) => { global[slot] = obj; };
  require(rel);
  return global[slot];
}
const sync = loadPage('../miniprogram/pages/sync/sync.js', '__syncPage');
const migration = loadPage('../miniprogram/pages/migration/migration.js', '__migPage');

function readPage(name) {
  return fs.readFileSync(path.join(__dirname, '../miniprogram/pages/' + name + '/' + name + '.wxml'), 'utf8');
}
const syncWxml = readPage('sync');
const migWxml = readPage('migration');

/* ---------------- 互相有路 ---------------- */

test('云端同步页有去数据迁移的入口，数据迁移页有回云端同步的入口', function () {
  assert.match(syncWxml, /bindtap="goMigration"/, 'sync 页没有去迁移页的入口，用户只能退回去翻「我的」');
  assert.match(migWxml, /bindtap="goSync"/, 'migration 页没有去同步页的入口');
});

test('两个入口真的跳到对方页面', function () {
  navs.length = 0;
  sync.goMigration.call({});
  sync.goMigration.call({ data: {} });
  assert.deepEqual(navs.slice(0, 2), ['/pages/migration/migration', '/pages/migration/migration']);
  navs.length = 0;
  migration.goSync.call({});
  assert.deepEqual(navs, ['/pages/sync/sync']);
});

/* ---------------- 首屏说清分工 ---------------- */

test('sync 页首屏说明自己的边界，并点名迁移页管手动备份与不含照片', function () {
  const block = /<view class="diff-card"[\s\S]*?\n  <\/view>/.exec(syncWxml);
  assert.ok(block, 'sync 页缺分工说明块');
  assert.match(block[0], /自动/, '要说清云端同步是自动的');
  assert.match(block[0], /照片/, '要说清云端同步含照片');
  assert.match(block[0], /JSON|备份文件/, '要说清迁移页导出的是备份文件');
  assert.match(block[0], /不含照片/, '要说清迁移包不带照片，这是两页最容易混的地方');
  const pos = block.index;
  const firstAction = syncWxml.indexOf('class="state-card');
  assert.ok(firstAction > 0, '没找到状态卡，位置断言失去依据');
  assert.ok(pos < firstAction, '分工说明要在状态卡之前，滚到底等于没写');
});

test('migration 页首屏说明迁移包带配置不带照片，自动备份在云端同步页', function () {
  const block = /<view class="diff-card"[\s\S]*?\n  <\/view>/.exec(migWxml);
  assert.ok(block, 'migration 页缺分工说明块');
  assert.match(block[0], /不含照片|不带照片/, '要说清导出包里没有照片');
  assert.match(block[0], /配置/, '要说清导出包里有公司配置');
  assert.match(block[0], /自动/, '要说清自动备份归云端同步页');
  const pos = block.index;
  const firstCard = migWxml.indexOf('class="card"');
  assert.ok(pos > 0 && pos < firstCard, '分工说明要在导出区之前');
});

test('使用说明不再靠第 3 条解释两个入口的关系', function () {
  // 首屏已经讲清分工，说明里那条"同一批内容"的自证文字应当退场，否则同一件事两处说法会走散
  assert.ok(migWxml.indexOf('同一批内容') < 0,
    '第 3 条仍在解释两页关系，改为首屏的分工说明 + 跳转入口');
});
