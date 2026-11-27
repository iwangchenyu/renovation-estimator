// 走查 M4：界面里承载信息的文字不能小于 24rpx（app.wxss 正文 28rpx、说明 24rpx 是下限）。
// 例外只有「按真实导出比例缩小的模拟预览」——那些字是复刻烧录到照片上的水印排版，
// 放大反而与真实效果不符。例外清单在 MOCK_SELECTORS，命中不了就说明写漏或漂移了。
const fs = require('fs');
const path = require('path');

const FLOOR = 24;

const MOCK_SELECTORS = [
  { re: /\.preview-badge\b/, why: '预览图上的状态角标（压在照片上）' },
  { re: /\.wm-/, why: '水印层：复刻烧录到照片上的排版' },
  { re: /\.tm-/, why: '模板缩略图里的水印微缩模型' },
  { re: /\.tpl-check\b/, why: '模板卡右上角的 ✓ 字形' },
  { re: /\.ph-tag\b|\.ph-label\b/, why: '相册缩略图上的照片角标' },
  { re: /\.tb-item\b/, why: '自定义 tabBar：与原生 tab 字号对齐，已用 max() 兜到 10px' }
];

// 行内声明与上一条规则选择器都能取到：小程序 wxss 大量单行规则
function selectorOf(lines, idx) {
  for (let i = idx; i >= 0; i--) {
    const t = lines[i].trim();
    if (!t || t.startsWith('/*') || t.startsWith('*')) continue;
    const brace = t.indexOf('{');
    if (brace >= 0) return t.slice(0, brace).trim();
    if (t.endsWith('}')) break;
  }
  return '';
}

function auditCss(css, file) {
  const out = [];
  const lines = css.split(/\r?\n/);
  lines.forEach(function (line, i) {
    const m = line.match(/font-size:\s*(\d+(?:\.\d+)?)rpx/);
    if (!m) return;
    const size = Number(m[1]);
    if (size >= FLOOR) return;
    const selector = selectorOf(lines, i);
    const hitsMock = MOCK_SELECTORS.some(function (mock) { return mock.re.test(selector); });
    if (hitsMock) return;
    out.push({ file: file, line: i + 1, selector: selector, size: size });
  });
  return out;
}

function eachWxss(root, fn) {
  fs.readdirSync(root, { withFileTypes: true }).forEach(function (ent) {
    const p = path.join(root, ent.name);
    if (ent.isDirectory()) return eachWxss(p, fn);
    if (ent.name.endsWith('.wxss')) fn(p, fs.readFileSync(p, 'utf8'));
  });
}

function audit(root) {
  const dir = root || path.join(__dirname, '..', 'miniprogram');
  const offenders = [];
  const mockHits = MOCK_SELECTORS.map(function () { return 0; });
  eachWxss(dir, function (p, css) {
    const rel = path.relative(dir, p).replace(/\\/g, '/');
    auditCss(css, rel).forEach(function (o) { offenders.push(o); });
    const lines = css.split(/\r?\n/);
    lines.forEach(function (line, i) {
      const m = line.match(/font-size:\s*(\d+(?:\.\d+)?)rpx/);
      if (!m || Number(m[1]) >= FLOOR) return;
      const selector = selectorOf(lines, i);
      MOCK_SELECTORS.forEach(function (mock, k) { if (mock.re.test(selector)) mockHits[k]++; });
    });
  });
  return { offenders: offenders, mockHits: mockHits, floor: FLOOR };
}

if (require.main === module) {
  const r = audit();
  if (!r.offenders.length) {
    console.log('字号门禁：全部达标（信息文字 ≥' + r.floor + 'rpx）');
  } else {
    console.log('字号门禁：' + r.offenders.length + ' 处信息文字小于 ' + r.floor + 'rpx');
    r.offenders.forEach(function (o) {
      console.log('  ' + o.file + ':' + o.line + ' ' + o.size + 'rpx  ' + o.selector);
    });
  }
  MOCK_SELECTORS.forEach(function (mock, k) {
    if (!r.mockHits[k]) console.log('  ⚠ 例外清单已失效（没有规则命中）：' + mock.re + ' —— ' + mock.why);
  });
  process.exit(r.offenders.length ? 1 : 0);
}

module.exports = { FLOOR, MOCK_SELECTORS, audit, auditCss };
