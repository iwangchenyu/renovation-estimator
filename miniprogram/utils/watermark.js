// 水印配置与绘制内核：设置页预览、照片烧录、量房单导出都按这里的结果渲染。
// 旧版本的 bar/corner 会映射到 record/card，已保存的配置不需要迁移。
var STYLES = ['record', 'card', 'tag', 'tile'];
var LEGACY_STYLE = { bar: 'record', corner: 'card' };
var OPACITY = { light: 0.09, normal: 0.14, strong: 0.22 };
var BRAND = '#c0392b';

function text(v, max) {
  return String(v == null ? '' : v).replace(/\s+/g, ' ').trim().slice(0, max);
}

function styleOf(v) {
  if (STYLES.indexOf(v) >= 0) return v;
  return LEGACY_STYLE[v] || 'record';
}

function normalize(raw) {
  var r = raw && typeof raw === 'object' ? raw : {};
  var showTime = r.showTime != null ? r.showTime !== false : r.showDate !== false;
  return {
    name: text(r.name, 30),
    phone: text(r.phone, 20),
    wechat: text(r.wechat, 20),
    addr: text(r.addr, 30),
    showTime: showTime,
    showDate: showTime,
    showPlace: r.showPlace !== false,
    showContact: r.showContact !== false,
    // 小区名属于客户信息，默认不写进照片，只有师傅显式打开才带
    showProject: r.showProject === true,
    photoMark: r.photoMark !== false,
    style: styleOf(r.style),
    opacity: OPACITY[r.opacity] ? r.opacity : 'normal'
  };
}

function hasContent(raw) {
  var wm = normalize(raw);
  return !!(wm.name || (wm.showContact && (wm.phone || wm.wechat)));
}

// 去掉行政前缀时要求剩下的部分至少两个字，否则「小区」「万科小区」会被整段吃掉。
// skip 用来认出「这根本不是行政区划」的匹配，免得切进楼盘名。
function cutPrefix(s, re, skip) {
  var m = s.match(re);
  if (!m) return s;
  if (skip && skip(m[0])) return s;
  var rest = s.slice(m[0].length);
  return rest.length >= 2 ? rest : s;
}

// 项目地址 → 小区名：剥掉省市区前缀与门牌栋号，只留楼盘名。
// 水印是会被转发出去的，客户住址不能跟着照片走。
// 楼盘名自己常带「市」「区」字（万科城市之光、阳光小区3栋），硬按行政前缀裁
// 会切成「之光」甚至空串。以「城市」结尾的行政市名只有晋城市、运城市这类三字名，
// 四字以上的「XX城市」一律当楼盘名；「小区」不是行政区划。
function projectText(v) {
  var s = text(v, 60);
  if (!s) return '';
  s = cutPrefix(s, /^.{2,}?(?:省|自治区)/);
  s = cutPrefix(s, /^.{2,}?市/, function (m) {
    return m.length > 3 && m.slice(-2) === '城市';
  });
  s = cutPrefix(s, /^.{2,}?(?:区|县|旗)/, function (m) {
    return m.slice(-2) === '小区';
  });
  s = s.replace(/\d+\s*(?:号|栋|幢|座|单元|室|层|楼)[\s\S]*$/, '');
  s = s.replace(/\d+\s*-\s*\d+[\s\S]*$/, '');
  return text(s, 20);
}

function dateLabel(v) {
  return String(v || '').replace(/-/g, '/');
}

function pad2(n) {
  return n < 10 ? '0' + n : String(n);
}

function timeText(ts) {
  var d = ts ? new Date(ts) : new Date();
  if (isNaN(d.getTime())) return '';
  return d.getFullYear() + '/' + pad2(d.getMonth() + 1) + '/' + pad2(d.getDate()) +
    ' ' + pad2(d.getHours()) + ':' + pad2(d.getMinutes());
}

function contactText(raw) {
  var wm = normalize(raw);
  if (!wm.showContact) return '';
  var parts = [];
  if (wm.phone) parts.push(wm.phone);
  if (wm.wechat) parts.push('微信 ' + wm.wechat);
  return parts.join(' · ');
}

function primaryText(raw) {
  var wm = normalize(raw);
  var contact = contactText(wm);
  // 没有品牌名时不造占位文案，联系方式独立成行；两者皆空返回空串
  if (wm.name) return wm.name + (contact ? ' · ' + contact : '');
  return contact;
}

// 文档页脚的第二行：服务区域与日期；都关掉时不占行。
function secondaryText(raw, dateText) {
  var wm = normalize(raw);
  var parts = [];
  if (wm.showPlace && wm.addr) parts.push(wm.addr);
  if (wm.showTime && dateText) parts.push(dateLabel(dateText));
  return parts.join(' · ');
}

function footerHeight(raw, dateText) {
  return secondaryText(raw, dateText) ? 76 : 44;
}

// 文档页脚预留高度：顶部细线 + 品牌行 + 可选第二行。
function reserve(raw, dateText) {
  var wm = normalize(raw);
  if (!hasContent(wm)) return 0;
  return secondaryText(wm, dateText) ? 104 : 76;
}

function opacityValue(raw) {
  return OPACITY[normalize(raw).opacity];
}

function clamp(v, min, max) {
  return Math.max(min, Math.min(max, v));
}

function cut(ctx, str, maxWidth, size) {
  if (!ctx.measureText || !maxWidth) return str;
  ctx.setFontSize(size);
  if (ctx.measureText(str).width <= maxWidth) return str;
  var s = String(str);
  while (s.length > 1 && ctx.measureText(s + '…').width > maxWidth) s = s.slice(0, -1);
  return s + '…';
}

function fitSize(ctx, str, maxWidth, start, min) {
  if (!ctx.measureText) return start;
  var size = start;
  for (; size > min; size -= 1) {
    ctx.setFontSize(size);
    if (ctx.measureText(str).width <= maxWidth) break;
  }
  return size;
}

function roundRect(ctx, x, y, w, h, r) {
  var rr = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.lineTo(x + w - rr, y);
  ctx.arc(x + w - rr, y + rr, rr, -Math.PI / 2, 0);
  ctx.lineTo(x + w, y + h - rr);
  ctx.arc(x + w - rr, y + h - rr, rr, 0, Math.PI / 2);
  ctx.lineTo(x + rr, y + h);
  ctx.arc(x + rr, y + h - rr, rr, Math.PI / 2, Math.PI);
  ctx.lineTo(x, y + rr);
  ctx.arc(x + rr, y + rr, rr, Math.PI, Math.PI * 1.5);
  ctx.closePath();
  ctx.fill();
}

/* ---------------- 文档页脚（量房单导出） ---------------- */

function drawDoc(ctx, raw, W, H, dateText) {
  var wm = normalize(raw);
  if (!hasContent(wm)) return;
  var sub = secondaryText(wm, dateText);
  var h = reserve(wm, dateText);
  var top = H - h;
  var pad = 40;

  ctx.setGlobalAlpha(1);
  ctx.setFillStyle('#fbfaf9');
  ctx.fillRect(0, top, W, h);
  ctx.setFillStyle(BRAND);
  ctx.fillRect(0, top, W, 3);

  var contact = contactText(wm);
  var lead = wm.name || contact;
  var side = wm.name ? contact : '';
  var nameMax = side ? W * 0.44 : W - pad * 2;
  ctx.setTextAlign('left');
  ctx.setFillStyle('#1f2328');
  ctx.setFontSize(fitSize(ctx, lead, nameMax, 26, 16));
  ctx.fillText(lead, pad, top + 40);

  if (side) {
    ctx.setTextAlign('right');
    ctx.setFillStyle('#6b7280');
    ctx.setFontSize(fitSize(ctx, side, W * 0.46, 20, 11));
    ctx.fillText(side, W - pad, top + 40);
  }

  if (sub) {
    ctx.setTextAlign('left');
    ctx.setFillStyle('#9ca3af');
    ctx.setFontSize(fitSize(ctx, sub, W - pad * 2, 18, 11));
    ctx.fillText(sub, pad, top + 74);
  }
}

/* ---------------- 照片水印 ---------------- */

// 品牌名片把联系方式紧跟在品牌名后面，时间退到最后；工程记录让时间紧跟品牌。
// 小区名两种样式都紧跟品牌：它是「这张照片属于哪个工地」的答案，比时间更该先看到。
function photoRows(wm, info, order) {
  var has = {
    name: !!wm.name,
    project: !!(wm.showProject && info && info.project),
    time: !!(wm.showTime && info && info.time),
    place: !!(wm.showPlace && wm.addr),
    contact: !!contactText(wm)
  };
  var sequence = order === 'card'
    ? ['name', 'project', 'contact', 'place', 'time']
    : ['name', 'project', 'time', 'place', 'contact'];
  return sequence.filter(function (r) { return has[r]; });
}

function measure(ctx, str, size) {
  if (!str) return 0;
  if (ctx.measureText) {
    ctx.setFontSize(size);
    return ctx.measureText(str).width;
  }
  return String(str).length * size;
}

// 「2026/11/09 14:32」拆成日期与时刻，时刻放大做主角，日期退成小字。
function splitTime(v) {
  var s = String(v == null ? '' : v).trim();
  if (!s) return { date: '', clock: '' };
  var m = s.match(/^(.*?)\s*(\d{1,2}:\d{2})$/);
  if (m && m[1]) return { date: m[1].replace(/-/g, '/'), clock: m[2] };
  if (m) return { date: '', clock: m[2] };
  return { date: s.replace(/-/g, '/'), clock: '' };
}

function useFont(ctx, size, bold) {
  ctx.setFontSize(size);
  if (bold && 'font' in ctx) ctx.font = 'bold ' + size + 'px sans-serif';
}

function setShadow(ctx, on, size) {
  if (!ctx.setShadow) return;
  if (on) {
    ctx.setShadow(0, Math.max(1, Math.round(size * 0.06)), Math.max(2, Math.round(size * 0.2)), 'rgba(0,0,0,0.45)');
  } else {
    ctx.setShadow(0, 0, 0, 'rgba(0,0,0,0)');
  }
}

// 信息卡：左下角深色卡片。左侧品牌竖条定调，时刻是主角，
// 品牌行右侧挂场景胶囊，联系方式收进浅色底条。
function drawPhotoCard(ctx, wm, W, H, info, compact) {
  var rows = photoRows(wm, info, compact ? 'card' : 'record');
  if (!rows.length) return;

  var t = splitTime(info && info.time);
  var margin = Math.round(clamp(W * 0.035, 14, 44));
  var pad = Math.round(clamp(W * 0.028, 16, 34));
  var nameSize = Math.round(clamp(W * (compact ? 0.046 : 0.038), 22, compact ? 54 : 46));
  var clockSize = Math.round(clamp(W * (compact ? 0.058 : 0.09), 30, compact ? 70 : 112));
  var dateSize = Math.round(clamp(W * 0.024, 14, 28));
  var metaSize = Math.round(clamp(W * 0.026, 15, 30));
  var labelSize = Math.round(clamp(W * 0.022, 13, 26));
  var labelPadX = Math.round(labelSize * 0.55);
  var labelPadY = Math.round(labelSize * 0.34);
  var labelH = labelSize + labelPadY * 2;
  var chipPadX = Math.round(metaSize * 0.5);
  var chipPadY = Math.round(metaSize * 0.32);
  var chipH = metaSize + chipPadY * 2;
  var barW = Math.round(clamp(W * 0.006, 3, 8));
  var barOffset = Math.round(pad * 0.45);
  var textOffset = barOffset + barW + Math.round(pad * 0.55);
  var maxCardW = W - margin * 2;

  var label = (info && info.label) ? String(info.label) : '';
  var labelW = label ? measure(ctx, label, labelSize) + labelPadX * 2 : 0;
  var contact = contactText(wm);
  var dateGap = Math.round(dateSize * 0.35);
  var timeH = compact
    ? clockSize
    : (t.clock ? (t.date ? dateSize + dateGap : 0) + clockSize : dateSize);
  var heights = { name: nameSize, project: metaSize, time: timeH, place: metaSize, contact: chipH };
  var after = {
    name: Math.round(pad * 0.55),
    project: Math.round(pad * 0.4),
    time: Math.round(pad * 0.5),
    place: Math.round(pad * 0.4),
    contact: 0
  };

  // 卡片宽度按最长一行文字收口，避免短文案也铺成整条深色底板
  var cap = maxCardW - textOffset - pad;
  var contentW = 0;
  rows.forEach(function (r) {
    var w = 0;
    if (r === 'name') w = Math.min(measure(ctx, wm.name, nameSize) + (label ? Math.round(pad * 0.5) + labelW : 0), cap);
    if (r === 'project') w = Math.min(measure(ctx, info.project, metaSize), cap);
    if (r === 'time') {
      var clockW = Math.min(measure(ctx, t.clock, clockSize), cap);
      w = compact && t.date
        ? Math.min(clockW + Math.round(pad * 0.45) + measure(ctx, t.date, dateSize), cap)
        : Math.max(clockW, t.date ? measure(ctx, t.date, dateSize) : 0);
    }
    if (r === 'place') w = Math.min(measure(ctx, wm.addr, metaSize), cap);
    if (r === 'contact') w = Math.min(measure(ctx, contact, metaSize) + chipPadX * 2, cap);
    contentW = Math.max(contentW, w);
  });

  var body = pad * 2;
  rows.forEach(function (r, i) {
    body += heights[r];
    if (i < rows.length - 1) body += after[r];
  });

  var cardW = Math.min(maxCardW, Math.max(Math.ceil(textOffset + contentW + pad), 220));
  var textMax = cardW - textOffset - pad;
  var cardH = Math.round(body);
  var x = margin;
  var y = H - margin - cardH;

  ctx.setGlobalAlpha(1);
  ctx.setFillStyle(compact ? 'rgba(17,20,24,0.58)' : 'rgba(17,20,24,0.64)');
  roundRect(ctx, x, y, cardW, cardH, Math.round(clamp(W * 0.018, 8, 22)));

  // 左侧品牌竖条：整张卡唯一的强调色
  ctx.setFillStyle(BRAND);
  roundRect(ctx, x + barOffset, y + pad, barW, cardH - pad * 2, barW / 2);

  var textX = x + textOffset;
  var cy = y + pad;

  rows.forEach(function (r) {
    if (r === 'name') {
      var baseline = cy + nameSize;
      useFont(ctx, nameSize, true);
      ctx.setTextAlign('left');
      ctx.setFillStyle('#ffffff');
      setShadow(ctx, true, nameSize);
      ctx.fillText(cut(ctx, wm.name, labelW ? textMax - labelW - Math.round(pad * 0.5) : textMax, nameSize), textX, baseline);
      setShadow(ctx, false, nameSize);
      if (label) {
        var chipX = x + cardW - pad - labelW;
        var chipY = baseline - labelSize * 0.82 - labelPadY;
        ctx.setFillStyle('rgba(255,255,255,0.18)');
        roundRect(ctx, chipX, chipY, labelW, labelH, labelH / 2);
        useFont(ctx, labelSize, false);
        ctx.setTextAlign('center');
        ctx.setFillStyle('rgba(255,255,255,0.92)');
        ctx.fillText(cut(ctx, label, labelW - labelPadX * 2, labelSize), chipX + labelW / 2, chipY + labelPadY + labelSize * 0.82);
      }
      cy += nameSize + after.name;
    } else if (r === 'project') {
      useFont(ctx, metaSize, true);
      ctx.setTextAlign('left');
      ctx.setFillStyle('rgba(255,255,255,0.95)');
      setShadow(ctx, true, metaSize);
      ctx.fillText(cut(ctx, info.project, textMax, metaSize), textX, cy + metaSize * 0.86);
      setShadow(ctx, false, metaSize);
      cy += metaSize + after.project;
    } else if (r === 'time') {
      if (compact) {
        var timeBase = cy + clockSize;
        useFont(ctx, clockSize, true);
        ctx.setTextAlign('left');
        ctx.setFillStyle('#ffffff');
        setShadow(ctx, true, clockSize);
        ctx.fillText(t.clock || t.date, textX, timeBase);
        setShadow(ctx, false, clockSize);
        if (t.clock && t.date) {
          useFont(ctx, dateSize, false);
          ctx.setFillStyle('rgba(255,255,255,0.7)');
          ctx.fillText(t.date, textX + measure(ctx, t.clock, clockSize) + Math.round(pad * 0.45), timeBase - Math.round(clockSize * 0.12));
        }
        cy += clockSize;
      } else {
        if (t.date) {
          useFont(ctx, dateSize, false);
          ctx.setTextAlign('left');
          ctx.setFillStyle('rgba(255,255,255,0.72)');
          ctx.fillText(cut(ctx, t.date, textMax, dateSize), textX, cy + dateSize);
          cy += dateSize + dateGap;
        }
        if (t.clock) {
          useFont(ctx, clockSize, true);
          ctx.setTextAlign('left');
          ctx.setFillStyle('#ffffff');
          setShadow(ctx, true, clockSize);
          ctx.fillText(t.clock, textX, cy + clockSize * 0.86);
          setShadow(ctx, false, clockSize);
          cy += clockSize;
        }
      }
      cy += after.time;
    } else if (r === 'place') {
      useFont(ctx, metaSize, false);
      ctx.setTextAlign('left');
      ctx.setFillStyle('rgba(255,255,255,0.8)');
      ctx.fillText(cut(ctx, wm.addr, textMax, metaSize), textX, cy + metaSize * 0.86);
      cy += metaSize + after.place;
    } else {
      var cw = Math.min(textMax, measure(ctx, contact, metaSize) + chipPadX * 2);
      ctx.setFillStyle('rgba(255,255,255,0.14)');
      roundRect(ctx, textX, cy, cw, chipH, chipH / 2);
      useFont(ctx, metaSize, false);
      ctx.setTextAlign('left');
      ctx.setFillStyle('#ffffff');
      ctx.fillText(cut(ctx, contact, cw - chipPadX * 2, metaSize), textX + chipPadX, cy + chipPadY + metaSize * 0.82);
      cy += chipH;
    }
  });
  ctx.setGlobalAlpha(1);
}

// 角落标签：右下角单行胶囊，适合不想挡住照片主体的施工记录。
// 开了小区名就在左下角再挂一枚，两枚各占一角；宽度不够时先保品牌。
function drawPhotoTag(ctx, wm, W, H, alpha, project) {
  var contact = contactText(wm);
  var line = wm.name ? wm.name + (contact ? ' · ' + contact : '') : contact;
  if (!line) return;
  var margin = Math.round(clamp(W * 0.035, 14, 44));
  var size = Math.round(clamp(W * 0.028, 15, 36));
  var padX = Math.round(size * 0.62);
  var padY = Math.round(size * 0.42);
  var maxW = W - margin * 2;

  ctx.setFontSize(size);
  var textW = ctx.measureText ? ctx.measureText(line).width : line.length * size;
  var w = Math.min(maxW, textW + padX * 2);
  line = cut(ctx, line, w - padX * 2, size);
  var h = size + padY * 2;
  var x = W - margin - w;
  var y = H - margin - h;

  ctx.setGlobalAlpha(alpha == null ? 1 : alpha);
  ctx.setFillStyle('rgba(17,20,24,0.62)');
  roundRect(ctx, x, y, w, h, h / 2);
  ctx.setFillStyle('#ffffff');
  ctx.setTextAlign('center');
  ctx.setFontSize(size);
  setShadow(ctx, true, size);
  ctx.fillText(line, x + w / 2, y + padY + size * 0.82);
  setShadow(ctx, false, size);
  ctx.setGlobalAlpha(1);

  if (!project) return;
  var room = Math.max(0, x - margin - Math.round(size * 0.5));
  if (room < size * 3 + padX * 2) return;
  var pw = Math.min(room, measure(ctx, project, size) + padX * 2);
  var shown = cut(ctx, project, pw - padX * 2, size);
  ctx.setGlobalAlpha(alpha == null ? 1 : alpha);
  ctx.setFillStyle('rgba(192,57,43,0.82)');
  roundRect(ctx, margin, y, pw, h, h / 2);
  ctx.setFillStyle('#ffffff');
  ctx.setTextAlign('center');
  ctx.setFontSize(size);
  setShadow(ctx, true, size);
  ctx.fillText(shown, margin + pw / 2, y + padY + size * 0.82);
  setShadow(ctx, false, size);
  ctx.setGlobalAlpha(1);
}

function drawPhotoTile(ctx, wm, W, H) {
  var word = wm.name;
  if (!word) return;
  ctx.save();
  ctx.translate(W / 2, H / 2);
  ctx.rotate(-Math.PI / 9);
  ctx.setTextAlign('center');
  ctx.setFillStyle('#ffffff');
  ctx.setGlobalAlpha(opacityValue(wm));
  ctx.setFontSize(Math.round(clamp(W * 0.036, 20, 52)));
  var gapX = Math.round(W * 0.42);
  var gapY = Math.round(H * 0.2);
  var maxX = Math.ceil(W / 2) + W;
  var maxY = Math.ceil(H / 2) + H;
  for (var y = -maxY; y <= maxY; y += gapY) {
    for (var x = -maxX; x <= maxX; x += gapX) {
      ctx.fillText(word, x, y);
    }
  }
  ctx.restore();
  ctx.setGlobalAlpha(1);
}

// info: { time: '2026/11/09 14:32', label: '客厅', project: '万科城市之光3栋2单元' }
// project 传原始地址即可，脱敏在这里统一做，调用方不必各自记得裁门牌。
function drawPhoto(ctx, raw, W, H, info) {
  var wm = normalize(raw);
  if (!hasContent(wm)) return;
  var project = wm.showProject ? projectText(info && info.project) : '';
  var mark = project ? Object.assign({}, info, { project: project }) : info;
  if (wm.style === 'tile') {
    drawPhotoTile(ctx, wm, W, H);
    drawPhotoTag(ctx, wm, W, H, 1, project);
    return;
  }
  if (wm.style === 'tag') {
    drawPhotoTag(ctx, wm, W, H, 1, project);
    return;
  }
  drawPhotoCard(ctx, wm, W, H, mark, wm.style === 'card');
}

// 旧调用方（量房导出）沿用 draw；新代码请用 drawDoc / drawPhoto。
function draw(ctx, raw, W, H, dateText) {
  drawDoc(ctx, raw, W, H, dateText);
}

module.exports = {
  STYLES: STYLES,
  OPACITY: OPACITY,
  BRAND: BRAND,
  normalize: normalize,
  hasContent: hasContent,
  primaryText: primaryText,
  contactText: contactText,
  secondaryText: secondaryText,
  footerHeight: footerHeight,
  reserve: reserve,
  opacityValue: opacityValue,
  timeText: timeText,
  projectText: projectText,
  splitTime: splitTime,
  draw: draw,
  drawDoc: drawDoc,
  drawPhoto: drawPhoto
};
