// 导入结果的呈现：脏数据被挡住之后，必须当场说清「有几条没进来、是哪几条」。
// 原来只报「导入成功」，用户以为备份都回来了，实际客户档案页打开是空的。
// 另一半：导入是直接写存储的，绕过了保存项目时的自动上报，不补一次云端永远看不到这些单。
const test = require('node:test');
const assert = require('node:assert/strict');

let store = {};
let toasts = [];
let fileJson = null;
let syncCalls = 0;

global.wx = {
  getStorageSync: (k) => (store[k] === undefined ? '' : store[k]),
  setStorageSync: (k, v) => { store[k] = v; },
  removeStorageSync: (k) => { delete store[k]; },
  showToast: (o) => { toasts.push(o && o.title); },
  showLoading() {}, hideLoading() {},
  chooseMessageFile: (o) => { o.success({ tempFiles: [{ path: 'chatfile://备份.json' }] }); },
  getFileSystemManager: () => ({
    readFile: (o) => {
      if (fileJson === null) { o.fail({ errMsg: 'readFile:fail' }); return; }
      o.success({ data: fileJson });
    }
  }),
  env: { USER_DATA_PATH: 'wxfile://usr' }
};
global.getApp = () => ({ guardOwnerPage: () => false, syncToCloud() { syncCalls++; } });

global.Page = (o) => { global.__mig = o; };
require('../miniprogram/pages/migration/migration.js');
const page = global.__mig;

function ctx() {
  return {
    data: JSON.parse(JSON.stringify(page.data)),
    setData(patch) { Object.assign(this.data, patch); },
    refreshCount: page.refreshCount
  };
}

async function runImport(projects) {
  store = {};
  toasts.length = 0;
  syncCalls = 0;
  fileJson = JSON.stringify({ version: 2, projects: projects });
  const c = ctx();
  page.doImport.call(c);
  await new Promise((r) => setImmediate(r));
  return c;
}

test('一半脏一半好：报清导入了几个、几条异常，异常的是谁', async function () {
  const c = await runImport([
    { pid: 'P-BAD', name: '翠屏湾1期', rooms: {} },
    { pid: 'P-OK', name: '王先生', rooms: [{ name: '客厅' }] }
  ]);
  assert.equal(c.data.importOk, true);
  assert.match(c.data.importMsg, /1 个项目/);
  assert.match(c.data.importMsg, /1 条数据异常未导入/);
  assert.match(c.data.importMsg, /翠屏湾1期/);
  assert.match(toasts[toasts.length - 1], /异常/);
  assert.equal(store['project-list'].length, 1, '脏数据不能进库');
});

test('全部合格：提示保持原来的「导入成功」，不加噪音', async function () {
  const c = await runImport([{ pid: 'P-A', name: '张总', rooms: [] }]);
  assert.equal(c.data.importMsg, '导入成功');
  assert.deepEqual(toasts, ['导入完成']);
});

test('导入进来的项目补一次云端上报', async function () {
  await runImport([{ pid: 'P-A', name: '张总', rooms: [] }, { pid: 'P-B', name: '李总', rooms: [] }]);
  assert.equal(syncCalls, 1, '导入直接写存储，绕过了保存项目时的自动同步，要补一次');
});

test('一条都没进来：不空跑上报', async function () {
  await runImport([{ pid: 'P-BAD', name: '翠屏湾1期', rooms: {} }]);
  assert.equal(syncCalls, 0);
});

test('备份文件读坏了：不上报', async function () {
  store = {};
  toasts.length = 0;
  syncCalls = 0;
  fileJson = '{这不是 JSON';
  const c = ctx();
  page.doImport.call(c);
  await new Promise((r) => setImmediate(r));
  assert.equal(c.data.importOk, false);
  assert.equal(syncCalls, 0);
});
