// 全站走查 #5 Major 之二：公司配置页/报价口径页在 pull() 回调里静默补传（pending 重试 +
// 云端缺项首次纳管），用户一个保存按钮都没点，本机值就变成了全公司值，页面上没有任何痕迹。
// 这里钉两件事：补传要留下可查的记录；两页都要把「有 N 项没上去 / 刚补传了 N 项」说出来并能重试。
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const store = {};
const toasts = [];
const saves = [];
let bound = true;
let cloudSettings = {};
let saveFails = false;

global.wx = {
  getStorageSync: (k) => (store[k] === undefined ? '' : JSON.parse(JSON.stringify(store[k]))),
  setStorageSync: (k, v) => { store[k] = JSON.parse(JSON.stringify(v)); },
  removeStorageSync: (k) => { delete store[k]; },
  getStorageInfoSync: () => ({ keys: Object.keys(store) }),
  getSystemInfoSync: () => ({ windowWidth: 390 }),
  showToast: (o) => { toasts.push((o && o.title) || ''); },
  showLoading() {}, hideLoading() {}, hideToast() {}, vibrateShort() {},
  showModal: (o) => { if (o.success) o.success({ confirm: true }); },
  enableAlertBeforeUnload() {}, disableAlertBeforeUnload() {},
  navigateTo() {}, navigateBack() {}, switchTab() {}, pageScrollTo() {},
  setNavigationBarColor() {}, getUpdateManager: () => ({ onUpdateReady() {}, applyUpdate() {} }),
  env: { USER_DATA_PATH: '/tmp/userdata' }
};

const apiPath = require.resolve('../miniprogram/utils/api.js');
require.cache[apiPath] = {
  id: apiPath, filename: apiPath, loaded: true,
  exports: {
    BASE: 'https://example.invalid/api.php',
    isBound: () => bound,
    syncWanted: () => bound,
    isSyncOn: () => bound,
    getToken: () => '',
    getCompanySettings: () => Promise.resolve({
      ok: true, company: 'XX装饰', is_admin: 1, name: '王师傅', member_uid: 'u1', team: 2,
      settings: cloudSettings
    }),
    saveCompanySetting: (key, value) => {
      saves.push(key);
      return saveFails ? Promise.reject(new Error('网络异常')) : Promise.resolve({ ok: true });
    }
  }
};

const cs = require('../miniprogram/utils/company-settings.js');

global.getApp = () => ({
  guardOwnerPage: () => false,
  getCompany: () => ({ brand: '王师傅', company: 'XX装饰', phone: '13800000000', city: '西安' }),
  setCompany: () => true,
  syncToCloud() {}
});

global.Page = (obj) => { global.__p = obj; };
require('../miniprogram/pages/company/company.js');
const companyPage = global.__p;
require('../miniprogram/pages/pricing/pricing.js');
const pricingPage = global.__p;

function ctx(page, extra) {
  const c = Object.assign(Object.create(page), {
    data: JSON.parse(JSON.stringify(page.data)),
    setData(patch) { Object.assign(this.data, patch); }
  });
  Object.assign(c.data, extra || {});
  c._enterAt = Date.now() - 60000;
  return c;
}

const ALL_LOCAL = {
  'company-config': { brand: '王师傅', company: 'XX装饰', phone: '13800000000' },
  'ui-config-override': { hidden: {} },
  'quote-template': { a: 1 },
  'local-plan-override': { plans: [] },
  'water-start': { start: 300 },
  'mat-price-override': { items: { '1': 100 } }
};

function reset(over) {
  Object.keys(store).forEach((k) => { delete store[k]; });
  Object.keys(ALL_LOCAL).forEach((k) => { store[k] = JSON.parse(JSON.stringify(ALL_LOCAL[k])); });
  toasts.length = 0; saves.length = 0;
  bound = true; saveFails = false;
  cloudSettings = {};
  Object.assign(store, over || {});
}

const settle = async () => { for (let i = 0; i < 10; i++) await new Promise((r) => setImmediate(r)); };

/* ---------------- 数据层：待上传条数 + 补传留痕 ---------------- */

test('本机改动上传不出去时，要能数出还有几项没上去', function () {
  reset();
  bound = false;
  return cs.pushKey('profile').then(function (r) {
    assert.equal(r.queued, true);
    assert.equal(cs.pendingCount(), 1, '离线时该记下这项待上传');
    return cs.pushKey('tpl');
  }).then(function () {
    assert.equal(cs.pendingCount(), 2);
  });
});

test('pull() 的自动补传要留下痕迹，不能再静默改完全公司', async function () {
  reset();
  cloudSettings = {};
  await cs.pull(true);
  assert.equal(saves.length > 0, true, '云端缺项时应把本机值补传上去');
  const up = cs.lastUpload();
  assert.equal(up.n, saves.length, '补传了几项要查得到，现在是 ' + JSON.stringify(up));
  assert.equal(up.at > 0, true, '还要有发生时间');
});

test('云端已齐时 pull() 不补传，也就不制造「刚上传过」的假记录', async function () {
  reset();
  cloudSettings = {
    profile: { brand: '王师傅' }, ui: { hidden: {} }, tpl: { a: 1 },
    local_plan: { plans: [] }, water_start: { start: 300 }, mat_price: { items: { '1': 100 } }
  };
  await cs.pull(true);
  assert.deepEqual(saves, []);
  assert.equal(cs.lastUpload().at, 0);
});

/* ---------------- 公司信息页 ---------------- */

test('公司信息页：有待上传时页头要说清几项没上去并给重试', function () {
  reset({ 'company-settings-pending': { profile: 1, tpl: 1 } });
  const c = ctx(companyPage);
  companyPage.refreshCloudTip.call(c);
  assert.match(c.data.cloudNotice, /2 项/, '要说清条数：' + c.data.cloudNotice);
  assert.match(c.data.cloudNotice, /未上传|没上传/);
  assert.equal(c.data.cloudRetry, true, '要给重试入口');
});

test('公司信息页：点重试真的把队列补上去，成功后状态行清空', async function () {
  reset({
    'company-settings-pending': { profile: 1 },
    'company-settings-meta': { admin: 1, company: 'XX装饰', at: Date.now() }
  });
  const c = ctx(companyPage);
  companyPage.retryCloud.call(c);
  await settle();
  assert.deepEqual(saves, ['profile'], '重试要触发上传');
  assert.equal(cs.pendingCount(), 0);
  assert.equal(c.data.cloudNotice, '', '传完了不能再挂着「未上传」');
});

test('公司信息页：本次进来刚自动补传过要说一句，别让人以为没人知道', function () {
  reset({
    'company-settings-meta': { admin: 1, company: 'XX装饰', at: Date.now(), up_n: 3, up_at: Date.now() }
  });
  const c = ctx(companyPage);
  companyPage.refreshCloudTip.call(c);
  assert.match(c.data.cloudNotice, /3 项/);
  assert.match(c.data.cloudNotice, /补传|上传/);
  assert.equal(c.data.cloudRetry, false);
});

test('公司信息页：上次进页面之前的补传不再翻出来提醒', function () {
  reset({
    'company-settings-meta': { admin: 1, company: 'XX装饰', at: 1, up_n: 3, up_at: 1000 }
  });
  const c = ctx(companyPage);
  c._enterAt = Date.now();
  companyPage.refreshCloudTip.call(c);
  assert.equal(c.data.cloudNotice, '');
});

/* ---------------- 报价口径页 ---------------- */

test('报价口径页：同样的待上传状态行，不能只在公司信息页说', function () {
  reset({ 'company-settings-pending': { mat_price: 1, water_start: 1 } });
  const c = ctx(pricingPage);
  pricingPage.refreshCloudTip.call(c);
  assert.match(c.data.cloudNotice, /2 项/);
  assert.equal(c.data.cloudRetry, true);
});

test('报价口径页：点重试把本机改动补传给云端', async function () {
  reset({
    'company-settings-pending': { water_start: 1 },
    'company-settings-meta': { admin: 1, company: 'XX装饰', at: Date.now() }
  });
  const c = ctx(pricingPage);
  pricingPage.retryCloud.call(c);
  await settle();
  assert.deepEqual(saves, ['water_start']);
  assert.equal(cs.pendingCount(), 0);
});

/* ---------------- 两页 WXML 都要真的渲染这一行 ---------------- */

test('两页 WXML 都把状态行与重试入口渲染出来', function () {
  [['company', '公司信息'], ['pricing', '报价口径']].forEach(function (pair) {
    const f = path.join(__dirname, '../miniprogram/pages/' + pair[0] + '/' + pair[0] + '.wxml');
    const w = fs.readFileSync(f, 'utf8');
    assert.match(w, /cloudNotice/, pair[1] + '页 WXML 没渲染 cloudNotice');
    assert.match(w, /bindtap="retryCloud"/, pair[1] + '页 WXML 没有重试入口');
  });
});
