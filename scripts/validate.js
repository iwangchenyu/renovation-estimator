// 结构校验：原来 npm run validate 只 JSON.parse 一下 app.json，
// 页面缺文件、tabBar 图标丢失、主题变量没定义全都能溜过去，到真机才白屏。
// 这里把「上传前微信会拒绝」和「上线后才白屏」两类问题提前拦下。
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const errors = [];
const warnings = [];

function fail(msg) { errors.push(msg); }
function warn(msg) { warnings.push(msg); }

// 早退时 mainPages/subs/vars 还没初始化，不能走 report()
function bail() {
  errors.forEach((e) => console.error('错误：' + e));
  process.exit(1);
}

function readJSON(p, label) {
  let text;
  try {
    text = fs.readFileSync(p, 'utf8');
  } catch (e) {
    fail(label + ' 读不到：' + path.relative(ROOT, p));
    return null;
  }
  try {
    return JSON.parse(text);
  } catch (e) {
    fail(label + ' 不是合法 JSON：' + path.relative(ROOT, p) + '（' + e.message + '）');
    return null;
  }
}

function exists(rel) {
  return fs.existsSync(path.join(mpRoot, rel));
}

const project = readJSON(path.join(ROOT, 'project.config.json'), 'project.config.json');
if (!project) bail();
const mpRoot = path.join(ROOT, project.miniprogramRoot || 'miniprogram');

const app = readJSON(path.join(mpRoot, 'app.json'), 'app.json');
if (!app) bail();

// ---- 页面四件套 ----
// .js/.wxml/.json 缺一个页面就起不来；.wxss 允许没有（继承全局样式）
function checkPage(rel, label) {
  ['js', 'wxml', 'json'].forEach((ext) => {
    if (!exists(rel + '.' + ext)) fail(label + ' 缺 ' + rel + '.' + ext);
  });
  if (!exists(rel + '.wxss')) warn(label + ' 没有 ' + rel + '.wxss（继承全局样式）');
  if (!exists(rel + '.json')) return;
  const json = readJSON(path.join(mpRoot, rel + '.json'), label + ' 页面配置');
  if (json && json.component === true) {
    fail(label + ' ' + rel + ' 被当成页面注册，但它的 json 里 component 为 true');
  }
}

const mainPages = Array.isArray(app.pages) ? app.pages : [];
if (!mainPages.length) fail('app.json 的 pages 为空');
mainPages.forEach((p) => checkPage(p, '主包'));

// ---- 分包 ----
const subs = app.subpackages || app.subPackages || [];
const subRoots = [];
subs.forEach((s) => {
  const root = String(s.root || '').replace(/\\/g, '/').replace(/\/+$/, '');
  if (!root) { fail('分包缺少 root'); return; }
  if (root.indexOf('/') >= 0) warn('分包 root 用了多级目录 ' + root + '，微信建议单层');
  if (subRoots.some((r) => root === r || root.indexOf(r + '/') === 0 || r.indexOf(root + '/') === 0)) {
    fail('分包 root 互相嵌套或重复：' + root);
  }
  subRoots.push(root);
  if (!fs.existsSync(path.join(mpRoot, root))) fail('分包目录不存在：' + root);
  const pages = Array.isArray(s.pages) ? s.pages : [];
  if (!pages.length) fail('分包 ' + root + ' 没有页面');
  pages.forEach((p) => {
    const rel = root + '/' + p;
    if (mainPages.indexOf(rel) >= 0) fail('页面同时出现在主包与分包：' + rel);
    checkPage(rel, '分包 ' + root);
  });
});

// ---- tabBar ----
const tabBar = app.tabBar;
if (tabBar) {
  const list = Array.isArray(tabBar.list) ? tabBar.list : [];
  if (list.length < 2) fail('tabBar 至少需要 2 个页面');
  list.forEach((it) => {
    if (mainPages.indexOf(it.pagePath) < 0) {
      fail('tabBar 页面不在主包 pages 里：' + it.pagePath);
    }
    ['iconPath', 'selectedIconPath'].forEach((k) => {
      if (it[k] && !exists(it[k])) fail('tabBar 图标不存在：' + it[k]);
    });
  });
  if (tabBar.custom === true) {
    ['js', 'json', 'wxml'].forEach((ext) => {
      if (!exists('custom-tab-bar/index.' + ext)) {
        fail('自定义 tabBar 缺 custom-tab-bar/index.' + ext);
      }
    });
  }
}

// ---- 主题变量 ----
// app.json 里写 "@xxx" 的地方，明暗两套都必须有定义，
// 少一套就会在切换深色模式时拿到空值（导航栏变黑底黑字这类）
function collectVars(node, out) {
  if (typeof node === 'string') {
    if (node.charAt(0) === '@') out.add(node.slice(1));
  } else if (Array.isArray(node)) {
    node.forEach((n) => collectVars(n, out));
  } else if (node && typeof node === 'object') {
    Object.keys(node).forEach((k) => collectVars(node[k], out));
  }
  return out;
}

const vars = collectVars(app, new Set());
if (app.darkmode === true || vars.size) {
  if (!app.themeLocation) {
    fail('用了 @主题变量 或开了 darkmode，但没有配 themeLocation');
  } else {
    const theme = readJSON(path.join(mpRoot, app.themeLocation), 'theme.json');
    if (theme) {
      ['light', 'dark'].forEach((mode) => {
        const set = theme[mode];
        if (!set || typeof set !== 'object') {
          fail('theme.json 缺少 ' + mode + ' 一套');
          return;
        }
        vars.forEach((v) => {
          if (set[v] === undefined) fail('theme.json 的 ' + mode + ' 里没有定义 @' + v);
        });
      });
    }
  }
}

// ---- sitemap ----
if (app.sitemapLocation && !exists(app.sitemapLocation)) {
  fail('sitemap 不存在：' + app.sitemapLocation);
}

report();
process.exit(errors.length ? 1 : 0);

function report() {
  warnings.forEach((w) => console.log('提示：' + w));
  if (!errors.length) {
    console.log('结构校验通过：' + mainPages.length + ' 个主包页面，' +
      subs.length + ' 个分包，' + vars.size + ' 个主题变量');
    return;
  }
  errors.forEach((e) => console.error('错误：' + e));
  console.error('\n共 ' + errors.length + ' 处问题');
}