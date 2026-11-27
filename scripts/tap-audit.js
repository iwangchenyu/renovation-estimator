// 走查 M13：可点的东西要够 44pt（≈88rpx）高，工地现场戴手套、单手抖着按，
// 30rpx 的行高根本点不中。脚本从 wxml 找出真正带 bindtap/catchtap 的 class，
// 再到页面 wxss + app.wxss 里估算它的热区高度。
const fs = require('fs');
const path = require('path');

const MIN_TAP = 88; // 44pt @375 基准

function rpx(v) {
  const m = /(-?[\d.]+)rpx/.exec(v);
  return m ? Number(m[1]) : null;
}

function len(val) {
  const t = String(val).trim();
  if (/^-?0(px|rpx|%)?$/.test(t)) return 0; // 简写里的裸 0 合法且就是零，不能当估不出
  return rpx(t);
}

// padding / margin 简写要按 1~4 个值还原上下两侧，只取第一个数会把
// `padding: 0 24rpx` 这类横向留白误判成没有热区。含 % / env() / calc 时估不出，返回 null。
function boxY(decls, prop) {
  let top = null, bottom = null;
  const shorthand = decls[prop];
  if (shorthand) {
    const vals = shorthand.trim().split(/\s+/);
    const nums = [];
    for (let i = 0; i < vals.length; i++) {
      const v = len(vals[i]);
      if (v == null) return null;
      nums.push(v);
    }
    if (nums.length === 1) { top = bottom = nums[0]; }
    else if (nums.length === 2) { top = bottom = nums[0]; }
    else if (nums.length === 3) { top = nums[0]; bottom = nums[2]; }
    else { top = nums[0]; bottom = nums[2]; }
  }
  const t = decls[prop + '-top'], b = decls[prop + '-bottom'];
  if (t) { const v = len(t); if (v == null) return null; top = v; }
  if (b) { const v = len(b); if (v == null) return null; bottom = v; }
  if (top == null && bottom == null) return 0;
  return (top || 0) + (bottom || 0);
}

// 估算一条规则的高度：显式 min-height / height 优先，否则用 上下 padding + 行高。
// margin 不算热区，不参与估算。
function ruleHeight(decls) {
  const direct = decls['min-height'] || decls.height;
  if (direct) {
    const v = rpx(direct);
    if (v != null) return v;
    return null; // vh / % / calc 等估算不了，交给不误报
  }
  const size = rpx(decls['font-size']);
  if (size == null) return null;
  const lhRaw = decls['line-height'];
  const lh = lhRaw && /^[\d.]+$/.test(lhRaw.trim()) ? Number(lhRaw.trim())
    : (lhRaw ? (rpx(lhRaw) || 0) / size : 1.4);
  const pad = boxY(decls, 'padding');
  if (pad == null) return null;
  return Math.round(size * (lh || 1.4) + pad);
}

// 同一 class 的多条规则取最大值：状态类规则（.on / :active）通常只改颜色
function collectRules(css) {
  const out = [];
  const re = /([^{}]+)\{([^{}]*)\}/g;
  let m;
  while ((m = re.exec(css))) {
    const selectors = m[1].replace(/\/\*[\s\S]*?\*\//g, '').trim().split(',');
    const decls = {};
    m[2].split(';').forEach(function (d) {
      const i = d.indexOf(':');
      if (i < 0) return;
      decls[d.slice(0, i).trim()] = d.slice(i + 1).trim();
    });
    selectors.forEach(function (sel) {
      const s = sel.trim();
      if (s.indexOf('@') === 0 || s.indexOf('@media') === 0) return;
      out.push({ sel: s, decls: decls });
    });
  }
  return out;
}

function lastCompound(sel) {
  const parts = sel.split(/[\s>+~]+/).filter(Boolean);
  return parts[parts.length - 1] || '';
}

function tapClasses(wxml) {
  const found = {};
  const re = /<[a-zA-Z][\w-]*[^>]*>/g;
  let m;
  while ((m = re.exec(wxml))) {
    const tag = m[0];
    if (!/\b(bind|catch)tap\s*=/.test(tag)) continue;
    const cls = /\bclass\s*=\s*"([^"]*)"/.exec(tag);
    if (!cls) continue;
    cls[1].split(/\s+/).forEach(function (c) {
      if (c && !/[{}$]/.test(c)) found[c] = true;
    });
  }
  return Object.keys(found);
}

function eachPage(root, fn) {
  fs.readdirSync(root, { withFileTypes: true }).forEach(function (ent) {
    const p = path.join(root, ent.name);
    if (ent.isDirectory()) return eachPage(p, fn);
    if (ent.name.endsWith('.wxml')) fn(p);
  });
}

// 单个控件的估算热区：给回归测试用，页面 wxss 与 app.wxss 一起看
function heightFor(dir, pageRel, cls) {
  const name = String(cls).replace(/^\./, '');
  const rules = collectRules(fs.readFileSync(path.join(dir, 'app.wxss'), 'utf8'));
  const pageCss = path.join(dir, pageRel);
  if (fs.existsSync(pageCss)) rules.push.apply(rules, collectRules(fs.readFileSync(pageCss, 'utf8')));
  const hits = rules.filter(function (r) {
    return new RegExp('\\.' + name + '(?![\\w-])').test(lastCompound(r.sel));
  });
  const heights = hits.map(function (r) { return ruleHeight(r.decls); }).filter(function (h) { return h != null; });
  return heights.length ? Math.max.apply(null, heights) : null;
}

function audit(root) {
  const dir = root || path.join(__dirname, '..', 'miniprogram');
  const appCss = collectRules(fs.readFileSync(path.join(dir, 'app.wxss'), 'utf8'));
  const offenders = [];
  eachPage(dir, function (wxmlPath) {
    const rel = path.relative(dir, wxmlPath).replace(/\\/g, '/');
    const cssPath = wxmlPath.replace(/\.wxml$/, '.wxss');
    const pageRules = fs.existsSync(cssPath) ? collectRules(fs.readFileSync(cssPath, 'utf8')) : [];
    tapClasses(fs.readFileSync(wxmlPath, 'utf8')).forEach(function (cls) {
      const candidates = appCss.concat(pageRules).filter(function (r) {
        return new RegExp('\\.' + cls + '(?![\\w-])').test(lastCompound(r.sel));
      });
      if (!candidates.length) return; // 尺寸由父级/布局决定，估不出来就不误报
      const heights = candidates.map(function (r) { return ruleHeight(r.decls); }).filter(function (h) { return h != null; });
      if (!heights.length) return;
      const best = Math.max.apply(null, heights);
      if (best >= MIN_TAP) return;
      offenders.push({ file: rel, cls: '.' + cls, h: best, sel: candidates.map(function (c) { return c.sel; }).join(' | ') });
    });
  });
  return { offenders: offenders, min: MIN_TAP };
}

if (require.main === module) {
  const r = audit();
  if (!r.offenders.length) {
    console.log('热区门禁：可点控件均 ≥' + r.min + 'rpx（44pt）');
  } else {
    console.log('热区门禁：' + r.offenders.length + ' 个可点控件估算高度不足');
    r.offenders.forEach(function (o) {
      console.log('  ' + o.file + ' ' + o.cls + ' ≈' + o.h + 'rpx  [' + o.sel + ']');
    });
  }
  process.exit(r.offenders.length ? 1 : 0);
}

module.exports = { MIN_TAP, audit, ruleHeight, tapClasses, heightFor, root: function () { return path.join(__dirname, '..', 'miniprogram'); } };
