// 静态核对：WXML 里绑定的事件处理函数、页面跳转目标、require 与资源路径
// 这些是运行时才炸的错，单测覆盖不到（node --test 不会解析 wxml）。
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..', 'miniprogram');
const appJson = JSON.parse(fs.readFileSync(path.join(ROOT, 'app.json'), 'utf8'));

const pages = [];
function addPage(p, subRoot) {
  pages.push({ route: p, dir: p, sub: subRoot || null });
}
(appJson.pages || []).forEach((p) => addPage(p, null));
(appJson.subPackages || appJson.subpackages || []).forEach((sp) => {
  (sp.pages || []).forEach((p) => addPage(sp.root.replace(/\/$/, '') + '/' + p, sp.root));
});

const tabList = ((appJson.tabBar || {}).list || []).map((t) => t.pagePath);

function readIf(f) {
  try { return fs.readFileSync(f, 'utf8'); } catch (e) { return null; }
}

// —— 收集 JS 里定义的方法名（Page/Component 对象字面量里的方法 + 赋值式）——
function methodsOf(js) {
  const out = new Set();
  const re1 = /^\s{2}(?:async\s+)?([A-Za-z_$][\w$]*)\s*\(/gm;       // 对象方法简写
  let m;
  while ((m = re1.exec(js))) out.add(m[1]);
  const re2 = /\b(?:this|that|self|page|obj)\.([A-Za-z_$][\w$]*)\s*=/g; // this.fn = ...
  while ((m = re2.exec(js))) out.add(m[1]);
  const re3 = /^\s*function\s+([A-Za-z_$][\w$]*)/gm;
  while ((m = re3.exec(js))) out.add(m[1]);
  // 箭头函数属性写法：fn() {} 已被 re1 覆盖；额外兜住 var fn = () =>
  const re4 = /^\s*var\s+([A-Za-z_$][\w$]*)\s*=\s*(function|\()/gm;
  while ((m = re4.exec(js))) out.add(m[1]);
  return out;
}

const findings = [];
let checked = 0, navChecked = 0;
function add(kind, where, detail) {
  findings.push({ kind, where, detail });
}

// —— 事件绑定名提取 ——
const EVT_RE = /(?:^|\s)(?:bind|catch)[:]?([a-zA-Z]+)\s*=\s*"([^"{}]+)"/g;
const NATIVE = new Set(['tap', 'longpress', 'longtap', 'touchstart', 'touchmove', 'touchend',
  'touchcancel', 'input', 'change', 'confirm', 'blur', 'focus', 'submit', 'reset', 'scroll',
  'scrolltoupper', 'scrolltolower', 'error', 'load', 'close', 'open', 'afterleave', 'clicktab',
  'transition', 'animationstart', 'animationiteration', 'animationend', 'itemtap', 'selectedchange',
  'appearevent', 'disappearevent', 'persistevent', 'agreeprivacyauthorization', 'exposure',
  'start', 'end', 'timeupdate', 'fullscreenchange', 'waiting', 'play', 'pause', 'ended',
  'progress', 'success', 'fail', 'complete', 'columnchange', 'pickstart', 'pickend',
  'linechange', 'marktap', 'labels', 'over', 'out', 'enter', 'leave']);

// 组件/工具里可能定义的公共处理函数（页面可能引用不到，先收集全局集合）
const globalMethods = new Set();
['utils', 'components', 'behaviors'].forEach((d) => {
  const dir = path.join(ROOT, d);
  if (!fs.existsSync(dir)) return;
  walk(dir, (f) => {
    if (f.endsWith('.js')) methodsOf(readIf(f) || '').forEach((x) => globalMethods.add(x));
  });
});

function walk(dir, cb) {
  fs.readdirSync(dir, { withFileTypes: true }).forEach((ent) => {
    const fp = path.join(dir, ent.name);
    if (ent.isDirectory()) walk(fp, cb);
    else cb(fp);
  });
}

pages.forEach((pg) => {
  const wxml = readIf(path.join(ROOT, pg.route + '.wxml'));
  const js = readIf(path.join(ROOT, pg.route + '.js'));
  if (wxml == null || js == null) return;
  const own = methodsOf(js);

  // 页面里引入的 behavior/mixin：把它们的返回对象方法也算上（粗粒度：任意被 require 的 js）
  const reqRe = /require\(['"]([^'"]+)['"]\)/g;
  let rm;
  const extra = new Set();
  while ((rm = reqRe.exec(js))) {
    const rel = rm[1];
    if (rel.startsWith('/')) continue;
    const abs = path.resolve(path.join(ROOT, pg.route), '..', rel.replace(/^\.\//, './'));
    const cand = abs.endsWith('.js') ? abs : abs + '.js';
    const src = readIf(cand);
    if (src) methodsOf(src).forEach((x) => extra.add(x));
  }

  let m;
  EVT_RE.lastIndex = 0;
  while ((m = EVT_RE.exec(wxml))) {
    checked++;
    const evt = m[1], name = m[2].trim();
    if (!NATIVE.has(evt)) continue; // 自定义事件可能由组件自己消化
    if (/[(){}\[\]]/.test(name) || name.indexOf(' ') >= 0) continue; // 表达式或 group.field 写法
    if (own.has(name) || extra.has(name) || globalMethods.has(name)) continue;
    add('缺处理函数', pg.route + '.wxml', m[0].trim());
  }
});

// —— 跳转目标 ——
const urlRe = /url\s*:\s*['"]([^'"]+)['"]/g;
['pages', 'utils', 'components', 'marketing'].forEach((d) => {
  const dir = path.join(ROOT, d);
  if (!fs.existsSync(dir)) return;
  walk(dir, (f) => {
    if (!f.endsWith('.js')) return;
    const src = readIf(f) || '';
    const rel = path.relative(ROOT, f).replace(/\\/g, '/');
    let m;
    urlRe.lastIndex = 0;
    while ((m = urlRe.exec(src))) {
      navChecked++;
      let raw = m[1];
      if (raw.indexOf('{{') >= 0 || raw.indexOf("'") < 0 && raw.indexOf('+') >= 0) continue;
      const match = /^(\/?[\w\-/]+)(\?|#|$)/.exec(raw);
      if (!match) continue;
      let route = match[1].replace(/^\//, '');
      if (!/^pages\/|^marketing\//.test(route)) continue; // 只核对能静态判定的
      const exists = pages.some((p) => p.route === route);
      if (!exists) add('跳转目标不存在', rel, raw);
      const isTab = tabList.indexOf(route) >= 0;
      const before = src.slice(Math.max(0, m.index - 60), m.index);
      if (/navigateTo|redirectTo/.test(before) && isTab) add('tabBar 页应使用 switchTab', rel, raw);
      if (/switchTab/.test(before) && !isTab && /pages\//.test(raw)) {
        if (raw.indexOf('?') >= 0) add('switchTab 不能带参数', rel, raw);
      }
    }
  });
});

// —— require 目标存在性 ——
walk(ROOT, (f) => {
  if (!f.endsWith('.js')) return;
  const src = readIf(f) || '';
  const rel = path.relative(ROOT, f).replace(/\\/g, '/');
  let m;
  const r = /require\(['"](\.[^'"]+)['"]\)/g;
  while ((m = r.exec(src))) {
    let target = m[1];
    if (target.indexOf('npm') >= 0) continue;
    const abs = path.resolve(path.dirname(f), target);
    const ok = [abs, abs + '.js', abs + '.json', path.join(abs, 'index.js')].some(fs.existsSync);
    if (!ok) add('require 文件不存在', rel, target);
  }
});

// —— wxml/wxss 里引用的本地资源 ——
const assetRe = /(?:src|url)\s*[=(]?\s*['"(]?(\/[\w\-./@]+\.(?:png|jpg|jpeg|gif|svg|webp|ttf|woff2?))/g;
const seen = new Set();
walk(ROOT, (f) => {
  if (!/\.(wxml|wxss|json|js)$/.test(f)) return;
  const src = readIf(f) || '';
  let m;
  assetRe.lastIndex = 0;
  while ((m = assetRe.exec(src))) {
    const p = m[1];
    if (seen.has(p)) continue;
    seen.add(p);
    if (/^https?:/.test(p)) continue;
    if (!fs.existsSync(path.join(ROOT, p.replace(/^\//, '')))) {
      add('资源不存在', path.relative(ROOT, f).replace(/\\/g, '/'), p);
    }
  }
});

const byKind = {};
findings.forEach((x) => { (byKind[x.kind] = byKind[x.kind] || []).push(x); });
Object.keys(byKind).forEach((k) => {
  console.log('\n### ' + k + ' (' + byKind[k].length + ')');
  byKind[k].slice(0, 40).forEach((x) => console.log('  ' + x.where + '  ' + x.detail));
});
if (!findings.length) console.log('静态核对通过：未发现缺失的处理函数 / 跳转目标 / require / 资源');
else console.log('\n合计 ' + findings.length + ' 项');
console.log('核对量：事件绑定 ' + checked + ' 处、跳转 url ' + navChecked + ' 处、页面 ' + pages.length + ' 个');
