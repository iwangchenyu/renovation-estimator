// 本地照片引用收集：草稿/分享缓存不能漏，Excel 导出不能当照片删。
const test = require('node:test');
const assert = require('node:assert/strict');

const photoRefs = require('../miniprogram/utils/photo-refs.js');

test('项目档案里的房间照片和施工照片都算引用', function () {
  const refs = photoRefs.collectRefs([{
    rooms: [{ photos: ['wxfile://a.jpg', 'wxfile://b.png'] }, { photos: [] }],
    construction: { water: ['wxfile://c.jpg'], finish: ['wxfile://d.jpg'] }
  }]);
  assert.deepEqual(Object.keys(refs).sort(), [
    'wxfile://a.jpg', 'wxfile://b.png', 'wxfile://c.jpg', 'wxfile://d.jpg'
  ]);
});

test('量房草稿和分享缓存与项目档案同结构，一并计入引用', function () {
  const refs = photoRefs.collectRefs([
    { rooms: [{ photos: ['wxfile://draft.jpg'] }] },
    { rooms: [{ photos: ['wxfile://shared.jpg'] }], construction: { tile: ['wxfile://shared2.jpg'] } }
  ]);
  assert.ok(refs['wxfile://draft.jpg']);
  assert.ok(refs['wxfile://shared.jpg']);
  assert.ok(refs['wxfile://shared2.jpg']);
});

test('非字符串、空值和缺字段不会污染引用表', function () {
  const refs = photoRefs.collectRefs([
    null,
    {},
    { rooms: [null, { photos: [null, '', 42, 'wxfile://ok.jpg'] }] },
    { construction: { water: null, tile: [undefined, 'wxfile://tile.jpg'] } }
  ]);
  assert.deepEqual(Object.keys(refs).sort(), ['wxfile://ok.jpg', 'wxfile://tile.jpg']);
});

test('施工记录的值不是数组：跳过这一项，不能把整次扫描带崩', function () {
  const refs = photoRefs.collectRefs([
    { rooms: [], construction: { water: '开工了', tile: ['wxfile://t.jpg'] } }
  ]);
  assert.deepEqual(Object.keys(refs), ['wxfile://t.jpg']);
});

test('分享缓存里的脏记录（rooms 是对象）只算没引用，不抛异常', function () {
  // shared-projects 由服务端下发，不经 app.js 归位，扫描这一层必须自己扛住
  const refs = photoRefs.collectRefs([
    { rooms: { 0: { name: '客厅' } }, construction: '开工了' },
    { rooms: [{ name: '厨房', photos: { 0: 'wxfile://k.jpg' } }] }
  ]);
  assert.deepEqual(refs, {});
});

test('引用表口径：默认把量房草稿算引用，includeDraft:false 时不算', function () {
  const draft = { pid: 'p1', rooms: [{ photos: ['wxfile://usr/d.jpg'] }] };
  global.getApp = () => ({ migrateProjects: () => [{ pid: 'p1', rooms: [{ photos: ['wxfile://usr/saved.jpg'] }] }] });
  global.wx = { getStorageSync: (k) => (k === 'measure-draft' ? draft : '') };

  // 「我的 · 本地存储占用」扫描时草稿还没归档，里面存过照片，必须算引用
  assert.ok(photoRefs.collectStorageRefs()['wxfile://usr/d.jpg']);
  // 「清空当前」本次就丢弃这份草稿，再算引用会让孤儿文件永远删不掉
  const keep = photoRefs.collectStorageRefs({ includeDraft: false });
  assert.equal(keep['wxfile://usr/d.jpg'], undefined);
  assert.ok(keep['wxfile://usr/saved.jpg'], '项目档案始终算引用');
});

test('云端 URL 照片：它记着的本地副本还被引用时就不删', function () {
  const meta = { 'https://cdn/x.jpg': { local: 'wxfile://usr/x.jpg' } };
  assert.equal(photoRefs.isReferenced({ 'wxfile://usr/x.jpg': 1 }, 'https://cdn/x.jpg', meta), true);
  assert.equal(photoRefs.isReferenced({}, 'https://cdn/x.jpg', meta), false);
  assert.equal(photoRefs.isReferenced({ 'wxfile://usr/a.jpg': 1 }, 'wxfile://usr/a.jpg'), true);
});

test('只有图片扩展名才能被当作照片清理', function () {
  ['a.jpg', 'a.JPEG', 'a.png', 'a.webp', 'a.heic'].forEach(function (p) {
    assert.equal(photoRefs.isPhotoPath(p), true, p);
  });
  ['报价单-1.xlsx', '备份.json', '说明.txt', 'wxfile://noext', '', null].forEach(function (p) {
    assert.equal(photoRefs.isPhotoPath(p), false, String(p));
  });
});
