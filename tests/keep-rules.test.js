// 「默认报价方案」的让位标记必须和服务端口径一致，否则师傅看到的解释是错的。
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const rules = require('../miniprogram/utils/keep-rules.js');
const php = fs.readFileSync(path.join(__dirname, '..', 'server', 'api.php'), 'utf8');

// 从 PHP 源码里取一维字符串数组，用来盯住两边清单漂移
function phpList(marker, openToken) {
  const at = php.indexOf(marker);
  assert.ok(at >= 0, '服务端找不到 ' + marker);
  const open = php.indexOf(openToken || '[', at);
  const close = php.indexOf(']', open);
  assert.ok(open >= 0 && close > open, marker + ' 的数组没解析出来');
  return (php.slice(open + 1, close).match(/'[^']*'/g) || []).map(function (s) { return s.slice(1, -1); });
}

test('拆除类判定与服务端正则一致', function () {
  assert.ok(php.indexOf('/拆除|铲除|^拆/u') >= 0, '服务端拆除正则变了，keep-rules 要跟着改');
  ['拆除吊顶', '瓷砖拆除', '腻子铲除', '新房素灰铲除', '拆门', '地面瓷砖拆除', '石膏线，踢脚线拆除(m)'].forEach(function (n) {
    assert.equal(rules.isDemo(n), true, n);
    assert.ok(rules.tags(n).indexOf('拆除让位') >= 0, n);
  });
  ['墙面贴瓷砖', '铝扣板吊顶', '批腻子刷乳胶漆', '过门石铺贴'].forEach(function (n) {
    assert.equal(rules.isDemo(n), false, n);
  });
});

test('主材清单与服务端一致：这些项由全包系数计提，不该出现在方案里', function () {
  assert.deepEqual(rules.MAIN_MATERIAL.slice().sort(), phpList('function mp_main_material', 'return [').slice().sort());
  rules.MAIN_MATERIAL.forEach(function (n) { assert.equal(rules.isMainMaterial(n), true, n); });
  assert.equal(rules.isMainMaterial('墙面贴瓷砖'), false);
});

test('做法让位覆盖服务端的全部墙面做法项', function () {
  const server = phpList('$FINISH_WALL_ITEMS =');
  assert.ok(server.length > 0);
  server.forEach(function (n) {
    assert.ok(rules.ALT_ITEMS.indexOf(n) >= 0, '服务端会让位但页面没标：' + n);
    assert.ok(rules.tags(n).indexOf('做法让位') >= 0, n);
  });
  // 地面瓷砖与木地板二选一，服务端单独扣减，也要标出来
  assert.ok(rules.tags('地面贴瓷砖').indexOf('做法让位') >= 0);
});

test('美缝让位只标在填缝剂上', function () {
  assert.deepEqual(rules.tags('瓷砖填缝剂填缝'), ['美缝让位']);
  assert.deepEqual(rules.tags('铝扣板吊顶'), []);
  assert.deepEqual(rules.tags('包下水管道'), []);
});

test('一个项目可以命中多条让位规则', function () {
  const t = rules.tags('墙面刷防水');
  assert.ok(t.indexOf('做法让位') >= 0);
  assert.equal(rules.tags('拆除吊顶').length, 1);
});

test('脏数据不抛异常，也不误标', function () {
  [null, undefined, '', 42, {}, []].forEach(function (v) {
    assert.deepEqual(rules.tags(v), []);
    assert.equal(rules.isDemo(v), false);
    assert.equal(rules.isMainMaterial(v), false);
  });
});