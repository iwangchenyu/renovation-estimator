// 批七 P2 回归：朋友圈单页模式的工具入口、项目分享标题脱敏、
// 材料草稿按项目分槽与输入上限、明细改价封顶与折叠态保持、
// 工地封面与量房导出图片的本地副本回退。
const test = require('node:test');
const assert = require('node:assert/strict');

const store = {};
const log = { toasts: [], navs: [], modal: null };
let launchScene = 1089;

global.wx = {
  getStorageSync: (k) => (store[k] === undefined ? '' : store[k]),
  setStorageSync: (k, v) => { store[k] = JSON.parse(JSON.stringify(v)); },
  removeStorageSync: (k) => { delete store[k]; },
  getLaunchOptionsSync: () => ({ scene: launchScene }),
  vibrateShort() {},
  showToast: (o) => { log.toasts.push(o && o.title); },
  showLoading() {}, hideLoading() {}, stopPullDownRefresh() {},
  showModal: (o) => { log.modal = o; },
  navigateTo: (o) => { log.navs.push(o.url); },
  getImageInfo: (o) => { if (o.success) o.success({ path: o.src, width: 100, height: 100 }); },
  createCanvasContext: () => ({}),
  getSystemInfoSync: () => ({ windowWidth: 390 }),
  getNetworkType: (o) => { if (o && o.success) o.success({ networkType: 'wifi' }); },
  onNetworkStatusChange() {}, offNetworkStatusChange() {}, onWindowResize() {}, offWindowResize() {},
  getFileSystemManager: () => ({ unlink() {}, readFile() {}, writeFile() {}, accessSync: () => true, statSync: () => ({ size: 0 }) }),
  request() {}, setNavigationBarColor() {}, pageScrollTo() {}, navigateBack() {}, switchTab() {},
  setClipboardData() {}, saveImageToPhotosAlbum() {}, canvasToTempFilePath() {},
  showActionSheet() {}, chooseImage() {}, previewImage() {}, chooseMedia() {},
  getSavedFileList() {}, removeSavedFile() {}, getSetting() {}, authorize() {},
  showShareMenu() {}, hideShareMenu() {}, getUpdateManager: () => ({ onUpdateReady() {}, applyUpdate() {} }),
  locationToast() {}, env: { USER_DATA_PATH: '/tmp/userdata' }
};

// 页面里的 api 都是调用时才 require，这里换成可控桩，避免测试碰网络
const apiPath = require.resolve('../miniprogram/utils/api.js');
let apiSyncOn = false;
let uploadCalls = [];
let uploadImpl = () => Promise.resolve('');
let pushedMap = {};
let sharedImpl = () => Promise.resolve({ pid: 'p1' });
require.cache[apiPath] = {
  id: apiPath, filename: apiPath, loaded: true,
  exports: {
    BASE: 'https://app.mqs.net/api.php',
    isSyncOn: () => apiSyncOn,
    syncWanted: () => apiSyncOn,
    getToken: () => '',
    pushedAt: (pid) => pushedMap[pid] || 0,
    getSharedProject: (token) => sharedImpl(token),
    createShare: () => Promise.resolve({}),
    uploadPhoto: (p, pid, node) => { uploadCalls.push(p); return uploadImpl(p, pid, node); }
  }
};

const appState = { projects: {}, owner: false, company: { brand: '暮云装饰', phone: '029-88886666' } };
function clone(v) { return v == null ? v : JSON.parse(JSON.stringify(v)); }
// 跨页传值用 app.js 的真实实现，别在测试里另写一份，否则测的是桩不是代码
let realApp = null;
let pidSeq = 0;
global.getApp = () => ({
  guardOwnerPage: () => false,
  isOwnerMode: () => appState.owner,
  getCompany: () => appState.company,
  migrateProjects: () => Object.keys(appState.projects).map((k) => clone(appState.projects[k])),
  getProject: (pid) => clone(appState.projects[pid] || null),
  saveProject: (p) => { appState.projects[p.pid] = clone(p); return true; },
  setCurrentProject() {}, getCurrentProjectId: () => '',
  setHandoff: (k, v, pid) => realApp.setHandoff(k, v, pid),
  takeHandoff: (k, pid) => realApp.takeHandoff(k, pid),
  clearHandoff: (k) => realApp.clearHandoff(k),
  newPid: () => 'pNew' + (++pidSeq),
  getUserRole: () => 'master', isPrivacyAgreed: () => true
});

global.Page = (obj) => { global.__p = obj; };
require('../miniprogram/pages/measure/measure.js');
const measure = global.__p;
require('../miniprogram/pages/quote/quote.js');
const quote = global.__p;
require('../miniprogram/pages/sites/sites.js');
const sites = global.__p;
require('../miniprogram/pages/material/material.js');
const material = global.__p;
require('../miniprogram/pages/index/index.js');
const index = global.__p;
require('../miniprogram/pages/project/project.js');
const project = global.__p;

// app.js 末尾会包一层全局 Page 注入主题；页面已经注册完了，这里只要它的方法本体。
// 放在页面 require 之后，避免把 onLoad 换成主题包装版影响上面的用例。
global.App = (o) => { realApp = o; };
require('../miniprogram/app.js');
global.Page = (obj) => { global.__p = obj; };

const photoUtil = require('../miniprogram/utils/photo.js');

// 支持 'list[0].coverSrc' 这类路径写入，贴近真实 setData
function pathSetData(patch) {
  Object.keys(patch).forEach((key) => {
    const m = /^([^[]+)\[(\d+)\](.*)$/.exec(key);
    if (!m) { this.data[key] = patch[key]; return; }
    this.data[m[1]][Number(m[2])][m[3].slice(1)] = patch[key];
  });
}

// 网络状态走 photo.js 的真实入口：initNetworkWatch 读 getNetworkType
function setNet(networkType) {
  global.wx.getNetworkType = (o) => { if (o.success) o.success({ networkType }); };
  photoUtil.initNetworkWatch();
}

function resetLog() {
  log.toasts.length = 0;
  log.navs.length = 0;
  log.modal = null;
}

// ===== 朋友圈单页模式（scene 1154）=====

test('朋友圈预览：工具入口与项目卡不跳转，只给一句能照做的提示', function () {
  resetLog();
  launchScene = 1154;
  const c = {
    data: { activePid: 'p1' },
    setData() {},
    toolUrl: index.toolUrl,
    timelineBlocked: index.timelineBlocked
  };
  index.goQuote.call(c);
  index.goMaterial.call(c);
  index.goMeasure.call(c);
  index.goAbout.call(c);
  index.openActive.call(c);
  assert.deepEqual(log.navs, [], '单页模式不能 navigateTo');
  assert.equal(log.toasts.length, 5, '每个入口都要说明为什么没反应');
  assert.ok(log.toasts.every((t) => /朋友圈预览/.test(t)));

  resetLog();
  launchScene = 1089;
  index.goQuote.call(c);
  index.openActive.call(c);
  assert.deepEqual(log.navs, ['/pages/quote/quote?pid=p1', '/pages/project/project?pid=p1']);
  assert.deepEqual(log.toasts, []);
});

// ===== 分享标题脱敏 =====

test('项目分享标题只有品牌，不带客户称呼与地址', function () {
  apiSyncOn = true;
  const c = {
    data: {
      company: { brand: '暮云装饰' },
      pid: 'p1', shareToken: 'tk9', isOwner: false, shared: false,
      name: '张先生', addr: '曲江池壹号 3 单元 1801', phone: '138 0000 1111'
    },
    sharePath: project.sharePath
  };
  const r = project.onShareAppMessage.call(c);
  assert.equal(r.title, '暮云装饰 · 你的量房报价与装修方案');
  assert.doesNotMatch(r.title, /张先生|先生|曲江|1801|138/, '标题会出现在聊天列表与朋友圈');
  assert.ok(r.path.indexOf('tk9') >= 0, '业主 own 分享走令牌链接');

  // 未开启云同步：仍不暴露客户称呼，只提示先开同步
  apiSyncOn = false;
  resetLog();
  const r2 = project.onShareAppMessage.call(c);
  assert.doesNotMatch(r2.title, /张先生|曲江/);
  assert.equal(r2.path, '/pages/index/index');
  assert.ok(log.toasts.some((t) => /云同步/.test(t)));
  apiSyncOn = false;
});

// ===== 材料草稿按项目分槽 =====

function matCtx(data) {
  return {
    data: Object.assign(clone(material.data), data),
    setData(patch) { Object.assign(this.data, patch); },
    applyHandoff: () => false,
    syncLayFromProject: () => false,
    prefillFromProject: () => false,
    fillDetailFromProject: () => false,
    applyParam() {},
    scheduleDraft() {},
    saveDraft: material.saveDraft
  };
}

function clearDrafts() {
  Object.keys(store).forEach((k) => { delete store[k]; });
}

test('材料草稿按项目分槽：改完 A 再改 B，回到 A 手改的面积还在', function () {
  clearDrafts();
  // 带 pid 进来先要能在项目列表里查到，查不到会被「项目不存在」兜底挡在表单外面
  appState.projects.pA = { pid: 'pA', rooms: [] };
  appState.projects.pB = { pid: 'pB', rooms: [] };
  matCtx({ pid: 'pA', area: 66, hasDetail: true, detailAreas: { kitchen: '12.5' } }).saveDraft();
  matCtx({ pid: 'pB', area: 88 }).saveDraft();
  assert.equal(store['material-state:pA'].area, 66);
  assert.equal(store['material-state:pB'].area, 88);
  assert.equal(store['material-state'], undefined, '不再写所有项目共用的单槽');

  const a = matCtx({});
  material.onLoad.call(a, { pid: 'pA' });
  assert.equal(a.data.pid, 'pA');
  assert.equal(a.data.area, 66, 'A 的草稿不能被 B 顶掉');
  assert.deepEqual(a.data.detailAreas, { kitchen: '12.5' });

  const b = matCtx({});
  material.onLoad.call(b, { pid: 'pB' });
  assert.equal(b.data.area, 88);

  // 无 pid 的新单不受项目草稿影响
  const fresh = matCtx({});
  material.onLoad.call(fresh, {});
  assert.equal(fresh.data.area, 80);
});

test('旧版单槽草稿只认 pid 对得上的那一份', function () {
  clearDrafts();
  appState.projects.pA = { pid: 'pA', rooms: [] };
  appState.projects.pB = { pid: 'pB', rooms: [] };
  store['material-state'] = { draftV: 3, pid: 'pA', area: 55 };
  const a = matCtx({});
  material.onLoad.call(a, { pid: 'pA' });
  assert.equal(a.data.area, 55);

  const b = matCtx({});
  material.onLoad.call(b, { pid: 'pB' });
  assert.equal(b.data.area, 80, '旧单槽属于 A，不能灌进 B');
});

test('面积输入与步进都夹在 1000㎡ 内，空输入仍留空等校验', function () {
  const c = matCtx({ area: '99999', lf: 1000, lw: 1000, detailAreas: { kitchen: '12345' } });
  material.onAreaBlur.call(c);
  assert.equal(c.data.area, 1000);
  c.data.area = 999.5;
  material.incArea.call(c);
  assert.equal(c.data.area, 1000);
  material.incLf.call(c);
  material.incLw.call(c);
  assert.equal(c.data.lf, 1000);
  assert.equal(c.data.lw, 1000);
  material.onDetailAreaBlur.call(c, { currentTarget: { dataset: { k: 'kitchen' } } });
  assert.equal(c.data.detailAreas.kitchen, 1000);
  c.data.area = '';
  material.onAreaBlur.call(c);
  assert.equal(c.data.area, '', '清空不该被写成 0');
});

// ===== 材料测算的墙面口径 =====

function calcCtx(data) {
  return {
    data: Object.assign(clone(material.data), data),
    setData(patch) { Object.assign(this.data, patch); },
    tileRow: material.tileRow,
    paintCans: material.paintCans,
    seamRow: material.seamRow,
    groutRow: material.groutRow,
    jointRow: material.jointRow,
    archiveMaterial() {}
  };
}

function rowOf(c, name) {
  const all = c.data.groups.reduce((acc, g) => acc.concat(g.items), []);
  return all.filter((r) => r.name === name)[0] || null;
}

test('厨卫墙面按 2.4m 展开：与量房、报价、服务端同口径', function () {
  clearDrafts();
  // 建面 100㎡ → 厨 10㎡、卫 6㎡；墙展开 (10+6)×2.4＝38.4㎡
  // 防水 kg＝(地面16 + 38.4×0.12)×1.8×2＝74.19 → 74kg（按 2.5 会得到 75kg）
  const c = calcCtx({ mode: 'whole', hasDetail: false, area: 100, bathCount: 1 });
  material.calc.call(c);
  assert.ok(rowOf(c, '厨卫墙砖'), '厨卫墙砖要单列');
  assert.equal(rowOf(c, '厨卫防水').num, '74kg');

  // 建面 200㎡ → 墙展开 76.8㎡，防水 (32+9.216)×3.6＝148.38 → 148kg（2.5 会得到 150kg）
  const big = calcCtx({ mode: 'whole', hasDetail: false, area: 200, bathCount: 1 });
  material.calc.call(big);
  assert.equal(rowOf(big, '厨卫防水').num, '148kg');
});

// ===== 报价明细：改价上限与折叠态 =====

test('明细改价单项封顶 100 万：超了先核对位数，不写界面也不重算', function () {
  const row = { n: '厨房·墙面贴瓷砖', v: '约1858元', l: 1858, h: 1858, g: 'work' };
  let recalcCalls = 0;
  const c = {
    data: { detailGroups: { list: [{ key: 'wall', rows: [row] }] } },
    recalcDetail() { recalcCalls += 1; }
  };
  const args = { currentTarget: { dataset: { gi: 0, i: 0 } } };

  resetLog();
  quote.editDetail.call(c, args);
  log.modal.success({ confirm: true, content: '12000000' });
  assert.equal(row.l, 1858, '多敲一个 0 不能当成报价');
  assert.equal(recalcCalls, 0);
  assert.ok(log.toasts.some((t) => /100 万/.test(t)));

  resetLog();
  quote.editDetail.call(c, args);
  log.modal.success({ confirm: true, content: '1.2万' });
  assert.equal(row.l, 12000, '屏幕显示“约1.2万”，照着输也要认');
  assert.equal(row.adjusted, true);
  assert.equal(recalcCalls, 1);
});

test('改价后重算保留分组折叠态：折起来的组不弹开，新出现的组默认展开', function () {
  const c = {
    data: {
      mainGroupTitle: '主材（全包含）',
      detailGroups: { list: [{ key: 'remove', open: false }, { key: 'wall', open: true }, { key: 'other', open: false }] }
    }
  };
  const g = quote.groupRows.call(c, [
    { n: '厨房·拆除原地面砖', g: 'remove' },
    { n: '厨房·墙面贴瓷砖', g: 'work' },
    { n: '全屋地砖', g: 'main' }
  ]);
  const open = {};
  g.list.forEach((x) => { open[x.key] = x.open; });
  assert.equal(open.remove, false);
  assert.equal(open.other, false);
  assert.equal(open.wall, true);
  assert.equal(open.main, true);
  assert.equal(g.list.filter((x) => x.key === 'main')[0].label, '主材（全包含）');
});

// ===== 工地封面：本地副本回退 =====

test('工地封面加载失败只兜底一次，不在云图与本地图之间来回重试', function () {
  const evt = { currentTarget: { dataset: { pid: 'p1' } } };
  const c = {
    data: { list: [{ pid: 'p1', cover: 'https://cdn/a.jpg', coverSrc: 'https://cdn/a.jpg', coverLocal: 'wxfile://a.jpg', coverFallback: false }] },
    setData: pathSetData
  };
  sites.onCoverError.call(c, evt);
  assert.equal(c.data.list[0].coverSrc, 'wxfile://a.jpg', '云图挂了先用本地副本');
  assert.equal(c.data.list[0].coverFallback, true);

  sites.onCoverError.call(c, evt);
  assert.equal(c.data.list[0].coverSrc, '', '本地副本也没了就收起封面，卡片仍有进度信息');

  sites.onCoverError.call(c, evt);
  assert.equal(c.data.list[0].coverSrc, '', '第三次不能再换回云图');

  // 没有本地副本时一次就收起
  const bare = {
    data: { list: [{ pid: 'p2', cover: 'https://cdn/b.jpg', coverSrc: 'https://cdn/b.jpg', coverLocal: '', coverFallback: false }] },
    setData: pathSetData
  };
  sites.onCoverError.call(bare, { currentTarget: { dataset: { pid: 'p2' } } });
  assert.equal(bare.data.list[0].coverSrc, '');
});

test('断网时工地封面直接取本地副本，恢复网络回到云图', function () {
  appState.owner = false;
  appState.projects = {
    p1: {
      pid: 'p1', name: '张先生', addr: '曲江池壹号', updatedAt: '2026-11-01 10:00',
      construction: { water: ['https://cdn/a.jpg'] },
      constructionMeta: { water: { 'https://cdn/a.jpg': { local: 'wxfile://a.jpg', at: '2026-11-01 10:00' } } }
    }
  };
  const c = Object.create(sites, {
    data: { value: { list: [], keyword: '', sort: 'recent' }, writable: true },
    setData: { value: function (patch) { Object.assign(this.data, patch); }, writable: true }
  });
  setNet('none');
  sites.onShow.call(c);
  assert.equal(c.data.list[0].cover, 'https://cdn/a.jpg');
  assert.equal(c.data.list[0].coverSrc, 'wxfile://a.jpg', '断网不加载云端大图');
  setNet('wifi');
  sites.onShow.call(c);
  assert.equal(c.data.list[0].coverSrc, 'https://cdn/a.jpg');
  appState.projects = {};
});

// ===== 量房导出图片：照片源与页面显示同口径 =====

function exportCtx(d, imageInfoImpl) {
  const requested = [];
  const prev = global.wx.getImageInfo;
  global.wx.getImageInfo = (o) => {
    requested.push(o.src);
    imageInfoImpl(o);
  };
  let drawn = null;
  const c = {
    data: { wm: {} },
    exportView: () => d,
    setData(patch, cb) { Object.assign(this.data, patch); if (cb) cb(); },
    drawExport(dd, imgMap) { drawn = imgMap; },
    requested,
    restore() { global.wx.getImageInfo = prev; },
    drawn: () => drawn
  };
  return c;
}

function exportRooms(photos) {
  return {
    rooms: [{ name: '客厅', type: '客厅', l: '4', w: '3', photos, issues: [], finishText: '', repText: '', note: '' }],
    localMap: {}, useLocal: false, date: '2026-11-01 10:00', city: '西安'
  };
}

test('导出图片与页面同口径：断网读本地副本，云图失败只重试一次本地', async function () {
  const cloud = 'https://cdn/a.jpg';
  const cloudOk = 'https://cdn/b.jpg';
  const noLocal = 'https://cdn/c.jpg';
  const local = 'wxfile://a.jpg';

  // 联网：a 的云图失败 → 回退本地；b 成功；c 无本地副本失败 → 这张不进成图
  const d = exportRooms([cloud, cloudOk, noLocal]);
  d.localMap = { [cloud]: local };
  const c = exportCtx(d, (o) => {
    const hit = o.src === cloudOk || o.src === local;
    if (hit && o.success) o.success({ path: o.src });
    else if (o.fail) o.fail();
  });
  measure.doExportImage.call(c);
  await new Promise((r) => setTimeout(r, 120));
  c.restore();
  assert.deepEqual(c.requested.slice().sort(), [cloud, cloudOk, noLocal, local].sort(), '每张最多两次：原源 + 本地副本');
  const imgMap = c.drawn();
  assert.equal(imgMap[cloud].path, local, '成图仍按云 URL 归位，图注不错行');
  assert.equal(imgMap[cloudOk].path, cloudOk);
  assert.equal(imgMap[noLocal], undefined, '加载不到的照片要跳过');

  // 断网：有本地副本的直接读本地，不再请求云图
  setNet('none');
  const d2 = exportRooms([cloud, cloudOk]);
  d2.localMap = { [cloud]: local };
  const c2 = exportCtx(d2, (o) => { if (o.success) o.success({ path: o.src }); });
  measure.doExportImage.call(c2);
  await new Promise((r) => setTimeout(r, 120));
  c2.restore();
  assert.deepEqual(c2.requested.slice().sort(), [local, cloudOk].sort());
  assert.ok(c2.requested.indexOf(cloud) < 0, '断网不该等云端大图');
  assert.equal(c2.drawn()[cloud].path, local);
  setNet('wifi');

  // 页面已切本地副本（useLocal）：导出同样强制本地，与屏幕所见一致
  const d3 = exportRooms([cloud]);
  d3.localMap = { [cloud]: local };
  d3.useLocal = true;
  const c3 = exportCtx(d3, (o) => { if (o.success) o.success({ path: o.src }); });
  measure.doExportImage.call(c3);
  await new Promise((r) => setTimeout(r, 120));
  c3.restore();
  assert.deepEqual(c3.requested, [local]);
});

// ===== 跨页传值按项目隔离 =====
// 空 pid 曾被当成「谁都能用」：首页量房还没归属项目时写的面积，
// 会被某个具体项目的报价页吃进去，别户的面积算进了这一户。

test('handoff 严格按 pid 取：空 pid 不是通行证，别的项目读不到', function () {
  realApp.clearHandoff();
  realApp.setHandoff('quoteArea', 88, '');
  assert.equal(realApp.takeHandoff('quoteArea', ''), 88, '同一份未归属表单能读回');
  assert.equal(realApp.takeHandoff('quoteArea', 'pA'), null, '具体项目不能吃未归属的面积');

  realApp.setHandoff('quoteArea', 120, 'pA');
  assert.equal(realApp.takeHandoff('quoteArea', 'pA'), 120);
  assert.equal(realApp.takeHandoff('quoteArea', 'pB'), null, 'B 项目不能读 A 的面积');
  assert.equal(realApp.takeHandoff('quoteArea', ''), null);
  assert.equal(realApp.takeHandoff('quoteArea'), null, '不传 pid 也不该拿到别户的值');
  realApp.clearHandoff();
});

test('handoff 超过 10 分钟失效，读一次不清空', function () {
  realApp.clearHandoff();
  realApp.setHandoff('measureArea', 66, 'pA');
  assert.equal(realApp.takeHandoff('measureArea', 'pA'), 66);
  assert.equal(realApp.takeHandoff('measureArea', 'pA'), 66, '值不因被读一次就消失');
  realApp.globalData.handoff.measureArea.at = Date.now() - 11 * 60 * 1000;
  assert.equal(realApp.takeHandoff('measureArea', 'pA'), null);
  realApp.clearHandoff();
});

test('材料页局部翻新去报价：清掉上一次整体模式留下的面积', function () {
  clearDrafts();
  resetLog();
  material.goQuote.call(matCtx({ pid: 'pA', mode: 'whole', area: 88, hasDetail: false }));
  assert.equal(realApp.takeHandoff('quoteArea', 'pA'), 88);

  // 同一户改成局部翻新：不带面积过去，旧值必须清掉
  material.goQuote.call(matCtx({ pid: 'pA', mode: 'local', area: 88 }));
  assert.equal(realApp.takeHandoff('quoteArea', 'pA'), null,
    '局部翻新不能吃到上一次整体模式的面积');
  assert.equal(realApp.takeHandoff('quoteDetailAreas', 'pA'), null);
  assert.equal(log.navs[1], '/pages/quote/quote?from=material&pid=pA');
  realApp.clearHandoff();
});

// ===== 量房草稿单槽：不能清掉别的表单那份 =====

test('存项目A时不清掉首页那份未归属草稿', function () {
  clearDrafts();
  store['measure-draft'] = { pid: '', name: '首页还没存的那份' };
  measure.clearDraftFor.call({}, 'pA');
  assert.equal(store['measure-draft'].name, '首页还没存的那份',
    '单槽草稿属于另一份表单，保存 A 不该顺手清掉');

  store['measure-draft'] = { pid: 'pA', name: 'A 自己的草稿' };
  measure.clearDraftFor.call({}, 'pA');
  assert.equal(store['measure-draft'], undefined, '自己的草稿存完要清');
});

test('首页草稿存成新项目后，清掉的是它自己那份', function () {
  clearDrafts();
  store['measure-draft'] = { pid: '', name: '首页草稿' };
  // goQuote/saveRecord 的调用形态：pid 是新生成的，prePid 是保存前的空归属
  measure.clearDraftFor.call({}, 'pNew1', '');
  assert.equal(store['measure-draft'], undefined);

  // 清空当前表单：归属是 A 时同样不能动首页那份
  store['measure-draft'] = { pid: '', name: '首页草稿' };
  measure.clearDraftFor.call({}, 'pA');
  assert.ok(store['measure-draft'], 'clearAll 只清自己归属的草稿');
  measure.clearDraftFor.call({}, '');
  assert.equal(store['measure-draft'], undefined, '首页表单清空时清自己那份');
});

// ===== 草稿单槽：挂着已删除项目的 pid 时不覆写别人那份 =====

test('量房表单挂着已删除的 pid：saveDraft 不覆写别人的草稿槽，并切到项目不存在兜底', function () {
  clearDrafts();
  appState.projects = { pA: { pid: 'pA', rooms: [] } };
  store['measure-draft'] = { pid: '', name: '首页还没存的那份' };
  const saved = [];
  const ctx = {
    data: { pid: 'pGone', notFound: false, name: '现场改的', rooms: [], date: '', time: '' },
    setData(patch) { saved.push(patch); Object.keys(patch).forEach((k) => { this.data[k] = patch[k]; }); },
    setSaveState() {}
  };
  const ok = measure.saveDraft.call(ctx);
  assert.equal(ok, false, '没写进去要如实返回 false，别报已存');
  assert.equal(store['measure-draft'].name, '首页还没存的那份', 'pid 查不到项目时不动单槽草稿');
  assert.equal(ctx.data.notFound, true, '要切到「项目不存在」兜底，让用户知道这份没处存');
});

test('报价表单挂着已删除的 pid：saveDraft 不覆写别人的草稿槽', function () {
  clearDrafts();
  appState.projects = { pA: { pid: 'pA', rooms: [] } };
  store['quote-state'] = { draftV: 2, pid: '', scope: 'whole', whArea: 60 };
  const ctx = {
    data: { pid: 'pGone', notFound: false, scope: 'whole', whArea: 88 },
    setData(patch) { Object.keys(patch).forEach((k) => { this.data[k] = patch[k]; }); }
  };
  const ok = quote.saveDraft.call(ctx);
  assert.equal(ok, false, '没写进去要如实返回 false');
  assert.equal(store['quote-state'].whArea, 60, 'pid 查不到项目时不动单槽草稿');
  assert.equal(ctx.data.notFound, true);
});

// ===== 存档状态：项目读不到时不能谎报「已存入项目」=====// quote.wxml 用 wx:else 兜底，archiveState 不落值就会显示成已存入。

test('项目读不到时，报价与材料存档都标记为未存入', function () {
  appState.projects = {};
  const q = {
    data: { pid: 'gone', archiveState: 'saved' },
    setData(patch) { Object.assign(this.data, patch); }
  };
  assert.equal(quote.archiveQuote.call(q, { total: 1 }), false);
  assert.equal(q.data.archiveState, 'kept', '项目没了不能显示已存入项目');

  const m = {
    data: { pid: 'gone', archiveState: 'saved', summary: {}, groups: [] },
    setData(patch) { Object.assign(this.data, patch); }
  };
  assert.equal(material.archiveMaterial.call(m), false);
  assert.equal(m.data.archiveState, 'kept');

  // 对照：项目正常时仍报已存入
  appState.projects = { p1: { pid: 'p1', name: '甲' } };
  const ok = {
    data: { pid: 'p1', archiveState: 'kept' },
    setData(patch) { Object.assign(this.data, patch); }
  };
  assert.equal(quote.archiveQuote.call(ok, { total: 2 }), true);
  assert.equal(ok.data.archiveState, 'saved');
  assert.equal(appState.projects.p1.quote.total, 2);
  appState.projects = {};
});

// ===== 量房照片补传：同一项目不能同时跑两条链 =====

test('量房照片补传未落地时，再次保存不重复上传同一张', async function () {
  const tick = () => new Promise((r) => setImmediate(r));
  apiSyncOn = true;
  uploadCalls = [];
  let release;
  const gate = new Promise((r) => { release = r; });
  uploadImpl = () => gate;

  const c = {
    data: { pid: 'p1', rooms: [{ name: '客厅', photos: ['wxfile://a.jpg'], photoMeta: {} }] },
    setData(patch) { Object.assign(this.data, patch); }
  };
  const first = measure.uploadRoomPhotos.call(c, 'p1');
  const second = measure.uploadRoomPhotos.call(c, 'p1');
  await tick();
  assert.deepEqual(uploadCalls, ['wxfile://a.jpg'], '第二次应被 in-flight 挡住');
  assert.equal(await second, 'noop');

  release('https://cdn/a.jpg');
  await first;
  assert.equal(c.data.rooms[0].photos[0], 'https://cdn/a.jpg', '传完要换成云端地址');

  // 上一轮结束后锁要放开，否则以后新拍的照片永远传不上去
  uploadCalls = [];
  uploadImpl = () => Promise.resolve('https://cdn/b.jpg');
  c.data.rooms[0].photos = ['wxfile://b.jpg'];
  await measure.uploadRoomPhotos.call(c, 'p1');
  assert.deepEqual(uploadCalls, ['wxfile://b.jpg']);

  uploadImpl = () => Promise.resolve('');
  apiSyncOn = false;
});

// ===== 师傅预览业主视图：本机档案不等于业主手上那一份 =====

test('预览业主视图：未开同步 / 未上传 / 有改动未同步 / 已同步', function () {
  const p = { pid: 'p1', updatedAt: '2026-11-10 10:00' };
  const c = { data: { isOwner: true } };
  const note = () => project.previewSyncNote.call(c, p);

  apiSyncOn = false;
  pushedMap = {};
  assert.equal(note().warn, true);
  assert.match(note().text, /未开启云同步/);

  apiSyncOn = true;
  assert.match(note().text, /尚未上传云端/, '开了同步但这个项目还没推上去');

  pushedMap = { p1: new Date('2026-11-10T09:00:00').getTime() };
  assert.equal(note().warn, true);
  assert.match(note().text, /本机有改动未同步/, '10 点改的，云端还是 9 点那一版');

  pushedMap = { p1: new Date('2026-11-10T11:00:00').getTime() };
  assert.equal(note().warn, false);
  assert.match(note().text, /已同步/);

  // 师傅正常视图不显示这条
  assert.equal(project.previewSyncNote.call({ data: { isOwner: false } }, p), null);

  apiSyncOn = false;
  pushedMap = {};
});

// 同步状态条只能挂在「本机档案」上。真业主机器上没有 project-list，
// loadProject 会回落到分享缓存，那时显示师傅的内部同步状态就是串了身份。
test('同步状态只在本机档案上出现，读分享缓存时不显示', function () {
  const local = { pid: 'p1', name: '本机档案', updatedAt: '2026-11-10 10:00' };
  const cached = { pid: 'p1', name: '云端快照', updatedAt: '2026-11-09 10:00' };
  const ctx = (extra) => ({
    data: Object.assign({ pid: 'p1', isOwner: true, shared: false }, extra),
    setData(o) { Object.assign(this.data, o); },
    previewSyncNote: project.previewSyncNote
  });

  apiSyncOn = true;
  pushedMap = { p1: new Date('2026-11-10T11:00:00').getTime() };

  appState.projects = { p1: local };
  const master = ctx({});
  project.loadProject.call(master);
  assert.equal(master.data.p.name, '本机档案');
  assert.ok(master.data.previewSync, '师傅预览读的是本机档案，要标出同步状态');

  appState.projects = {};
  store['shared-projects'] = [cached];
  const owner = ctx({ shared: true });
  project.loadProject.call(owner);
  assert.equal(owner.data.p.name, '云端快照', '业主读的是分享缓存');
  assert.equal(owner.data.previewSync, null, '业主不该看到师傅的内部同步状态');

  // 缓存也没有时落到「项目不存在」，同样不留状态条
  delete store['shared-projects'];
  delete store['shared-project'];
  const gone = ctx({ shared: true });
  project.loadProject.call(gone);
  assert.equal(gone.data.missing, true);
  assert.equal(gone.data.previewSync, null);

  appState.projects = {};
  apiSyncOn = false;
  pushedMap = {};
});

// get_share 对已删除的项目回 400。原来只认 401，本机快照留着，
// 业主换个入口（我的工地、相册）照样看得到客户名、地址和全部工地照片。
test('分享的项目已被删除：项目页清掉本机快照与同步状态条', async function () {
  store['shared-projects'] = [{ pid: 'p1', name: '客户家' }];
  store['shared-token-map'] = [{ pid: 'p1', token: 'tk-1' }];
  store['shared-project'] = { pid: 'p1' };
  store['shared-share-token'] = 'tk-1';
  store['shared-share-pid'] = 'p1';
  const e = new Error('分享的项目已不存在');
  e.code = 'share-400';
  sharedImpl = () => Promise.reject(e);

  const c = {
    data: {
      pid: 'p1', isOwner: true, shared: true, shareToken: 'tk-1',
      previewSync: { warn: false, text: '已同步' }
    },
    setData(o) { Object.assign(this.data, o); }
  };
  project.loadShared.call(c, 'tk-1');
  await new Promise((r) => setImmediate(r));

  assert.equal(c.data.missing, true);
  assert.equal(c.data.shareLoading, false);
  assert.match(c.data.shareError, /已被师傅删除/);
  assert.equal(c.data.previewSync, null, '项目都没了，状态条不能还挂着');
  assert.deepEqual(store['shared-projects'], [], '业主可见列表里那条也要清掉');
  assert.equal(store['shared-project'], undefined);
  assert.deepEqual(store['shared-token-map'], []);

  sharedImpl = () => Promise.resolve({ pid: 'p1' });
});
