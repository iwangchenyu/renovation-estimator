// 帮助中心：内容结构、跳转路由与角色裁剪都要盯住，写错一条就是把师傅引到死路。
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const help = require('../miniprogram/utils/help-content.js');
const app = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'miniprogram', 'app.json'), 'utf8'));

const routes = new Set(app.pages.map(function (p) { return '/' + p; }));
(app.subpackages || []).forEach(function (sp) {
  sp.pages.forEach(function (p) { routes.add('/' + sp.root + '/' + p); });
});
const tabs = new Set((app.tabBar.list || []).map(function (t) { return '/' + t.pagePath; }));

function allItems() {
  const out = [];
  help.SECTIONS.forEach(function (sec) {
    sec.items.forEach(function (it) { out.push(it); });
  });
  return out;
}

test('每条跳转都指向已注册页面，tabBar 页必须标 tab', function () {
  let n = 0;
  allItems().forEach(function (it) {
    if (!it.go) return;
    n++;
    assert.ok(routes.has(it.go.url), it.id + ' 指向未注册页面：' + it.go.url);
    assert.ok(it.go.label, it.id + ' 的跳转缺文案');
    if (tabs.has(it.go.url)) {
      assert.equal(it.go.tab, true, it.id + ' 是 tabBar 页，navigateTo 打不开：' + it.go.url);
    } else {
      assert.ok(!it.go.tab, it.id + ' 不是 tabBar 页却标了 tab：' + it.go.url);
    }
  });
  assert.ok(n >= 8, '跳转入口太少，帮助中心成了纯文字墙');
});

test('条目 id 唯一，MASTER_ONLY 里没有失效 id', function () {
  const ids = [];
  help.SECTIONS.forEach(function (sec) {
    sec.items.forEach(function (it) { ids.push(it.id); });
  });
  assert.equal(new Set(ids).size, ids.length, '有重复 id');
  Object.keys(help.MASTER_ONLY).forEach(function (id) {
    assert.ok(ids.indexOf(id) >= 0, 'MASTER_ONLY 里的 id 已不存在：' + id);
    assert.ok(help.find(id), id);
  });
  assert.equal(help.find('不存在的id'), null);
  assert.equal(help.find(''), null);
});

test('每条都有问题和至少一行答案，答案里不写死质保年限', function () {
  help.SECTIONS.forEach(function (sec) {
    assert.ok(sec.id && sec.name);
    assert.ok(sec.items.length > 0, sec.id);
    sec.items.forEach(function (it) {
      assert.ok(typeof it.q === 'string' && it.q.trim(), it.id + ' 缺问题');
      assert.ok(Array.isArray(it.a) && it.a.length > 0, it.id + ' 缺答案');
      it.a.forEach(function (line) {
        assert.ok(typeof line === 'string' && line.trim(), it.id + ' 有空答案行');
      });
      assert.ok(!/\d+\s*年/.test(it.a.join('')), it.id + ' 替公司写了年限承诺');
    });
  });
});

test('搜索命中标题、正文与分组名，空词返回全部', function () {
  const all = help.search('');
  assert.equal(all.length, help.SECTIONS.length);
  assert.equal(all.reduce(function (n, s) { return n + s.items.length; }, 0),
    help.SECTIONS.reduce(function (n, s) { return n + s.items.length; }, 0));

  const byTitle = help.search('水印');
  assert.ok(byTitle.some(function (s) { return s.items.some(function (i) { return i.id === 'photo-watermark'; }); }));
  // 正文里的词也要能搜到
  const byBody = help.search('损耗');
  assert.ok(byBody.some(function (s) { return s.items.some(function (i) { return i.id === 'material-basis'; }); }));
  const byCase = help.search('slogan');
  assert.ok(byCase.some(function (s) { return s.items.some(function (i) { return i.id === 'company-home'; }); }));
  assert.deepEqual(help.search('这个词一定不存在xyz'), []);
  assert.deepEqual(help.search('   '), all);
});

test('业主视图裁掉师傅专属条目，整组空了就不出现', function () {
  const owner = help.search('', true);
  const ids = [];
  owner.forEach(function (s) { s.items.forEach(function (i) { ids.push(i.id); }); });
  Object.keys(help.MASTER_ONLY).forEach(function (id) {
    assert.ok(ids.indexOf(id) < 0, '业主不该看到：' + id);
  });
  assert.ok(ids.indexOf('owner-view') >= 0);
  assert.ok(ids.indexOf('photo-save') >= 0);
  assert.ok(!owner.some(function (s) { return s.id === 'company'; }), '公司信息整组都该裁掉');
  assert.ok(owner.length < help.SECTIONS.length);
  // 搜索时同样裁剪
  const hit = help.search('报价', true);
  hit.forEach(function (s) {
    s.items.forEach(function (i) { assert.ok(!help.MASTER_ONLY[i.id], i.id); });
  });
});

// 别的页面用 ?id=xxx 直接落到某条答案，id 写错不会报错、只会静默落到列表顶部
test('页面里引用的 ?id= 深链都能落到真实条目', function () {
  const dir = path.join(__dirname, '..', 'miniprogram');
  const ids = [];
  (function walk(d) {
    fs.readdirSync(d, { withFileTypes: true }).forEach(function (ent) {
      const p = path.join(d, ent.name);
      if (ent.isDirectory()) { walk(p); return; }
      if (!/\.js$/.test(ent.name)) return;
      const src = fs.readFileSync(p, 'utf8');
      const re = /pages\/help\/help\?id=([A-Za-z0-9-]+)/g;
      let m;
      while ((m = re.exec(src))) ids.push({ id: m[1], file: ent.name });
    });
  })(dir);
  assert.ok(ids.length > 0, '没有找到深链引用');
  ids.forEach(function (hit) {
    assert.ok(help.find(hit.id), hit.file + ' 引用的帮助条目不存在：' + hit.id);
  });
});

test('反馈正文带类别与诊断信息，没有诊断就不留空段', function () {
  const t = help.feedbackText({ kind: '遇到问题', body: '  相册存不了图  ', version: 'v1.2.0', device: 'iPhone · iOS 17', role: '师傅视图', at: '2026-11-11 10:00' });
  assert.ok(t.indexOf('【遇到问题】') === 0);
  assert.ok(t.indexOf('相册存不了图') > 0);
  assert.ok(t.indexOf('  相册存不了图  ') < 0, '正文要 trim');
  assert.ok(t.indexOf('v1.2.0 · iPhone · iOS 17 · 师傅视图 · 2026-11-11 10:00') > 0);
  assert.equal(help.feedbackText({ body: 'x' }).indexOf('——'), -1);
  assert.ok(help.feedbackText({ body: 'x' }).indexOf('【' + help.FEEDBACK_KINDS[0] + '】') === 0);
  assert.equal(help.feedbackText(), '【' + help.FEEDBACK_KINDS[0] + '】\n');
});