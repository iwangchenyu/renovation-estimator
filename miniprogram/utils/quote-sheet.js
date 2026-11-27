// 报价单明细表：把分项报价摊成师傅习惯的「序号/项目/数量/单价/总价/备注」六列，
// 章节顺序沿用 2608 表格（墙面顶面 → 厨房 → 卫生间 → 阳台 → 客厅卧室地面 →
// 拆除 → 水电 → 主材 → 费用部分 → 12 条备注）。
// 金额一律取服务端已经取整的 subtotal 相加，因此「总计」与小程序显示的总价严格相等。

var quoteTpl = require('./quote-template.js');

var COL_WIDTHS = [6, 44, 10, 10, 12, 52];
var NOTE_CHARS_PER_LINE = 38;  // F 列（宽 52）一行大约放得下的汉字数
var FOOT_CHARS_PER_LINE = 56;  // B:F 合并后一行大约放得下的汉字数

var LIVING = { '客厅': 1, '卧室': 1, '餐厅': 1 };
var WET = { '厨房': 'kitchen', '卫生间': 'bath', '阳台': 'balcony' };
// 汇总时按这个顺序排房间，拆除章按房间分行的顺序才符合师傅看图的习惯
var ROOM_ORDER = ['客厅', '卧室', '餐厅', '厨房', '卫生间', '阳台', '其他'];
var DEMO_RE = /拆除|铲除|^拆/;
var CN_NUM = ['一', '二', '三', '四', '五', '六', '七', '八', '九', '十',
  '十一', '十二', '十三', '十四', '十五'];
var GRADE_LABEL = { eco: '经济', mid: '中档', lux: '高端' };

function r1(n) {
  return Math.round((Number(n) || 0) * 10) / 10;
}

// 费率保留两位：1.05-1 在浮点下是 0.050000000000000044，按一位取整会变成 0.1
function r2(n) {
  return Math.round((Number(n) || 0) * 100) / 100;
}

function surfOf(catName) {
  if (catName.indexOf('顶面') >= 0) return '顶面';
  if (catName.indexOf('墙面') >= 0) return '墙面';
  if (catName.indexOf('地面') >= 0) return '地面';
  return '';
}

function prefixed(surf, name) {
  return name.indexOf(surf) === 0 ? name : surf + '·' + name;
}

function noteHeight(text, perLine) {
  var len = String(text || '').length;
  var lines = Math.max(1, Math.ceil(len / perLine));
  return Math.max(22, lines * 15 + 8);
}

// 同名同价合并：数量相加、金额相加。金额用服务端取整后的 subtotal，避免数量×单价再取整的误差。
function mergeItems(list) {
  var out = [];
  var idx = {};
  list.forEach(function (it) {
    var key = it.name + '|' + it.price;
    if (!Object.prototype.hasOwnProperty.call(idx, key)) {
      idx[key] = out.length;
      out.push({ name: it.name, price: it.price, qty: it.qty, subtotal: it.subtotal, note: it.note });
      return;
    }
    var t = out[idx[key]];
    t.qty = r1(t.qty + it.qty);
    t.subtotal += it.subtotal;
    if (!t.note && it.note) t.note = it.note;
  });
  return out;
}

function sumOf(list) {
  var s = 0;
  list.forEach(function (it) { s += it.subtotal; });
  return s;
}

// 把服务端的 rooms 拆成各章节的条目。识别顺序很重要：
// 其他项目 / 水电 → 拆除（名称含拆除铲除）→ 干湿分区归属。
function splitRooms(rooms) {
  var b = { topwall: [], kitchen: [], bath: [], balcony: [], floor: [], demo: [], plumb: [] };
  var others = [];
  var unknown = [];
  var ordered = (rooms || []).slice().sort(function (x, y) {
    var ix = ROOM_ORDER.indexOf(x.type || x.name);
    var iy = ROOM_ORDER.indexOf(y.type || y.name);
    return (ix < 0 ? 99 : ix) - (iy < 0 ? 99 : iy);
  });
  ordered.forEach(function (room) {
    // type 用于归章与排序，display 是给客户看的房名（可能是「卧室（主卧、次卧）」）
    var roomType = room.type || room.name || '空间';
    var roomName = room.display || room.name || '空间';
    (room.categories || []).forEach(function (cat) {
      var catName = cat.name || '';
      (cat.items || []).forEach(function (it) {
        var sub = Number(it.subtotal);
        if (!isFinite(sub)) return;
        var name = it.name || '项目';
        var e = {
          name: name,
          qty: Number(it.qty) || 0,
          price: Number(it.price) || 0,
          subtotal: Math.round(sub),
          note: it.desc || ''
        };
        if (catName.indexOf('水电') >= 0) {
          b.plumb.push(e);
          return;
        }
        if (roomType === '其他' || catName.indexOf('其他') >= 0) {
          others.push(e);
          return;
        }
        if (DEMO_RE.test(name) || catName.indexOf('拆除') >= 0) {
          b.demo.push({ name: roomName + '·' + name, qty: e.qty, price: e.price, subtotal: e.subtotal, note: e.note });
          return;
        }
        var surf = surfOf(catName);
        if (LIVING[roomType]) {
          if (surf === '地面') {
            b.floor.push({ name: prefixed('地面', name), qty: e.qty, price: e.price, subtotal: e.subtotal, note: e.note });
          } else if (surf) {
            b.topwall.push({ name: prefixed(surf, name), qty: e.qty, price: e.price, subtotal: e.subtotal, note: e.note });
          } else {
            b.topwall.push(e);
          }
          return;
        }
        var wet = WET[roomType];
        if (wet) {
          b[wet].push(e);
          return;
        }
        // 没见过的空间宁可归到「墙面顶面」多显示一行，也不能把金额算丢
        unknown.push({ name: roomName + '·' + name, qty: e.qty, price: e.price, subtotal: e.subtotal, note: e.note });
      });
    });
  });
  b.topwall = b.topwall.concat(unknown);
  return { buckets: b, others: others };
}

function sheetName(name) {
  var s = String(name || '报价单').replace(/[\[\]\:\*\?\/\\]/g, ' ');
  return s.slice(0, 31) || '报价单';
}

function build(inp) {
  inp = inp || {};
  var rooms = inp.rooms || [];
  var isFull = inp.mode !== 'half';
  var split = splitRooms(rooms);
  var buckets = split.buckets;
  var others = mergeItems(split.others);

  var direct = 0;
  Object.keys(buckets).forEach(function (k) { direct += sumOf(buckets[k]); });
  var otherSum = sumOf(others);

  var base = direct + otherSum;
  var half = Number(inp.halfTotal);
  if (!isFinite(half) || half <= 0) half = base;
  var total = Number(inp.total);
  if (!isFinite(total) || total <= 0) total = half;
  // 全包主材按服务端下发的明细出表（墙地砖/客卧地砖/开关插座；美缝走施工明细）
  var mainList = isFull && Array.isArray(inp.mainItems) ? inp.mainItems : [];
  var mainAmt = 0;
  mainList.forEach(function (m) { mainAmt += Math.round(Number(m.subtotal) || 0); });
  if (!isFull) total = half;
  else if (!mainList.length) mainAmt = Math.max(0, total - half);

  // 旧房上浮 / 管理费 / 档次三步与 api.php 同序取整；配置被改过时用残差补齐，保证总计仍等于小程序总价
  var f = inp.factors || {};
  var oldF = inp.old ? (Number(f.old) || 1.1) : 1;
  var mgmtF = Number(f.mgmt) || 1.05;
  var gradeF = Number(f.grade) || (inp.grade === 'eco' ? 0.85 : (inp.grade === 'lux' ? 1.25 : 1));
  var s1 = Math.round(base * oldF);
  var s2 = Math.round(s1 * mgmtF);
  var s3 = Math.round(s2 * gradeF);
  var residual = half - s3;

  var rows = [];
  var merges = [];
  var heights = {};

  function put(cells, height) {
    rows.push(cells);
    if (height) heights[rows.length] = height;
    return rows.length;
  }
  function c(v, s) { return { v: v, s: s || 'body' }; }

  var tpl = inp.tpl || {};
  var titleBrand = String(inp.brand || '').trim();
  var title = String(tpl.title || '').trim();
  if (!title) {
    title = titleBrand
      ? (titleBrand.indexOf('装修') >= 0 ? titleBrand + '报价表' : titleBrand + '装修报价表')
      : '装修报价表';
  }
  put([c(title, 'title')], 42);
  merges.push('A1:F1');

  var gradeLabel = GRADE_LABEL[inp.grade] || '中档';
  var meta = '项目：' + (inp.projectName || '未关联项目') +
    '　建筑面积：' + (inp.area || '—') + '㎡' +
    (inp.inner ? '（套内 ' + inp.inner + '㎡）' : '') +
    '　' + (inp.old ? '旧房' : '新房') + '·' + (isFull ? '全包' : '半包') + '·' + gradeLabel +
    '　' + (inp.date || '');
  put([c(meta, 'meta')], 22);
  merges.push('A2:F2');

  // 客户版：项目名之后补客户与联系方式，方便直接转发/打印给业主
  var cust = inp.customer || {};
  var custParts = [];
  // 项目名通常就是客户名，重复时不再写两遍
  if (cust.name && cust.name !== inp.projectName) custParts.push('客户：' + cust.name);
  if (cust.phone) custParts.push('电话：' + cust.phone);
  if (cust.addr) custParts.push('地址：' + cust.addr);
  if (custParts.length) {
    var cr = put([c(custParts.join('　'), 'meta')], 22);
    merges.push('A' + cr + ':F' + cr);
  }

  var seq = 0;
  var grandDirect = direct + mainAmt;

  function section(label, list, qtyLabel) {
    if (!list.length) return;
    var n = CN_NUM[seq++];
    var r = put([c(n + '、' + label, 'section')], 26);
    merges.push('A' + r + ':F' + r);
    put([c('序号', 'header'), c('项目', 'header'), c(qtyLabel, 'header'),
      c('单价/元', 'header'), c('总价/元', 'header'), c('备注', 'header')], 26);
    list.forEach(function (it, i) {
      put([
        c(i + 1),
        c(it.name, 'body-left'),
        c(it.qty),
        c(it.price, 'money'),
        c(it.subtotal, 'money'),
        c(it.note || '', 'note')
      ], noteHeight(it.note, NOTE_CHARS_PER_LINE));
    });
    var sub = sumOf(list);
    var tr = put([c(''), c('合计：', 'total-label'), c(''), c(''), c(sub, 'money-bold'), c('')], 24);
    merges.push('B' + tr + ':D' + tr);
  }

  section('墙面顶面项目', mergeItems(buckets.topwall), '数量');
  if (tpl.wetSplit === false) {
    // 厨卫阳合并成一章：户型小、单项少时分开三章显得碎
    var wetAll = mergeItems(buckets.kitchen.concat(buckets.bath, buckets.balcony));
    section('厨卫阳改造项目', wetAll, '数量');
  } else {
    section('厨房改造项目', mergeItems(buckets.kitchen), '数量');
    section('卫生间改造项目', mergeItems(buckets.bath), '数量');
    section('阳台改造项目', mergeItems(buckets.balcony), '数量');
  }
  section('客厅卧室地面部分', mergeItems(buckets.floor), '数量');
  section('拆除新建项目', mergeItems(buckets.demo), '面积/㎡');
  section('水电项目', mergeItems(buckets.plumb), '数量');

  if (mainAmt > 0) {
    var mn = CN_NUM[seq++];
    var mr = put([c(mn + '、主材及其他', 'section')], 26);
    merges.push('A' + mr + ':F' + mr);
    put([c('序号', 'header'), c('项目', 'header'), c('数量/项', 'header'),
      c('单价/元', 'header'), c('总价/元', 'header'), c('备注', 'header')], 26);
    if (mainList.length) {
      mainList.forEach(function (m, i) {
        var note = m.desc || '';
        put([c(i + 1), c(m.name || '主材', 'body-left'), c(Number(m.qty) || 0),
          c(Number(m.price) || 0, 'money'), c(Math.round(Number(m.subtotal) || 0), 'money'),
          c(note, 'note')], noteHeight(note, NOTE_CHARS_PER_LINE));
      });
    } else {
      var mainNote = '全包主材按全包系数在人工辅材基础上统一计提；门窗、洁具、橱柜、灯具、五金为甲方自购。';
      put([c(1), c('主材（墙地砖、开关插座）', 'body-left'), c(1),
        c(mainAmt, 'money'), c(mainAmt, 'money'),
        c(mainNote, 'note')],
      noteHeight(mainNote, NOTE_CHARS_PER_LINE));
    }
    var mtr = put([c(''), c('合计：', 'total-label'), c(''), c(''), c(mainAmt, 'money-bold'), c('')], 24);
    merges.push('B' + mtr + ':D' + mtr);
  }

  var gt = put([c(''), c('总计：', 'total-label'), c(''), c(''),
    c(grandDirect, 'money-bold'), c('')], 26);
  merges.push('B' + gt + ':D' + gt);

  // 九、费用部分：工程直接费用 + 其他项目 + 上浮/管理费/档次 + 税金 = 总价
  var fn = CN_NUM[seq++];
  var fr = put([c(fn + '、费用部分', 'section')], 26);
  merges.push('A' + fr + ':F' + fr);
  put([c('序号', 'header'), c('费用项目', 'header'), c('数量', 'header'),
    c('单价/系数', 'header'), c('金额/元', 'header'), c('说明', 'header')], 26);

  var feeIdx = 1;
  function fee(label, qty, price, amount, note) {
    put([c(feeIdx++), c(label, 'body-left'),
      c(qty === null ? '' : qty), c(price === null ? '' : price),
      c(amount, 'money'), c(note || '', 'note')], noteHeight(note, NOTE_CHARS_PER_LINE));
  }

  fee('工程直接费用', null, null, grandDirect, '以上各章节合计（含主材）');
  others.forEach(function (it) {
    fee(it.name, it.qty, it.price, it.subtotal, it.note);
  });
  if (inp.old && oldF !== 1) {
    fee('旧房拆改上浮', base, r1(oldF - 1), s1 - base, '旧房拆改、成品保护与二次搬运的增加额');
  }
  fee('管理费', s1, r2(mgmtF - 1), s2 - s1, '施工现场材料管理、人工调度、材料安排、工种协调等。');
  fee('档次调整（' + gradeLabel + '）', s2, r2(gradeF - 1), s3 - s2, '按所选档次对人工与辅材整体调整');
  // 配置被改过 / 追加卫生间按比例放大时会有几元取整差，单独列行，不污染档次那一行
  if (Math.abs(residual) >= 2) {
    fee('口径调整', null, null, residual, inp.final ? '四舍五入调整' : '与小程序总价对齐的取整差');
  }
  // 税金口径与税率都来自公司模板，留空就整行不印（金额恒为 0，不影响总计）
  var taxCfg = quoteTpl.normalize(tpl);
  var taxText = String(taxCfg.tax || '').trim();
  if (taxText) fee('税金', null, quoteTpl.taxRate(taxCfg), 0, taxText);

  var last = put([c(''), c('总计：', 'total-label'), c(''), c(''), c(total, 'money-bold'), c('')], 28);
  merges.push('B' + last + ':D' + last);

  // 甲供清单：业主自购项只列清单不计金额；含报价但没确认单价的单独点名
  var supList = Array.isArray(inp.supplied) ? inp.supplied : [];
  var pendingList = Array.isArray(inp.pending) ? inp.pending.filter(Boolean) : [];
  if (supList.length || pendingList.length) {
    var sn = CN_NUM[seq++];
    var sr = put([c(sn + '、甲供清单（业主自购，不计入报价）', 'section')], 26);
    merges.push('A' + sr + ':F' + sr);
    put([c('序号', 'header'), c('项目', 'header'), c('空间', 'header'),
      c('数量', 'header'), c('单位', 'header'), c('备注', 'header')], 26);
    supList.forEach(function (s, i) {
      put([c(i + 1), c(s.name || '项目', 'body-left'), c(s.room || ''),
        c(Number(s.qty) || 0), c(s.unit || ''), c('业主自购', 'note')], 22);
    });
    // 成交版不出现未定价项：调用方需先确保 pending 为空，这里双保险不再打印
    if (pendingList.length && !inp.final) {
      var pendText = '待确认单价：' + pendingList.join('、');
      var pendRow = put([c(''), c(pendText, 'note')], noteHeight(pendText, FOOT_CHARS_PER_LINE));
      merges.push('B' + pendRow + ':F' + pendRow);
    }
  }

  // 商务条款与合同备注都来自公司模板：工期、付款比例、减项罚则、税率原先写死在这里，
  // 等于把一家的口径印到别家报价单上。留空的条款/备注整行不印。
  var customTerms = Array.isArray(inp.terms) && inp.terms.length;
  var terms = customTerms ? inp.terms : quoteTpl.termRows(tpl, inp.duration);
  if (tpl.terms !== false) {
    var tn = CN_NUM[seq++];
    var termHead = put([c(tn + '、商务条款', 'section')], 26);
    merges.push('A' + termHead + ':F' + termHead);
    var termCol = put([c('序号', 'header'), c('条款', 'header'), c('内容', 'header')], 26);
    merges.push('C' + termCol + ':F' + termCol);
    terms.forEach(function (t, i) {
      var trw = put([c(i + 1), c(t[0], 'body-left'), c(t[1], 'body-left')],
        noteHeight(t[1], FOOT_CHARS_PER_LINE));
      merges.push('C' + trw + ':F' + trw);
    });

    quoteTpl.noteRows(tpl, titleBrand).forEach(function (t, i) {
      var nr = put([c(i + 1, 'note-free'), c(t, 'note-free')], noteHeight(t, FOOT_CHARS_PER_LINE));
      merges.push('B' + nr + ':F' + nr);
    });
  }

  // 成交版补报价有效期，作为最终成交价格文件的要素
  if (inp.final) {
    var evText = '报价有效期：自报价日起 30 天内有效；逾期或工程量变化以最新报价为准。';
    var evRow = put([c(evText, 'note-free')], 22);
    merges.push('A' + evRow + ':F' + evRow);
  }

  // 签字栏：打印后可直接签，放在备注之后、版本行之前
  var sg1 = put([c('甲方（签字）：', 'body-left'), c('', 'body'), c('', 'body'),
    c('乙方（签字）：', 'body-left'), c('', 'body'), c('', 'body')], 48);
  merges.push('A' + sg1 + ':C' + sg1);
  merges.push('D' + sg1 + ':F' + sg1);
  var sg2 = put([c('日期：      年    月    日', 'body-left'), c('', 'body'), c('', 'body'),
    c('日期：      年    月    日', 'body-left'), c('', 'body'), c('', 'body')], 34);
  merges.push('A' + sg2 + ':C' + sg2);
  merges.push('D' + sg2 + ':F' + sg2);

  var versionLine = inp.final
    ? '价格口径 v' + (inp.priceVersion || '') + '　本表为成交报价单，双方签字后生效，实际以现场量房与合同为准。'
    : '价格口径 v' + (inp.priceVersion || '') + '　本表由小程序自动生成，实际以现场量房与合同为准。';
  put([c(versionLine, 'note-free')], 22);
  merges.push('A' + rows.length + ':F' + rows.length);

  return {
    name: sheetName(inp.projectName || '报价单'),
    rows: rows,
    opts: {
      colWidths: COL_WIDTHS,
      rowHeights: heights,
      merges: merges,
      fontSize: inp.fontSize || 12,
      pageSetup: { paperSize: 9, orientation: 'portrait', left: 0.31, right: 0.31, top: 0.43, bottom: 0.43 }
    },
    stat: {
      direct: direct,
      other: otherSum,
      main: mainAmt,
      half: half,
      total: total,
      grandDirect: grandDirect
    }
  };
}

module.exports = {
  build: build,
  COL_WIDTHS: COL_WIDTHS
};
