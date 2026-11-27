// 「关于我们」正文改为公司级可配置：留空即不展示，承诺类文案不再由模板硬编码。
const test = require('node:test');
const assert = require('node:assert/strict');

const about = require('../miniprogram/utils/about-content.js');

test('未配置时只展示中性默认，承诺类栏目一律不出现', function () {
  const v = about.resolve({});
  assert.equal(v.hasAdv, true);
  assert.equal(v.hasFlow, true);
  assert.equal(v.hasQuality, false);
  assert.equal(v.hasIntro, false);
  assert.equal(v.hasService, false);
  assert.equal(v.hasHours, false);
  const words = v.adv.concat(v.flow).map(function (it) { return it.t + it.d; }).join('');
  ['不转包', '不分包', '闭口', '免费', '质保', '48小时', '走顶', '三遍'].forEach(function (w) {
    assert.ok(words.indexOf(w) < 0, '默认文案不该替公司承诺：' + w);
  });
});

test('显式存空数组＝这一栏不展示，不退回内置默认', function () {
  const v = about.resolve({ about: { adv: [], flow: [], quality: [] } });
  assert.equal(v.hasAdv, false);
  assert.equal(v.hasFlow, false);
  assert.equal(v.hasQuality, false);
});

test('一行一条解析：半角与全角竖线都认，没写说明只出标题', function () {
  const items = about.parseLines('自有班组|不转包不分包\n闭口报价｜增项先确认\n\n  进度可查  \n');
  assert.deepEqual(items, [
    { t: '自有班组', d: '不转包不分包' },
    { t: '闭口报价', d: '增项先确认' },
    { t: '进度可查', d: '' }
  ]);
});

test('说明里再出现竖线时只按第一个切分', function () {
  assert.deepEqual(about.parseLines('品牌|海螺|雨虹|立邦'), [
    { t: '品牌', d: '海螺|雨虹|立邦' }
  ]);
});

test('条数与长度都有上限，超出的截断而不是撑破排版', function () {
  const many = [];
  for (let i = 0; i < 20; i++) many.push('条目' + i + '|说明');
  assert.equal(about.parseLines(many.join('\n')).length, about.ITEM_MAX);
  const long = about.parseLines('一二三四五六七八九十甲乙丙丁|' + 'x'.repeat(80))[0];
  assert.equal(long.t.length, about.T_MAX);
  assert.equal(long.d.length, about.D_MAX);
  assert.equal(about.resolve({ about: { intro: 'a'.repeat(500) } }).intro.length, about.INTRO_MAX);
});

test('表单与存储结构可往返，换行不会丢', function () {
  const store = about.toStore({
    intro: '  XX装饰  ', adv: '自有班组|不转包\n闭口报价|增项先确认',
    flow: '上门量房|实测尺寸', quality: '', service: '市区及周边', hours: '工作日8:00-19:00'
  });
  assert.equal(store.intro, 'XX装饰');
  assert.equal(store.adv.length, 2);
  assert.deepEqual(store.quality, []);
  const form = about.form({ about: store });
  assert.equal(form.adv, '自有班组|不转包\n闭口报价|增项先确认');
  assert.equal(form.quality, '');
  assert.deepEqual(about.toStore(form), store);
});

test('表单初值铺的是当前生效内容，含内置默认', function () {
  const form = about.form({});
  assert.equal(form.adv, about.formatLines(about.DEFAULT_ADV));
  assert.equal(form.flow, about.formatLines(about.DEFAULT_FLOW));
  assert.equal(form.intro, '');
});

test('脏数据不抛异常：非对象 about、非数组条目、缺标题的条目都跳过', function () {
  const v = about.resolve({ about: 'not-an-object' });
  assert.equal(v.hasAdv, true);
  const w = about.resolve({
    about: {
      adv: [null, 'x', { d: '只有说明' }, { t: '  ' }, { t: '有效', d: 42 }],
      flow: 'not-an-array',
      quality: [{ t: '售后质保', d: '防水质保5年' }]
    }
  });
  assert.deepEqual(w.adv, [{ t: '有效', d: '42' }]);
  assert.equal(w.hasFlow, true);
  assert.equal(w.hasQuality, true);
  assert.equal(w.quality[0].d, '防水质保5年');
});

test('null 与 undefined 的字段按未配置处理，空串按已清空处理', function () {
  assert.equal(about.resolve({ about: { adv: null } }).hasAdv, true);
  assert.equal(about.resolve({ about: { adv: [] } }).hasAdv, false);
  assert.equal(about.resolve({ about: { hours: '' } }).hasHours, false);
  assert.equal(about.resolve({ about: { hours: '  ' } }).hasHours, false);
});

test('首页承诺条取核心优势标题，最多四条，公司清空后整条不出现', function () {
  assert.deepEqual(about.promiseTitles({}, 4), ['进度可查', '量房报价', '材料测算', '档案留存']);
  assert.equal(about.promiseTitles({}, 2).length, 2);
  assert.deepEqual(about.promiseTitles({ about: { adv: [] } }, 4), []);
  assert.equal(about.promiseLine({ about: { adv: [] } }, 3), '');
  const cfg = { about: { adv: [{ t: '自有班组', d: '不转包' }, { t: '闭口报价' }] } };
  assert.equal(about.promiseLine(cfg, 3), '自有班组 · 闭口报价');
});

test('默认承诺条不含模板替公司许下的承诺', function () {
  const line = about.promiseLine({}, 4);
  ['不转包', '闭口', '免费', '指定品牌', '质保'].forEach(function (w) {
    assert.ok(line.indexOf(w) < 0, '默认承诺条不该出现：' + w);
  });
});