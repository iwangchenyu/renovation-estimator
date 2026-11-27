// 走查 M4：师傅在工地现场、强光下要看清报价口径与品牌说明，
// 18~23rpx 的信息文字实际等于看不清；字号门禁把下限钉死，防止再漂回去。
const test = require('node:test');
const assert = require('node:assert/strict');

const { audit, MOCK_SELECTORS, FLOOR } = require('../scripts/font-audit.js');

test('界面信息文字不得低于 ' + FLOOR + 'rpx（模拟预览除外）', function () {
  const r = audit();
  const list = r.offenders.map(function (o) {
    return o.file + ':' + o.line + ' ' + o.size + 'rpx ' + o.selector;
  });
  assert.deepEqual(list, [], '小于 ' + FLOOR + 'rpx 的信息文字：\n  ' + list.join('\n  '));
});

test('例外清单里的每一条都还在拦住真实规则，不许当垃圾桶', function () {
  const r = audit();
  const dead = MOCK_SELECTORS.filter(function (mock, k) { return !r.mockHits[k]; })
    .map(function (mock) { return String(mock.re); });
  assert.deepEqual(dead, [], '这些例外已经命中不到规则，应删掉而不是留着放行：\n  ' + dead.join('\n  '));
});
