// 走查 M3 用：算出四套主题里文字 token 与它真实所在背景色的 WCAG 对比度。
// 判定线写在这里，tests/theme-contrast.test.js 用同一组配对做门禁。
const theme = require('../miniprogram/utils/theme.js');

// 次要文字要落在哪些底色上（页面主底、卡片、分组底、输入底）
const TEXT_PAIRS = [
  ['--text-secondary', ['--bg-card', '--bg-primary', '--bg-section'], 4.5],
  ['--text-tertiary', ['--bg-card', '--bg-primary', '--bg-section'], 4.5],
  ['--text-tertiary', ['--bg-input'], 3.0],
  ['--text-body', ['--bg-card', '--bg-primary', '--bg-section'], 4.5],
  // 报价口径页新增的两枚胶囊：「公司内生效」用 info 蓝，「只读 / 本机」用输入底灰字
  ['--info-text', ['--info-bg'], 4.5],
  ['--text-secondary', ['--bg-input'], 4.5],
  // 「影响线上报价」chip 与本页全部强调色文字：accent-color 奶油主题 3.28 / 3.87，深色主题 accent-dark 3.50，都得单独立 token
  ['--accent-text', ['--accent-light', '--bg-card', '--bg-section'], 4.5],
  ['--warn-text', ['--warn-bg'], 4.5],
  ['--danger-color', ['--bg-card', '--warn-bg'], 4.5],
  // 叠层文字与撤销强调色：压在撤销条 rgba(30,30,30,.94) 与照片黑纱上。
  // 最不利的实色底 #1E1E1E，量的是 token 与这个底的对比度。
  ['--on-scrim', ['#1E1E1E'], 4.5],
  ['--on-scrim-accent', ['#1E1E1E'], 4.5],
  // 水印预览：深色舞台上的白字与红条上的白字。
  ['--wm-on-stage', ['--wm-stage', '--wm-stage-2', '--wm-stage-3'], 4.5],
  ['--wm-on-mark', ['--wm-mark'], 4.5],
  ['--wm-on-chip', ['--wm-chip'], 4.5],
  ['--success-color', ['--bg-card', '--success-bg'], 4.5]
];

function rgb(hex) {
  const m = String(hex).match(/^#([\da-f]{6})$/i);
  if (!m) return null;
  return [0, 2, 4].map((i) => parseInt(m[1].slice(i, i + 2), 16));
}
function lum(hex) {
  const c = rgb(hex);
  if (!c) return null;
  const v = c.map((x) => {
    x /= 255;
    return x <= 0.03928 ? x / 12.92 : Math.pow((x + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * v[0] + 0.7152 * v[1] + 0.0722 * v[2];
}
function ratio(a, b) {
  const l1 = lum(a), l2 = lum(b);
  if (l1 == null || l2 == null) return null;
  return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
}
// 保持色相与饱和度，只调明度，改出来的颜色还是原来那套主题的调性
function hexToHsl(hex) {
  const c = rgb(hex).map((x) => x / 255);
  const mx = Math.max(...c), mn = Math.min(...c);
  let h = 0, s = 0;
  const l = (mx + mn) / 2;
  const d = mx - mn;
  if (d) {
    s = l > 0.5 ? d / (2 - mx - mn) : d / (mx + mn);
    h = mx === c[0] ? (c[1] - c[2]) / d + (c[1] < c[2] ? 6 : 0)
      : mx === c[1] ? (c[2] - c[0]) / d + 2 : (c[0] - c[1]) / d + 4;
    h /= 6;
  }
  return [h, s, l];
}
function hslToHex(h, s, l) {
  const f = (p, q, t) => {
    if (t < 0) t += 1;
    if (t > 1) t -= 1;
    if (t < 1 / 6) return p + (q - p) * 6 * t;
    if (t < 1 / 2) return q;
    if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6;
    return p;
  };
  let r, g, b;
  if (!s) { r = g = b = l; } else {
    const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
    const p = 2 * l - q;
    r = f(p, q, h + 1 / 3); g = f(p, q, h); b = f(p, q, h - 1 / 3);
  }
  return '#' + [r, g, b].map((x) => Math.round(x * 255).toString(16).padStart(2, '0').toUpperCase()).join('');
}

// 给出"最少改动"的建议值：沿明度轴移动到刚好达标
function suggest(hex, bgs, need, lighten) {
  const [h, s] = hexToHsl(hex);
  let l = hexToHsl(hex)[2];
  for (let i = 0; i < 120; i++) {
    l = Math.max(0, Math.min(1, lighten ? l + 0.004 : l - 0.004));
    const c = hslToHex(h, s, l);
    if (bgs.every((b) => ratio(c, b) >= need)) return c;
  }
  return null;
}

function audit(vars) {
  const bad = [];
  TEXT_PAIRS.forEach(([fg, bgs, need]) => {
    if (!vars[fg]) return;
    bgs.forEach((bg) => {
      // 允许直接传实色（如 '#1E1E1E'）做对照，不必是 token 名
      const bgHex = vars[bg] || bg;
      if (!bgHex) return;
      const r = ratio(vars[fg], bgHex);
      if (r !== null && r < need) bad.push({ fg, bg, need, r, hex: vars[fg], bgHex: bgHex });
    });
  });
  return bad;
}

if (require.main === module) {
  theme.THEME_IDS.forEach((id) => {
    const vars = theme.tokens(id).vars;
    const bad = audit(vars);
    console.log(`\n[${id} ${theme.tokens(id).name}] ${bad.length ? bad.length + ' 组不达标' : '全部达标'}`);
    bad.forEach((b) => {
      const lighten = id === 'dark';
      const fix = suggest(b.hex, [b.bgHex], b.need, lighten);
      console.log(`  ${b.fg} ${b.hex} / ${b.bg} ${b.bgHex} = ${b.r.toFixed(2)}（需 ${b.need}）` +
        (fix ? ` → ${fix}` : ' → 需人工调整'));
    });
  });
}

module.exports = { TEXT_PAIRS, audit, ratio, suggest };
