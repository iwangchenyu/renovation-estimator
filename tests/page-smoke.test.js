// 全页面生命周期冒烟：把 app.js 与每个页面在「空存储冷启动」和「有项目数据」
// 两种状态下真跑一遍 onLoad/onShow/onPullDownRefresh/onHide/onUnload。
// 目的是抓「只在运行时才炸」的那类错：字段没兜底、异步回来时页面已卸载、
// 存储读不到就 undefined.length。网络全部走桩，不碰真服务器。
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..', 'miniprogram');
const appJson = JSON.parse(fs.readFileSync(path.join(ROOT, 'app.json'), 'utf8'));

const PAGES = appJson.pages.slice();
(appJson.subPackages || appJson.subpackages || []).forEach((sp) => {
  sp.pages.forEach((p) => PAGES.push(sp.root.replace(/\/$/, '') + '/' + p));
});

const clone = (v) => (v === undefined ? v : JSON.parse(JSON.stringify(v)));

let store = {};
let netRoutes = [];      // 本次跑过的 action，便于断言没乱发请求
let netImpl = null;      // (body) => 响应 data
let toasts = [];
let modals = [];
let navs = [];
let unlinked = [];
let consoleErrors = [];

function respond(body) {
  netRoutes.push(body && body.action);
  if (netImpl) return netImpl(body);
  return { ok: 1 };
}

function makeFs() {
  return {
    readdir(o) { o.success && o.success({ files: [] }); },
    stat(o) { o.success && o.success({ size: 1024, isFile: () => true, isDirectory: () => false }); },
    unlink(o) { unlinked.push(o.filePath); o.success && o.success({}); o.complete && o.complete(); },
    readFile(o) { o.fail && o.fail({ errMsg: 'readFile:fail' }); },
    writeFile(o) { o.success && o.success({}); },
    saveFile(o) { o.success && o.success({ savedFilePath: 'wxfile://usr/saved.jpg' }); },
    access(o) { o.fail && o.fail({ errMsg: 'access:fail' }); },
    copyFile(o) { o.success && o.success({}); },
    mkdir(o) { o.success && o.success({}); },
    rename(o) { o.fail && o.fail({ errMsg: 'rename:fail' }); }
  };
}

function queryChain() {
  const q = {
    in() { return q; },
    select() { return q; },
    selectAll() { return q; },
    fields(_, cb) { if (cb) setImmediate(() => cb({ width: 300, height: 200, node: null })); return q; },
    boundingClientRect(cb) { if (cb) setImmediate(() => cb({ left: 0, top: 0, width: 300, height: 400 })); return q; },
    scrollOffset(cb) { if (cb) setImmediate(() => cb({ scrollTop: 0 })); return q; },
    exec(cb) { if (cb) setImmediate(() => cb([])); return q; }
  };
  return q;
}

function drawCtx() {
  const noop = function () {};
  return {
    canvas: { width: 750, height: 1200 },
    width: 750, height: 1200,
    setFillStyle: noop, setStrokeStyle: noop, setFontSize: noop, setFontWeight: noop,
    setTextAlign: noop, setTextBaseline: noop, setLineWidth: noop, setLineCap: noop,
    setGlobalAlpha: noop, setLineJoin: noop, setMiterLimit: noop, setShadow: noop,
    fillRect: noop, strokeRect: noop, clearRect: noop, fillText: noop, strokeText: noop,
    beginPath: noop, closePath: noop, moveTo: noop, lineTo: noop, arc: noop, arcTo: noop,
    quadraticCurveTo: noop, bezierCurveTo: noop, rect: noop, fill: noop, stroke: noop, clip: noop,
    save: noop, restore: noop, translate: noop, rotate: noop, scale: noop, draw: noop,
    measureText: () => ({ width: 40 }),
    createLinearGradient: () => ({ addColorStop: noop }),
    createPattern: () => null,
    getImageData: () => ({ data: new Uint8ClampedArray(4), width: 1, height: 1 }),
    putImageData: noop,
    toDataURL: () => 'data:image/png;base64,',
    getContext: () => ({ fillRect: noop, drawImage: noop, getImageData: () => ({ data: [] }) })
  };
}

function installWx() {
  const noop = function () {};
  const w = {
    env: { USER_DATA_PATH: 'wxfile://usr' },
    getStorageSync: (k) => (store[k] === undefined ? '' : clone(store[k])),
    setStorageSync: (k, v) => { store[k] = clone(v); },
    removeStorageSync: (k) => { delete store[k]; },
    getStorageInfoSync: () => ({ keys: Object.keys(store), currentSize: 512, limitSize: 10240 }),
    showToast: (o) => { toasts.push(String((o && o.title) || '')); },
    hideToast: noop, showLoading: noop, hideLoading: noop,
    showModal: (o) => {
      modals.push({ title: o && o.title, content: o && o.content });
      // 默认走「取消」：冒烟要的是不崩，不是把确认后的破坏性动作真跑完
      if (o && o.success) o.success({ confirm: false, cancel: true });
    },
    showActionSheet: (o) => { if (o && o.fail) setImmediate(() => o.fail({ errMsg: 'showActionSheet:fail' })); },
    navigateTo: (o) => { navs.push(o.url); if (o && o.success) o.success({}); },
    redirectTo: (o) => { navs.push(o.url); },
    reLaunch: (o) => { navs.push(o.url); },
    switchTab: (o) => { navs.push(o.url); },
    navigateBack: noop,
    previewImage: noop, vibrateShort: noop, makePhoneCall: noop,
    setClipboardData: noop, getClipboardData: (o) => { o.success && o.success({ data: '' }); },
    saveImageToPhotosAlbum: (o) => { o.success && o.success({}); },
    chooseImage: (o) => { o.success && o.success({ tempFilePaths: ['wxfile://usr/pick.jpg'] }); },
    chooseMedia: (o) => { o.success && o.success({ tempFiles: [{ tempFilePath: 'wxfile://usr/pick.jpg', size: 1024 }] }); },
    chooseMessageFile: (o) => { o.fail && o.fail({ errMsg: 'cancel' }); },
    compressImage: (o) => { o.success && o.success({ tempFilePath: 'wxfile://usr/cmp.jpg' }); },
    getImageInfo: (o) => { o.success && o.success({ width: 600, height: 400, path: o.src, orientation: 'up' }); },
    canvasToTempFilePath: (o) => { o.success && o.success({ tempFilePath: 'wxfile://usr/canvas.png' }); },
    openDocument: (o) => { o.success && o.success({}); },
    shareFileMessage: noop,
    downloadFile: () => ({ onHeadersReceive: noop, abort: noop, onProgressUpdate: noop }),
    uploadFile: (o) => {
      setImmediate(() => {
        o.success && o.success({
          statusCode: 200,
          data: JSON.stringify({ ok: 1, url: 'https://cdn/up.jpg' })
        });
      });
      return { abort: noop, onProgressUpdate: noop };
    },
    request: (o) => {
      const body = o && o.data;
      setImmediate(() => {
        let data;
        try { data = respond(body); } catch (e) {
          consoleErrors.push('net-throw ' + e.message);
          o.fail && o.fail({ errMsg: 'request:fail' });
          return;
        }
        const res = { statusCode: 200, data: data };
        o.success && o.success(res);
        o.complete && o.complete(res);
      });
      return { abort: noop, onHeadersReceived: noop, onProgressUpdate: noop };
    },
    login: (o) => { o.success && o.success({ code: 'MOCK_CODE' }); },
    checkSession: (o) => { o.success && o.success({}); },
    getSetting: (o) => { o.success && o.success({ authSetting: {} }); },
    openSetting: (o) => { o.success && o.success({ authSetting: {} }); },
    authorize: (o) => { o.success && o.success({}); },
    getSavedFileList: (o) => { o.success && o.success({ fileList: [] }); },
    getFileSystemManager: () => makeFs(),
    createSelectorQuery: queryChain,
    createCanvasContext: () => drawCtx(),
    createInnerAudioContext: () => ({ play: noop, pause: noop, destroy: noop, seek: noop, onPlay: noop, onPause: noop, onEnded: noop, onError: noop, onCanplay: noop, stop: noop }),
    createIntersectionObserver: () => ({ relativeTo: () => ({ observe: noop }), observe: noop, disconnect: noop }),
    getSystemInfoSync: () => ({
      windowWidth: 375, windowHeight: 600, screenWidth: 375, screenHeight: 667,
      pixelRatio: 2, SDKVersion: '3.0.0', platform: 'devtools', theme: 'light',
      statusBarHeight: 20, safeArea: { top: 20, bottom: 600 }, language: 'zh_CN', version: '8.0.0'
    }),
    getAppBaseInfo: () => ({ SDKVersion: '3.0.0', language: 'zh_CN', version: '8.0.0', theme: 'light' }),
    getWindowInfo: () => ({ windowWidth: 375, windowHeight: 600, screenWidth: 375, screenHeight: 667, pixelRatio: 2, statusBarHeight: 20, safeArea: { top: 20, bottom: 600 } }),
    getDeviceInfo: () => ({ brand: 'dev', model: 'dev', system: 'Windows' }),
    getSystemSetting: () => ({ locationEnabled: true, wifiEnabled: true, bluetoothEnabled: false }),
    getAccountInfoSync: () => ({ miniProgram: { envVersion: 'develop', version: '', appId: 'wxmock' } }),
    getLaunchOptionsSync: () => ({ path: 'pages/index/index', query: {}, scene: 1001 }),
    getEnterOptionsSync: () => ({ path: 'pages/index/index', query: {}, scene: 1001 }),
    getNetworkType: (o) => { o.success && o.success({ networkType: 'wifi' }); },
    onNetworkStatusChange: noop, onThemeChange: noop, onError: noop, onUnhandledRejection: noop,
    onPageNotFound: noop,
    getPrivacySetting: (o) => { o.success && o.success({ needAuthorization: false, privacyContractName: '隐私政策' }); },
    requirePrivacyAuthorize: (o) => { o.success && o.success({}); },
    openPrivacyContract: noop,
    getUpdateManager: () => ({ onCheckForUpdate: noop, onUpdateReady: noop, onUpdateFailed: noop, applyUpdate: noop }),
    setNavigationBarTitle: noop, setNavigationBarColor: noop, setBackgroundColor: noop,
    setTabBarStyle: noop, setTabBarItem: noop, setTabBarBadge: noop, removeTabBarBadge: noop, showTabBarRedDot: noop,
    showShareMenu: noop, hideShareMenu: noop, updateShareMenu: noop,
    pageScrollTo: noop, stopPullDownRefresh: noop, startPullDownRefresh: noop,
    setKeepScreenOn: noop, enableAlertBeforeUnload: noop, disableAlertBeforeUnload: noop,
    nextTick: (cb) => { if (cb) setImmediate(cb); },
    openLocation: noop,
    getLocation: (o) => { o.fail && o.fail({ errMsg: 'getLocation:fail' }); },
    chooseLocation: (o) => { o.success && o.success({ name: '测试小区', address: '测试路 1 号', latitude: 34.2, longitude: 108.9 }); },
    canvasGetImageData: noop, setAppBadge: noop
  };
  global.wx = w;
}

// —— 真实 app.js 实例 ——
// app.js 末尾会把全局 Page 包一层（注入 themeStyle 并在 onLoad 里订阅主题），
// 所以必须先定义捕获函数、再载入 app.js，之后页面拿到的就是包装过的版本；
// 直接每次 require 前改写 global.Page 会把这层包装绕掉，测的就不是真实入口。
let appObj = null;
let pendingCapture = null;
global.App = function (o) { appObj = o; };
global.Component = function () {};
global.Page = function (o) { pendingCapture = o; };
global.getApp = function () { return app; };
global.getCurrentPages = function () { return pagesStack; };
let pagesStack = [];
let app = null;
let appBooted = false;
let appGlobalTemplate = null;

function bootApp() {
  if (!appBooted) {
    require(path.join(ROOT, 'app.js'));
    app = appObj;
    appGlobalTemplate = clone(appObj.globalData) || {};
    appBooted = true;
  }
  app.globalData = clone(appGlobalTemplate);
  try { app.onLaunch && app.onLaunch({ path: 'pages/index/index', query: {}, scene: 1001 }); } catch (e) {
    consoleErrors.push('app.onLaunch: ' + e.message);
  }
}

function makeCtx(pageObj, route, query) {
  const c = Object.create(pageObj);
  c.data = clone(pageObj.data) || {};
  c.route = route;
  c.__options = query || {};
  c.setData = function (patch, cb) {
    Object.assign(this.data, patch);
    if (cb) setImmediate(cb);
  };
  c.getTabBar = () => ({ setData: () => {}, data: {} });
  c.selectComponent = () => null;
  c.createSelectorQuery = queryChain;
  c.animate = () => {};
  c.triggerEvent = () => {};
  c.__isSmoke = true;
  return c;
}

const flush = async (n) => {
  for (let i = 0; i < (n || 12); i++) await new Promise((r) => setImmediate(r));
};

function loadPage(route) {
  const abs = path.join(ROOT, route + '.js');
  delete require.cache[abs];
  pendingCapture = null;
  require(abs);
  return pendingCapture;
}

const ranSteps = {};
function runStep(pageObj, c, k, arg) {
  if (typeof pageObj[k] !== 'function') return null;
  ranSteps[k] = (ranSteps[k] || 0) + 1;
  try {
    if (k === 'onPageScroll') pageObj[k].call(c, { scrollTop: 100 });
    else if (k === 'onShareAppMessage') pageObj[k].call(c, { from: 'menu' });
    else pageObj[k].call(c, arg || {});
    return null;
  } catch (e) { return k + ': ' + e.message; }
}

const LIFECYCLE = ['onShow', 'onReady', 'onPullDownRefresh', 'onReachBottom',
  'onPageScroll', 'onShareAppMessage', 'onHide', 'onUnload'];

async function runPage(route, opts, hook) {
  const pageObj = loadPage(route);
  if (!pageObj) return { errs: [route + ': Page() 没被调用'], data: null };
  if (hook) hook(pageObj);
  const c = makeCtx(pageObj, route, (opts && opts.query) || {});
  const errs = [];
  try {
    if (typeof pageObj.onLoad === 'function') {
      ranSteps.onLoad = (ranSteps.onLoad || 0) + 1;
      pageObj.onLoad.call(c, c.__options);
    }
    await flush();
  } catch (e) { errs.push('onLoad: ' + e.message); }
  for (const k of LIFECYCLE) {
    const err = runStep(pageObj, c, k);
    if (err) errs.push(err);
    await flush(6);
  }
  return { errs, data: c.data };
}

// app.js 给每个页面的 onLoad/onShow 包了主题注入；包上了才说明跑的是真实入口，
// 而不是空对象上的占位函数。用它作为「25 个页面确实被跑到」的证据。
function themeWrapped(data) {
  return !!(data && data.themeStyle !== undefined && data.themeId !== undefined);
}

function resetEnv(seed) {
  store = seed ? clone(seed) : {};
  netRoutes = []; toasts = []; modals = []; navs = []; unlinked = []; consoleErrors = [];
  netImpl = null;
  installWx();
  pagesStack = [];
  bootApp();
}

test('冷启动空存储：每个页面跑完生命周期都不抛异常', async function () {
  resetEnv(null);
  Object.keys(ranSteps).forEach((k) => delete ranSteps[k]);
  const bad = [];
  const uncovered = [];
  for (const route of PAGES) {
    const r = await runPage(route, {});
    if (r.errs.length) bad.push(route + ' → ' + r.errs.join(' | '));
    if (!themeWrapped(r.data)) uncovered.push(route);
  }
  assert.deepEqual(bad, [], '冷启动就有页面会崩:\n' + bad.join('\n'));
  assert.deepEqual(uncovered, [], '这些页面根本没跑进真实入口:\n' + uncovered.join('\n'));
});

test('带项目数据：每个页面跑完生命周期都不抛异常', async function () {
  const now = Date.now();
  const proj = {
    pid: 'smoke-1', name: '张女士 · 曲江 89㎡', phone: '13800000000',
    addr: '西安市雁塔区测试路 1 号', date: '2026-11-01', time: '10:00', layout: '三室两厅',
    lat: '34.2', lng: '108.9',
    rooms: [
      { id: 1, name: '客厅', type: '客厅', l: '5.2', w: '4.0', h: '2.75', floorArea: '20.8', wallArea: '48.7', valid: true, photos: ['wxfile://usr/r1.jpg'], photoMeta: { 'wxfile://usr/r1.jpg': { at: now, source: '拍照' } }, issues: ['顶面裂缝'] },
      { id: 2, name: '主卫', type: '卫生间', l: '2.0', w: '1.8', h: '2.6', floorArea: '3.6', wallArea: '19.0', valid: true, photos: ['https://cdn/r2.jpg'], photoMeta: { 'https://cdn/r2.jpg': { at: now, local: 'wxfile://usr/r2.jpg' } }, issues: [] }
    ],
    sumFloor: '24.4', sumWall: '67.7', totalRooms: 2, incompleteRooms: 0,
    quote: { total: 68000, grade: '品质', items: [{ name: '墙砖', qty: 40, price: 60, amount: 2400, supply: 'master' }] },
    material: { mode: 'half', area: 89, bathCount: 2 },
    construction: { water: ['https://cdn/w1.jpg'], finish: [] },
    constructionMeta: { water: { 'https://cdn/w1.jpg': { at: now, local: 'wxfile://usr/w1.jpg' } } },
    constructionState: { water: { done: true } },
    sectionTimes: {}, updatedAt: new Date(now).toISOString(),
    company: { brand: '测试', company: '测试装饰', phone: '13800000000', slogan: '', city: '西安' }
  };
  resetEnv({
    'user-role': 'company',
    'project-list': [proj],
    'current-project': 'smoke-1',
    'company-config': { brand: '测试', company: '测试装饰', phone: '13800000000' },
    'measure-draft': { pid: 'smoke-1', rooms: [{ id: 1, photos: ['wxfile://usr/r1.jpg'] }] },
    'sync-enabled': 'off'
  });
  const bad = [];
  for (const route of PAGES) {
    const r = await runPage(route, { query: route.indexOf('marketing') === 0 ? {} : {} });
    if (r.errs.length) bad.push(route + ' → ' + r.errs.join(' | '));
  }
  assert.deepEqual(bad, [], '带数据时页面会崩:\n' + bad.join('\n'));
});

test('带项目 id 参数进入：需要 pid 的页面不崩', async function () {
  const now = Date.now();
  resetEnv({
    'user-role': 'company',
    'project-list': [{ pid: 'smoke-1', name: '张女士', rooms: [], construction: {}, constructionMeta: {}, constructionState: {} }],
    'current-project': 'smoke-1',
    'sync-enabled': 'off'
  });
  const targets = ['pages/project/project', 'pages/construction/construction', 'pages/quote/quote',
    'pages/material/material', 'pages/history/history', 'pages/album/album'];
  const bad = [];
  for (const route of targets) {
    const pageObj = loadPage(route);
    if (!pageObj) { bad.push(route + ' 载入失败'); continue; }
    const c = makeCtx(pageObj, route, { pid: 'smoke-1' });
    try {
      if (pageObj.onLoad) pageObj.onLoad.call(c, { pid: 'smoke-1' });
      await flush();
      if (pageObj.onShow) pageObj.onShow.call(c);
      await flush();
      if (pageObj.onReady) pageObj.onReady.call(c);
      await flush(8);
    } catch (e) { bad.push(route + ': ' + e.message); }
  }
  assert.deepEqual(bad, [], '按 pid 进入就崩:\n' + bad.join('\n'));
  void now;
});

test('业主分享入口进入：只读守卫不崩、且不会把师傅页面当业主页渲染', async function () {
  resetEnv({ 'sync-enabled': 'off' });
  const bad = [];
  // 从分享链接冷启动：index 带 token 应当建立业主会话
  const idx = loadPage('pages/index/index');
  const c = makeCtx(idx, 'pages/index/index', { share: 'tk-abc' });
  try {
    idx.onLoad && idx.onLoad.call(c, { share: 'tk-abc' });
    await flush();
    idx.onShow && idx.onShow.call(c);
    await flush(8);
  } catch (e) { bad.push('index?share: ' + e.message); }
  // 会话没建立时，师傅直接打开各生产页必须被守卫拦下而不是抛错
  for (const route of ['pages/measure/measure', 'pages/quote/quote', 'pages/history/history',
    'pages/company/company', 'pages/migration/migration', 'pages/team/team']) {
    const p = loadPage(route);
    const cc = makeCtx(p, route, {});
    try {
      if (p.onLoad) p.onLoad.call(cc, {});
      await flush(4);
      if (p.onShow) p.onShow.call(cc);
      await flush(4);
    } catch (e) { bad.push(route + ': ' + e.message); }
  }
  assert.deepEqual(bad, [], '业主/守卫路径上有崩溃:\n' + bad.join('\n'));
});

test('不存在的 pid / 乱参数：页面要说清而不是崩', async function () {
  resetEnv({ 'user-role': 'company', 'project-list': [], 'sync-enabled': 'off' });
  const bad = [];
  const cases = [
    ['pages/project/project', { pid: 'missing-1' }],
    ['pages/construction/construction', { pid: 'missing-1' }],
    ['pages/quote/quote', { pid: '' }],
    ['pages/material/material', { pid: 'null' }],
    ['marketing/detail/detail', { id: 'nope' }],
    ['pages/join/join', { t: '%%%' }],
    ['pages/project/project', { pid: 'missing', view: 'owner' }]
  ];
  for (const [route, q] of cases) {
    const p = loadPage(route);
    if (!p) { bad.push(route + ' 载入失败'); continue; }
    const c = makeCtx(p, route, q);
    try {
      if (p.onLoad) p.onLoad.call(c, q);
      await flush();
      if (p.onShow) p.onShow.call(c);
      await flush(8);
    } catch (e) { bad.push(route + ' ' + JSON.stringify(q) + ': ' + e.message); }
  }
  assert.deepEqual(bad, [], '坏参数导致崩溃:\n' + bad.join('\n'));
});

test('不存在的 pid 进入项目相关页：只说「项目不存在」，不摆业务表单', async function () {
  resetEnv({
    'user-role': 'company',
    'project-list': [{ pid: 'smoke-1', name: '张女士', rooms: [], construction: {}, constructionMeta: {}, constructionState: {} }],
    'current-project': 'smoke-1',
    'measure-draft': { pid: 'smoke-1', rooms: [{ id: 1, photos: [] }] },
    'sync-enabled': 'off'
  });
  const routes = ['pages/quote/quote', 'pages/material/material', 'pages/measure/measure', 'pages/construction/construction'];
  const bad = [];
  for (const route of routes) {
    const r = await runPage(route, { query: { pid: 'P-NOT-EXIST-9' } });
    if (r.errs.length) bad.push(route + ' 崩: ' + r.errs.join(' | '));
    if (!r.data || r.data.notFound !== true) bad.push(route + ' 没进兜底态（notFound=' + (r.data && r.data.notFound) + '）');
    if (r.data && String(r.data.nfText || '').indexOf('项目不存在') !== 0) bad.push(route + ' 兜底文案不对: ' + (r.data && r.data.nfText));
  }
  // 草稿槽是全局单槽：假 pid 那份不能把用户真正在录的那份顶掉
  const draft = store['measure-draft'];
  if (!draft || draft.pid !== 'smoke-1') bad.push('measure-draft 被假 pid 改写: ' + JSON.stringify(draft));
  assert.deepEqual(bad, [], '无效 pid 兜底不合格:\n' + bad.join('\n'));
});

test('兜底页接线：业务根节点必须让位，水印/报价单模板不吃 pid', function () {
  const bad = [];
  ['quote', 'material', 'measure', 'construction'].forEach((p) => {
    const w = fs.readFileSync(path.join(ROOT, 'pages', p, p + '.wxml'), 'utf8');
    if (w.indexOf('<import src="/common/project-not-found.wxml"') < 0) bad.push(p + ' 没 import 兜底模板');
    if (w.indexOf('<template is="projectNotFound"') < 0) bad.push(p + ' 没渲染兜底模板');
    w.split('\n').forEach((line, i) => {
      if (/^<view class="(page|action-bar)[ "]/.test(line) && line.indexOf('notFound') < 0) {
        bad.push(p + '.wxml:' + (i + 1) + ' 业务根节点没被兜底态挡住 → ' + line.trim());
      }
    });
  });
  // 这两个页是公司级工具，全文不读 pid：带不存在的 pid 进来照常编辑公司设置是正确行为，不是缺陷
  ['watermark', 'quote-tpl'].forEach((p) => {
    const js = fs.readFileSync(path.join(ROOT, 'pages', p, p + '.js'), 'utf8');
    if (/getProject|\bpid\b/.test(js)) bad.push(p + ' 开始读 pid 了，兜底页清单要同步加上');
  });
  assert.deepEqual(bad, [], '兜底接线不合格:\n' + bad.join('\n'));
});

test('兜底页两个出口：返回可用，「按新客户重新填」要清掉脏 pid 并把本页开成独立工具', async function () {
  resetEnv({
    'user-role': 'company',
    'project-list': [{ pid: 'smoke-1', name: '张女士', rooms: [], construction: {}, constructionMeta: {}, constructionState: {} }],
    'current-project': 'smoke-1',
    'sync-enabled': 'off'
  });
  const bad = [];
  for (const route of ['pages/quote/quote', 'pages/material/material', 'pages/measure/measure', 'pages/construction/construction']) {
    const p = loadPage(route);
    const c = makeCtx(p, route, { pid: 'P-NOT-EXIST-9' });
    p.onLoad.call(c, { pid: 'P-NOT-EXIST-9' });
    await flush();
    if (c.data.notFound !== true) { bad.push(route + ' 没进兜底态'); continue; }
    if (typeof c.nfBack !== 'function') bad.push(route + ' 没有 nfBack，返回按钮是死的');
    if (route === 'pages/construction/construction') {
      // 工地页必须挂在真实项目上，没有「按新客户重新填」这条路
      if (c.data.nfFresh) bad.push(route + ' 不该给兜底页加「重新填」入口');
      continue;
    }
    if (!c.data.nfFresh) bad.push(route + ' 兜底页缺「按新客户重新…」');
    if (typeof c.nfStartFresh !== 'function') bad.push(route + ' 没有重开入口的处理函数');
    c.nfStartFresh();
    await flush();
    if (c.data.notFound !== false) bad.push(route + ' 点「重新填」后还卡在兜底态');
    if (c.data.pid) bad.push(route + ' 点「重新填」后脏 pid 没清掉: ' + c.data.pid);
  }
  assert.deepEqual(bad, [], '兜底页出口不合格:\n' + bad.join('\n'));
});

test('登录成功后 onShow 链路：网络返回缺字段也不能崩', async function () {
  resetEnv({ 'sync-enabled': 'off' });
  netImpl = (body) => {
    const a = body && body.action;
    if (a === 'login') return { ok: 1, token: 'T'.repeat(148), expires: Date.now() + 3600000, uid: 'u1' };
    if (a === 'pull') return { ok: 1 };
    if (a === 'push') return { ok: 1, synced: 0 };
    return { ok: 1 };
  };
  const bad = [];
  for (const route of ['pages/index/index', 'pages/mine/mine', 'pages/sync/sync', 'pages/sites/sites']) {
    const p = loadPage(route);
    const c = makeCtx(p, route, {});
    try {
      if (p.onLoad) p.onLoad.call(c, {});
      await flush();
      if (p.onShow) p.onShow.call(c);
      await flush(10);
    } catch (e) { bad.push(route + ': ' + e.message); }
  }
  assert.deepEqual(bad, [], '登录态下 onShow 链路崩:\n' + bad.join('\n'));
});

test('冒烟自身有效：故意让页面崩一次，必须被抓出来', async function () {
  resetEnv(null);
  const route = 'pages/about/about';
  const boom = (pageObj) => {
    pageObj.onShow = function () { throw new Error('SMOKE_SENTINEL_SHOW'); };
    pageObj.onLoad = function () { throw new Error('SMOKE_SENTINEL_LOAD'); };
  };
  const r = await runPage(route, {}, boom);
  assert.ok(r.errs.some((x) => /SMOKE_SENTINEL_LOAD/.test(x)), 'onLoad 里的崩溃没被跑到');
  assert.ok(r.errs.some((x) => /SMOKE_SENTINEL_SHOW/.test(x)), 'onShow 里的崩溃没被跑到');

  // 正常一遍必须经过 app.js 的主题包装，否则前面的「通过」是空跑
  const clean = await runPage(route, {});
  assert.ok(themeWrapped(clean.data), 'app.js 的主题包装没生效，冒烟测的不是真实入口');
});

test('app.onLaunch 本身不报错', function () {
  resetEnv(null);
  assert.deepEqual(consoleErrors, [], 'onLaunch 链路里有异常: ' + consoleErrors.join(' | '));
});
