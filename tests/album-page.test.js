// 小区相册页：身份隔离、撤销复核、分页与筛选、打包上限、失效照片兜底。
// 分组与命名那一层是纯函数，已由 photo-library.test.js 覆盖；
// 这里测页面怎么用它们，尤其是「业主不该看到本机客户档案」这条红线。
const test = require('node:test');
const assert = require('node:assert/strict');

const store = {};
const toasts = [];
const navs = [];
const previews = [];
const sheets = [];
const saves = [];
const zips = [];
let sheetTap = 0;
let stopped = 0;

global.wx = {
  // 存进去就深拷贝：真实存储是序列化过的，桩若共用引用，
  // 页面改一下快照就把「存储」也改了，测试会自己把 bug 掩盖掉
  getStorageSync: (k) => (store[k] === undefined ? '' : JSON.parse(JSON.stringify(store[k]))),
  setStorageSync: (k, v) => { store[k] = JSON.parse(JSON.stringify(v)); },
  removeStorageSync: (k) => { delete store[k]; },
  showToast: (o) => { toasts.push((o && o.title) || ''); },
  navigateTo: (o) => { navs.push(o.url); },
  previewImage: (o) => { previews.push(o); },
  showActionSheet: (o) => {
    sheets.push(o.itemList);
    if (o.success) o.success({ tapIndex: sheetTap });
  },
  stopPullDownRefresh: () => { stopped++; },
  getNetworkType: (o) => { if (o && o.success) o.success({ networkType: 'wifi' }); },
  onNetworkStatusChange() {},
  offNetworkStatusChange() {}
};

// 云端响应可控：撤销复核走的是真实 share.js，只把网络那一头换掉
let sharedRespond = () => Promise.resolve({ pid: 's1' });
const apiPath = require.resolve('../miniprogram/utils/api.js');
require.cache[apiPath] = {
  id: apiPath, filename: apiPath, loaded: true,
  exports: { getSharedProject: (token) => sharedRespond(token) }
};

// 存手机/打包自身的实现已由 photo-album.test.js 覆盖，这里只记录调用
const albumPath = require.resolve('../miniprogram/utils/photo-album.js');
require.cache[albumPath] = {
  id: albumPath, filename: albumPath, loaded: true,
  exports: {
    ZIP_LIMIT: 12,
    saveToAlbum: (items) => { saves.push(items); return Promise.resolve(items.length); },
    exportNamed: (items, name) => { zips.push({ items: items, name: name }); return Promise.resolve(true); }
  }
};

let ownerMode = false;
let localProjects = [];
global.getApp = () => ({
  isOwnerMode: () => ownerMode,
  migrateProjects: () => JSON.parse(JSON.stringify(localProjects)),
  getCompany: () => ({ brand: '', phone: '' })
});

global.Page = (obj) => { global.__albumPage = obj; };
require('../miniprogram/pages/album/album.js');
const page = global.__albumPage;

// setData 要支持 groups[0].photos[1].src 这种多级路径，失效兜底就是这么打补丁的
function setPath(obj, key, val) {
  const parts = key.replace(/\[(\d+)\]/g, '.$1').split('.');
  let cur = obj;
  for (let i = 0; i < parts.length - 1; i++) cur = cur[parts[i]];
  cur[parts[parts.length - 1]] = val;
}

function ctx(extra) {
  return Object.assign(Object.create(page), {
    data: Object.assign({}, page.data, { isOwner: ownerMode, useLocal: false }, extra || {}),
    setData(patch) { Object.keys(patch).forEach((k) => setPath(this.data, k, patch[k])); },
    _open: {},
    _groups: []
  });
}

function reset() {
  Object.keys(store).forEach((k) => { delete store[k]; });
  toasts.length = 0; navs.length = 0; previews.length = 0;
  sheets.length = 0; saves.length = 0; zips.length = 0;
  sheetTap = 0; stopped = 0;
  ownerMode = false;
  localProjects = [];
  sharedRespond = () => Promise.resolve({ pid: 's1' });
}

// spec: [{ room, n, cloud, local }]，一个房间一组照片。
// 时间按 spec 顺序递减：相册按拍摄时间倒序排，这样空间顺序与 spec 一致，
// 分批菜单的选项顺序才是可预期的
function proj(pid, spec, over) {
  const rooms = spec.map((s, ri) => {
    const photos = [];
    const photoMeta = {};
    for (let i = 0; i < s.n; i++) {
      const path = (s.cloud ? 'https://cdn/' : 'wxfile://') + pid + '-' + ri + '-' + i + '.jpg';
      photos.push(path);
      photoMeta[path] = { addedAt: 1000 + (spec.length - ri) * 100 + i, roomName: s.room };
      if (s.local) photoMeta[path].local = 'wxfile://copy-' + pid + '-' + ri + '-' + i + '.jpg';
    }
    return { name: s.room, photos: photos, photoMeta: photoMeta };
  });
  return Object.assign({
    pid: pid,
    name: '客户' + pid,
    addr: '湖北省武汉市洪山区万科城市之光3栋2单元1801',
    rooms: rooms,
    construction: {},
    constructionMeta: {}
  }, over || {});
}

const tap = (dataset) => ({ currentTarget: { dataset: dataset } });
const settle = async () => { for (let i = 0; i < 8; i++) await new Promise((r) => setImmediate(r)); };
function shareErr(code) {
  const e = new Error(code);
  e.code = code;
  return e;
}

/* ---------------- 身份隔离 ---------------- */

test('业主只读师傅分享过来的工地，不读本机客户档案', function () {
  reset();
  localProjects = [proj('m1', [{ room: '客厅', n: 2 }], { name: '本机客户' })];
  store['shared-projects'] = [proj('s1', [{ room: '客厅', n: 1 }], { name: '分享客户' })];

  ownerMode = true;
  const owner = ctx();
  page.rebuild.call(owner);
  assert.deepEqual(owner.data.groups.map((g) => g.pid), ['s1']);
  assert.equal(owner.data.counts.all, 1);
  assert.equal(owner.data.groups[0].sub, '分享客户');

  ownerMode = false;
  const master = ctx();
  page.rebuild.call(master);
  assert.deepEqual(master.data.groups.map((g) => g.pid), ['m1'], '师傅看的是本机档案');
  assert.equal(master.data.counts.all, 2);
});

test('业主机器上没有分享缓存时相册是空的，不会回落本机档案', function () {
  reset();
  localProjects = [proj('m1', [{ room: '客厅', n: 3 }])];
  ownerMode = true;
  const c = ctx();
  page.rebuild.call(c);
  assert.deepEqual(c.data.groups, []);
  assert.deepEqual(c.data.counts, { all: 0, measure: 0, construction: 0 });
});

/* ---------------- 撤销分享 ---------------- */

test('师傅收回分享后相册立刻收掉那一份，并明确提示', async function () {
  reset();
  ownerMode = true;
  store['shared-projects'] = [
    proj('s1', [{ room: '客厅', n: 2 }]),
    proj('s2', [{ room: '客厅', n: 1 }])
  ];
  store['shared-token-map'] = [{ pid: 's1', token: 'tk1' }, { pid: 's2', token: 'tk2' }];
  sharedRespond = (token) => (token === 'tk1'
    ? Promise.reject(shareErr('share-401'))
    : Promise.resolve(proj('s2', [{ room: '客厅', n: 1 }])));

  const c = ctx();
  page.rebuild.call(c);
  assert.equal(c.data.groups.length, 2);

  page.verifyAccess.call(c, true);
  await settle();
  assert.deepEqual(c.data.groups.map((g) => g.pid), ['s2'], '被收回的不能再留在相册里');
  assert.equal(c.data.counts.all, 1);
  assert.equal(toasts.length, 1);
  assert.match(toasts[0], /收回分享/);
});

test('复核没变化时不弹提示，也不重铺', async function () {
  reset();
  ownerMode = true;
  const shared = proj('s1', [{ room: '客厅', n: 1 }]);
  store['shared-projects'] = [shared];
  store['shared-token-map'] = [{ pid: 's1', token: 'tk1' }];
  sharedRespond = () => Promise.resolve(JSON.parse(JSON.stringify(shared)));

  const c = ctx();
  page.rebuild.call(c);
  const before = c.data.groups;
  page.verifyAccess.call(c, true);
  await settle();
  assert.deepEqual(toasts, []);
  assert.equal(c.data.groups, before, '没有变化就不该再 setData 一遍');
});

test('断网或服务端异常时保留快照，不能把业主的相册清空', async function () {
  reset();
  ownerMode = true;
  store['shared-projects'] = [proj('s1', [{ room: '客厅', n: 2 }])];
  store['shared-token-map'] = [{ pid: 's1', token: 'tk1' }];
  sharedRespond = () => Promise.reject(shareErr('share-500'));

  const c = ctx();
  page.rebuild.call(c);
  page.verifyAccess.call(c, true);
  await settle();
  assert.equal(c.data.groups.length, 1, '离线看上次快照是明确要的功能');
  assert.deepEqual(toasts, []);
});

/* ---------------- 分页与筛选 ---------------- */

test('一屏先铺 8 张，展开才全铺，收起又回到 8 张', function () {
  reset();
  localProjects = [proj('m1', [{ room: '客厅', n: 12 }])];
  const c = ctx();
  page.rebuild.call(c);
  assert.equal(c.data.groups[0].count, 12);
  assert.equal(c.data.groups[0].photos.length, 8);
  assert.equal(c.data.groups[0].more, 4);
  assert.equal(c.data.groups[0].expanded, false);

  page.toggleOpen.call(c, tap({ pid: 'm1' }));
  assert.equal(c.data.groups[0].photos.length, 12);
  assert.equal(c.data.groups[0].more, 0);
  assert.equal(c.data.groups[0].expanded, true);

  page.toggleOpen.call(c, tap({ pid: 'm1' }));
  assert.equal(c.data.groups[0].photos.length, 8);
  assert.equal(c.data.groups[0].more, 4);
});

test('切类型只筛照片，角标仍是全量口径；该类型没照片的工地整组消失', function () {
  reset();
  const p1 = proj('m1', [{ room: '客厅', n: 3 }]);
  p1.construction = { water: ['wxfile://w1.jpg', 'wxfile://w2.jpg'] };
  p1.constructionMeta = { water: { 'wxfile://w1.jpg': { at: 5000 }, 'wxfile://w2.jpg': { at: 4000 } } };
  localProjects = [p1, proj('m2', [{ room: '客厅', n: 1 }])];

  const c = ctx();
  page.rebuild.call(c);
  assert.deepEqual(c.data.counts, { all: 6, measure: 4, construction: 2 });

  page.setKind.call(c, tap({ k: 'construction' }));
  assert.deepEqual(c.data.counts, { all: 6, measure: 4, construction: 2 }, '角标不能跟着筛选缩水');
  assert.deepEqual(c.data.groups.map((g) => g.pid), ['m1']);
  assert.equal(c.data.groups[0].count, 2);
  assert.deepEqual(c.data.groups[0].photos.map((ph) => ph.kindText), ['施工', '施工']);

  page.setKind.call(c, tap({ k: 'measure' }));
  assert.equal(c.data.groups.length, 2);
  assert.equal(c.data.groups[0].count, 3);

  page.setKind.call(c, tap({ k: 'all' }));
  assert.equal(c.data.groups[0].count, 5);
});

test('关键字按小区名过滤，输入过程中不重铺，清空后恢复', async function () {
  reset();
  localProjects = [
    proj('m1', [{ room: '客厅', n: 1 }]),
    proj('m2', [{ room: '客厅', n: 1 }], { addr: '湖北省武汉市江汉区保利时代2栋101' })
  ];
  const c = ctx();
  page.rebuild.call(c);
  assert.equal(c.data.groups.length, 2);

  page.onKeyword.call(c, { detail: { value: '保利' } });
  assert.equal(c.data.groups.length, 2, '每敲一个字就重铺会卡');
  await new Promise((r) => setTimeout(r, 320));
  assert.deepEqual(c.data.groups.map((g) => g.pid), ['m2']);
  assert.equal(c.data.groups[0].place, '保利时代');

  page.clearKeyword.call(c);
  assert.equal(c.data.keyword, '');
  assert.equal(c.data.groups.length, 2);
});

test('断网时直接用本机副本，不去请求云端', function () {
  reset();
  localProjects = [proj('m1', [{ room: '客厅', n: 2, cloud: true, local: true }])];
  const c = ctx({ useLocal: true });
  page.rebuild.call(c);
  c.data.groups[0].photos.forEach((ph) => {
    assert.match(ph.src, /^wxfile:\/\/copy-/, '离线要用本机副本');
  });
  // 存手机仍然交原始路径，不能把展示用的副本路径当原图
  page.saveGroup.call(c, tap({ g: 0 }));
  assert.equal(saves.length, 1);
  saves[0].forEach((it) => { assert.match(it.src, /^https:\/\//); });
});

/* ---------------- 存手机与打包 ---------------- */

test('没超上限直接打包，超了按空间分批让人选', function () {
  reset();
  localProjects = [proj('m1', [{ room: '客厅', n: 5 }, { room: '主卧', n: 4 }])];
  const c = ctx();
  page.rebuild.call(c);
  page.exportGroup.call(c, tap({ g: 0 }));
  assert.equal(sheets.length, 0, '9 张没超上限，不该多问一步');
  assert.equal(zips.length, 1);
  assert.equal(zips[0].items.length, 9);
  assert.equal(zips[0].name, '万科城市之光');

  reset();
  localProjects = [proj('m1', [{ room: '客厅', n: 8 }, { room: '主卧', n: 6 }])];
  const c2 = ctx();
  page.rebuild.call(c2);
  assert.equal(c2.data.groups[0].count, 14);
  sheetTap = 1;
  page.exportGroup.call(c2, tap({ g: 0 }));
  assert.deepEqual(sheets, [['客厅（8张）', '主卧（6张）']]);
  assert.equal(zips.length, 1);
  assert.equal(zips[0].items.length, 6);
  zips[0].items.forEach((it) => { assert.equal(it.label, '主卧'); });
});

test('单个空间就超上限时提示改用存到手机，不硬塞', function () {
  reset();
  localProjects = [proj('m1', [{ room: '客厅', n: 14 }])];
  const c = ctx();
  page.rebuild.call(c);
  sheetTap = 0;
  page.exportGroup.call(c, tap({ g: 0 }));
  assert.equal(zips.length, 0);
  assert.equal(toasts.length, 1);
  assert.match(toasts[0], /超过 12 张/);
  assert.match(toasts[0], /存到手机/);
});

test('空间太多时先让人缩小范围，不弹一个滚不完的菜单', function () {
  reset();
  const spec = [];
  for (let i = 0; i < 7; i++) spec.push({ room: '房间' + i, n: 2 });
  localProjects = [proj('m1', spec)];
  const c = ctx();
  page.rebuild.call(c);
  page.exportGroup.call(c, tap({ g: 0 }));
  assert.equal(sheets.length, 0);
  assert.equal(zips.length, 0);
  assert.match(toasts[0], /空间太多/);
});

test('存单张与存整组都交原始路径与元数据', function () {
  reset();
  localProjects = [proj('m1', [{ room: '客厅', n: 3, cloud: true, local: true }])];
  const c = ctx();
  page.rebuild.call(c);
  page.saveOne.call(c, tap({ g: 0, i: 1 }));
  assert.equal(saves.length, 1);
  assert.equal(saves[0].length, 1);
  assert.equal(saves[0][0].label, '客厅');
  assert.ok(saves[0][0].meta, '水印要靠元数据里的小区名与时间');

  page.saveGroup.call(c, tap({ g: 0 }));
  assert.equal(saves[1].length, 3);
});

/* ---------------- 失效照片与预览 ---------------- */

test('云图加载失败先换本机副本，再失败就收起，不来回重试', function () {
  reset();
  localProjects = [proj('m1', [{ room: '客厅', n: 1, cloud: true, local: true }])];
  const c = ctx();
  page.rebuild.call(c);
  assert.match(c.data.groups[0].photos[0].src, /^https:\/\//);

  page.onImgError.call(c, tap({ g: 0, i: 0 }));
  assert.equal(c.data.groups[0].photos[0].src, 'wxfile://copy-m1-0-0.jpg');

  page.onImgError.call(c, tap({ g: 0, i: 0 }));
  assert.equal(c.data.groups[0].photos[0].src, '', '本机副本也打不开就收起');

  page.onImgError.call(c, tap({ g: 0, i: 0 }));
  assert.equal(c.data.groups[0].photos[0].src, '', '不能又换回云端来回重试');
});

test('预览按地址定位当前张：收起一张后下标不能错位', function () {
  reset();
  localProjects = [proj('m1', [{ room: '客厅', n: 3, cloud: true }])];
  const c = ctx();
  page.rebuild.call(c);
  // 中间那张没有本机副本，加载失败直接收起
  page.onImgError.call(c, tap({ g: 0, i: 1 }));
  assert.equal(c.data.groups[0].photos[1].src, '');

  page.preview.call(c, tap({ g: 0, i: 2 }));
  assert.equal(previews.length, 1);
  assert.equal(previews[0].urls.length, 2, '打不开的那张不该进大图列表');
  assert.equal(previews[0].current, previews[0].urls[1], '点第三张就要停在第三张');

  page.preview.call(c, tap({ g: 0, i: 1 }));
  assert.equal(previews[1].current, previews[1].urls[0], '点已收起的那张回落到第一张可用的');
});

test('整组都打不开时不弹预览', function () {
  reset();
  localProjects = [proj('m1', [{ room: '客厅', n: 2, cloud: true }])];
  const c = ctx();
  page.rebuild.call(c);
  page.onImgError.call(c, tap({ g: 0, i: 0 }));
  page.onImgError.call(c, tap({ g: 0, i: 1 }));
  page.preview.call(c, tap({ g: 0, i: 0 }));
  assert.equal(previews.length, 0);
});

/* ---------------- 跳转与刷新 ---------------- */

test('业主点进工地详情要带上分享身份与令牌，师傅不带', function () {
  reset();
  ownerMode = true;
  store['shared-projects'] = [proj('s1', [{ room: '客厅', n: 1 }])];
  store['shared-token-map'] = [{ pid: 's1', token: 'tk 1' }];
  const c = ctx();
  page.rebuild.call(c);
  page.goSite.call(c, tap({ pid: 's1' }));
  assert.equal(navs.length, 1);
  assert.match(navs[0], /view=owner/);
  assert.match(navs[0], /shared=1/, '少了它项目页读不到分享缓存');
  assert.match(navs[0], /share=tk%201/, '令牌要编码，带空格会截断');

  reset();
  localProjects = [proj('m1', [{ room: '客厅', n: 1 }])];
  const m = ctx();
  page.rebuild.call(m);
  page.goSite.call(m, tap({ pid: 'm1' }));
  assert.equal(navs[0], '/pages/project/project?pid=m1');
});

test('下拉刷新会强制复核并收掉刷新动画', async function () {
  reset();
  ownerMode = true;
  store['shared-projects'] = [proj('s1', [{ room: '客厅', n: 1 }])];
  store['shared-token-map'] = [{ pid: 's1', token: 'tk1' }];
  sharedRespond = () => Promise.reject(shareErr('share-400'));
  const c = ctx();
  page.onPullDownRefresh.call(c);
  await settle();
  assert.equal(stopped, 1, '不收动画会一直转');
  assert.deepEqual(c.data.groups, [], '项目已被师傅删掉，相册也要收');
  assert.match(toasts[0], /收回分享/);
});

test('转发卡片不带本机项目 id 与令牌', function () {
  reset();
  const card = page.onShareAppMessage.call(ctx());
  assert.equal(card.path, '/pages/index/index');
  assert.ok(card.imageUrl, '不指定封面微信会截当前页，把客户资料带出去');
  assert.ok(!/pid=|share=/.test(card.path));
});