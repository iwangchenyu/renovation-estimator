// 施工留档保存：别的设备同步进来的照片不能被页面旧快照覆盖掉；
// 同一张本地照片在补传落地前不得重复上传。
const test = require('node:test');
const assert = require('node:assert/strict');

const store = {};
// 删除/清空都走确认弹窗，测试里按需自动确认，默认不弹窗
let modalConfirm = false;
global.wx = {
  getStorageSync: (k) => (store[k] === undefined ? '' : store[k]),
  setStorageSync: (k, v) => { store[k] = v; },
  removeStorageSync: (k) => { delete store[k]; },
  getSystemInfoSync: () => ({ windowWidth: 375, screenHeight: 667, pixelRatio: 2, SDKVersion: '3.0.0' }),
  getAppBaseInfo: () => ({ SDKVersion: '3.0.0' }),
  getWindowInfo: () => ({ windowWidth: 375, screenHeight: 667, pixelRatio: 2 }),
  getDeviceInfo: () => ({ brand: 'dev', model: 'dev' }),
  showToast() {}, showModal(o) { if (o && o.success) o.success({ confirm: modalConfirm, cancel: !modalConfirm }); },
  showLoading() {}, hideLoading() {}, hideToast() {},
  previewImage() {}, vibrateShort() {}, navigateTo() {}, switchTab() {},
  getSetting(o) { o.success({ authSetting: {} }); },
  getSavedFileList(o) { o.success({ fileList: [] }); },
  getFileSystemManager: () => ({ accessSync() {}, unlink() {}, copyFile() {}, readFile() {}, stat() {} }),
  downloadFile: () => ({ onHeadersReceive() {}, abort() {} })
};

// 页面里的上传/同步都走 api，换成计数桩
const apiPath = require.resolve('../miniprogram/utils/api.js');
let uploads = [];
let uploadImpl = () => Promise.resolve('https://cdn/x.jpg');
let sharedImpl = () => Promise.resolve({ pid: 'p1' });
require.cache[apiPath] = {
  id: apiPath, filename: apiPath, loaded: true,
  exports: {
    isSyncOn: () => true,
    syncWanted: () => true,
    uploadPhoto: (path, pid, key) => { uploads.push(path); return uploadImpl(path, pid, key); },
    getSharedProject: (token) => sharedImpl(token),
    getToken: () => 'T1'
  }
};

global.Page = (obj) => { global.__page = obj; };
global.getApp = () => ({
  getCompany: () => ({ brand: '', phone: '' }),
  getProject: (pid) => (projects[pid] ? JSON.parse(JSON.stringify(projects[pid])) : null),
  saveProject: (p) => { projects[p.pid] = JSON.parse(JSON.stringify(p)); return true; },
  setCurrentProject() {},
  themePageStyle: () => ''
});

let projects = {};

require('../miniprogram/pages/construction/construction.js');
const page = global.__page;

function node(key, photos, meta) {
  return { key, name: key + '阶段', photos: photos.slice(), photoMeta: meta || {}, items: [] };
}

function ctx(nodes, extra) {
  return Object.assign(Object.create(page), {
    data: Object.assign({ pid: 'p1', shared: false, p: {}, nodes: nodes }, extra || {}),
    setData(patch) { Object.assign(this.data, patch); },
    refreshStats() {},
    markDirty() {}
  });
}

const flush = () => new Promise((r) => setImmediate(r));

// 走真实加载路径：applyProject 会填节点并记下「本页见过的路径」，
// 存档时正是靠它区分本机移除与云端新增。直接手搓 nodes 会绕过这层。
// 必须传副本：真实 getProject 返回的是反序列化出来的独立对象，
// 若把 projects 里的对象直接喂进去，节点数组会和「存储」共用引用，
// 删除时顺手改掉了存储，测试就自己把 bug 掩盖了。
const clone = (o) => JSON.parse(JSON.stringify(o));

function loadedCtx(p, extra) {
  const template = page.data.nodes.map((n) => ({
    key: n.key, name: n.name, photos: [], photoMeta: {}, items: []
  }));
  const c = ctx(template, extra);
  page.applyProject.call(c, clone(p), p.pid);
  return c;
}

function projectWith(photos, meta) {
  return {
    pid: 'p1',
    construction: { water: photos.slice() },
    constructionMeta: { water: Object.assign({}, meta || {}) }
  };
}

test('保存时把云端新增的照片并进落盘数据，不丢别的设备的图', function () {
  projects = {
    p1: {
      pid: 'p1',
      construction: { water: ['https://cdn/a.jpg', 'https://cdn/from-other-phone.jpg'] },
      constructionMeta: { water: { 'https://cdn/from-other-phone.jpg': { at: 111 } } }
    }
  };
  // 页面快照是进页时拍的，只有 a.jpg
  const c = ctx([node('water', ['https://cdn/a.jpg'])]);

  page.saveConstruction.call(c);

  assert.deepEqual(projects.p1.construction.water,
    ['https://cdn/a.jpg', 'https://cdn/from-other-phone.jpg']);
  assert.equal(projects.p1.constructionMeta.water['https://cdn/from-other-phone.jpg'].at, 111,
    '云端那份的元数据要一起带过来');
});

test('页面自己新加的排在前面，云端多出来的补在后面', function () {
  projects = { p1: { pid: 'p1', construction: { water: ['https://cdn/old.jpg'] } } };
  const c = ctx([node('water', ['https://cdn/mine.jpg'])]);

  page.saveConstruction.call(c);

  assert.deepEqual(projects.p1.construction.water, ['https://cdn/mine.jpg', 'https://cdn/old.jpg']);
});

test('同一张照片补传未落地时不重复上传', async function () {
  uploads = [];
  let release;
  const gate = new Promise((r) => { release = r; });
  uploadImpl = () => gate;

  const c = ctx([node('water', ['wxfile://a.jpg'])]);
  page.retryPendingUploads.call(c);
  page.retryPendingUploads.call(c);   // 再次 onShow：上一轮还没回来
  await flush();
  assert.equal(uploads.length, 1, '第二次应被 in-flight 挡住');

  release('https://cdn/a.jpg');
  await flush();
  await flush();

  uploads = [];
  uploadImpl = () => Promise.resolve('https://cdn/b.jpg');
  page.retryPendingUploads.call(c);
  await flush();
  assert.equal(uploads.length, 0, '已换成云端 URL 的照片不该再传');
});

test('手动上传途中的照片，补传要跳过它', async function () {
  uploads = [];
  let release;
  const gate = new Promise((r) => { release = r; });
  uploadImpl = () => gate;

  const c = ctx([node('water', ['wxfile://c.jpg'], { 'wxfile://c.jpg': { pending: true } })]);
  page.uploadToCloud.call(c, 'water', 'wxfile://c.jpg');
  await flush();
  assert.deepEqual(uploads, ['wxfile://c.jpg']);

  page.retryPendingUploads.call(c);
  await flush();
  assert.equal(uploads.length, 1, '同一路径不能同时传两次');

  release('https://cdn/c.jpg');
  await flush();
});

// 以下三条走真实入口。此前只断言合并语义，没走删除/换路径，
// 结果「并回云端新增」把本机刚删掉的照片当成别人新加的补了回来。
test('删照片：落盘不复活，meta 不留孤儿键', function () {
  modalConfirm = true;
  const KEEP = 'https://cdn/keep.jpg';
  const DEL = 'https://cdn/delete-me.jpg';
  projects = {
    p1: projectWith([KEEP, DEL], {
      [KEEP]: { at: 1 },
      [DEL]: { at: 2, local: 'wxfile://local-copy.jpg' }
    })
  };
  const c = loadedCtx(projects.p1, { isOwner: false });

  page.delPhoto.call(c, { currentTarget: { dataset: { key: 'water', url: DEL } } });

  assert.deepEqual(c.data.nodes.find((n) => n.key === 'water').photos, [KEEP],
    '页面上应只剩保留的那张');
  assert.deepEqual(projects.p1.construction.water, [KEEP],
    '落盘不能把刚删的照片补回来');
  assert.deepEqual(Object.keys(projects.p1.constructionMeta.water), [KEEP],
    '被删照片的 meta 也不能留孤儿键');
  modalConfirm = false;
});

test('上传成功换 URL：不留下重复的本地路径', function () {
  const LOCAL = 'wxfile://tmp_abc.jpg';
  const URL = 'https://cdn/new.jpg';
  projects = { p1: projectWith([LOCAL], { [LOCAL]: { at: 1 } }) };
  const c = loadedCtx(projects.p1);

  page.replacePhotoUrl.call(c, 'water', LOCAL, URL);

  assert.deepEqual(projects.p1.construction.water, [URL],
    '本地路径已被云端 URL 取代，不能再并回一份变成两张');
  assert.deepEqual(Object.keys(projects.p1.constructionMeta.water), [URL]);
});

test('换水印改路径：旧路径不复活', function () {
  const photoConfirm = require('../miniprogram/utils/photo-confirm.js');
  const OLD = 'wxfile://old-mark.jpg';
  const NEXT = 'wxfile://new-mark.jpg';
  projects = { p1: projectWith([OLD], { [OLD]: { at: 1 } }) };
  const c = loadedCtx(projects.p1);
  const target = c.data.nodes.find((n) => n.key === 'water');

  // 页面换样式时就是这么调的
  photoConfirm.swapPath(target.photos, target.photoMeta, OLD, NEXT);
  c.setData({ nodes: c.data.nodes });
  page.saveConstruction.call(c);

  assert.deepEqual(projects.p1.construction.water, [NEXT]);
  assert.deepEqual(Object.keys(projects.p1.constructionMeta.water), [NEXT]);
});

test('修完之后，页面停留期间云端新增的照片仍然并回', function () {
  const MINE = 'https://cdn/mine.jpg';
  const OTHER = 'https://cdn/from-other-phone.jpg';
  projects = { p1: projectWith([MINE, OTHER], { [OTHER]: { at: 111 } }) };
  // 进页时只看到自己那张，另一张是停留期间云端合进来的
  const c = loadedCtx(projectWith([MINE]));
  c.data.p = projects.p1;

  page.saveConstruction.call(c);

  assert.deepEqual(projects.p1.construction.water, [MINE, OTHER]);
  assert.equal(projects.p1.constructionMeta.water[OTHER].at, 111);
});

// 云端合进来的照片只写回存储、不落到页面：本页看不见也删不掉，
// 清空节点重进又冒出来。合进来的同时要记成「本页见过」，否则刚删就被补回。
test('云端合进来的照片要落到页面上，能看见也能删', function () {
  const MINE = 'https://cdn/mine.jpg';
  const OTHER = 'https://cdn/from-other-phone.jpg';
  projects = { p1: projectWith([MINE, OTHER], { [OTHER]: { at: 111 } }) };
  const c = loadedCtx(projectWith([MINE]));
  c.data.p = projects.p1;

  page.saveConstruction.call(c);

  const water = c.data.nodes.find((n) => n.key === 'water');
  assert.deepEqual(water.photos, [MINE, OTHER], '合进来的照片要出现在页面上');
  assert.equal(water.photoMeta[OTHER].at, 111, '元数据也要跟着落到页面');
  assert.equal(c.data.p.construction.water.length, 2);
});

test('合进来之后立刻删掉，不会被下一次保存补回', function () {
  const MINE = 'https://cdn/mine.jpg';
  const OTHER = 'https://cdn/from-other-phone.jpg';
  projects = { p1: projectWith([MINE, OTHER]) };
  const c = loadedCtx(projectWith([MINE]));
  c.data.p = projects.p1;
  page.saveConstruction.call(c);

  modalConfirm = true;
  page.delPhoto.call(c, { currentTarget: { dataset: { key: 'water', url: OTHER } } });
  modalConfirm = false;

  assert.deepEqual(projects.p1.construction.water, [MINE], '本机删掉的就是删掉了');
  assert.deepEqual(c.data.nodes.find((n) => n.key === 'water').photos, [MINE]);

  page.saveConstruction.call(c);
  assert.deepEqual(projects.p1.construction.water, [MINE], '再存一次也不能复活');
});

// 从「我的工地」二次进入时可能没带上令牌。原来 onShow 两个分支都要求
// shareToken 非空，空令牌时既不加载也不刷新，业主永远停在进页那一刻的旧进度。
test('分享页空令牌：onShow 按项目补回令牌并刷新', function () {
  store['shared-token-map'] = [{ pid: 'p1', token: 'tk-1' }];
  const loaded = [];
  const c = ctx([], { shared: true, shareToken: '', loading: false });
  c.loadShared = (tk) => { loaded.push(tk); };

  page.onShow.call(c);

  assert.deepEqual(loaded, ['tk-1'], '空令牌要按项目补回来再刷新');
  assert.equal(c.data.shareToken, 'tk-1');
  delete store['shared-token-map'];
});

test('分享页正在加载时不重复发起，被撤销后不再自动重试', function () {
  store['shared-token-map'] = [{ pid: 'p1', token: 'tk-1' }];
  const loaded = [];
  const c = ctx([], { shared: true, shareToken: '', loading: true });
  c.loadShared = (tk) => { loaded.push(tk); };
  page.onShow.call(c);
  assert.deepEqual(loaded, [], '上一轮还没回来');

  c.data.loading = false;
  c.data.shareRevoked = true;
  page.onShow.call(c);
  assert.deepEqual(loaded, [], '已撤销的不再重试，重试只会再拿一次 401');
  delete store['shared-token-map'];
});

test('换项目后重新起算，上一个项目的删除意图不能挡住新项目的云端新增', function () {
  const A = 'https://cdn/a.jpg';
  projects = {
    p1: projectWith([A]),
    p2: { pid: 'p2', construction: { water: [] }, constructionMeta: { water: {} } }
  };
  const c = loadedCtx(projects.p1);
  modalConfirm = true;
  page.delPhoto.call(c, { currentTarget: { dataset: { key: 'water', url: A } } });
  assert.deepEqual(projects.p1.construction.water, []);
  modalConfirm = false;

  // 切到 p2（空项目）。停留期间云端给 p2 合进了同一路径的照片——
  // 对 p2 来说这是新照片，不能因为 p1 删过它就丢掉。
  page.applyProject.call(c, clone(projects.p2), 'p2');
  projects.p2.construction.water = [A];
  page.saveConstruction.call(c);
  assert.deepEqual(projects.p2.construction.water, [A],
    'p1 的删除意图不能跨项目生效');
});

// 400 = 项目已被师傅删掉（get_share 只有这一条 400 分支）。
// 原来只认 401，400 会走下面的缓存兜底，业主照样看得到已删工地的全部照片。
test('项目被师傅删掉：施工页不拿旧缓存顶上，本机快照一起清', async function () {
  store['shared-share-token'] = 'tk-1';
  store['shared-share-pid'] = 'p1';
  store['shared-project'] = { pid: 'p1', construction: { water: ['https://cdn/old.jpg'] } };
  store['shared-projects'] = [{ pid: 'p1', name: '客户家' }];
  store['shared-token-map'] = [{ pid: 'p1', token: 'tk-1' }];
  const e = new Error('分享的项目已不存在');
  e.code = 'share-400';
  sharedImpl = () => Promise.reject(e);

  const c = ctx([], { shared: true, isOwner: true, shareToken: 'tk-1' });
  page.loadShared.call(c, 'tk-1');
  await flush();

  assert.equal(c.data.shareRevoked, true);
  assert.match(c.data.loadError, /已被师傅删除/);
  assert.equal(c.data.p, null, '页面上不能再挂着旧进度');
  assert.equal(c.data.offlineCached, false);
  assert.deepEqual(store['shared-projects'], [], '业主可见列表里那条也要清掉');
  assert.equal(store['shared-project'], undefined);
  assert.deepEqual(store['shared-token-map'], []);

  sharedImpl = () => Promise.resolve({ pid: 'p1' });
});

// 项目页靠 shared=1 回落到分享缓存。施工页原来只在 this.data.shared 为真时才带，
// 而业主从「我的工地」进来、缓存单槽对不上时 shared 正是 false。
test('业主从施工页点进项目详情，链接必须带 shared=1', function () {
  const navs = [];
  const orig = wx.navigateTo;
  wx.navigateTo = (o) => { navs.push(o.url); };
  const c = ctx([], { isOwner: true, shared: false });
  page.goProject.call(c);
  wx.navigateTo = orig;

  assert.equal(navs.length, 1);
  assert.match(navs[0], /view=owner/);
  assert.match(navs[0], /shared=1/, '少了它项目页读不到分享缓存，会显示「项目不存在」');
});
