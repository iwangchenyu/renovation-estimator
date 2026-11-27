// 行为体检：把破坏性入口（清空当前、存储写满、删除链路）真的跑一遍，
// 看它到底动了什么。冒烟测试的 showModal 一律点「取消」，这些路径没被覆盖过。
// 不进 tests/：这里要暴露的是尚未授权修复的问题，不该把现状固化成断言。
const path = require('path');

const store = {};
let confirmNext = true;
const unlinked = [];
const toasts = [];
const fsStub = {
  unlink(o) {
    unlinked.push(o.filePath);
    o.success && o.success({});
    o.fail && null;
  },
  access(o) { o.success && o.success({}); },
  readFile(o) { o.fail && o.fail({}); },
  writeFile(o) { o.success && o.success({}); },
  stat(o) { o.success && o.success({ size: 1024, isFile: () => true }); },
  readdir(o) { o.success && o.success({ files: [] }); },
  copyFile(o) { o.success && o.success({}); }
};

global.wx = {
  getStorageSync: (k) => (store[k] === undefined ? '' : JSON.parse(JSON.stringify(store[k]))),
  setStorageSync: (k, v) => {
    // 真机单个 key 上限 1MB，超出会抛；这里按 storage-full 复现
    const size = JSON.stringify(v).length;
    if (store.__quota && size > store.__quota) {
      const e = new Error('setStorageSync:fail exceeded the maximum size');
      throw e;
    }
    store[k] = JSON.parse(JSON.stringify(v));
  },
  removeStorageSync: (k) => { delete store[k]; },
  getStorageInfoSync: () => ({ keys: Object.keys(store), currentSize: 100, limitSize: 10240 }),
  getFileSystemManager: () => fsStub,
  env: { USER_DATA_PATH: 'wxfile://usr' },
  showToast: (o) => toasts.push(String((o && o.title) || '')),
  hideToast() {}, showLoading() {}, hideLoading() {},
  showModal(o) {
    if (o && o.success) o.success({ confirm: confirmNext, cancel: !confirmNext });
  },
  showActionSheet(o) { if (o && o.success) o.success({ tapIndex: o.__tap || 0 }); },
  vibrateShort() {}, previewImage() {}, navigateTo() {}, switchTab() {}, redirectTo() {},
  createSelectorQuery: () => ({ in: () => q, select: () => q, selectAll: () => q,
    fields: () => q, boundingClientRect: () => q, scrollOffset: () => q, exec: () => q }),
  getSystemInfoSync: () => ({ windowWidth: 375, screenHeight: 667, pixelRatio: 2, SDKVersion: '3.0.0' }),
  getAppBaseInfo: () => ({ SDKVersion: '3.0.0' }),
  getWindowInfo: () => ({ windowWidth: 375, screenHeight: 667, pixelRatio: 2 }),
  getDeviceInfo: () => ({ brand: 'dev', model: 'dev' }),
  getSetting(o) { o.success({ authSetting: {} }); },
  getSavedFileList(o) { o.success({ fileList: [] }); },
  downloadFile: () => ({ onHeadersReceive() {}, abort() {} }),
  request(o) { o.success && o.success({ statusCode: 200, data: { ok: 1 } }); },
  uploadFile: () => ({ abort() {} }),
  login(o) { o.success && o.success({ code: 'C' }); },
  getImageInfo(o) { o.success && o.success({ width: 100, height: 100 }); },
  canvasToTempFilePath(o) { o.success && o.success({ tempFilePath: 'wxfile://c.png' }); },
  createCanvasContext: () => new Proxy({}, { get: () => () => ({ width: 10 }) })
};
const q = global.wx.createSelectorQuery();

let projects = {};
global.getApp = () => ({
  getCompany: () => ({ brand: '', phone: '' }),
  getProject: (pid) => (store['project-list'] || []).filter((x) => x.pid === pid)[0]
    ? JSON.parse(JSON.stringify(store['project-list'].filter((x) => x.pid === pid)[0])) : null,
  saveProject: (p) => {
    var list = store['project-list'] || [];
    var idx = -1;
    list.forEach((x, i) => { if (x.pid === p.pid) idx = i; });
    if (idx >= 0) list[idx] = JSON.parse(JSON.stringify(p)); else list.unshift(JSON.parse(JSON.stringify(p)));
    try {
      global.wx.setStorageSync('project-list', list);
      return true;
    } catch (e) { return false; }
  },
  setCurrentProject: (pid) => { store['current-project'] = pid; },
  migrateProjects: () => store['project-list'] || [],
  themePageStyle: () => '',
  isOwnerMode: () => false,
  guardOwnerPage: () => false,
  setHandoff() {}, takeHandoff() { return null; }, clearHandoff() {}
});

global.Page = (o) => { global.__page = o; };
const apiPath = require.resolve(path.join(__dirname, '..', 'miniprogram', 'utils', 'api.js'));
require.cache[apiPath] = {
  id: apiPath, filename: apiPath, loaded: true,
  exports: { isSyncOn: () => false, syncWanted: () => false, uploadPhoto: () => Promise.resolve(''),
    getToken: () => '', getSharedProject: () => Promise.resolve({}), pushAll: () => Promise.resolve({ ok: true }),
    pullMerge: () => Promise.resolve({ ok: true }), deleteProject: () => Promise.resolve({ ok: true }) }
};

const measure = require(path.join(__dirname, '..', 'miniprogram', 'pages', 'measure', 'measure.js'));
const page = global.__page;

function ctx(data) {
  return Object.assign(Object.create(page), {
    data: data,
    setData(patch, cb) { Object.assign(this.data, patch); if (cb) cb(); },
    recalc() {}, markDirty() {}, scheduleDraft() {}, saveDraft() { return true; },
    clearDraftFor() {}, setSaveState() {}, selectComponent: () => null,
    getTabBar: () => null
  });
}

const findings = [];
function report(title, detail, sev) {
  findings.push({ title, detail, sev: sev || '' });
  console.log('\n[' + (sev || '检查') + '] ' + title + '\n  ' + detail);
}

/* ---------- 1. 清空当前：已存项目的本机照片被删 ---------- */
(function () {
  const LOCAL1 = 'wxfile://usr/proj-a-1.jpg';
  const LOCAL2 = 'wxfile://usr/proj-a-2.jpg';
  const CDN = 'https://cdn/proj-a-3.jpg';
  const CDNLOCAL = 'wxfile://usr/proj-a-3-copy.jpg';
  store['project-list'] = [{
    pid: 'proj-a', name: '张女士 · 曲江 89㎡',
    rooms: [
      { id: 1, name: '客厅', type: '客厅', photos: [LOCAL1, LOCAL2], photoMeta: {} },
      { id: 2, name: '主卫', type: '卫生间', photos: [CDN], photoMeta: { [CDN]: { local: CDNLOCAL } } }
    ],
    sumFloor: '24.4', quote: null, construction: {}, constructionMeta: {}, constructionState: {}
  }];
  unlinked.length = 0; toasts.length = 0; confirmNext = true;

  const c = ctx({
    pid: 'proj-a', name: '张女士', rooms: JSON.parse(JSON.stringify(store['project-list'][0].rooms)),
    exportH: 1200, date: '2026-11-01', time: '10:00'
  });
  page.clearAll.call(c);

  const saved = store['project-list'].filter((p) => p.pid === 'proj-a')[0];
  const still = saved ? saved.rooms.reduce((n, r) => n + r.photos.filter((x) => typeof x === 'string' && x.indexOf('wxfile') === 0).length, 0) : -1;
  const deletedCdnCopy = unlinked.indexOf(CDNLOCAL) >= 0;

  if (saved && still > 0 && unlinked.indexOf(LOCAL1) >= 0) {
    report('清空当前会删掉「已存项目」仍在使用的本机照片',
      '项目 proj-a 还留在 project-list 里，rooms 仍引用 ' + still + ' 个本地路径：' +
      unlinked.filter((x) => x.indexOf('wxfile') === 0).join(', ') +
      ' 已被 unlink。下次从项目里打开这个量房单，照片全是白图。' +
      (deletedCdnCopy ? '已上云那张的本地副本 ' + CDNLOCAL + ' 也被一起删了。' : ''),
      '高危');
  } else {
    report('清空当前：已存项目的照片处理', 'saved=' + !!saved + ' still=' + still + ' unlinked=' + unlinked.join(','), '通过');
  }
})();

/* ---------- 2. 存储写满时保存是否静默失败 ---------- */
// 调用点现场扫，不把「哪几处没接返回值」写死在话术里：
// 上一版写死了 measure.js:1369 / quote.js:766… 修完之后那些行号全是假线索，
// 门禁照样报中危，反而没人再去核实真实状态。
function saveProjectSites() {
  const fsx = require('fs');
  const root = path.join(__dirname, '..', 'miniprogram', 'pages');
  const sites = [];
  (function walk(dir) {
    fsx.readdirSync(dir, { withFileTypes: true }).forEach(function (e) {
      const p = path.join(dir, e.name);
      if (e.isDirectory()) { walk(p); return; }
      if (!/\.js$/.test(e.name)) return;
      const rel = path.relative(path.join(__dirname, '..'), p).replace(/\\/g, '/');
      fsx.readFileSync(p, 'utf8').split('\n').forEach(function (line, i) {
        if (!/(app|getApp\(\))\s*\.\s*saveProject\s*\(/.test(line)) return;
        // 结果被接住：赋值 / 返回 / 条件 / 取反 / 三元；裸调一句不算
        const held = /(=|return|if\s*\(|\?|!!)/.test(line.replace(/getApp\(\)/g, ''));
        sites.push({ where: rel + ':' + (i + 1), held: held, text: line.trim() });
      });
    });
  })(root);
  return sites;
}

(function () {
  store.__quota = 24; // 任何超过 24 字节的 project-list 写入都当塞不下
  store['project-list'] = [{ pid: 'p-q', name: '旧', rooms: [], construction: {}, constructionMeta: {}, constructionState: {} }];
  toasts.length = 0;
  const ok = global.getApp().saveProject({ pid: 'p-q', name: '新名字很长很长长长长', rooms: [], construction: {}, constructionMeta: {}, constructionState: {} });
  store.__quota = 0;
  const sites = saveProjectSites();
  const loose = sites.filter((s) => !s.held);
  if (ok !== false) {
    report('存储写满', '桩没触发失败，ok=' + ok, '检查');
    return;
  }
  if (loose.length) {
    report('saveProject 写不进去只返回 false，' + loose.length + ' / ' + sites.length + ' 个调用点不看返回值',
      loose.map((s) => s.where + ' ' + s.text).join('\n  ') +
      '\n  这些点写不进去时页面仍按「已保存」显示，用户看不出本机数据其实没落盘。', '中危');
  } else {
    report('saveProject 写不进去只返回 false',
      '页面里 ' + sites.length + ' 个调用点全部接住返回值，失败会当场说出来。', '通过');
  }
})();

/* ---------- 3. 量房页照片回写的失败是否说得出 ---------- */
(function () {
  const fsx = require('fs');
  const src = fsx.readFileSync(path.join(__dirname, '..', 'miniprogram', 'pages', 'measure', 'measure.js'), 'utf8');
  const started = /this\.uploadRoomPhotos\(/.test(src);
  const consumed = /this\.uploadRoomPhotos\([^)]*\)\s*\.then\(/.test(src);
  const triState = /return\s+'failed'|===\s*'failed'/.test(src);
  report('量房页照片 URL 回写的失败处理',
    started && consumed && triState
      ? '回写结果分 noop / saved / failed 三档，调用方接住并写进状态行。'
      : 'uploadRoomPhotos 起了上传链，但' + (consumed ? '' : '调用方没接结果、') + (triState ? '' : '失败也没分档') +
        '：照片传上去了而项目里的路径没换过来时，页面停在「已存入项目」，云端与另一台设备的量房单其实缺照片。',
    started && consumed && triState ? '通过' : '中危');
})();

console.log('\n—— 共 ' + findings.length + ' 项 ——');
