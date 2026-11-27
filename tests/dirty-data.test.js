// 已经躺在存储里的脏项目（旧版本导入进来的）不能把客户档案整页带崩，
// 更不能删不掉：真实模拟器实测 rooms 是对象时列表报 rooms.filter is not a function，
// 页面显示「还没有项目」，而存储里那条脏记录和真实客户都还在。
const test = require('node:test');
const assert = require('node:assert/strict');

const store = {};
const unlinked = [];
let deleteCalls = [];

global.wx = {
  getStorageSync: (k) => (store[k] === undefined ? '' : JSON.parse(JSON.stringify(store[k]))),
  setStorageSync: (k, v) => { store[k] = JSON.parse(JSON.stringify(v)); },
  removeStorageSync: (k) => { delete store[k]; },
  getStorageInfoSync: () => ({ keys: Object.keys(store), currentSize: 1, limitSize: 10240 }),
  showToast() {}, showLoading() {}, hideLoading() {}, stopPullDownRefresh() {}, vibrateShort() {},
  showModal: (o) => { if (o.success) o.success({ confirm: true }); },
  getFileSystemManager: () => ({
    unlink: (o) => { unlinked.push(o.filePath); if (o.success) o.success({}); },
    readdir: (o) => { if (o.success) o.success({ files: [] }); },
    stat: (o) => { if (o.fail) o.fail({ errMsg: 'stat:fail' }); if (o.complete) o.complete(); },
    accessSync: () => true, readFileSync: () => '', writeFile: (o) => { if (o.success) o.success({}); }
  }),
  getLaunchOptionsSync: () => ({ scene: 1001 }),
  getSystemInfoSync: () => ({ windowWidth: 390 }),
  env: { USER_DATA_PATH: 'wxfile://usr' },
  request() {}, navigateTo() {}, navigateBack() {}, switchTab() {}, setNavigationBarColor() {},
  getNetworkType: (o) => { if (o && o.success) o.success({ networkType: 'wifi' }); },
  onNetworkStatusChange() {}, offNetworkStatusChange() {}, onWindowResize() {}, offWindowResize() {},
  createCanvasContext: () => ({}), setClipboardData() {}, showShareMenu() {}, hideShareMenu() {}
};

// 网络全部挡在门外：deleteProject 会调 api.deleteProject
const apiPath = require.resolve('../miniprogram/utils/api.js');
require.cache[apiPath] = {
  id: apiPath, filename: apiPath, loaded: true,
  exports: {
    BASE: 'https://app.mqs.net/api.php',
    isSyncOn: () => false,
    syncWanted: () => false,
    syncConsent: () => 'off',
    isBound: () => false,
    getToken: () => '',
    pushedAt: () => 0,
    deleteProject: (pid) => { deleteCalls.push(pid); return Promise.resolve({ ok: 1 }); },
    mergeProjects: (a) => a,
    uploadPhoto: () => Promise.resolve('')
  }
};

let realApp = null;
global.App = (o) => { realApp = o; };
global.Page = () => {};
require('../miniprogram/app.js');

// 页面用的 getApp 直接委托到上面这份真实 app，别在测试里另写一份读取逻辑
global.getApp = () => ({
  migrateProjects: () => realApp.migrateProjects(),
  getProject: (pid) => realApp.getProject(pid),
  deleteProject: (pid, hint) => realApp.deleteProject(pid, hint),
  saveProject: (p) => realApp.saveProject(p),
  guardOwnerPage: () => false,
  isOwnerMode: () => false,
  getCompany: () => ({ brand: '王师傅装修', company: '', phone: '', city: '', slogan: '' }),
  setCurrentProject() {}, getCurrentProjectId: () => '', getUserRole: () => 'master'
});

global.Page = (o) => { global.__history = o; };
require('../miniprogram/pages/history/history.js');
const history = global.__history;

const DIRTY = {
  pid: 'P-BAD', name: '翠屏湾1期', phone: '1325995538', addr: '翠屏湾1期',
  rooms: { 0: { name: '客厅' } }, construction: '开工了', updatedAt: '2026-11-01T00:00:00.000Z'
};
const GOOD = {
  pid: 'P-OK', name: '王先生', phone: '13900000000', addr: '中海派克',
  rooms: [{ name: '客厅', l: 5, w: 4, h: 2.75, valid: true, photos: [] }],
  construction: { water: ['wxfile://usr/a.jpg'] }, updatedAt: '2026-11-10T00:00:00.000Z'
};

function seed() {
  Object.keys(store).forEach((k) => { delete store[k]; });
  unlinked.length = 0;
  deleteCalls.length = 0;
  store['project-list'] = [JSON.parse(JSON.stringify(DIRTY)), JSON.parse(JSON.stringify(GOOD))];
}

function historyCtx() {
  return {
    data: { list: [], keyword: '', sort: 'recent', undoVisible: false, undoName: '', undoCount: 0 },
    _pendings: [],
    _all: null,
    setData(patch) { Object.assign(this.data, patch); },
    applyFilter: history.applyFilter
  };
}

test('读取时归位：rooms 不是数组的脏项目，房间按 0 间处理而不是报错', function () {
  seed();
  const list = realApp.migrateProjects();
  assert.equal(list.length, 2, '脏项目不能被悄悄从读取结果里丢掉');
  const bad = list.filter((p) => p.pid === 'P-BAD')[0];
  assert.equal(Array.isArray(bad.rooms), true, 'rooms 要归位成数组');
  assert.equal(bad.rooms.length, 0);
  assert.equal(bad.name, '翠屏湾1期', '客户姓名要留着，用户才认得出是哪条');
});

test('读取时归位：getProject 单条读也是数组', function () {
  seed();
  const p = realApp.getProject('P-BAD');
  assert.equal(Array.isArray(p.rooms), true);
  assert.equal(typeof p.construction, 'object', 'construction 要归位成对象');
  assert.equal(Array.isArray(p.construction), false, '字符串施工记录不能留在库里');
});

test('客户档案列表：脏项目照样列出，真实客户不再被顶掉', function () {
  seed();
  const c = historyCtx();
  history.refreshList.call(c);
  assert.deepEqual(c.data.list.map((i) => i.pid).sort(), ['P-BAD', 'P-OK'], '两条都要在列表里');
  const bad = c.data.list.filter((i) => i.pid === 'P-BAD')[0];
  assert.equal(bad.roomCount, 0);
  assert.equal(bad.measureComplete, false, '0 间房不能算量房完成');
  assert.equal(c.data.list.filter((i) => i.pid === 'P-OK')[0].roomCount, 1);
});

test('脏项目删得掉：删除不会因为 rooms 不是数组而中断', function () {
  seed();
  realApp.deleteProject('P-BAD');
  assert.deepEqual(deleteCalls, ['P-BAD']);
  assert.deepEqual(store['project-list'].map((p) => p.pid), ['P-OK'], '存储里要真的删掉');
});

test('归位不伤正常数据：房间、照片、施工记录原样保留', function () {
  seed();
  const list = realApp.migrateProjects();
  const ok = list.filter((p) => p.pid === 'P-OK')[0];
  assert.deepEqual(ok.rooms, GOOD.rooms);
  assert.deepEqual(ok.construction, GOOD.construction);
  assert.equal(ok.updatedAt, GOOD.updatedAt, '归位不能顺手改 updatedAt，否则云端合并会把它当最新');
});
