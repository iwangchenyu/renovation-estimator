// 公司配置同步内核：云覆盖本机、pending 不被旧值覆盖、恢复默认清空云端、换公司清本机。
const test = require('node:test');
const assert = require('node:assert/strict');

const store = {};
const toasts = [];
global.wx = {
  getStorageSync: (k) => store[k],
  setStorageSync: (k, v) => { store[k] = v; },
  removeStorageSync: (k) => { delete store[k]; },
  showToast: (o) => { toasts.push(o && o.title); }
};

const api = require('../miniprogram/utils/api.js');
const companySettings = require('../miniprogram/utils/company-settings.js');
const quoteTemplate = require('../miniprogram/utils/quote-template.js');
const matPrice = require('../miniprogram/utils/mat-price.js');
const waterPrice = require('../miniprogram/utils/water-price.js');
const localPlan = require('../miniprogram/utils/local-plan.js');

let bound = true;
let settingsResp = null;
let calls = [];
let saveImpl = null;

api.isBound = () => bound;
api.getCompanySettings = () => Promise.resolve(settingsResp);
api.saveCompanySetting = (key, value) => {
  calls.push({ key: key, value: value });
  return saveImpl ? saveImpl(key, value) : Promise.resolve({ ok: 1 });
};

function reset() {
  companySettings.resetLocal();
  calls = [];
  toasts.length = 0;
  saveImpl = null;
  bound = true;
  settingsResp = null;
}

test('拉取后云端配置覆盖本机六类设置', async function () {
  reset();
  settingsResp = {
    ok: 1, company: 'c1', is_admin: 1, name: '张三', member_uid: 'u1', team: 3,
    settings: {
      profile: { brand: '云端品牌', company: '云端公司', watermark: { set: true, name: '云端品牌', phone: '13800000000' } },
      tpl: { title: '云端模板', fontSize: 'lg', terms: false, wetSplit: false },
      water_start: { price: 3000, points: 5 },
      mat_price: { doorWood: 1500 },
      local_plan: { kitchen: { wl: 320, wh: 500 } },
      ui: { company: { order: ['a'] } }
    }
  };
  await companySettings.pull(true);

  assert.equal(wx.getStorageSync('company-config').brand, '云端品牌');
  assert.equal(quoteTemplate.get().title, '云端模板');
  assert.deepEqual(waterPrice.getStart(), { price: 3000, points: 5 });
  assert.equal(matPrice.flat().doorWood, 1500);
  assert.equal(wx.getStorageSync('local-plan-override').kitchen.wl, 320);
  assert.deepEqual(wx.getStorageSync('ui-config-override'), { company: { order: ['a'] } });
  assert.equal(companySettings.isAdmin(), true);
  assert.equal(companySettings.teamCount(), 3);
  assert.ok(companySettings.lastSync() > 0);
  assert.equal(calls.length, 0, '云端已有的项不需要回传');
});

test('拉取期间的本机改动不被云端旧值覆盖，随后补传', async function () {
  reset();
  wx.setStorageSync('local-plan-override', { kitchen: { wl: 333, wh: 444 } });
  settingsResp = {
    ok: 1, company: 'c1', is_admin: 1, member_uid: 'u1',
    settings: { local_plan: { kitchen: { wl: 300, wh: 480 } } }
  };
  const pulling = companySettings.pull(true);
  // 拉取尚未落地时用户保存了本机价目
  const pushed = await companySettings.pushKey('local_plan');
  await pulling;

  assert.equal(pushed.queued, true);
  assert.equal(wx.getStorageSync('local-plan-override').kitchen.wl, 333);
  assert.equal(companySettings.hasPending('local_plan'), false);
  const uploaded = calls.filter((c) => c.key === 'local_plan');
  assert.equal(uploaded.length, 1);
  assert.equal(uploaded[0].value.kitchen.wl, 333);
});

test('恢复默认后云端对应项也被清空', async function () {
  reset();
  settingsResp = { ok: 1, company: 'c1', is_admin: 1, member_uid: 'u1', settings: {} };
  await companySettings.pull(true);

  localPlan.setPrices('kitchen', { wl: 333, wh: 444 });
  await companySettings.pushKey('local_plan');
  assert.equal(calls.length, 1);
  assert.equal(calls[0].value.kitchen.wl, 333);

  localPlan.reset();
  await companySettings.pushKey('local_plan', true);
  assert.deepEqual(calls[calls.length - 1], { key: 'local_plan', value: {} });
  assert.equal(companySettings.hasPending('local_plan'), false);
});

test('换公司时清空上一家公司的本机配置', async function () {
  reset();
  settingsResp = {
    ok: 1, company: 'c1', is_admin: 1, member_uid: 'u1',
    settings: { profile: { brand: 'A 公司' }, local_plan: { kitchen: { wl: 320, wh: 500 } } }
  };
  await companySettings.pull(true);
  assert.equal(wx.getStorageSync('company-config').brand, 'A 公司');

  settingsResp = { ok: 1, company: 'c2', is_admin: 1, member_uid: 'u1', settings: {} };
  await companySettings.pull(true);
  assert.equal(wx.getStorageSync('company-config'), undefined);
  assert.equal(wx.getStorageSync('local-plan-override'), undefined);
  assert.equal(companySettings.lastSync() > 0, true);
});

test('非管理员不补传本机配置，挂起的改动直接作废', async function () {
  reset();
  wx.setStorageSync('local-plan-override', { kitchen: { wl: 333, wh: 444 } });
  wx.setStorageSync('company-settings-pending', { local_plan: 1 });
  settingsResp = {
    ok: 1, company: 'c1', is_admin: 0, member_uid: 'u1',
    settings: { profile: { brand: '只读公司' } }
  };
  await companySettings.pull(true);

  assert.equal(companySettings.isAdmin(), false);
  assert.deepEqual(wx.getStorageSync('company-settings-pending'), {});
  assert.equal(calls.length, 0);
  assert.equal(wx.getStorageSync('company-config').brand, '只读公司');
});

test('未绑定云同步时保存只排队不上传', async function () {
  reset();
  bound = false;
  localPlan.setPrices('kitchen', { wl: 333, wh: 444 });
  const r = await companySettings.pushKey('local_plan');
  assert.equal(r.ok, true);
  assert.equal(r.queued, true);
  assert.equal(companySettings.hasPending('local_plan'), true);
  assert.equal(calls.length, 0);
});

// ===== 保存按钮的云端结果要如实说 =====
// pushKey 失败是 resolve({ok:false})，不是 reject；只挂 .catch 会把失败整个吞掉。

async function adminReady() {
  settingsResp = { ok: 1, company: 'c1', is_admin: 1, member_uid: 'u1', settings: {} };
  await companySettings.pull(true);
  localPlan.setPrices('kitchen', { wl: 333, wh: 444 });
  toasts.length = 0;
}

test('云端上传失败：本机留着、pending 留着，并告诉用户云端没同步', async function () {
  reset();
  await adminReady();
  saveImpl = () => Promise.reject(Object.assign(new Error('网络不可用'), { code: 'network' }));

  const r = await companySettings.pushKeyReport('local_plan');
  assert.equal(r.ok, false);
  assert.equal(calls.length, 1, '要真的试着上传过');
  assert.deepEqual(toasts, ['已存本机，云端未同步']);
  assert.equal(wx.getStorageSync('local-plan-override').kitchen.wl, 333);
  assert.equal(companySettings.hasPending('local_plan'), true, '失败要留 pending 等下次补传');
});

test('不是管理员：不上传，说明云端要管理员改', async function () {
  reset();
  settingsResp = { ok: 1, company: 'c1', is_admin: 0, member_uid: 'u1', settings: {} };
  await companySettings.pull(true);
  localPlan.setPrices('kitchen', { wl: 333, wh: 444 });
  toasts.length = 0;

  const r = await companySettings.pushKeyReport('local_plan');
  assert.equal(r.ok, false);
  assert.equal(r.reason, 'forbidden');
  assert.equal(calls.length, 0);
  assert.deepEqual(toasts, ['仅本机生效，云端需管理员改']);
});

test('上传成功或只是排队：不多弹提示，免得盖掉「已保存」', async function () {
  reset();
  await adminReady();
  const r = await companySettings.pushKeyReport('local_plan');
  assert.equal(r.ok, true);
  assert.deepEqual(toasts, []);

  bound = false;
  const q = await companySettings.pushKeyReport('local_plan');
  assert.equal(q.ok, true);
  assert.equal(q.queued, true);
  assert.deepEqual(toasts, []);
});

test('常用品牌与保修年限随公司下发，云端没填时本机也跟着清', async function () {
  reset();
  settingsResp = {
    ok: 1, company: 'c1', is_admin: 1, member_uid: 'u1',
    settings: { profile: { brand: 'A', brands: '日丰、立邦' }, tpl: { warranty: '装饰5年' } }
  };
  await companySettings.pull(true);
  assert.equal(wx.getStorageSync('company-config').brands, '日丰、立邦');
  assert.equal(quoteTemplate.get().warranty, '装饰5年');
  assert.ok(companySettings.PROFILE_FIELDS.indexOf('brands') >= 0, 'brands 要能上传');

  settingsResp = {
    ok: 1, company: 'c1', is_admin: 1, member_uid: 'u1',
    settings: { profile: { brand: 'A' }, tpl: {} }
  };
  await companySettings.pull(true);
  assert.equal(wx.getStorageSync('company-config').brands, undefined);
  assert.equal(quoteTemplate.get().warranty, '');
});
