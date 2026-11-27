// 走查 #10：页面样式里写死的颜色不走主题 token。
// 后果不是这一刻不好看，而是换主题/改配色时这些点会被漏掉——
// 深色主题下叠层白字、开关圆点、进度条橙色全是各自为政的字面值。
// 这里钉三件事：① 页面 wxss 不许再出现裸色值 ② 新 token 四套主题都得有
// ③ 叠层文字与撤销强调色真的量过对比度，不许凭感觉说「够白」。
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const { tokens, THEME_IDS } = require('../miniprogram/utils/theme.js');
const { ratio } = require('../scripts/contrast-audit.js');

const MP = path.join(__dirname, '..', 'miniprogram');
const HEX = /#[0-9a-fA-F]{3,8}\b/g;

function pageStyles() {
  const out = [];
  (function walk(dir) {
    fs.readdirSync(dir, { withFileTypes: true }).forEach(function (e) {
      const p = path.join(dir, e.name);
      if (e.isDirectory()) { walk(p); return; }
      if (/\.wxss$/.test(e.name)) out.push(p);
    });
  })(path.join(MP, 'pages'));
  return out;
}

test('页面样式里不许留裸色值，颜色一律走 token', function () {
  const bad = [];
  pageStyles().forEach(function (f) {
    fs.readFileSync(f, 'utf8').split('\n').forEach(function (line, i) {
      const hit = line.match(HEX);
      if (hit) bad.push(path.relative(MP, f).replace(/\\/g, '/') + ':' + (i + 1) + ' ' + hit.join(','));
    });
  });
  assert.deepEqual(bad, [], '还有 ' + bad.length + ' 处写死的颜色：\n  ' + bad.join('\n  '));
});

test('叠层/开关/进度条的颜色在四套主题里都有定义', function () {
  const NEEDED = ['--on-scrim', '--on-scrim-accent', '--slider-thumb', '--warn-fill-a', '--warn-fill-b'];
  THEME_IDS.forEach(function (id) {
    const vars = tokens(id).vars;
    const miss = NEEDED.filter((k) => !vars[k]);
    assert.deepEqual(miss, [], id + ' 主题缺 token：' + miss.join(','));
  });
});

test('水印预览的颜色集中在 app.wxss，页面只引用', function () {
  const app = fs.readFileSync(path.join(MP, 'app.wxss'), 'utf8');
  const NEEDED = ['--wm-stage', '--wm-on-stage', '--wm-chip', '--wm-on-chip', '--wm-mark', '--wm-on-mark'];
  const miss = NEEDED.filter((k) => app.indexOf(k + ':') < 0);
  assert.deepEqual(miss, [], 'app.wxss 缺水印 token：' + miss.join(','));
  const wm = fs.readFileSync(path.join(MP, 'pages', 'watermark', 'watermark.wxss'), 'utf8');
  const used = (wm.match(/var\(--wm-[a-z-]+\)/g) || []);
  assert.ok(used.length >= 10, '水印页仍在本机写死颜色，var(--wm-*) 只用了 ' + used.length + ' 处');
});

test('叠层白字与撤销强调色在撤销条底上有可读对比度', function () {
  // 撤销条底色 rgba(30,30,30,.94) 压在浅色页面上，取最不利的实色 #1E1E1E 量
  const SCRIM = '#1E1E1E';
  THEME_IDS.forEach(function (id) {
    const vars = tokens(id).vars;
    const text = ratio(vars['--on-scrim'], SCRIM);
    const accent = ratio(vars['--on-scrim-accent'], SCRIM);
    assert.ok(text !== null && text >= 4.5, id + ' 叠层文字 ' + vars['--on-scrim'] + ' / ' + SCRIM + ' = ' + text);
    assert.ok(accent !== null && accent >= 4.5, id + ' 撤销强调色 ' + vars['--on-scrim-accent'] + ' / ' + SCRIM + ' = ' + accent);
  });
});

test('对比度门禁把这两对纳入长期检查', function () {
  const pairs = require('../scripts/contrast-audit.js').TEXT_PAIRS.map((p) => p[0]);
  assert.ok(pairs.indexOf('--on-scrim') >= 0, 'TEXT_PAIRS 里没有 --on-scrim');
  assert.ok(pairs.indexOf('--on-scrim-accent') >= 0, 'TEXT_PAIRS 里没有 --on-scrim-accent');
});
