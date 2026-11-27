// 拍后换样式：时间拆分与照片路径替换（本地/云端两种存储状态）。
const test = require('node:test');
const assert = require('node:assert/strict');

const photoConfirm = require('../miniprogram/utils/photo-confirm.js');
const watermark = require('../miniprogram/utils/watermark.js');

test('拍照时间拆成日期与大时刻', function () {
  assert.deepEqual(watermark.splitTime('2026/11/09 14:32'), { date: '2026/11/09', clock: '14:32' });
  assert.deepEqual(watermark.splitTime('2026-11-09 08:05'), { date: '2026/11/09', clock: '08:05' });
  assert.deepEqual(watermark.splitTime('14:32'), { date: '', clock: '14:32' });
  assert.deepEqual(watermark.splitTime(''), { date: '', clock: '' });
});

test('拍后换样式只提供照片卡三种，不含平铺', function () {
  assert.deepEqual(photoConfirm.STYLES.map(function (s) { return s.key; }), ['record', 'card', 'tag']);
});

test('本地照片换样式：替换路径并迁移元数据', function () {
  const list = ['wxfile://old.jpg'];
  const meta = { 'wxfile://old.jpg': { addedAt: 1, roomName: '客厅' } };
  const kind = photoConfirm.swapPath(list, meta, 'wxfile://old.jpg', 'wxfile://new.jpg');
  assert.equal(kind, 'local');
  assert.deepEqual(list, ['wxfile://new.jpg']);
  assert.equal(meta['wxfile://new.jpg'].roomName, '客厅');
  assert.equal(meta['wxfile://old.jpg'], undefined);
});

test('已上云照片换样式：改本地副本并标记重新上传', function () {
  const list = ['https://cdn/a.jpg'];
  const meta = { 'https://cdn/a.jpg': { local: 'wxfile://old.jpg', addedAt: 1 } };
  const kind = photoConfirm.swapPath(list, meta, 'wxfile://old.jpg', 'wxfile://new.jpg');
  assert.equal(kind, 'cloud');
  assert.deepEqual(list, ['wxfile://new.jpg']);
  assert.equal(meta['wxfile://new.jpg'].local, 'wxfile://new.jpg');
  assert.equal(meta['https://cdn/a.jpg'], undefined);
});

test('找不到旧路径时不误改其他照片', function () {
  const list = ['wxfile://a.jpg'];
  const meta = { 'wxfile://a.jpg': {} };
  assert.equal(photoConfirm.swapPath(list, meta, 'wxfile://missing.jpg', 'wxfile://new.jpg'), '');
  assert.deepEqual(list, ['wxfile://a.jpg']);
});
