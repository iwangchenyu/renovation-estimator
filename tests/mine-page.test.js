// 「我的」页：本地存储统计与清理、身份切换、云同步入口。
// 清理未引用照片是不可逆操作，引用漏扫一处就会删掉业主侧或离线还要看的照片，
// 所以这里重点锁 collectUsedPaths 的覆盖面与删除前的二次收集。
const test = require('node:test');
const assert = require('node:assert/strict');

const DIR = 'wxfile://usr';
const store = {};
const toasts = [];
const navs = [];
const sheets = [];
const modals = [];
const calls = [];
const unlinked = [];
let sheetTap = -1;
let modalConfirm = false;
let endOwnerCalls = 0;
let companyPhone = '';

// 假文件系统：name -> 字节数
let files = {};
let dirs = [];
let statShape = 'plain';
let unlinkFail = {};

const fsm = {
  readdir(o) { o.success({ files: Object.keys(files).concat(dirs) }); },
  stat(o) {
    const name = o.path.slice(DIR.length + 1);
    const isDir = dirs.indexOf(name) >= 0;
    const size = files[name] || 0;
    let st;
    if (statShape === 'wrapped') st = { stats: { size: size, isFile: !isDir } };
    else if (statShape === 'mode') st = { size: size, mode: isDir ? 16877 : 33188 };
    else st = { size: size, isFile: () => !isDir, isDirectory: () => isDir };
    o.success(st);
    if (o.complete) o.complete();
  },
  unlink(o) {
    const name = o.filePath.slice(DIR.length + 1);
    if (unlinkFail[name]) {
      if (o.fail) o.fail({ errMsg: 'permission denied' });
    } else {
      delete files[name];
      unlinked.push(o.filePath);
      if (o.success) o.success({});
    }
    if (o.complete) o.complete();
  }
};

global.wx = {
  getStorageSync: (k) => (store[k] === undefined ? '' : JSON.parse(JSON.stringify(store[k]))),
  setStorageSync: (k, v) => { store[k] = JSON.parse(JSON.stringify(v)); },
  removeStorageSync: (k) => { delete store[k]; },
  getStorageInfoSync: () => ({ currentSize: 2048, limitSize: 10240 }),
  getFileSystemManager: () => fsm,
  env: { USER_DATA_PATH: DIR },
  getAccountInfoSync: () => ({ miniProgram: { version: '1.2.0' } }),
  showToast: (o) => { toasts.push((o && o.title) || ''); },
  showModal: (o) => {
    modals.push(o);
    if (o.success) o.success({ confirm: modalConfirm, cancel: !modalConfirm });
  },
  showActionSheet: (o) => {
    sheets.push(o.itemList);
    if (sheetTap >= 0 && o.success) o.success({ tapIndex: sheetTap });
  },
  showLoading() {}, hideLoading() {}, hideToast() {},
  vibrateShort() {},
  navigateTo: (o) => { navs.push(o.url); },
  makePhoneCall: (o) => { calls.push(o.phoneNumber); }
};

let syncOn = true;
let bound = true;
let pushRes = { ok: true };
let pullRes = { ok: true };
const apiPath = require.resolve('../miniprogram/utils/api.js');
require.cache[apiPath] = {
  id: apiPath, filename: apiPath, loaded: true,
  exports: {
    // isSyncOn 是"令牌新鲜 + 用户开着"，syncWanted 只看用户开没开——
    // 令牌到期时两者会分叉，页面用哪个决定了同步还跑不跑
    isSyncOn: () => syncOn && bound,
    syncWanted: () => syncOn,
    isBound: () => bound,
    pushAll: () => { calls.push('push'); return Promise.resolve(pushRes); },
    pullMerge: () => { calls.push('pull'); return Promise.resolve(pullRes); }
  }
};

// 主题只被用来取确认按钮的危险色，换掉以免把主题内部实现拖进来
const themePath = require.resolve('../miniprogram/utils/theme.js');
require.cache[themePath] = {
  id: themePath, filename: themePath, loaded: true,
  exports: { current: () => ({ vars: { '--danger-color': '#C0392B' } }) }
};

let ownerMode = false;
let shareOwner = false;
let localProjects = [];
global.getApp = () => ({
  isOwnerMode: () => ownerMode,
  isShareOwner: () => shareOwner,
  migrateProjects: () => JSON.parse(JSON.stringify(localProjects)),
  getCompany: () => ({ brand: '', company: '', phone: companyPhone }),
  endOwnerSession: () => { endOwnerCalls++; }
});

global.Page = (obj) => { global.__minePage = obj; };
require('../miniprogram/pages/mine/mine.js');
const page = global.__minePage;

function ctx(extra) {
  return Object.assign(Object.create(page), {
    data: Object.assign({}, page.data, extra || {}),
    setData(patch) { Object.assign(this.data, patch); },
    _orphanFiles: []
  });
}

function reset() {
  Object.keys(store).forEach((k) => { delete store[k]; });
  toasts.length = 0; navs.length = 0; sheets.length = 0; modals.length = 0;
  calls.length = 0; unlinked.length = 0;
  sheetTap = -1; modalConfirm = false; endOwnerCalls = 0; companyPhone = '';
  ownerMode = false; shareOwner = false; localProjects = [];
  files = {}; dirs = []; statShape = 'plain'; unlinkFail = {};
  wx.env.USER_DATA_PATH = DIR;
  syncOn = true; bound = true;
  pushRes = { ok: true }; pullRes = { ok: true };
}

const tap = (dataset) => ({ currentTarget: { dataset: dataset } });
const settle = async () => { for (let i = 0; i < 8; i++) await new Promise((r) => setImmediate(r)); };
const p = (name) => DIR + '/' + name;

/* ---------------- 引用收集 ---------------- */

test('清理引用要覆盖量房草稿、业主分享缓存与上云后的本机副本', function () {
  reset();
  localProjects = [{
    pid: 'm1',
    rooms: [{ photos: ['https://cdn/a.jpg'], photoMeta: { 'https://cdn/a.jpg': { local: p('copy-a.jpg') } } }],
    construction: { water: ['https://cdn/w.jpg'] },
    constructionMeta: { water: { 'https://cdn/w.jpg': { local: p('copy-w.jpg') } } }
  }];
  store['measure-draft'] = { rooms: [{ photos: [p('draft.jpg')] }] };
  store['shared-projects'] = [{ pid: 's1', rooms: [{ photos: [p('shared.jpg')] }] }];
  store['shared-project'] = { pid: 's2', construction: { water: [p('one.jpg')] } };

  const used = page.collectUsedPaths.call(ctx());
  [p('copy-a.jpg'), p('copy-w.jpg'), p('draft.jpg'), p('shared.jpg'), p('one.jpg')].forEach((f) => {
    assert.ok(used[f], '漏收 ' + f + ' 就会被当孤儿删掉');
  });
});

test('没有任何引用时返回空表，不把 undefined 当路径', function () {
  reset();
  const used = page.collectUsedPaths.call(ctx());
  assert.deepEqual(Object.keys(used), []);
});

/* ---------------- 存储扫描 ---------------- */

test('只统计图片：导出的 xlsx 与备份 json 不算照片，更不能被清理', function () {
  reset();
  files = { 'keep.jpg': 2048, 'orphan.jpg': 1024, 'report.xlsx': 4096, 'backup.json': 8192 };
  localProjects = [{ pid: 'm1', rooms: [{ photos: [p('keep.jpg')] }] }];
  const c = ctx();
  page.scanStorage.call(c);
  assert.equal(c.data.scanned, true);
  assert.equal(c.data.fileCount, 2);
  assert.equal(c.data.fileText, '3KB');
  assert.equal(c.data.orphanCount, 1);
  assert.equal(c.data.orphanText, '1KB');
  assert.deepEqual(c._orphanFiles.map((f) => f.filePath), [p('orphan.jpg')]);
  assert.equal(c.data.storageText, '2.0MB / 10.0MB');
  assert.equal(c.data.storagePct, 20);
  assert.equal(c.data.storageWarn, false);
});

test('stat 返回结构在基础库之间不一致，包一层或只有 mode 都要认得', function () {
  ['wrapped', 'mode'].forEach((shape) => {
    reset();
    statShape = shape;
    files = { 'a.jpg': 1024, 'b.png': 2048 };
    dirs = ['sub.jpg'];
    const c = ctx();
    page.scanStorage.call(c);
    assert.equal(c.data.fileCount, 2, shape + ' 结构下应认出 2 个文件');
    assert.equal(c.data.fileText, '3KB');
    assert.equal(c.data.orphanCount, 2, '目录不能算成照片');
  });
});

test('缓存用量到 80% 要预警', function () {
  reset();
  wx.getStorageInfoSync = () => ({ currentSize: 8192, limitSize: 10240 });
  const c = ctx();
  page.scanStorage.call(c);
  assert.equal(c.data.storagePct, 80);
  assert.equal(c.data.storageWarn, true);
  wx.getStorageInfoSync = () => ({ currentSize: 2048, limitSize: 10240 });
});

test('文件系统不可用时如实标注，不假装扫过了', function () {
  reset();
  wx.env.USER_DATA_PATH = '';
  files = { 'a.jpg': 1024 };
  const c = ctx();
  page.scanStorage.call(c);
  assert.equal(c.data.scanned, true);
  assert.equal(c.data.fileText, '不可用');
  assert.equal(c.data.fileCount, 0);
  assert.deepEqual(c._orphanFiles, []);
});

test('读目录失败也不卡在「统计中」', function () {
  reset();
  const orig = fsm.readdir;
  fsm.readdir = (o) => { if (o.fail) o.fail({ errMsg: 'fail' }); };
  const c = ctx();
  page.scanStorage.call(c);
  fsm.readdir = orig;
  assert.equal(c.data.scanned, true);
  assert.equal(c.data.fileText, '不可用');
});

/* ---------------- 清理 ---------------- */

test('扫描后新存进草稿的照片不能被删：删除前重新收集引用', function () {
  reset();
  files = { 'late.jpg': 1024 };
  const c = ctx();
  page.scanStorage.call(c);
  assert.equal(c.data.orphanCount, 1);

  // 扫描之后用户才把这张存进草稿
  store['measure-draft'] = { rooms: [{ photos: [p('late.jpg')] }] };
  modalConfirm = true;
  page.cleanOrphan.call(c);
  assert.deepEqual(unlinked, [], '按旧扫描结果删就会误删');
  assert.deepEqual(toasts, ['没有可清理的文件']);
});

test('清理要二次确认，点取消一个都不删', function () {
  reset();
  files = { 'a.jpg': 1024, 'b.jpg': 2048 };
  const c = ctx();
  page.scanStorage.call(c);
  modalConfirm = false;
  page.cleanOrphan.call(c);
  assert.equal(modals.length, 1);
  assert.match(modals[0].content, /2 个/);
  assert.match(modals[0].content, /无法恢复/);
  assert.equal(modals[0].confirmColor, '#C0392B');
  assert.deepEqual(unlinked, []);
  assert.ok(files['a.jpg'] && files['b.jpg']);
});

test('确认后分批删除，删不掉的如实报数', function () {
  reset();
  for (let i = 0; i < 25; i++) files['o' + i + '.jpg'] = 1024;
  unlinkFail = { 'o3.jpg': true };
  const c = ctx();
  page.scanStorage.call(c);
  assert.equal(c.data.orphanCount, 25);
  modalConfirm = true;
  page.cleanOrphan.call(c);
  assert.equal(unlinked.length, 24, '25 个要分两批删完');
  assert.ok(!files['o0.jpg'] && !files['o24.jpg']);
  assert.ok(files['o3.jpg'], '删失败的还留着');
  assert.match(toasts[toasts.length - 1], /已清理 24 个文件/);
  assert.match(toasts[toasts.length - 1], /1 个未删除/);
  assert.equal(c.data.orphanCount, 1, '删完要重扫，剩下的才是真孤儿');
});

test('还没扫完就点清理，只提示稍候，不弹菜单', function () {
  reset();
  const c = ctx({ scanned: false });
  page.cleanStorage.call(c);
  assert.deepEqual(sheets, []);
  assert.deepEqual(toasts, ['正在扫描，请稍候']);
});

test('清理菜单按状态生成：没有孤儿就不出现清理项', function () {
  reset();
  page.cleanStorage.call(ctx({ scanned: true, orphanCount: 0, syncBound: true }));
  assert.deepEqual(sheets[0], ['已开启云同步，去备份', '存储说明']);

  page.cleanStorage.call(ctx({ scanned: true, orphanCount: 3, orphanText: '3KB', syncBound: false }));
  assert.equal(sheets[1][0], '清理未引用照片（3个 · 3KB）');
  assert.equal(sheets[1][1], '开启云同步，避免照片丢失');
});

/* ---------------- 身份 ---------------- */

test('分享会话里的业主不能改身份，也不能结束业主会话', function () {
  reset();
  shareOwner = true;
  ownerMode = true;
  store['user-role'] = 'owner';
  const c = ctx({ role: 'owner' });
  page.setRole.call(c, tap({ r: 'company' }));
  assert.equal(store['user-role'], 'owner', '一旦写入 company，客户就拿到整套师傅视图');
  assert.equal(endOwnerCalls, 0);
  assert.equal(c.data.role, 'owner');
  assert.deepEqual(toasts, ['业主视图仅可查看']);
});

test('切回师傅身份要清掉分享会话，切到业主不清', function () {
  reset();
  store['user-role'] = 'owner';
  const c = ctx({ role: 'owner' });
  page.setRole.call(c, tap({ r: 'company' }));
  assert.equal(store['user-role'], 'company');
  assert.equal(endOwnerCalls, 1, '不清会话全局守卫仍按业主拦所有编辑页');
  assert.equal(c.data.role, 'company');
  assert.ok(c.data.quick.length > 0);

  page.setRole.call(c, tap({ r: 'owner' }));
  assert.equal(store['user-role'], 'owner');
  assert.equal(endOwnerCalls, 1);
  assert.equal(c.data.role, 'owner');
});

test('业主视图不展示本机统计，也不扫本机文件', function () {
  reset();
  ownerMode = true;
  shareOwner = true;
  store['user-role'] = 'company';
  localProjects = [{ pid: 'm1', rooms: [{ photos: [p('a.jpg')] }] }];
  files = { 'a.jpg': 1024 };
  const c = ctx();
  page.onShow.call(c);
  assert.equal(c.data.role, 'owner', '实际是业主会话就要如实显示');
  assert.equal(c.data.shareOwner, true);
  assert.equal(c.data.projectCount, 0);
  assert.equal(c.data.scanned, false, '业主视图不该扫师傅本机的文件');
});

test('师傅视图统计：竣工工地不再算在施工地', function () {
  reset();
  localProjects = [
    { pid: 'a', construction: { water: [p('w.jpg')] } },
    { pid: 'b', construction: { finish: [p('f.jpg')] } },
    { pid: 'c', construction: {} },
    { pid: 'd', construction: { water: [p('w2.jpg')] }, constructionState: { finish: { done: true } } }
  ];
  const c = ctx();
  page.onShow.call(c);
  assert.equal(c.data.projectCount, 4);
  assert.equal(c.data.photoCount, 3);
  assert.equal(c.data.siteCount, 1, '只有 a 还在施工');
  assert.equal(c.data.role, 'company');
});

/* ---------------- 云同步与联系 ---------------- */

// 「我的 · 云端同步」是 app.js 两处提示语指向的唯一路径（换微信后重新开启、
// 关闭同步）。它当场自己跑一遍同步，用户就永远进不到开启/关闭的页面，
// 提示语等于把人送去一个没有答案的地方。开启、关闭、立即同步统一只在同步页做。
test('云端同步那格一律进同步页，开启与关闭都够得着', function () {
  reset();
  page.goSync.call(ctx());
  assert.deepEqual(navs, ['/pages/sync/sync']);
  assert.deepEqual(calls, [], '本页不再自己实现一遍同步');

  reset();
  syncOn = false;
  page.goSync.call(ctx());
  assert.deepEqual(navs, ['/pages/sync/sync']);
  assert.deepEqual(calls, []);
});

test('令牌过期也照样进同步页：那里按开关显示立即同步', function () {
  reset();
  bound = false;   // 令牌到期，但用户从没关过同步
  syncOn = true;
  page.goSync.call(ctx());
  assert.deepEqual(navs, ['/pages/sync/sync']);
  assert.deepEqual(calls, [], '续期与推拉都交给同步页');
});

test('清理面板里的云同步项也走同一条路', function () {
  reset();
  files = {}; dirs = [];
  const c = ctx({ scanned: true, syncBound: true, orphanCount: 0 });
  sheetTap = 0;   // 无孤儿文件时第一项就是「已开启云同步，去备份」
  page.cleanStorage.call(c);
  assert.match(sheets[0][0], /云同步/);
  assert.deepEqual(navs, ['/pages/sync/sync']);
});

test('云同步那格如实显示未开启 / 已关闭 / 上次同步时间', function () {
  reset();
  const desc = () => {
    const items = page.quickItems.call(ctx(), 'company').items;
    return items.filter((it) => it.key === 'cloudSync')[0].desc;
  };
  // 文案只看用户开没开：令牌过期时同步会自动续期，说「未登录」会让人以为要重新登录
  bound = false; syncOn = false;
  assert.equal(desc(), '未开启 · 去设置');
  bound = true; syncOn = false;
  assert.equal(desc(), '已关闭 · 去设置');
  syncOn = true;
  assert.equal(desc(), '跨设备备份');
  store['last-sync'] = '11-13 09:00';
  assert.equal(desc(), '11-13 09:00');
  bound = false;
  assert.equal(desc(), '11-13 09:00', '令牌到期不该把开着的功能显示成未登录');
});

test('自动同步没完成时，文案要把问题露出来而不是继续报上次时间', function () {
  reset();
  store['last-sync'] = '11-13 09:00';
  store['sync-problem'] = { t: Date.now(), m: '服务器忙' };
  const items = page.quickItems.call(ctx(), 'company').items;
  const desc = items.filter((it) => it.key === 'cloudSync')[0].desc;
  assert.match(desc, /上次同步没完成/);
});

test('同步已关闭时不再用旧失败记录 nag 用户', function () {
  reset();
  syncOn = false;
  store['sync-problem'] = { t: Date.now(), m: '服务器忙' };
  const items = page.quickItems.call(ctx(), 'company').items;
  const desc = items.filter((it) => it.key === 'cloudSync')[0].desc;
  assert.equal(desc, '已关闭 · 去设置');
});

test('没设电话时提示去公司信息，不拨空号', function () {
  reset();
  page.callPhone.call(ctx());
  assert.deepEqual(calls, []);
  assert.deepEqual(toasts, ['请先在公司信息中设置电话']);

  companyPhone = '13800000000';
  page.callPhone.call(ctx());
  assert.deepEqual(calls, ['13800000000']);
});

test('转发卡片不带本机项目 id 与令牌', function () {
  reset();
  const card = page.onShareAppMessage.call(ctx());
  assert.equal(card.path, '/pages/index/index');
  assert.ok(card.imageUrl);
});
