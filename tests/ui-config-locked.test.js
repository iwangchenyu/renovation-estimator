// 界面设置可以隐藏入口，但「云端同步」「数据迁移」是数据出问题的唯一自救通道。
// 一旦隐藏掉，用户就再也找不到入口——只能重装小程序或丢数据。
const test = require('node:test');
const assert = require('node:assert/strict');

const store = {};
global.wx = {
  getStorageSync: (k) => (store[k] === undefined ? '' : JSON.parse(JSON.stringify(store[k]))),
  setStorageSync: (k, v) => { store[k] = JSON.parse(JSON.stringify(v)); },
  removeStorageSync: (k) => { delete store[k]; }
};

const cfg = require('../miniprogram/utils/ui-config.js');

const keys = (role, group) => cfg.resolve(role, group).map((i) => i.key);

function reset() {
  Object.keys(store).forEach((k) => { delete store[k]; });
}

test('云端同步与数据迁移隐藏不掉：数据自救入口不能变成孤岛', function () {
  reset();
  cfg.saveGroup('company', 'quick', ['sites', 'history', 'cloudSync', 'migration'],
    ['cloudSync', 'migration'], {});
  const got = keys('company', 'quick');
  assert.ok(got.indexOf('cloudSync') >= 0, '云端同步必须还在');
  assert.ok(got.indexOf('migration') >= 0, '数据迁移必须还在');
});

test('普通入口照常隐藏，顺序也照用户给的走', function () {
  reset();
  cfg.saveGroup('company', 'quick', ['history', 'sites', 'cloudSync', 'migration'], ['history'], {});
  assert.deepEqual(keys('company', 'quick'), ['sites', 'cloudSync', 'migration']);
});

test('写盘前就把锁定项从 hidden 里剔掉，别把无效配置带给云端', function () {
  reset();
  cfg.saveGroup('company', 'quick', ['sites', 'history', 'cloudSync', 'migration'],
    ['cloudSync', 'history'], {});
  assert.deepEqual(store['ui-config-override'].company.quick.hidden, ['history']);
});

test('设置页拿到 locked 标记，锁定项不给隐藏开关', function () {
  reset();
  const byKey = {};
  cfg.editable('company', 'quick').forEach((i) => { byKey[i.key] = i; });
  cfg.editable('company', 'menu').forEach((i) => { byKey[i.key] = i; });
  assert.equal(byKey.cloudSync.locked, true);
  assert.equal(byKey.migration.locked, true);
  assert.equal(byKey.uiSettings.locked, true, '界面设置本身也不能隐藏，否则进不来恢复');
  assert.equal(byKey.sites.locked, false);
  assert.equal(byKey.history.locked, false);
});

test('设计者角色同样锁住这两个入口', function () {
  reset();
  cfg.saveGroup('designer', 'quick', ['sites', 'history', 'cloudSync', 'migration'],
    ['cloudSync', 'migration'], {});
  const got = keys('designer', 'quick');
  assert.ok(got.indexOf('cloudSync') >= 0);
  assert.ok(got.indexOf('migration') >= 0);
});

test('老配置里已经隐藏了这两个入口的，读取时自动失效而不是继续隐身', function () {
  reset();
  // 直接写存储，模拟历史版本遗留下来的 override（升级前把它们隐藏过）
  store['ui-config-override'] = {
    company: { quick: { order: ['sites', 'history', 'cloudSync', 'migration'], hidden: ['cloudSync', 'migration'] } }
  };
  const got = keys('company', 'quick');
  assert.ok(got.indexOf('cloudSync') >= 0);
  assert.ok(got.indexOf('migration') >= 0);
});
