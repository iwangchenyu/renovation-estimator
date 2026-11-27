// 批五回归：导出图默认脱敏且高度与绘制同口径，配文只出套内净面积总量、无黑名单词。
const test = require('node:test');
const assert = require('node:assert/strict');

const store = {};
const canvases = [];
const modals = [];
let savedFiles = [];

function mockCanvas() {
  const calls = [];
  let fill = '';
  let size = 20;
  const ctx = {
    calls,
    setFillStyle(v) { fill = v; calls.push(['fill', v]); },
    setFontSize(v) { size = v; },
    setTextAlign(v) { calls.push(['align', v]); },
    setGlobalAlpha() {},
    fillText(t, x, y) { calls.push(['text', String(t), x, y, fill]); },
    fillRect(x, y, w, h) { calls.push(['rect', x, y, w, h, fill]); },
    drawImage(p, x, y, w, h) { calls.push(['image', p, x, y, w, h]); },
    measureText(t) { return { width: String(t).length * size * 0.55 }; },
    draw(reserve, cb) { calls.push(['draw']); if (cb) cb(); }
  };
  canvases.push(ctx);
  return ctx;
}

global.wx = {
  getStorageSync: (k) => (store[k] === undefined ? '' : store[k]),
  setStorageSync: (k, v) => { store[k] = v; },
  removeStorageSync: (k) => { delete store[k]; },
  vibrateShort() {}, showToast() {}, hideLoading() {}, showLoading() {},
  showModal(o) { modals.push(o); },
  navigateTo() {}, pageScrollTo() {},
  getFileSystemManager: () => ({ unlink() {} }),
  createCanvasContext: () => mockCanvas(),
  getImageInfo(o) { o.success({ path: o.src, width: 100, height: 100 }); },
  canvasToTempFilePath(o) { o.success({ tempFilePath: 'wxfile://tmp/export.png' }); },
  saveImageToPhotosAlbum(o) { savedFiles.push(o.filePath); o.success(); },
  previewImage() {}
};

global.getApp = () => ({
  guardOwnerPage: () => false,
  getCompany: () => ({ brand: '装修助手', company: '我的装修公司', phone: '', city: '西安' })
});

global.Page = (obj) => { global.__measurePage = obj; };
require('../miniprogram/pages/measure/measure.js');
const measure = global.__measurePage;
const watermarkUtil = require('../miniprogram/utils/watermark.js');

const WM = { name: '王师傅装修', phone: '029-88886666', addr: '西安', showTime: true, showPlace: true };

function room(over) {
  return Object.assign({
    id: 1, name: '客厅', type: '客厅', custom: '', l: '4', w: '3', h: '2.75',
    valid: true, floorArea: '12.0', wallArea: '36.0',
    photos: [], photoMeta: {}, issues: [], windows: [], updatedAt: 1000
  }, over || {});
}

function ctx(data) {
  return {
    data: Object.assign({
      rooms: [room()],
      date: '2026-11-09', time: '14:32', layout: '两室一厅',
      name: '张三', addr: '西安市雁塔区某某小区3-2-1', phone: '13800000000', surveyor: '王师傅',
      sumRooms: 1, sumFloor: '12.0', sumWall: '36.0', incompleteRooms: 0,
      exportModal: false, exportPrivate: false, wm: WM
    }, data || {}),
    setData(patch, cb) { Object.assign(this.data, patch); if (cb) cb(); },
    exportView: measure.exportView,
    exportImage: measure.exportImage,
    onExportPrivacy: measure.onExportPrivacy,
    closeExportModal: measure.closeExportModal,
    confirmExportImage: measure.confirmExportImage,
    doExportImage: measure.doExportImage,
    drawExport: measure.drawExport,
    buildPostText: measure.buildPostText,
    makePostSeed: measure.makePostSeed
  };
}

function photoRoom() {
  return room({
    photos: ['https://cdn.example.com/p1.jpg'],
    photoMeta: {
      'https://cdn.example.com/p1.jpg': {
        source: 'camera', addedAt: new Date(2026, 10, 9, 14, 30).getTime(),
        roomName: '客厅', address: '西安市雁塔区某某小区3-2-1'
      }
    },
    note: '客户想保留旧地板'
  });
}

function textsOf(canvas) {
  return canvas.calls.filter((c) => c[0] === 'text').map((c) => c[1]);
}

// 页脚浅底矩形在绘制序列中的位置：它之后的文字属于页脚，之前的都是内容
function footerOf(canvas, H) {
  const idx = canvas.calls.findIndex((c) => c[0] === 'rect' && c[5] === '#fbfaf9');
  assert.ok(idx >= 0, '应绘制品牌页脚');
  const rect = canvas.calls[idx];
  const reserve = watermarkUtil.reserve(WM, '2026-11-09');
  assert.equal(rect[2], H - reserve, '页脚应贴画布底部');
  assert.equal(rect[2] + rect[4], H, '页脚高度与预留一致');
  const content = canvas.calls.slice(0, idx).filter((c) => c[0] === 'text');
  content.forEach((c) => assert.ok(c[3] < rect[2], '内容文字不得压进页脚：' + c[1]));
  return idx;
}

function waitExport() {
  return new Promise((resolve) => setTimeout(resolve, 400));
}

test('导出入口先弹脱敏确认，默认关闭完整信息', function () {
  const c = ctx({ exportPrivate: true });
  measure.exportImage.call(c);
  assert.equal(c.data.exportModal, true);
  assert.equal(c.data.exportPrivate, false, '每次导出都从脱敏默认起步');
  measure.onExportPrivacy.call(c, { detail: { value: true } });
  assert.equal(c.data.exportPrivate, true);
  measure.closeExportModal.call(c);
  assert.equal(c.data.exportModal, false);
});

test('公开版绘图数据：客户、详细地址、照片地点与备注全部剥离', function () {
  const c = ctx({ rooms: [photoRoom()] });
  const v = c.exportView();
  assert.equal(v.showClient, false);
  assert.equal(v.city, '西安');
  assert.equal(v.name, '');
  assert.equal(v.addr, '');
  assert.equal(v.phone, '');
  assert.equal(v.surveyor, '');
  assert.equal(v.rooms[0].note, '');
  const meta = v.rooms[0].photoMeta['https://cdn.example.com/p1.jpg'];
  assert.equal(meta.address, undefined);
  assert.equal(meta.roomName, '客厅');
  assert.equal(meta.source, 'camera');
  assert.ok(meta.addedAt > 0);
  // 原始数据不被改动，切到完整版还能还原
  assert.equal(c.data.rooms[0].photoMeta['https://cdn.example.com/p1.jpg'].address, '西安市雁塔区某某小区3-2-1');
});

test('客户授权后的完整版保留全部信息', function () {
  const c = ctx({ rooms: [photoRoom()], exportPrivate: true });
  const v = c.exportView();
  assert.equal(v.showClient, true);
  assert.equal(v.name, '张三');
  assert.equal(v.rooms[0].note, '客户想保留旧地板');
  assert.equal(v.rooms[0].photoMeta['https://cdn.example.com/p1.jpg'].address, '西安市雁塔区某某小区3-2-1');
});

test('公开版整图导出：无客户信息、只留城市，页脚不压内容', async function () {
  canvases.length = 0; modals.length = 0; savedFiles = [];
  const c = ctx({ rooms: [photoRoom()] });
  c.confirmExportImage();
  await waitExport();

  assert.equal(c.data.exportModal, false);
  assert.equal(savedFiles.length, 1, '应保存到相册');
  const canvas = canvases[canvases.length - 1];
  const texts = textsOf(canvas);
  const joined = texts.join('\n');
  assert.ok(!joined.includes('张三'), '客户姓名不进公开图');
  assert.ok(!joined.includes('某某小区'), '详细地址不进公开图');
  assert.ok(!joined.includes('13800000000'), '电话不进公开图');
  assert.ok(!joined.includes('量房人：'), '量房人行不进公开图');
  assert.ok(!joined.includes('旧地板'), '房间备注不进公开图');
  assert.ok(!joined.includes('地点未填写'), '无地点时不再占一行 placeholder');
  assert.ok(joined.includes('城市：西安'), '公开版只留城市');
  assert.ok(texts.some((t) => t.indexOf('采集 ') === 0), '照片采集时间仍保留');
  footerOf(canvas, c.data.exportH);
  const modal = modals[modals.length - 1];
  assert.ok(modal.content.includes('已隐藏客户信息与照片地点'));
});

test('完整版整图导出：客户信息与照片地点齐全，保存提示授权口径', async function () {
  canvases.length = 0; modals.length = 0; savedFiles = [];
  const c = ctx({ rooms: [photoRoom()], exportPrivate: true });
  c.confirmExportImage();
  await waitExport();

  const canvas = canvases[canvases.length - 1];
  const joined = textsOf(canvas).join('\n');
  assert.ok(joined.includes('客户：张三'));
  assert.ok(joined.includes('地址：西安市雁塔区某某小区3-2-1'));
  assert.ok(joined.includes('电话：13800000000'));
  assert.ok(joined.includes('量房人：王师傅'));
  assert.ok(joined.includes('备注：客户想保留旧地板'));
  assert.ok(joined.includes('西安市雁塔区某某小区3-2-1·客厅'), '照片地点条保留地址与房名');
  footerOf(canvas, c.data.exportH);
  const modal = modals[modals.length - 1];
  assert.ok(modal.content.includes('客户授权'));
});

test('未配城市时公开版不多占行，高度仍与绘制一致', async function () {
  canvases.length = 0; modals.length = 0; savedFiles = [];
  const c = ctx();
  const origGetApp = global.getApp;
  global.getApp = () => ({ getCompany: () => ({ city: '' }) });
  try {
    c.confirmExportImage();
    await waitExport();
  } finally {
    global.getApp = origGetApp;
  }
  const canvas = canvases[canvases.length - 1];
  assert.ok(!textsOf(canvas).some((t) => t.indexOf('城市：') === 0), '没城市就不画城市行');
  footerOf(canvas, c.data.exportH);
});

function postCtx() {
  const c = ctx({
    rooms: [
      room(),
      room({ id: 2, name: '主卧', type: '主卧', floorArea: '10.0', note: '客户想保留旧地板' })
    ],
    sumFloor: '22.0', sumRooms: 2
  });
  c._postSeed = { opening: '开场', middle: '中段', ending: '收尾', city: '西安' };
  return c;
}

test('配文短版只出套内净面积总量，不逐间列面积', function () {
  const c = postCtx();
  const text = c.buildPostText(false, 'short');
  assert.ok(text.includes('套内净面积22.0㎡'));
  assert.ok(!text.includes('12.0㎡'), '不逐间列面积');
  assert.ok(!text.includes('10.0㎡'));
  assert.ok(!text.includes('客厅') && !text.includes('主卧'), '公开配文不出现逐间房名');
  assert.ok(!text.includes('张三') && !text.includes('某某小区'), '默认脱敏');
});

test('配文长版同样只出总量，备注仅在客户授权版出现', function () {
  const c = postCtx();
  const text = c.buildPostText(false, 'long');
  assert.ok(text.includes('套内净面积总共22.0㎡'));
  assert.ok(!text.includes('▫️'), '不再逐间罗列');
  assert.ok(!text.includes('4m × 3m'), '不出逐间尺寸');
  assert.ok(!text.includes('旧地板'), '公开版不带房间备注');
  const priv = c.buildPostText(true, 'long');
  assert.ok(priv.includes('客户：张三'));
  assert.ok(priv.includes('地址：西安市雁塔区某某小区3-2-1'));
  assert.ok(priv.includes('旧地板'), '授权版保留备注');
});

test('种子文案 deterministic 抽查：改写后的中段不再有黑名单与保证性承诺', function () {
  const c = postCtx();
  const origRandom = Math.random;
  try {
    Math.random = () => 0.3;
    c._postSeed = null;
    const seed1 = c.makePostSeed();
    assert.ok(seed1.middle.includes('业主随时能翻看'), '抽查的应是改写后的这一条');
    assert.ok(!seed1.middle.includes('闭口合同'));
    assert.ok(!seed1.middle.includes('中途不加项'));
    assert.ok(!seed1.middle.includes('写进合同'), '模板不替师傅许「按约定施工」');
    assert.ok(!seed1.middle.includes('按约定施工'));
    Math.random = () => 0;
    c._postSeed = null;
    const seed0 = c.makePostSeed();
    assert.ok(!seed0.middle.includes('最'), '「最怕」已改写');
  } finally {
    Math.random = origRandom;
  }
});

test('随机抽取 60 组种子：开场/中段/收尾均无黑名单词', function () {
  const c = postCtx();
  // 「第一次装修」是叙事不是排名宣称，黑名单只拦「第一」作卖点的情形
  const blacklist = /最|第一(?!次)|唯一|绝对|保证|100%|零|永不|杜绝|彻底/;
  for (let i = 0; i < 60; i++) {
    c._postSeed = null;
    const seed = c.makePostSeed();
    [seed.opening, seed.middle, seed.ending].forEach((s) => {
      assert.ok(!blacklist.test(s), '命中黑名单：' + s);
    });
  }
});