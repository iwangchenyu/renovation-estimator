// 走查 M3：次要文字（说明、标签、时间、徽标）在四套主题里都得 ≥4.5:1，
// 师傅多在强光与工地现场看屏幕，对比不够等于看不见。
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const theme = require('../miniprogram/utils/theme.js');
const { audit } = require('../scripts/contrast-audit.js');

// app.wxss 的两套兜底块（主题注入前的默认值）必须逐 token 跟 theme.js 对齐：
// 只挑几个 token 比过一次就又会漂移——深色块的 --text-tertiary 就是这么落后的。
function cssText() {
  return fs.readFileSync(path.join(__dirname, '../miniprogram/app.wxss'), 'utf8');
}

function fallbackBlocks() {
  const css = cssText();
  const out = {};
  ['page {', '@media (prefers-color-scheme: dark) {'].forEach(function (sel) {
    const i = css.indexOf(sel);
    if (i < 0) return;
    let depth = 0, end = -1;
    for (let j = i + sel.length - 1; j < css.length; j++) {
      if (css[j] === '{') depth++;
      else if (css[j] === '}' && --depth === 0) { end = j; break; }
    }
    out[sel.replace(' {', '')] = css.slice(i, end);
  });
  return out;
}

function parseVars(block) {
  const vars = {};
  const re = /(--[a-z0-9-]+)\s*:\s*([^;]+);/g;
  let m;
  while ((m = re.exec(block))) vars[m[1]] = m[2].trim();
  return vars;
}

test('四套主题的文字 token 与实际底色都要达到 WCAG AA', function () {
  const offenders = [];
  theme.THEME_IDS.forEach(function (id) {
    audit(theme.tokens(id).vars).forEach(function (b) {
      offenders.push(id + ' ' + b.fg + ' / ' + b.bg + ' = ' + b.r.toFixed(2) + '（需 ' + b.need + '）');
    });
  });
  assert.deepEqual(offenders, [], '对比度不足：\n  ' + offenders.join('\n  '));
});

// 「影响线上报价」这枚胶囊是本页最要重的提示，但 accent-color 在奶油主题的 accent-light 底上只有 3.28，
// 换成 accent-dark 深色主题又掉到 3.50——没有一个现成 token 能四套主题通吃，必须单独给一个 chip 前景色。
test('四套主题都要给出 chip 前景色 token，不能让「影响线上报价」借主色', function () {
  theme.THEME_IDS.forEach(function (id) {
    const vars = theme.tokens(id).vars;
    assert.ok(vars['--accent-text'], id + ' 主题缺少 --accent-text');
  });
});

test('app.wxss 里的兜底 token 要和奶油主题一致，主题注入前不许出现低对比默认值', function () {
  const blocks = fallbackBlocks();
  [['page', 'cream'], ['@media (prefers-color-scheme: dark)', 'dark']].forEach(function (pair) {
    const start = blocks[pair[0]];
    assert.ok(start, 'app.wxss 缺少 ' + pair[0] + ' 兜底块');
    const vars = parseVars(start);
    const tokens = theme.tokens(pair[1]).vars;
    Object.keys(vars).forEach(function (k) {
      assert.ok(tokens[k] != null, 'app.wxss 兜底块有主题里没有的 ' + k);
      assert.equal(String(vars[k]).toUpperCase(), String(tokens[k]).toUpperCase(),
        pair[1] + ' 兜底块的 ' + k + ' 与 theme.js 不一致：CSS 是 ' + vars[k] + '，主题是 ' + tokens[k]);
    });
  });
});
