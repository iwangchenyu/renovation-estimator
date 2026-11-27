// 项目相册：量房与施工照片汇总、按小区命名、筛选。
// 这一层是纯函数，照片路径与元数据的坑（云端 URL 与本地副本互为键值）都在这里兜。
const test = require('node:test');
const assert = require('node:assert/strict');

const lib = require('../miniprogram/utils/photo-library.js');

function project(over) {
  return Object.assign({
    pid: 'p1',
    name: '张先生',
    addr: '湖北省武汉市洪山区万科城市之光3栋2单元1801',
    rooms: [
      { name: '客厅', photos: ['wxfile://living.jpg'], photoMeta: { 'wxfile://living.jpg': { addedAt: 300, roomName: '客厅' } } },
      { name: '主卧', photos: ['wxfile://bed.jpg'], photoMeta: { 'wxfile://bed.jpg': { addedAt: 100 } } }
    ],
    construction: { water: ['wxfile://water.jpg'] },
    constructionMeta: { water: { 'wxfile://water.jpg': { at: 500 } } }
  }, over || {});
}

test('量房与施工照片都收进相册，按拍摄时间倒序', function () {
  const groups = lib.build([project()]);
  assert.equal(groups.length, 1);
  const g = groups[0];
  assert.equal(g.count, 3);
  assert.deepEqual(g.photos.map(function (p) { return p.origin; }), [
    'wxfile://water.jpg', 'wxfile://living.jpg', 'wxfile://bed.jpg'
  ]);
  assert.deepEqual(g.photos.map(function (p) { return p.kind; }), [
    'construction', 'measure', 'measure'
  ]);
  assert.equal(g.photos[0].label, '水电');
  assert.equal(g.photos[0].kindText, '施工');
  assert.equal(g.latest, 500);
});

test('分组标题用脱敏后的小区名，不带门牌栋号', function () {
  const g = lib.build([project()])[0];
  assert.equal(g.place, '万科城市之光');
  assert.equal(g.name, '张先生');
});

test('没填地址时回退项目名，不留空标题', function () {
  assert.equal(lib.build([project({ addr: '' })])[0].place, '张先生');
  assert.equal(lib.build([project({ addr: '', name: '' })])[0].place, '未命名工地');
});

test('房间改过名时以照片记录时的名字为准', function () {
  const g = lib.build([project()])[0];
  const living = g.photos.filter(function (p) { return p.origin === 'wxfile://living.jpg'; })[0];
  const bed = g.photos.filter(function (p) { return p.origin === 'wxfile://bed.jpg'; })[0];
  assert.equal(living.label, '客厅');
  assert.equal(bed.label, '主卧');
});

test('按类型筛选后空工地整组消失，最新时间跟着重算', function () {
  const groups = lib.build([project()], { kind: 'measure' });
  assert.equal(groups[0].count, 2);
  assert.equal(groups[0].latest, 300);
  const onlyCons = lib.build([project({ rooms: [] })], { kind: 'measure' });
  assert.deepEqual(onlyCons, []);
});

test('关键词同时匹配小区名与客户名', function () {
  const list = [project(), project({ pid: 'p2', name: '李女士', addr: '武汉市保利时代2栋' })];
  assert.deepEqual(lib.build(list, { keyword: '保利' }).map(function (g) { return g.pid; }), ['p2']);
  assert.deepEqual(lib.build(list, { keyword: '李女士' }).map(function (g) { return g.pid; }), ['p2']);
  assert.equal(lib.build(list, { keyword: '万科' }).length, 1);
  assert.equal(lib.build(list, { keyword: '不存在的小区' }).length, 0);
});

test('指定 pid 只出这一个工地', function () {
  const list = [project(), project({ pid: 'p2', name: '李女士' })];
  const groups = lib.build(list, { pid: 'p2' });
  assert.equal(groups.length, 1);
  assert.equal(groups[0].pid, 'p2');
});

test('云端 URL 的元数据按 local 反查得到，离线时展示本地副本', function () {
  const meta = { 'https://cdn/x.jpg': { local: 'wxfile://x.jpg', addedAt: 9, roomName: '厨房' } };
  assert.equal(lib.metaOf(meta, 'wxfile://x.jpg').roomName, '厨房');
  const p = { pid: 'p3', rooms: [{ name: '厨房', photos: ['https://cdn/x.jpg'], photoMeta: meta }] };
  const online = lib.collectProject(p, false);
  assert.equal(online.photos[0].src, 'https://cdn/x.jpg');
  assert.equal(online.photos[0].origin, 'https://cdn/x.jpg');
  const offline = lib.collectProject(p, true);
  assert.equal(offline.photos[0].src, 'wxfile://x.jpg');
  // origin 始终是云端地址：存手机时按它找本机副本，找不到再下载
  assert.equal(offline.photos[0].origin, 'https://cdn/x.jpg');
  assert.equal(offline.photos[0].label, '厨房');
  assert.equal(offline.photos[0].at, 9);
});

test('没有照片的工地不进相册，脏数据不抛异常', function () {
  const groups = lib.build([
    null,
    {},
    { pid: 'empty', rooms: [], construction: {} },
    { pid: 'dirty', rooms: [null, { photos: [null, '', 42, 'wxfile://ok.jpg'] }], construction: { water: null, tile: [undefined, 'wxfile://t.jpg'] } }
  ]);
  assert.deepEqual(groups.map(function (g) { return g.pid; }), ['dirty']);
  assert.equal(groups[0].count, 2);
  assert.equal(lib.total(groups), 2);
});

test('多个工地按最近拍摄排序，没时间的排最后', function () {
  const list = [
    project({ pid: 'old', construction: {}, constructionMeta: {} }),
    project({ pid: 'new' }),
    project({ pid: 'notime', rooms: [{ name: '客厅', photos: ['wxfile://n.jpg'] }], construction: {}, constructionMeta: {} })
  ];
  assert.deepEqual(lib.build(list).map(function (g) { return g.pid; }), ['new', 'old', 'notime']);
});