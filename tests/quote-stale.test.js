// 走查 #1：报价结果出来后，喂给这次估算的数据（量房记录、口径单价）又变了，
// 结果页会不会停在旧数字上不出声。这是全站唯一会把错数字直接递到客户手上的口子。
// 结果页与表单页是 wx:if 互斥的，所以真实可达路径是：估算 → 去「现场量房」/「报价口径」改数据 → 返回。
const test = require('node:test');
const assert = require('node:assert/strict');

let project = null;
let planOverride = {};
global.wx = {
  vibrateShort() {}, showToast() {}, showModal() {},
  getStorageSync(k) { return k === 'local-plan-override' ? planOverride : ''; },
  setStorageSync() {}
};
global.getApp = () => ({
  getCompany: () => ({ brand: '' }),
  getProject: () => project
});
global.Page = (obj) => { global.__quotePage = obj; };
require('../miniprogram/pages/quote/quote.js');
const page = global.__quotePage;

function room(name, l, w) {
  return {
    name: name, l: String(l), w: String(w),
    demo: { tileFloor: { on: true, qty: 0, auto: true }, tileWall: { on: true, qty: 0, auto: true } }
  };
}

// 模拟「刚估算完、结果页正在显示」：回填时按生产代码同样的方式存下当次输入指纹
function shown(rooms) {
  project = { pid: 'p1', rooms: rooms };
  const c = Object.create(page);
  c.data = {
    pid: 'p1', showResult: true, scope: 'whole', whHouse: 'old', whMode: 'full', whGrade: 'mid',
    whInput: 'detail', whArea: '', detailAreas: {}, bathCount: 1, dims: {}, activeSpaces: [],
    lcSpaces: {}, mainSel: {}, setup: {}, mat: null, recDirty: false
  };
  c.setData = function (patch) { Object.assign(this.data, patch); };
  c.scheduleDraft = function () {};
  c.saveSetup = function () {};
  c.refreshMatView = function () {};
  page.onShow.call(c);
  c._calcSig = page.calcSignature.call(c);
  return c;
}

test('量房改了再回结果页：必须点亮重新估算提示条', function () {
  const c = shown([room('厨房', 3, 2), room('卫生间', 2, 2)]);
  assert.equal(c.data.recDirty, false, '刚估算完不该亮');

  project.rooms.push(room('阳台', 3, 1.5));   // 用户回现场补量了一间阳台
  page.onShow.call(c);
  assert.equal(c.data.recDirty, true, '金额还是旧房间算出来的，必须提示按最新数据重新估算');
});

test('报价口径单价改了再回结果页：同样要点亮', function () {
  const c = shown([room('厨房', 3, 2)]);
  planOverride = { kitchen: { wl: 999, wh: 1500 } };
  page.onShow.call(c);
  assert.equal(c.data.recDirty, true, '单价改了区间就跟着变，不能不吭声');
  planOverride = {};
});

test('数据没变时反复回结果页：不许误亮提示条', function () {
  const c = shown([room('厨房', 3, 2)]);
  page.onShow.call(c);
  page.onShow.call(c);
  assert.equal(c.data.recDirty, false, '没改数据就不该出现要重新估算的提示');
});

test('本次还没估算过：不凭指纹误判', function () {
  project = { pid: 'p1', rooms: [room('厨房', 3, 2)] };
  const c = Object.create(page);
  c.data = { pid: 'p1', showResult: true, scope: 'whole', detailAreas: {}, dims: {}, activeSpaces: [], lcSpaces: {}, mainSel: {}, setup: {} };
  c.setData = function (patch) { Object.assign(this.data, patch); };
  c.scheduleDraft = function () {};
  c.saveSetup = function () {};
  c.refreshMatView = function () {};
  page.onShow.call(c);
  assert.equal(c.data.recDirty, undefined, '没估算过就没有可比的指纹，不该点亮');
});

test('提示条在结果页和表单页都渲染，且不挂在量房记录卡片里', function () {
  const fs = require('fs');
  const path = require('path');
  const wxml = fs.readFileSync(path.join(__dirname, '..', 'miniprogram', 'pages', 'quote', 'quote.wxml'), 'utf8');
  // 按两个渲染分支各自的条件取正文，别写死整串条件（兜底守卫会在条件前面加 !notFound）
  const parts = wxml.split(/<view class="page" wx:if="([^"]+)">/);
  let formPage = ''; let resultPage = '';
  for (let i = 1; i < parts.length; i += 2) {
    if (parts[i].indexOf('!showResult') >= 0) formPage = parts[i + 1];
    if (parts[i].indexOf('showResult') >= 0 && parts[i].indexOf('!showResult') < 0) resultPage = parts[i + 1];
  }
  assert.ok(formPage, '没找到表单分支');
  assert.ok(resultPage, '没找到结果分支');
  assert.ok(resultPage.indexOf('class="rec-recalc"') >= 0, '结果页要有重新估算提示条');
  assert.ok(formPage.indexOf('class="rec-recalc"') >= 0, '表单页也要有，改完口径当场能看到');
  assert.ok(resultPage.indexOf('class="rec-recalc"') < resultPage.indexOf('class="result-hero"'), '提示条要排在金额前面');
});
