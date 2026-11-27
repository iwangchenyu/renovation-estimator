// 批五回归：未配公司不烧占位水印；备份/恢复走真实配置键，合并不覆盖云端下发的本机配置。
const test = require('node:test');
const assert = require('node:assert/strict');

const store = {};
const toasts = [];
global.wx = {
  getStorageSync: (k) => (store[k] === undefined ? '' : store[k]),
  setStorageSync: (k, v) => { store[k] = v; },
  removeStorageSync: (k) => { delete store[k]; },
  showToast: (o) => { toasts.push(o && o.title); }
};

// 与 app.js 一致：未配置时也返回占位品牌，水印内核不能把它烧进照片
global.getApp = () => ({
  getCompany: () => Object.assign(
    { brand: '装修助手', company: '我的装修公司', phone: '', city: '', slogan: '量房 · 报价 · 施工留档' },
    store['company-config'] || {}
  )
});

const brand = require('../miniprogram/utils/brand.js');
const watermark = require('../miniprogram/utils/watermark.js');
const migration = require('../miniprogram/utils/migration.js');
const companySettings = require('../miniprogram/utils/company-settings.js');

function clearStore() {
  Object.keys(store).forEach((k) => { delete store[k]; });
}

function mockCtx() {
  const calls = [];
  return {
    calls,
    size: 20,
    setGlobalAlpha() {},
    setFillStyle(c) { calls.push(['fill', c]); },
    fillRect(x, y, w, h) { calls.push(['rect', x, y, w, h]); },
    setTextAlign() {},
    setFontSize(s) { this.size = s; },
    fillText(t, x, y) { calls.push(['text', String(t), x, y]); },
    measureText(t) { return { width: String(t).length * this.size }; }
  };
}

function texts(ctx) {
  return ctx.calls.filter((c) => c[0] === 'text').map((c) => c[1]);
}

test('未配置公司：水印为空，hasContent 拦住烧录', function () {
  clearStore();
  const wm = brand.getWatermark();
  assert.equal(wm.name, '', '不能把占位「装修助手」当品牌');
  assert.equal(watermark.hasContent(wm), false);
});

test('配置过公司：水印跟随公司简称与电话', function () {
  clearStore();
  store['company-config'] = { brand: '王师傅装修', phone: '029-88886666' };
  const wm = brand.getWatermark();
  assert.equal(wm.name, '王师傅装修');
  assert.equal(wm.phone, '029-88886666');
  assert.equal(watermark.hasContent(wm), true);
});

test('独立水印与旧版 brand-config 仍优先于公司默认', function () {
  clearStore();
  store['company-config'] = { brand: '王师傅装修', watermark: { name: '独立水印', set: true } };
  assert.equal(brand.getWatermark().name, '独立水印');
  clearStore();
  store['brand-config'] = { name: '旧版水印', phone: '123' };
  assert.equal(brand.getWatermark().name, '旧版水印');
});

test('primaryText 无品牌不造占位文案：联系方式独立成行，皆空返回空串', function () {
  assert.equal(watermark.primaryText({ phone: '029-88886666' }), '029-88886666');
  assert.equal(watermark.primaryText({}), '');
  assert.equal(watermark.primaryText({ name: '王师傅装修', phone: '029-88886666' }), '王师傅装修 · 029-88886666');
});

test('文档页脚：只有联系方式时不出现占位品牌；全空不绘制', function () {
  const ctx = mockCtx();
  watermark.drawDoc(ctx, { phone: '029-88886666', showPlace: false, showTime: false }, 750, 1200, '2026-11-09');
  const t = texts(ctx);
  assert.ok(t.includes('029-88886666'));
  assert.ok(!t.includes('装修助手'));
  const empty = mockCtx();
  watermark.drawDoc(empty, {}, 750, 1200, '2026-11-09');
  assert.equal(empty.calls.length, 0);
});

test('导出备份读取真实键 company-config / brand-config，忽略死键', function () {
  clearStore();
  store['project-list'] = [{ pid: 'p1', name: '项目一' }];
  store['company-config'] = { brand: '王师傅装修', watermark: { name: '王师傅装修', set: true } };
  store['brand-config'] = { name: '旧版水印' };
  store['company'] = { brand: '死键公司' };
  store['brand'] = '死键水印';
  const data = migration.exportProjects();
  assert.equal(data.company.brand, '王师傅装修');
  assert.equal(data.company.watermark.name, '王师傅装修');
  assert.equal(data.brand.name, '旧版水印');
  assert.equal(data.projects.length, 1);
});

function backupData() {
  return {
    version: 1,
    projects: [{ pid: 'p1', name: '项目一' }],
    company: { brand: '备份公司', phone: '029-12345678' },
    brand: { name: '备份水印', phone: '029-12345678' }
  };
}

test('合并导入：本机未配置时补入公司资料与水印，并报告恢复项', function () {
  clearStore();
  const res = migration.importProjects(backupData(), { overwrite: false });
  assert.equal(store['company-config'].brand, '备份公司');
  assert.equal(store['brand-config'].name, '备份水印');
  assert.equal(res.settings, '公司资料、水印设置');
  assert.equal(res.added, 1);
  assert.equal(store['company'], undefined, '不再写死键');
  assert.equal(store['brand'], undefined);
});

test('合并导入：本机已配置（含云端下发）不被备份覆盖', function () {
  clearStore();
  store['company-config'] = { brand: '本机公司' };
  store['brand-config'] = { name: '本机水印' };
  const res = migration.importProjects(backupData(), { overwrite: false });
  assert.equal(store['company-config'].brand, '本机公司');
  assert.equal(store['brand-config'].name, '本机水印');
  assert.equal(res.settings, '');
});

test('覆盖导入：公司资料与水印整体替换', function () {
  clearStore();
  store['company-config'] = { brand: '本机公司' };
  store['brand-config'] = { name: '本机水印' };
  const res = migration.importProjects(backupData(), { overwrite: true });
  assert.equal(store['company-config'].brand, '备份公司');
  assert.equal(store['brand-config'].name, '备份水印');
  assert.equal(res.settings, '公司资料、水印设置');
});

test('旧格式备份（空公司/空水印）不触发恢复，也不写死键', function () {
  clearStore();
  const res = migration.importProjects({ version: 1, projects: [{ pid: 'p2' }], company: {}, brand: '' }, {});
  assert.equal(res.settings, '');
  assert.equal(store['company-config'], undefined);
  assert.equal(store['brand-config'], undefined);
  assert.equal(store['company'], undefined);
});

test('只有独立水印（无公司简称）也算有效配置，可导出可恢复', function () {
  clearStore();
  store['company-config'] = { watermark: { name: '独立水印', set: true } };
  const data = migration.exportProjects();
  clearStore();
  const res = migration.importProjects(data, { overwrite: false });
  assert.equal(res.settings, '公司资料');
  assert.equal(store['company-config'].watermark.name, '独立水印');
});

/* ---------------- 公司级配置也要跟着备份走 ---------------- */
// 云端同步下发六类配置，备份原来只带公司资料与水印两类。
// 没开云同步的公司换手机后，报价单模板、报价口径、界面设置会静默回到默认。

test('导出备份带上五类公司配置，清空过的字段原样保留', function () {
  clearStore();
  store['project-list'] = [{ pid: 'p1' }];
  store['ui-config-override'] = { company: { menu: { order: ['album'] } } };
  store['quote-template'] = { tax: '', notes: ['第一条'] };
  store['local-plan-override'] = { wall: { wl: 30 } };
  store['water-start'] = { price: 800, points: 6 };
  store['mat-price-override'] = { tile: 88 };
  const data = migration.exportProjects();
  assert.equal(data.version, 2);
  assert.deepEqual(Object.keys(data.settings).sort(),
    ['local_plan', 'mat_price', 'tpl', 'ui', 'water_start']);
  assert.equal(data.settings.tpl.tax, '', '公司清空的税金口径要原样带走');
  assert.equal(data.settings.mat_price.tile, 88);
  assert.equal(data.settings.ui.company.menu.order[0], 'album');
});

test('没配过的项不写进备份，空备份也不清掉本机配置', function () {
  clearStore();
  store['project-list'] = [{ pid: 'p1' }];
  const data = migration.exportProjects();
  assert.deepEqual(data.settings, {});
  clearStore();
  store['quote-template'] = { tax: '含税' };
  const res = migration.importProjects(data, { overwrite: true });
  assert.equal(res.settings, '');
  assert.equal(store['quote-template'].tax, '含税');
});

test('换手机场景：合并导入把公司配置一起带过去，清空的条款不复活', function () {
  clearStore();
  store['project-list'] = [{ pid: 'p1', name: '项目一' }];
  store['company-config'] = { brand: '王师傅装修' };
  store['quote-template'] = { payment: '签合同60% → 尾款40%', tax: '' };
  store['ui-config-override'] = { company: { menu: { hidden: ['marketing'] } } };
  store['mat-price-override'] = { tile: 88 };
  const data = migration.exportProjects();
  clearStore();
  const res = migration.importProjects(data, { overwrite: false });
  assert.equal(store['quote-template'].payment, '签合同60% → 尾款40%');
  assert.equal(store['quote-template'].tax, '', '清空的条款不能被默认值复活');
  assert.deepEqual(store['ui-config-override'].company.menu.hidden, ['marketing']);
  assert.equal(store['mat-price-override'].tile, 88);
  ['报价单模板', '界面设置', '主材设备单价'].forEach(function (label) {
    assert.ok(res.settings.indexOf(label) >= 0, '恢复项里没报告 ' + label);
  });
});

test('合并导入：本机已配过的项不被覆盖，没配过的仍补入', function () {
  clearStore();
  store['quote-template'] = { payment: '本机口径' };
  const res = migration.importProjects({
    version: 2,
    projects: [],
    settings: { tpl: { payment: '备份口径' }, mat_price: { tile: 88 } }
  }, { overwrite: false });
  assert.equal(store['quote-template'].payment, '本机口径');
  assert.equal(store['mat-price-override'].tile, 88);
  assert.equal(res.settings, '主材设备单价');
});

test('覆盖导入：公司配置整体替换', function () {
  clearStore();
  store['quote-template'] = { payment: '本机口径' };
  const res = migration.importProjects({
    version: 2, projects: [], settings: { tpl: { payment: '备份口径' } }
  }, { overwrite: true });
  assert.equal(store['quote-template'].payment, '备份口径');
  assert.equal(res.settings, '报价单模板');
});

test('旧版备份（version 1，无 settings）仍能导入，不动本机公司配置', function () {
  clearStore();
  store['quote-template'] = { payment: '本机口径' };
  const res = migration.importProjects(backupData(), { overwrite: true });
  assert.equal(res.added, 1);
  assert.equal(store['quote-template'].payment, '本机口径');
});

test('备份里的 settings 被改坏（数组/字符串/空对象）不会写进本机', function () {
  clearStore();
  migration.importProjects({
    version: 2, projects: [], settings: { tpl: [], ui: 'x', mat_price: {} }
  }, { overwrite: true });
  assert.equal(store['quote-template'], undefined);
  assert.equal(store['ui-config-override'], undefined);
  assert.equal(store['mat-price-override'], undefined);
});

/* ---------------- 外部备份的结构校验：脏数据不能进库 ---------------- */
// 备份文件是用户从聊天里选的，内容不可控。曾经 rooms 写成对象也能「导入成功」，
// 结果客户档案页打开就抛 rooms.filter is not a function，本机真实客户整个看不见。

function goodProject(pid, name) {
  return { pid: pid, name: name, rooms: [{ name: '客厅', photos: [] }], construction: {} };
}

function pids() {
  return (store['project-list'] || []).map(function (p) { return p.pid; });
}

test('rooms 写成对象的项目不入库，同批好项目照常导入并报告异常条数', function () {
  clearStore();
  store['project-list'] = [goodProject('real', '王先生')];
  const res = migration.importProjects({
    version: 2,
    projects: [{ pid: 'P-BAD', name: '脏项目', rooms: {} }, goodProject('P-OK', '李小姐')]
  }, { overwrite: false });
  assert.equal(res.added, 1);
  assert.equal(res.invalid, 1, '要报告有几条没进来');
  assert.deepEqual(pids(), ['real', 'P-OK']);
  assert.equal(store['project-list'].filter(function (p) { return p.pid === 'P-BAD'; }).length, 0);
});

test('异常项目要说得出是谁，用户才知道该去删哪条', function () {
  clearStore();
  const res = migration.importProjects({
    version: 2,
    projects: [{ pid: 'P-BAD', name: '翠屏湾1期', rooms: {} }]
  }, { overwrite: false });
  assert.match(res.invalidText, /翠屏湾1期/);
  assert.match(res.invalidText, /P-BAD/);
});

test('合并模式：脏数据不能把同 pid 的本机好记录换掉', function () {
  clearStore();
  store['project-list'] = [goodProject('P1', '王先生')];
  const res = migration.importProjects({
    version: 2,
    projects: [{ pid: 'P1', name: '王先生', rooms: { 0: { name: '客厅' } } }]
  }, { overwrite: false });
  assert.equal(res.invalid, 1);
  assert.equal(Array.isArray(store['project-list'][0].rooms), true, '本机 rooms 不能被换成对象');
  assert.deepEqual(store['project-list'][0].rooms, [{ name: '客厅', photos: [] }]);
});

test('覆盖模式：脏数据同样挡住，本机记录保持原样', function () {
  clearStore();
  store['project-list'] = [goodProject('P1', '王先生')];
  const res = migration.importProjects({
    version: 2,
    projects: [{ pid: 'P1', name: '王先生', rooms: '客厅' }]
  }, { overwrite: true });
  assert.equal(res.invalid, 1);
  assert.equal(res.updated, 0);
  assert.equal(Array.isArray(store['project-list'][0].rooms), true);
});

test('rooms 里混进 null 或字符串的房间，整条算异常', function () {
  clearStore();
  const res = migration.importProjects({
    version: 2,
    projects: [
      { pid: 'P-N', name: '空房间', rooms: [null] },
      { pid: 'P-S', name: '字符串房间', rooms: ['客厅'] }
    ]
  }, { overwrite: false });
  assert.equal(res.invalid, 2);
  assert.deepEqual(pids(), []);
});

test('照片列表写成对象、施工记录写成字符串都算异常', function () {
  clearStore();
  const res = migration.importProjects({
    version: 2,
    projects: [
      { pid: 'P-PH', name: '照片脏', rooms: [{ name: '客厅', photos: { 0: 'a.jpg' } }] },
      { pid: 'P-CON', name: '施工脏', rooms: [], construction: '开工了' }
    ]
  }, { overwrite: false });
  assert.equal(res.invalid, 2);
  assert.deepEqual(pids(), []);
});

test('正常的旧格式备份不被误伤：缺 rooms、空房间数组都照收', function () {
  clearStore();
  const res = migration.importProjects({
    version: 1,
    projects: [
      { pid: 'P-NO', name: '没有 rooms 字段' },
      { pid: 'P-EMP', name: '空 rooms', rooms: [] },
      { pid: 'P-ROOM', name: '有房间', rooms: [{ name: '客厅' }, { name: '卧室', photos: ['wxfile://a.jpg'] }] }
    ]
  }, { overwrite: false });
  assert.equal(res.invalid, 0);
  assert.equal(res.added, 3);
});

test('备份里一半好一半脏：好的一半仍要保住导入成功的结果', function () {
  clearStore();
  const res = migration.importProjects({
    version: 2,
    projects: [goodProject('P-A', '张总'), { pid: 'P-B', name: '坏数据', rooms: '空' }, goodProject('P-C', '刘姐')]
  }, { overwrite: false });
  assert.equal(res.added, 2);
  assert.equal(res.invalid, 1);
  assert.deepEqual(pids(), ['P-A', 'P-C']);
});

test('报价记录写成字符串、面积合计写成对象同样进不了库', function () {
  clearStore();
  const res = migration.importProjects({
    version: 2,
    projects: [
      { pid: 'P-Q', name: '报价脏', rooms: [], quote: '已报价' },
      { pid: 'P-A', name: '面积脏', rooms: [], sumFloor: { v: 80 } }
    ]
  }, { overwrite: false });
  assert.equal(res.invalid, 2);
  assert.match(res.invalidText, /报价/);
  assert.match(res.invalidText, /地面/);
  assert.deepEqual(pids(), []);
});

test('更高版本的备份被挡住，不静默丢字段', function () {
  assert.throws(function () {
    migration.fromJSON(JSON.stringify({ version: 3, projects: [] }));
  }, /版本过高/);
  assert.equal(migration.fromJSON(JSON.stringify({ version: 1, projects: [] })).version, 1);
});

/* ---------------- 权限被收回时不能静默丢掉待上传改动 ---------------- */

test('管理员权限被收回：清掉待上传队列并明确告知，不假装已同步', async function () {
  clearStore();
  toasts.length = 0;
  store['sync-token'] = 'T1';
  store['sync-expire'] = Math.floor(Date.now() / 1000) + 86400;
  store['company-settings-meta'] = { admin: false };
  store['company-settings-pending'] = { profile: 1, tpl: 2 };

  const n = await companySettings.flushPending();

  assert.equal(n, 0, '没资格上传就是 0 项');
  assert.deepEqual(store['company-settings-pending'], {}, '队列要清掉，不能一直挂着');
  assert.equal(toasts.length, 1, '悄悄丢掉会让用户以为已经同步到全公司');
  assert.match(toasts[0], /权限已收回/);
  assert.match(toasts[0], /2 项/, '要说清有几项没传上去');
});

test('未绑定账号时留着队列，也不弹提示', async function () {
  clearStore();
  toasts.length = 0;
  store['company-settings-pending'] = { profile: 1 };

  const n = await companySettings.flushPending();

  assert.equal(n, 0);
  assert.deepEqual(store['company-settings-pending'], { profile: 1 }, '离线改动要留着，绑定后再传');
  assert.deepEqual(toasts, []);
});