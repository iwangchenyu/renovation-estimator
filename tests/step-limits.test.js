// 走查 #6：到边界后继续点步进控件，原来四点全部「数据没变、没提示、没报错」，只有一间房点 ↑/↓ 也一样静默。
// 这里钉三件事：到界必须说一句为什么不动；界外的手输值不能被 +/- 悄悄拽回带内；到界的控件要看起来就是不能点的。
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

// 三个页面共用一套 wx 桩：页面模块跑的是全局对象，分开建会让提示记到最后加载的那个页面上
const toasts = [];
global.wx = {
  getStorageSync: () => '', setStorageSync() {}, removeStorageSync() {},
  getSystemInfoSync: () => ({ windowWidth: 390, platform: 'devtools' }),
  vibrateShort() {}, showToast: (o) => { toasts.push((o && o.title) || ''); },
  hideToast() {}, showModal() {}, showLoading() {}, hideLoading() {},
  showActionSheet() {}, pageScrollTo() {}, navigateTo() {}, navigateBack() {},
  getFileSystemManager: () => ({ unlink() {} })
};
global.getApp = () => ({
  guardOwnerPage: () => false, getCompany: () => ({ brand: '', phone: '' }),
  newPid: () => 'p-new', getProject: () => null, saveProject: () => true
});

function loadPage(rel) {
  let captured = null;
  global.Page = (obj) => { captured = obj; };
  require(path.join(__dirname, '..', 'miniprogram', 'pages', rel));
  assert.ok(captured, rel + ' 没交出 Page 配置');
  return captured;
}

const quote = loadPage(path.join('quote', 'quote.js'));
const material = loadPage(path.join('material', 'material.js'));
const measure = loadPage(path.join('measure', 'measure.js'));

// setData 记录补丁键：到界那一下不该把草稿标脏、也不该重写存储
function ctx(data, extra) {
  const c = Object.assign({
    data: Object.assign({}, data),
    drafts: 0,
    dirty: false,
    setData(patch) {
      Object.keys(patch).forEach((k) => { this.data[k] = patch[k]; });
    },
    scheduleDraft() { this.drafts++; },
    markDirty() { this.dirty = true; }
  }, extra || {});
  return c;
}

function tap(c, fn, e) { quote[fn].call(c, e || { currentTarget: { dataset: {} } }); }

function wxml(rel) { return fs.readFileSync(path.join(__dirname, '..', 'miniprogram', 'pages', rel), 'utf8'); }
function wxss(rel) { return fs.readFileSync(path.join(__dirname, '..', 'miniprogram', 'pages', rel), 'utf8'); }

function lineWith(src, needle) {
  const hit = src.split('\n').filter((l) => l.indexOf(needle) >= 0);
  assert.ok(hit.length, '找不到含 ' + needle + ' 的那行');
  return hit.join('\n');
}

test('报价：面积在 300 上限点 +，说一句而不是闷着', function () {
  const c = ctx({ whArea: 300, bathCount: 1 });
  toasts.length = 0;
  tap(c, 'incArea');
  assert.equal(c.data.whArea, 300);
  assert.equal(c.drafts, 0, '没有变化就别重算草稿');
  assert.ok(toasts.join('|').indexOf('300') >= 0, '要点名上限是多少：' + toasts.join('|'));
});

test('报价：手输 500 点 + 不许被悄悄改成 300', function () {
  const c = ctx({ whArea: 500, bathCount: 1 });
  tap(c, 'incArea');
  assert.equal(c.data.whArea, 500, '超出上限的值只能原样保留，+ 到界就停');
});

test('报价：面积在 20 下限点 -，说一句且手输小值不被抬回来', function () {
  const c = ctx({ whArea: 20, bathCount: 1 });
  toasts.length = 0;
  tap(c, 'decArea');
  assert.equal(c.data.whArea, 20);
  assert.ok(toasts.join('|').indexOf('20') >= 0, '要点名下限：' + toasts.join('|'));
  const small = ctx({ whArea: 5, bathCount: 1 });
  tap(small, 'decArea');
  assert.equal(small.data.whArea, 5, '5㎡ 的手输值不该被 - 抬到 20');
});

test('报价：卫生间数 1~3 到界各说一句', function () {
  const hi = ctx({ whArea: 100, bathCount: 3 });
  toasts.length = 0;
  tap(hi, 'incBath');
  assert.equal(hi.data.bathCount, 3);
  assert.ok(toasts.join('|').indexOf('3') >= 0, '要说最多按 3 间计：' + toasts.join('|'));
  const lo = ctx({ whArea: 100, bathCount: 1 });
  toasts.length = 0;
  tap(lo, 'decBath');
  assert.equal(lo.data.bathCount, 1);
  assert.equal(toasts.length, 1, '到界要有一句话，不能静默');
});

test('报价：没到界照常加减，小数面积不被取整毁掉', function () {
  const c = ctx({ whArea: 88.5, bathCount: 2 });
  toasts.length = 0;
  tap(c, 'incArea');
  assert.equal(c.data.whArea, 89.5);
  tap(c, 'decArea');
  assert.equal(c.data.whArea, 88.5);
  tap(c, 'incBath');
  assert.equal(c.data.bathCount, 3);
  assert.equal(toasts.length, 0, '正常步进不该弹提示');
  assert.equal(c.drafts, 3, '真改了值就要存草稿');
});

test('材料：面积 0~1000 到界各说一句，界外值不动', function () {
  const hi = ctx({ area: 1000, bathCount: 1 });
  toasts.length = 0;
  material.incArea.call(hi);
  assert.equal(hi.data.area, 1000);
  assert.ok(toasts.join('|').indexOf('1000') >= 0, '要点名上限：' + toasts.join('|'));
  const lo = ctx({ area: 0, bathCount: 1 });
  toasts.length = 0;
  material.decArea.call(lo);
  assert.equal(lo.data.area, 0);
  assert.equal(toasts.length, 1, '到界不能静默');
  const over = ctx({ area: 1200, bathCount: 3 });
  material.incArea.call(over);
  assert.equal(over.data.area, 1200, '超界手输值不许被拽回 1000');
  material.incBath.call(over);
  assert.equal(over.data.bathCount, 3);
});

test('材料：没到界照常加减', function () {
  const c = ctx({ area: 12.5, bathCount: 2 });
  toasts.length = 0;
  material.incArea.call(c);
  assert.equal(c.data.area, 13.5);
  material.decBath.call(c);
  assert.equal(c.data.bathCount, 1);
  assert.equal(toasts.length, 0);
});

test('量房：只有一间房点 ↑/↓ 说一句，房间顺序不动', function () {
  const c = ctx({ rooms: [] });
  c.data.rooms = [{ id: 1, name: '客厅' }];
  toasts.length = 0;
  measure.moveRoom.call(c, { currentTarget: { dataset: { idx: 0, dir: -1 } } });
  measure.moveRoom.call(c, { currentTarget: { dataset: { idx: 0, dir: 1 } } });
  assert.equal(c.data.rooms.length, 1);
  assert.equal(c.dirty, false, '没动就别标脏');
  assert.equal(toasts.length, 2, '两次空点都得给一句解释：' + toasts.join('|'));
});

test('量房：首间不能再上移、末间不能再下移，中间照常交换', function () {
  const c = ctx({ rooms: [] });
  c.data.rooms = [{ id: 1 }, { id: 2 }, { id: 3 }];
  toasts.length = 0;
  measure.moveRoom.call(c, { currentTarget: { dataset: { idx: 0, dir: -1 } } });
  measure.moveRoom.call(c, { currentTarget: { dataset: { idx: 2, dir: 1 } } });
  assert.deepEqual(c.data.rooms.map((r) => r.id), [1, 2, 3]);
  assert.equal(toasts.length, 2, '到头也要说明：' + toasts.join('|'));
  measure.moveRoom.call(c, { currentTarget: { dataset: { idx: 1, dir: -1 } } });
  assert.deepEqual(c.data.rooms.map((r) => r.id), [2, 1, 3]);
  assert.equal(c.dirty, true);
});

test('步进到界在界面上就是灰的，不靠点一下才知道', function () {
  const q = wxml(path.join('quote', 'quote.wxml'));
  ['incArea', 'decArea', 'incBath', 'decBath'].forEach((fn) => {
    assert.ok(lineWith(q, 'bindtap="' + fn + '"').indexOf('dim') >= 0, '报价页 ' + fn + ' 到界要挂 dim 类');
  });
  const m = wxml(path.join('material', 'material.wxml'));
  ['incArea', 'decArea', 'incBath', 'decBath'].forEach((fn) => {
    assert.ok(lineWith(m, 'bindtap="' + fn + '"').indexOf('dim') >= 0, '材料页 ' + fn + ' 到界要挂 dim 类');
  });
  const s = wxml(path.join('measure', 'measure.wxml'));
  assert.ok(lineWith(s, 'data-dir="-1"').indexOf('dim') >= 0, '首间的 ↑ 到界要挂 dim 类');
  assert.ok(lineWith(s, 'data-dir="1"').indexOf('dim') >= 0, '末间的 ↓ 到界要挂 dim 类');
});

test('dim 有样式，上限有小字说明', function () {
  assert.match(wxss(path.join('quote', 'quote.wxss')), /\.step\.dim\s*\{[^}]*var\(--/);
  assert.match(wxss(path.join('material', 'material.wxss')), /\.step\.dim\s*\{[^}]*var\(--/);
  assert.match(wxss(path.join('measure', 'measure.wxss')), /\.room-sort\.dim\s*\{[^}]*var\(--/);
  assert.ok(wxml(path.join('quote', 'quote.wxml')).indexOf('面积上限 300') >= 0, '报价页要写清面积上限');
  assert.ok(wxml(path.join('material', 'material.wxml')).indexOf('面积上限 1000') >= 0, '材料页要写清面积上限');
});
