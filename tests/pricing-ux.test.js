// 报价口径页走查（2026-11-17）钉的回归。实测页面高 18209px ≈ 24.2 屏、8 张同级卡片、
// 6 个同级主保存按钮，且系数的保存入口会随脏态在两张卡之间跳。
// 这一份锁的是「改完能不能判断生效了、能不能在改动处找到保存入口」，不是配色。
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const DIR = path.join(__dirname, '../miniprogram/pages/pricing');
const wxml = fs.readFileSync(path.join(DIR, 'pricing.wxml'), 'utf8');
const wxss = fs.readFileSync(path.join(DIR, 'pricing.wxss'), 'utf8');

const store = {};
let toasts = [];
let confirms = true;
let alerts = [];
global.wx = {
  getStorageSync: (k) => (store[k] === undefined ? '' : JSON.parse(JSON.stringify(store[k]))),
  setStorageSync: (k, v) => { store[k] = JSON.parse(JSON.stringify(v)); },
  removeStorageSync: (k) => { delete store[k]; },
  getStorageInfoSync: () => ({ keys: Object.keys(store), currentSize: 0, limitSize: 102400 }),
  showToast: (o) => { toasts.push(o.title); },
  showLoading() {}, hideLoading() {}, hideToast() {},
  showModal: (o) => { if (o.success) o.success({ confirm: confirms }); },
  enableAlertBeforeUnload: (o) => { alerts.push({ on: true, message: o && o.message }); },
  disableAlertBeforeUnload: () => { alerts.push({ on: false }); },
  navigateTo() {}, vibrateShort() {}, pageScrollTo() {}
};
global.getApp = () => ({ guardOwnerPage: () => false, getCompany: () => ({ brand: '', phone: '' }) });
global.Page = (obj) => { global.__pricingUx = obj; };
require('../miniprogram/pages/pricing/pricing.js');
const page = global.__pricingUx;
const api = require('../miniprogram/utils/api.js');
const companySettings = require('../miniprogram/utils/company-settings.js');

function ctx(over) {
  const c = Object.assign({}, page, {
    data: JSON.parse(JSON.stringify(page.data)),
    setData(patch) { Object.assign(this.data, patch); }
  });
  Object.assign(c.data, over || {});
  return c;
}
function lastToast() { return toasts.length ? toasts[toasts.length - 1] : ''; }
function flush() { return new Promise((r) => setTimeout(r, 20)); }
function input(i, value) { return { currentTarget: { dataset: { i: i } }, detail: { value: value } }; }

let quoteWrites = [];
let quoteImpl = () => Promise.resolve({ ok: 1 });
let roomsResp = { rooms: [] };
let bound = true;
let pullImpl = () => Promise.resolve({});
let csAdmin = true;
// 读接口单独一个开关：写成 quoteImpl() ? ... 会凭空造出一个没人 catch 的 rejection
let readFails = false;

function reset() {
  toasts = []; alerts = []; quoteWrites = []; roomsResp = { rooms: [] };
  bound = true; pullImpl = () => Promise.resolve({}); csAdmin = true;
  confirms = true; readFails = false;
  quoteImpl = () => Promise.resolve({ ok: 1 });
  api.isBound = () => bound;
  api.syncWanted = () => bound;
  api.setQuoteConfig = function (k, v) { quoteWrites.push({ key: k, value: v }); return quoteImpl(k, v); };
  api.getQuoteConfig = function () {
    return readFails ? Promise.reject(new Error('网络异常')) : Promise.resolve({ admin: true, config: {} });
  };
  api.getRoomItems = () => Promise.resolve(roomsResp);
  api.getItemPrices = () => Promise.resolve({ items: [] });
  api.setItemPrice = () => Promise.resolve({ ok: 1 });
  companySettings.pull = () => pullImpl();
  companySettings.isAdmin = () => csAdmin;
  companySettings.pushKeyReport = () => {};
}
function adminCtx() {
  const c = ctx({ isAdmin: true, syncBound: true, companyBound: true, canEditUnit: true, canEdit: true });
  page.render.call(c, page.baseConfig(), '云端生效');
  return c;
}
const ROOMS = [{
  id: 1, name: '厨房',
  cats: [{ id: 11, name: '拆改', items: [{ id: 1, name: '拆墙', price: 30, unit: '㎡', desc: '' }] },
    { id: 12, name: '泥作', items: [{ id: 2, name: '贴砖', price: 45, unit: '㎡', desc: '' }] }]
}];
function keepCtx() {
  const c = ctx({ isAdmin: true, activeRoomId: 1 });
  c._roomData = ROOMS;
  c._keep = { 1: {} };
  page.renderKeep.call(c);
  return c;
}

// ---- 折叠：24 屏要先变成一屏能扫完的目录 ----

test('6 张卡片全部可折叠，「云端系数」并入计算系数、壁布并入主材', function () {
  const toggles = (wxml.match(/bindtap="toggleCard"/g) || []).length;
  assert.equal(toggles, 6, '折叠头数量不对，当前命中 ' + toggles + ' 处');
  assert.equal((wxml.match(/<view class="card">/g) || []).length, 6, '同级卡片应为 6 张');
  assert.ok(wxml.indexOf('云端系数') < 0, '不该再有「云端系数」这个和第二张卡抢名字的卡片');
});

test('默认只展开计算系数，其余折叠：进页面先看到目录而不是一堵墙', function () {
  const open = page.data.openCards;
  assert.equal(open.coef, true, '计算系数是本页主任务，默认要展开');
  ['keep', 'item', 'plan', 'mat', 'water'].forEach(function (k) {
    assert.equal(open[k], false, k + ' 默认就该收起，否则页面还是 24 屏');
  });
});

test('折叠头只翻转目标卡片', function () {
  reset();
  const c = ctx();
  page.toggleCard.call(c, { currentTarget: { dataset: { k: 'plan' } } });
  assert.equal(c.data.openCards.plan, true);
  assert.equal(c.data.openCards.keep, false, '不该连带展开别的卡');
  page.toggleCard.call(c, { currentTarget: { dataset: { k: 'plan' } } });
  assert.equal(c.data.openCards.plan, false);
});

test('折叠态要留一行摘要，关键值与状态不藏起来', function () {
  reset();
  const c = adminCtx();
  page.onInput.call(c, input(3, '1.8'));
  assert.match(c.data.coefSum, /1\.80/, '系数折叠后摘要里要看得见当前值');
  page.renderPlan.call(c);
  assert.ok(c.data.planSum, '局部翻新单价折叠后要有摘要');
});

// ---- 保存入口：改在哪就在哪保存，且只有一个口径 ----

test('系数保存入口全页只有一个，不再随脏态在两张卡之间跳', function () {
  const n = (wxml.match(/bindtap="save"/g) || []).length;
  assert.equal(n, 1, 'bindtap="save" 出现 ' + n + ' 次：吸底条之外的第二个入口会随 coefDirty 隐身');
  assert.ok(/<view class="save-bar"[^>]*wx:if="\{\{dirtyCount/.test(wxml), '吸底条要按全页未保存数出现，不只看系数');
});

test('吸底条汇总每处未保存改动，并给出可点直达的卡片名', function () {
  reset();
  const c = ctx({ isAdmin: true, syncBound: true });
  c.setData({ wallDirty: true });
  page.syncDirtyBar.call(c);
  assert.equal(c.data.dirtyCount, 1);
  assert.equal(c.data.dirtyItems[0].name, '壁布单价');
  c.setData({ planDirty: true, coefDirty: true });
  page.syncDirtyBar.call(c);
  assert.equal(c.data.dirtyCount, 3, '三处都要数进来：' + JSON.stringify(c.data.dirtyItems));
  c.setData({ coefDirty: false, wallDirty: false, planDirty: false });
  page.syncDirtyBar.call(c);
  assert.equal(c.data.dirtyCount, 0, '清干净后条子要消失');
});

test('点未保存条目要把那张卡展开，而不是让人自己找', function () {
  reset();
  const c = ctx();
  page.goDirty.call(c, { currentTarget: { dataset: { k: 'keep' } } });
  assert.equal(c.data.openCards.keep, true);
});

// ---- 三态：读取失败与「你没权限」不能长一个样 ----

test('云端系数读取失败：来源要改写、首屏要有重试', async function () {
  reset();
  readFails = true;
  const c = ctx({ syncBound: true });
  page.loadCloud.call(c);
  await flush();
  assert.equal(c.data.cloudError, true, '要把云端读取失败当成一种状态摆出来');
  assert.match(c.data.source, /未读到|读取失败/, '系数卡还挂着「本地默认」就等于没告诉用户线上不是这个价：' + c.data.source);
  assert.ok(wxml.indexOf('bindtap="loadCloud"') >= 0, '要有重试入口');
});

test('公司单价读取失败与无权限要分开，失败给重试', async function () {
  reset();
  pullImpl = () => Promise.reject(new Error('网络异常'));
  const c = ctx({ syncBound: true, canEdit: true });
  page.loadCompanySettings.call(c);
  await flush();
  assert.equal(c.data.unitState, 'error');
  assert.equal(c.data.unitRetry, true, '读取失败必须能重试');
  assert.match(c.data.unitNotice, /读取失败/, c.data.unitNotice);

  reset();
  csAdmin = false;
  const c2 = ctx({ syncBound: true, canEdit: true });
  page.loadCompanySettings.call(c2);
  await flush();
  assert.equal(c2.data.unitState, 'ok');
  assert.equal(c2.data.unitRetry, false, '没权限不是网络问题，不该给重试');
  assert.match(c2.data.unitNotice, /管理员/, c2.data.unitNotice);
});

// ---- 反馈：保存完要说清影响到谁 ----

test('保存成功的提示要区分云端、公司与本机', async function () {
  reset();
  const c = adminCtx();
  page.onInput.call(c, input(3, '1.8'));
  page.save.call(c);
  await flush();
  assert.match(lastToast(), /云端/, '系数进的是线上报价：' + lastToast());

  reset();
  const w = adminCtx();
  w.setData({ wallVal: '52' });
  page.saveWall.call(w);
  await flush();
  assert.match(lastToast(), /云端/, '壁布单价进的是线上报价：' + lastToast());

  reset();
  const p = ctx({ isAdmin: true, canEdit: true, canEditUnit: true, companyBound: true });
  page.renderPlan.call(p);
  page.savePlan.call(p);
  assert.match(lastToast(), /同事|公司/, '公司内同步要说成同事能拿到，不能只写「已保存」：' + lastToast());

  reset();
  const q = ctx({ isAdmin: true, canEdit: true, canEditUnit: true, companyBound: false });
  page.renderPlan.call(q);
  page.savePlan.call(q);
  assert.match(lastToast(), /本机/, '未开云同步时改动只在这台手机上：' + lastToast());

  reset();
  const r = ctx({ isAdmin: true, canEdit: true, canEditUnit: true, companyBound: true });
  page.renderPlan.call(r);
  page.resetPlan.call(r);
  assert.match(lastToast(), /恢复/, '恢复默认的提示要写明是恢复：' + lastToast());
});

// 没开云同步时系数根本存不进云端：吸底条不能给一个按下去必失败的保存按钮
test('未开启云同步的吸底条给开启入口，不给保存按钮', function () {
  assert.match(wxml, /class="sb-btn"[^>]*wx:if="\{\{coefDirty && syncBound\}\}"[^>]*bindtap="save"/,
    '保存按钮没绑住 syncBound：' + (wxml.match(/class="sb-btn"[^\n]*/g) || []).join(' || '));
  assert.match(wxml, /class="sb-btn"[^>]*wx:elif="\{\{coefDirty\}\}"[^>]*bindtap="goSync"/,
    '没同步时要改成能点开的开启入口');
});

// ---- 脏判定：改回原样就不该再拦人 ----
test('默认方案勾掉再勾回来不算未保存，和同页其它板块一个口径', async function () {
  reset();
  roomsResp = { rooms: ROOMS };
  const c = ctx({ isAdmin: true });
  page.loadKeep.call(c);
  await flush();
  assert.equal(c.data.keepLoaded, true, '价目没读回来这个用例就失去意义');
  assert.equal(c.data.keepDirty, false, '刚读完不该是脏');
  page.toggleKeepItem.call(c, { currentTarget: { dataset: { name: '拆墙' } } });
  assert.equal(c.data.keepDirty, true);
  page.toggleKeepItem.call(c, { currentTarget: { dataset: { name: '拆墙' } } });
  assert.equal(c.data.keepDirty, false, '改回原样还挂「有改动未保存」就是误报：' + JSON.stringify(c._keep));
});

test('清空当前筛选要确认，按钮要带命中数', function () {
  reset();
  const c = keepCtx();
  c.setData({ keepQuery: '拆' });
  page.renderKeep.call(c);
  assert.match(c.data.keepClearLabel, /1/, '筛选态的清空要点名影响几项：' + c.data.keepClearLabel);
  assert.match(c.data.keepSelLabel, /1/, '筛选态的全选也要点名影响几项：' + c.data.keepSelLabel);

  // 先把勾打上再验「取消确认不动勾选」：keepCtx 的 _keep 本来是空的，不断这一步就是假通过
  page.selectVisible.call(c, { currentTarget: { dataset: { v: '1' } } });
  assert.equal(c._keep[1]['拆墙'], true, '全选是安全的，不该也要确认');

  confirms = false;
  page.selectVisible.call(c, { currentTarget: { dataset: { v: '0' } } });
  assert.equal(c._keep[1]['拆墙'], true, '取消确认就不能动勾选');
  confirms = true;
  page.selectVisible.call(c, { currentTarget: { dataset: { v: '0' } } });
  assert.equal(c._keep[1]['拆墙'], undefined, '确认了才真的清空当前筛选');

  c.setData({ keepQuery: '' });
  page.renderKeep.call(c);
  assert.equal(c.data.keepClearLabel, '清空', '没筛选时不必挂数量');
});

// ---- 语义：一个颜色只说一件事，一个位置只放一种信息 ----

test('「公司内生效」不再借用「影响线上报价」的绿色', function () {
  const rule = /\.scope-company\s*\{([^}]*)\}/.exec(wxss);
  assert.ok(rule, '要给公司内生效单独一个胶囊样式');
  assert.ok(!/accent/.test(rule[1]),
    '类名换了但还在用 accent 系列就等于同色两义：' + rule[1].trim());
  const companyLines = wxml.split('\n').filter(function (l) { return l.indexOf('公司内生效') >= 0; });
  assert.ok(companyLines.length >= 3, '三块单价卡都该标公司内生效');
  companyLines.forEach(function (l) {
    assert.match(l, /scope-company/, '这些行还在用 scope-cloud 就是同色两义：' + l.trim());
  });
});

// 三种生效范围挤成一句话时，师傅分不清哪种会改到线上价；拆成三行各配一色
test('页首三种生效范围各一行、各配自己的颜色，不挤回一句话', function () {
  const tip = /<view class="scope-tip">([\s\S]*?)\n  <\/view>/.exec(wxml);
  assert.ok(tip, '页首要有一块生效范围图例');
  const rows = (tip[1].match(/class="lg-row"/g) || []).length;
  assert.equal(rows, 3, '三种范围各一行，当前 ' + rows + ' 行');
  ['scope-cloud', 'scope-company', 'scope-local'].forEach(function (c) {
    assert.ok(new RegExp('class="scope ' + c + '"').test(tip[1]), '图例里缺 ' + c);
  });
  const texts = (tip[1].match(/class="lg-t">([^<]*)</g) || []).map(function (s) {
    return s.replace(/class="lg-t">/, '').replace(/<$/, '').trim();
  });
  assert.equal(texts.length, 3, '每行都要有一句后果说明');
  assert.match(texts[0], /报价/, '第一行要说清动的是客户报价：' + texts[0]);
  assert.notEqual(texts[0], texts[1], '三行说明不能是同一句套话');
  assert.notEqual(texts[1], texts[2], '三行说明不能是同一句套话');
});

// 「影响线上报价」是本页最重的提示：奶油主题下 accent-color 落在 accent-light 上只有 3.28，工地强光基本看不清
test('云端生效胶囊用专用的前景 token，不借主色', function () {
  const rule = /\.scope-cloud\s*\{([^}]*)\}/.exec(wxss);
  assert.ok(rule, '要给「影响线上报价」一枚胶囊样式');
  assert.match(rule[1], /color:\s*var\(--accent-text\)/,
    '这枚胶囊要用四套主题都达标的专用前景色：' + rule[1].trim());
});

// 同一件事的推广：本页所有当文字用的强调色都得走 --accent-text。
// accent-color 在奶油主题上对卡片底只有 3.87，链接、箭头、展开提示全是它。
test('本页不拿 accent-color 当文字色', function () {
  const bad = wxss.split('\n').filter(function (l) {
    return /(^|[^-])color:\s*var\(--accent-color\)/.test(l);
  });
  assert.deepEqual(bad, [], '文字色要换成 --accent-text（border-color / background 不受限）：\n  ' +
    bad.map(function (l) { return l.trim(); }).join('\n  '));
});

test('未保存/读取中/读取失败改用状态胶囊，card-src 只留来源', function () {
  const srcLines = wxml.split('\n').filter(function (l) { return /class="card-src/.test(l); });
  assert.ok(srcLines.length >= 5, '五张卡的来源都该走 card-src，当前 ' + srcLines.length + ' 处');
  srcLines.forEach(function (l) {
    assert.ok(!/Dirty|未保存|读取失败/.test(l),
      'card-src 只放来源，状态另走胶囊：一个位置四种语义没法判断轻重：' + l.trim());
  });
  assert.ok(/class="st /.test(wxml), '状态要单独成胶囊');
  assert.match(wxml, /st-dirty/, '未保存要有独立样式');
  assert.match(wxml, /st-err/, '失败要有独立样式');
});

// 壁布在计价上就是主材的一项（quote.js 里「按此单价进主材」）。原先它是一张同级卡，
// 页面上出现两个「主材」，读起来像并列类目。这里钉的是：只有一张主材卡，壁布是卡内分组。
test('壁布并进主材卡，不再是与主材并列的同级卡片', function () {
  const matAt = wxml.indexOf('id="c-mat"');
  const wallAt = wxml.indexOf('id="c-wall"');
  assert.ok(matAt >= 0 && wallAt >= 0, '主材卡与壁布分组的锚点都要在');
  assert.ok(matAt < wallAt, '壁布分组要排在主材单价之后');
  // 壁布锚点必须落在主材卡内部：下一个同级卡锚点之前不能再出现一张 card
  const nextCard = wxml.indexOf('<view class="card">', wallAt);
  const matCardEnd = wxml.indexOf('<view class="card">', matAt + 1);
  assert.ok(wallAt < matCardEnd,
    '壁布还在主材卡外面单独占一张卡：两个「主材」并列会被读成另一类成本');
  assert.ok(nextCard < 0 || nextCard > wallAt, '壁布分组之后才是下一张同级卡');
  assert.ok(!/<text class="card-title">[^<]*壁布/.test(wxml),
    '壁布不该再顶一个卡片级标题，它是主材卡里的一个分组');
});

test('只改壁布也要点亮主材卡的折叠头，收起时看得见有改动', function () {
  const head = /<view class="card-head[^>]*id="c-mat"[\s\S]*?<block wx:if="\{\{openCards\.mat\}\}">/.exec(wxml);
  assert.ok(head, '没找到主材卡折叠头');
  // 分开钉：左边框 class 与「未保存」胶囊是两套机制，只查「头部出现过 wallDirty」
  // 会被另一套兜住——改坏其中一套也照样绿。
  const cls = /<view class="card-head \{\{([^}]*)\}\}"[^>]*id="c-mat"/.exec(wxml);
  assert.ok(cls, '主材卡折叠头要有脏态 class 绑定');
  assert.match(cls[1], /wallDirty/, '左边框脏态没绑 wallDirty：改了壁布收起后看不出有改动');
  assert.match(cls[1], /matDirty/, '主材自己的脏态也要继续点亮左边框');
  const pill = /<text class="st st-dirty" wx:if="\{\{([^}]*)\}\}">/.exec(head[0]);
  assert.ok(pill, '折叠头要有「未保存」胶囊');
  assert.match(pill[1], /wallDirty/, '「未保存」胶囊没绑 wallDirty：只改壁布时折叠头不报未保存');
  assert.match(pill[1], /matDirty/, '主材自己的脏态也要继续报未保存');
});

test('主材卡折叠摘要要同时给出主材项数与壁布单价', function () {
  const head = /<view class="card-head[^>]*id="c-mat"[\s\S]*?<block wx:if="\{\{openCards\.mat\}\}">/.exec(wxml);
  assert.ok(head, '没找到主材卡折叠头');
  const sum = /<view class="card-sum"[^>]*>([\s\S]*?)<\/view>/.exec(head[0]);
  assert.ok(sum, '折叠态要留一行摘要');
  assert.match(sum[1], /matSum/, '摘要要带主材项数');
  assert.match(sum[1], /wallSum/, '壁布并进来了，折叠摘要不能把它的价藏掉');
});

test('点吸底条的壁布条目要展开主材卡，而不是一个已不存在的壁布卡', function () {
  reset();
  const c = ctx({ isAdmin: true, syncBound: true });
  page.goDirty.call(c, { currentTarget: { dataset: { k: 'wall' } } });
  assert.equal(c.data.openCards.mat, true, '壁布在主材卡里，跳过去要把主材卡展开');
});

test('壁布分组仍要交代「其余主材走全包系数、这项按单价直计」', function () {
  const at = wxml.indexOf('id="c-wall"');
  const block = wxml.slice(at, wxml.indexOf('id="c-', at + 1));
  const tip = (block.match(/<view class="tip">([\s\S]*?)<\/view>/) || [])[1] || '';
  assert.ok(/系数/.test(tip),
    '并卡不等于差异消失：得说明其余主材走全包系数计提、只有壁布按单价直计：' + tip.trim());
});

test('并卡后两套权限门与保存入口仍各自独立，不合成一个按钮', function () {
  const at = wxml.indexOf('id="c-mat"');
  const block = wxml.slice(at, wxml.indexOf('<view class="card">', at + 1));
  assert.match(block, /wx:if="\{\{canEditUnit\}\}"[\s\S]*?bindtap="saveMat"/,
    '主材单价的保存仍受 canEditUnit 门');
  assert.match(block, /wx:if="\{\{isAdmin && syncBound\}\}"[\s\S]*?bindtap="saveWall"/,
    '壁布的保存仍受管理员 + 云同步门：合成一个按钮会混两种生效范围与两种 0 语义');
  assert.match(block, /scope-cloud/, '壁布分组要自带云端生效范围标识');
  assert.match(block, /scope-company|scope-local/, '主材分组要自带公司/本机生效范围标识');
});

test('吸底条按页面顺序列未保存项，别让人照着列表往下翻却找不到卡', function () {
  reset();
  const c = ctx({ isAdmin: true, syncBound: true, companyBound: true, canEditUnit: true });
  c.setData({ wallDirty: true, matDirty: true });
  page.syncDirtyBar.call(c);
  assert.deepEqual(c.data.dirtyItems.map(function (i) { return i.name; }),
    ['主材与设备默认单价', '壁布单价'],
    '条目顺序要跟页面顺序一致：' + JSON.stringify(c.data.dirtyItems));
});

// id 21：原先「全选 / 清空 / 导出价目表」挤在同一行、样式完全相同，
// 而其中两个会改勾选数据、一个只是导出文件——误点代价完全不同。
test('「导出价目表」从批量操作行里分出去，单独一行', function () {
  const batch = (/<view class="keep-tools">([\s\S]*?)<\/view>/.exec(wxml) || [])[1] || '';
  assert.match(batch, /data-v="1"/, '全选该留在批量操作行');
  assert.match(batch, /data-v="0"/, '清空该留在批量操作行');
  assert.ok(!/exportPriceSheet/.test(batch),
    '导出还跟批量勾选挤在一行：三个动作权重相同，看不出哪个在改数据');
  const aux = (/<view class="keep-aux">([\s\S]*?)<\/view>/.exec(wxml) || [])[1] || '';
  assert.match(aux, /exportPriceSheet/, '导出一项要单独立一行');
});

test('「清空」走警示色，「全选」保持普通操作色', function () {
  const clear = /<text class="keep-act([^"]*)" bindtap="selectVisible" data-v="0"/.exec(wxml);
  assert.ok(clear, '没找到「清空」这个动作');
  assert.match(clear[1], /danger/, '批量取消勾选是有后果操作，不能跟全选一个色：' + clear[1]);
  const all = /<text class="keep-act([^"]*)" bindtap="selectVisible" data-v="1"/.exec(wxml);
  assert.ok(all && !/danger/.test(all[1]), '全选不改已有数据，不该标警示色');
  const rule = /\.keep-act\.danger\s*\{([^}]*)\}/.exec(wxss);
  assert.ok(rule, '要有一条给「清空」上警示色的样式');
  assert.match(rule[1], /--danger-color/, '色值要走 token，别裸写红色：' + rule[1].trim());
});
