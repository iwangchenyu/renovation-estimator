// 品牌库的「本工地采用」标：原先写死在描述里，等于替每一家公司承诺都用这几家。
// 现在按公司信息里填的常用品牌匹配，没填就一个标都不显示。
const test = require('node:test');
const assert = require('node:assert/strict');

const store = {};
global.wx = {
  getStorageSync: (k) => (store[k] === undefined ? '' : store[k]),
  setStorageSync: (k, v) => { store[k] = v; },
  removeStorageSync: (k) => { delete store[k]; },
  vibrateShort() {}, showToast() {}, setClipboardData() {},
  navigateTo() {}, pageScrollTo() {}, setNavigationBarColor() {},
  getSystemInfoSync: () => ({ windowWidth: 390 })
};

let company = {};
global.getApp = () => ({ getCompany: () => company, guardOwnerPage: () => false });
global.Page = (obj) => { global.__brand = obj; };
require('../miniprogram/pages/brand/brand.js');
const brand = global.__brand;

function ctx() {
  return {
    data: Object.assign({}, brand.data),
    setData(patch) { Object.assign(this.data, patch); }
  };
}

function brandsOf(c) {
  return c.data.groups.reduce((acc, g) => acc.concat(g.brands), []);
}

function usedNames(c) {
  return brandsOf(c).filter((b) => b.used).map((b) => b.n);
}

test('没填常用品牌：一个「本工地采用」标都不打', function () {
  company = {};
  const c = ctx();
  brand.applyFilter.call(c);
  assert.ok(brandsOf(c).length > 0, '品牌库本身要有内容');
  assert.deepEqual(usedNames(c), []);
});

test('描述里不再写死「本工地采用」与质保年限', function () {
  company = {};
  const c = ctx();
  brand.applyFilter.call(c);
  brandsOf(c).forEach((b) => {
    assert.ok(!/本工地/.test(b.d), b.n + ' 的描述不该替公司承诺采用：' + b.d);
    assert.ok(!/质保|保\d+年/.test(b.d), b.n + ' 的描述不该写死质保：' + b.d);
  });
});

test('填了哪些品牌就打哪些标，顿号逗号分号空格都认', function () {
  company = { brands: '日丰、立邦' };
  const c = ctx();
  brand.applyFilter.call(c);
  assert.deepEqual(usedNames(c), ['日丰', '立邦']);

  company = { brands: '日丰, 立邦；雨虹' };
  brand.applyFilter.call(c);
  assert.deepEqual(usedNames(c), ['日丰', '雨虹', '立邦']);
});

test('填了库里没有的品牌名不影响别的标，也不报错', function () {
  company = { brands: '某个不存在的牌子、日丰' };
  const c = ctx();
  brand.applyFilter.call(c);
  assert.deepEqual(usedNames(c), ['日丰']);
});

test('按档次筛选后打标跟着筛，不会因为筛选漏标', function () {
  company = { brands: '日丰、立邦' };
  const c = ctx();
  c.data.levelFilter = '中档';
  brand.applyFilter.call(c);
  assert.deepEqual(usedNames(c), ['日丰', '立邦']);
  assert.ok(brandsOf(c).every((b) => b.l === '中档'));
});