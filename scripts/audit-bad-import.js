// 外部数据形状校验探针：
// 走真实的 utils/migration.js 导入链路（微信聊天里任意 .json → 导入），
// 再用真实的 pages/history/history.js 渲染列表，看坏形状的数据能不能一路进库并打崩页面。
const path = require('path');
const MP = path.join(__dirname, '..', 'miniprogram');

const store = {};
let captured = null;
const appObj = { globalData: {} };

global.wx = {
  getStorageSync: (k) => (k in store ? store[k] : ''),
  setStorageSync: (k, v) => { store[k] = JSON.parse(JSON.stringify(v)); },
  removeStorageSync: (k) => { delete store[k]; },
  getFileSystemManager: () => ({
    readFile(o) { o.success && o.success({ data: global.__fileJson }); },
    writeFile(o) { o.success && o.success({}); },
    unlink(o) { o.success && o.success({}); },
    accessSync() {}, mkdirSync() {}, copyFileSync() {},
  }),
  chooseMessageFile: () => {},
  showToast() {}, showLoading() {}, hideLoading() {}, showModal(o) { o.success && o.success({ confirm: false }); },
  showShareMenu() {}, hideShareMenu() {}, setNavigationBarTitle() {},
  navigateTo() {}, redirectTo() {}, switchTab() {}, reLaunch() {}, navigateBack() {},
  vibrateShort() {}, onError() {}, onUnhandledRejection() {}, onPageNotFound() {},
  getUpdateManager: () => ({ onCheckForUpdate() {}, onUpdateReady() {}, onCommitUpdate() {} }),
  onNetworkStatusChange() {}, getNetworkType(o) { o.success && o.success({ networkType: 'wifi' }); },
  getSystemInfoSync: () => ({ platform: 'android', windowWidth: 375, screenHeight: 667, statusBarHeight: 24 }),
  getAppBaseInfo: () => ({ SDKVersion: '3.0.0' }), getWindowInfo: () => ({ windowWidth: 375, statusBarHeight: 24 }),
  request(o) { o.success && o.success({ statusCode: 200, data: { ok: 1 } }); },
  uploadFile(o) { o.success && o.success({ statusCode: 200, data: '{"ok":1,"url":"https://cdn/x.jpg"}' }); },
  env: { USER_DATA_PATH: 'wxfile://usr' },
  setStorageSyncFailed: false
};
global.App = (o) => { Object.assign(appObj, o); };
global.Page = (o) => { captured = o; };
global.Component = () => {};
global.getApp = () => appObj;
global.getCurrentPages = () => [];

require(path.join(MP, 'app.js'));
const migration = require(path.join(MP, 'utils/migration.js'));

const CASES = [
  { label: 'rooms 是对象', patch: { rooms: {} } },
  { label: 'rooms 是字符串', patch: { rooms: 'abc' } },
  { label: 'rooms 是数字', patch: { rooms: 5 } },
  { label: 'rooms 里全是 null', patch: { rooms: [null, null] } },
  { label: 'construction 是数组', patch: { rooms: [], construction: [] } },
  { label: 'quote 是字符串', patch: { rooms: [], quote: '已报价' } },
  { label: 'sumFloor 是对象', patch: { rooms: [], sumFloor: { v: 80 } } },
  { label: 'photos 是字符串', patch: { rooms: [{ name: '客厅', photos: 'a.jpg', floorArea: '20' }] } },
  // 对照组：闸门不能把正常备份一起挡掉，否则用户以为数据全丢了
  { label: '正常记录（对照组）', patch: {}, expectOk: true }
];

const results = [];
function freshStore() {
  delete store['project-list'];
  delete store['migrated-v1'];
  store['project-list'] = [];
}

function buildFile(patch) {
  const p = Object.assign({
    pid: 'P-BAD-1', name: '坏数据客户', phone: '13800000000', addr: '某小区1-101',
    date: '2026-11-01', time: '10:00', rooms: [], sumFloor: '80', sumWall: '200'
  }, patch);
  return JSON.stringify({ version: migration.EXPORT_VERSION, exportedAt: '2026-11-16', projects: [p] });
}

(async () => {
for (const cs of CASES) {
  freshStore();
  global.__fileJson = buildFile(cs.patch);

  let importErr = null;
  let importRes = null;
  // 真实链路：微信聊天文件 → readFile → fromJSON → importProjects → project-list
  try {
    importRes = await migration.importFromFile('chatfile://x.json', {});
  } catch (e) { importErr = e; }

  const inList = (store['project-list'] || []).length;
  const acts = [];
  function tryAct(name, fn) {
    try { fn(); } catch (e) { acts.push(name + '：' + e.message); }
  }
  // 页面渲染：真实 history.js 的 refreshList
  if (inList) {
    captured = null;
    const histPath = path.join(MP, 'pages/history/history.js');
    delete require.cache[histPath]; // 每个用例都要重新跑一遍 Page()，否则只有第一轮拿得到页面
    require(histPath);
    const mk = (obj) => Object.assign({}, obj, {
      data: Object.assign({}, obj.data),
      setData(o) { Object.assign(this.data, o); },
      selectAll() { return { bindtap() {}, exec() {} }; },
      route: ''
    });
    tryAct('打开客户档案列表', () => mk(captured).refreshList());

    captured = null;
    const projPath = path.join(MP, 'pages/project/project.js');
    delete require.cache[projPath];
    try { require(projPath); } catch (e) { acts.push('载入项目详情页：' + e.message); }
    if (captured) {
      const pj = mk(captured);
      pj.data.pid = 'P-BAD-1';
      tryAct('打开项目详情', () => pj.onLoad({ pid: 'P-BAD-1' }));
      tryAct('刷新项目详情', () => pj.refresh && pj.refresh());
    }
  }
  // 删除：真实 app.deleteProject（撤销窗口 30 秒后落删就是走它）
  if (inList) {
    appObj.globalData.owner = { active: false, pid: '', token: '', via: '' };
    tryAct('删除该项目', () => { const r = appObj.deleteProject('P-BAD-1'); if (r && r.catch) r.catch(() => {}); });
  }
  results.push({
    label: cs.label,
    expectOk: !!cs.expectOk,
    importOk: !importErr && inList > 0,
    importErrMsg: importErr ? importErr.message : '',
    why: importRes && importRes.invalidText ? String(importRes.invalidText).split('：').slice(1).join('：') : '',
    renderErr: acts.length ? acts.join(' | ') : ''
  });
}
report();
})();

function report() {
  const leaked = results.filter((r) => !r.expectOk && r.importOk);
  const wronged = results.filter((r) => r.expectOk && !r.importOk);
  const crashed = results.filter((r) => r.renderErr);
  console.log('—— 外部导入数据形状校验（真实导入链路 + 真实列表页）——');
  results.forEach((r) => {
    const tag = r.renderErr ? '[崩] ' : r.importOk ? (r.expectOk ? '[入库] ' : '[漏过] ') : (r.expectOk ? '[误挡] ' : '[挡掉] ');
    console.log(
      tag + r.label +
      (!r.importOk && r.importErrMsg ? '  导入报错：' + r.importErrMsg : '') +
      (!r.importOk && r.why ? '  闸门说明：' + r.why : '') +
      (r.importOk && !r.renderErr ? (r.expectOk ? '  正常导入，页面正常' : '  提示「导入成功」，脏字段进了库') : '') +
      (r.renderErr ? '  → ' + r.renderErr : '')
    );
  });
  console.log('');
  console.log('脏字段漏过闸门、原样进库：' + leaked.length + ' / ' + (results.length - wronged.length - 1) + ' 例（期望 0）');
  console.log('正常备份被误挡：' + wronged.length + ' 例（期望 0）');
  console.log('进库后至少有一个用户操作（列表 / 详情 / 删除）抛异常：' + crashed.length + ' 例（期望 0）');
  if (leaked.length || wronged.length || crashed.length) {
    console.log('');
    console.log('闸门位置：utils/migration.js importProjects 逐条调 utils/project-shape.js inspect，');
    console.log('          不合格的不入库、在导入结果里按「N 条数据异常未导入」点名报出。');
    console.log('读取兜底：app.getProject / migrateProjects / saveProject 走 project-shape.js repair，');
    console.log('          已经躺在存储里的历史脏字段按「没有」归位，记录本身留在列表里（看得见才删得掉）。');
    process.exitCode = 1;
  } else {
    console.log('');
    console.log('结论：8 类脏字段全部挡在库外，正常备份不受影响。');
  }
}
