// 报价页项目级拆除：数量必须每次按量房记录现算，手改只覆盖被改的那一项。
// 这里锁住「量房补了阳台，拆墙砖跟着涨」和「手改项不被重算冲掉」两条。
const test = require('node:test');
const assert = require('node:assert/strict');

let project = null;
global.wx = {
  vibrateShort() {}, showToast() {}, showModal() {},
  getStorageSync() { return ''; }, setStorageSync() {}
};
global.getApp = () => ({
  getCompany: () => ({ brand: '' }),
  getProject: () => project
});
global.Page = (obj) => { global.__quotePage = obj; };
require('../miniprogram/pages/quote/quote.js');
const page = global.__quotePage;

function room(name, l, w, demo) {
  return {
    name: name, l: String(l), w: String(w),
    demo: demo || {
      tileFloor: { on: true, qty: 0, auto: true },
      tileWall: { on: true, qty: 0, auto: true }
    }
  };
}

function ctx() {
  const c = Object.create(page);
  c.data = { pid: 'p1', whDemoOverride: {}, detailAreas: {}, whInput: 'detail', mainSel: {} };
  c.setData = function (patch) { Object.assign(this.data, patch); };
  c.scheduleDraft = function () {};
  return c;
}

function row(c, k) {
  return c.data.whDemoRows.filter(function (r) { return r.k === k; })[0];
}

test('拆除数量按厨卫阳逐间合计，逐间来源保留', function () {
  project = { rooms: [room('厨房', 3, 2), room('卫生间', 2, 2), room('阳台', 3, 1.5)] };
  const c = ctx();
  page.loadRecords.call(c);
  assert.equal(row(c, 'tileFloor').qty, 14.5);
  assert.equal(row(c, 'tileWall').qty, 64.8);
  assert.match(row(c, 'tileWall').detail, /阳台/);
  assert.equal(c.data.whDemoMissingText, '');
});

test('量房补了房间后自动重算，手改过的项保留并标「手改」', function () {
  project = { rooms: [room('厨房', 3, 2), room('卫生间', 2, 2)] };
  const c = ctx();
  page.loadRecords.call(c);
  assert.equal(row(c, 'tileFloor').qty, 10);
  assert.equal(row(c, 'tileWall').qty, 43.2);

  page.onWhDemoQty.call(c, { currentTarget: { dataset: { k: 'tileFloor' } }, detail: { value: '12' } });
  assert.equal(row(c, 'tileFloor').qty, '12');
  assert.equal(row(c, 'tileFloor').manual, true);

  // 量房补了阳台：没改过的拆墙砖跟着涨，手改的拆地砖仍是 12
  project.rooms.push(room('阳台', 3, 1.5));
  page.loadRecords.call(c);
  assert.equal(row(c, 'tileWall').qty, 64.8);
  assert.equal(row(c, 'tileFloor').qty, '12');
  assert.equal(row(c, 'tileFloor').manual, true);

  // 恢复按量房：手改丢弃，回到三间合计
  page.resetWhDemo.call(c, { currentTarget: { dataset: { k: 'tileFloor' } } });
  assert.equal(row(c, 'tileFloor').qty, 14.5);
  assert.equal(row(c, 'tileFloor').manual, false);
});

test('清空数量等于回到量房口径；取消勾选记一条 off 覆盖', function () {
  project = { rooms: [room('厨房', 3, 2)] };
  const c = ctx();
  page.loadRecords.call(c);
  page.onWhDemoQty.call(c, { currentTarget: { dataset: { k: 'tileWall' } }, detail: { value: '30' } });
  assert.equal(row(c, 'tileWall').qty, '30');
  page.onWhDemoQty.call(c, { currentTarget: { dataset: { k: 'tileWall' } }, detail: { value: '' } });
  assert.equal(row(c, 'tileWall').qty, 24, '清空后回到量房自动量');

  page.toggleWhDemo.call(c, { currentTarget: { dataset: { k: 'tileFloor' } } });
  assert.equal(row(c, 'tileFloor'), undefined);
  assert.deepEqual(c.data.whDemoOverride.tileFloor, { on: false });
  page.toggleWhDemo.call(c, { currentTarget: { dataset: { k: 'tileFloor' } } });
  assert.equal(row(c, 'tileFloor').qty, 6, '重新勾选回到量房口径');
  assert.equal(c.data.whDemoOverride.tileFloor, undefined);
});
