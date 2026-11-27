// 路由、业主守卫与图标资源的结构一致性。
// 这几类错误都不会抛异常：路由写错只是「点了没反应」，守卫漏一层只是「闪一下再弹回」，
// 图标缺失只是一个破图，靠人眼复查很容易漏，所以在这里按源码静态锁住。
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..', 'miniprogram');
const app = JSON.parse(fs.readFileSync(path.join(root, 'app.json'), 'utf8'));

const routes = new Set(app.pages.map(function (p) { return '/' + p; }));
(app.subpackages || []).forEach(function (sp) {
  sp.pages.forEach(function (p) { routes.add('/' + sp.root + '/' + p); });
});
const tabs = new Set((app.tabBar.list || []).map(function (t) { return '/' + t.pagePath; }));

// 这两个模块只读本机配置、不发请求，给个空存储就够
global.wx = { getStorageSync: function () { return ''; } };
const help = require(path.join(root, 'utils', 'help-content.js'));
const uiConfig = require(path.join(root, 'utils', 'ui-config.js'));

function walk(dir, extRe) {
  const out = [];
  (function rec(d) {
    fs.readdirSync(d, { withFileTypes: true }).forEach(function (ent) {
      const p = path.join(d, ent.name);
      if (ent.isDirectory()) { rec(p); return; }
      if (extRe.test(ent.name)) out.push(p);
    });
  })(dir);
  return out;
}

const jsFiles = walk(root, /\.js$/);
const viewFiles = walk(root, /\.(?:js|wxml|json)$/);

function readMasterOnly() {
  const src = fs.readFileSync(path.join(root, 'app.js'), 'utf8');
  const m = /MASTER_ONLY_PAGES\s*:\s*\[([\s\S]*?)\]/.exec(src);
  assert.ok(m, 'app.js 里找不到 MASTER_ONLY_PAGES');
  return (m[1].match(/'([^']+)'/g) || []).map(function (s) { return s.slice(1, -1); });
}

test('自己调 guardOwnerPage 的页面，都必须在跳转层黑名单里', function () {
  const master = readMasterOnly();
  let n = 0;
  walk(path.join(root, 'pages'), /\.js$/).forEach(function (file) {
    const src = fs.readFileSync(file, 'utf8');
    if (src.indexOf('guardOwnerPage()') < 0) return;
    n++;
    const route = '/' + path.relative(root, file).replace(/\\/g, '/').replace(/\.js$/, '');
    assert.ok(master.indexOf(route) >= 0,
      route + ' 页面级守卫了，跳转层却没拦：业主会先看到页面再被整栈弹回');
  });
  assert.ok(n >= 10, '守卫页面数量异常，扫描可能没生效');
});

test('MASTER_ONLY_PAGES 里没有失效或写错的路由', function () {
  readMasterOnly().forEach(function (r) {
    assert.ok(routes.has(r), '黑名单指向未注册页面：' + r);
    assert.ok(!tabs.has(r), 'tabBar 页不能进黑名单，会把业主锁死：' + r);
  });
});

test('源码里写死的路由字面量都已注册', function () {
  const re = /['"](\/(?:pages|marketing)\/[A-Za-z0-9_-]+\/[A-Za-z0-9_-]+)/g;
  let n = 0;
  jsFiles.forEach(function (file) {
    const src = fs.readFileSync(file, 'utf8');
    let m;
    while ((m = re.exec(src))) {
      // /marketing/assets/... 是图片目录，形状和路由一样但不是页面
      if (m[1].indexOf('/assets/') >= 0) continue;
      n++;
      assert.ok(routes.has(m[1]),
        path.relative(root, file) + ' 引用了未注册路由：' + m[1]);
    }
  });
  assert.ok(n >= 40, '路由字面量太少，扫描可能没生效');
});

test('tabBar 页不会被 navigateTo / redirectTo 打开', function () {
  const re = /(navigateTo|redirectTo)\s*\(\s*\{[^}]*?['"](\/pages\/[A-Za-z0-9_-]+\/[A-Za-z0-9_-]+)/g;
  jsFiles.forEach(function (file) {
    const src = fs.readFileSync(file, 'utf8');
    let m;
    while ((m = re.exec(src))) {
      assert.ok(!tabs.has(m[2]),
        path.relative(root, file) + ' 用 ' + m[1] + ' 打开 tabBar 页会静默失败：' + m[2]);
    }
  });
});

test('写死的图标路径都真的存在', function () {
  const re = /['"](\/assets\/[A-Za-z0-9_-]+\.(?:png|jpg|svg))['"]/g;
  const seen = new Set();
  viewFiles.forEach(function (file) {
    const src = fs.readFileSync(file, 'utf8');
    let m;
    while ((m = re.exec(src))) {
      if (seen.has(m[1])) continue;
      seen.add(m[1]);
      assert.ok(fs.existsSync(path.join(root, m[1])),
        path.relative(root, file) + ' 引用了不存在的图标：' + m[1]);
    }
  });
  assert.ok(seen.size >= 20, '图标引用太少，扫描可能没生效');
});

test('业主视图的帮助条目不会给出师傅专属页面的按钮', function () {
  const master = readMasterOnly();
  let n = 0;
  help.SECTIONS.forEach(function (sec) {
    sec.items.forEach(function (it) {
      if (!it.go || master.indexOf(it.go.url) < 0) return;
      n++;
      assert.ok(help.MASTER_ONLY[it.id],
        '帮助条目 ' + it.id + ' 在业主视图里仍显示「' + it.go.label + '」，但 ' +
        it.go.url + ' 是师傅专属页，点了只会被守卫弹回');
    });
  });
  assert.ok(n >= 8, '指向师傅专属页的帮助条目太少，扫描可能没生效');
});

test('业主「我的」页的入口不会指向师傅专属页面', function () {
  const src = fs.readFileSync(path.join(root, 'pages', 'mine', 'mine.js'), 'utf8');
  const master = readMasterOnly();

  const block = /var fn = \{([\s\S]*?)\}\[key\]/.exec(src);
  assert.ok(block, 'mine.js 里找不到 onAction 的分发表');
  const dispatch = {};
  block[1].replace(/(\w+)\s*:\s*this\.(\w+)/g, function (all, k, fn) {
    dispatch[k] = fn;
    return all;
  });

  function targetOf(fn) {
    const body = new RegExp(fn + '\\(\\)\\s*\\{([\\s\\S]*?)\\n  \\}').exec(src);
    if (!body) return '';
    const url = /url:\s*'([^']+)'/.exec(body[1]);
    return url ? url[1].split('?')[0] : '';
  }

  let n = 0;
  ['quick', 'menu', 'common'].forEach(function (g) {
    uiConfig.resolve('owner', g).forEach(function (it) {
      const fn = dispatch[it.key];
      assert.ok(fn, '业主入口 ' + it.key + ' 在 mine.js 里没有处理函数');
      const url = targetOf(fn);
      if (!url) return;
      n++;
      assert.ok(master.indexOf(url) < 0,
        '业主入口「' + it.name + '」指向师傅专属页 ' + url);
    });
  });
  assert.ok(n >= 4, '业主入口太少，扫描可能没生效');
});