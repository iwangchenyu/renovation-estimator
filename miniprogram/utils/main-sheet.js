// 主材与设备明细表：把全包主材、业主自购（甲供）、待确认单价摊成一张独立表，
// 供采购、对账与转发供应商使用。金额取服务端已取整的 subtotal，与报价单主材章严格一致。
// 我方报价主材带数量/单价/金额并出合计；甲供与待确认只列清单不计金额。

var COL_WIDTHS = [6, 34, 9, 8, 10, 12, 40];
var NOTE_CHARS_PER_LINE = 30;  // G 列（宽 40）一行大约放得下的汉字数
var CN_NUM = ['一', '二', '三', '四', '五'];

function r1(n) {
  return Math.round((Number(n) || 0) * 10) / 10;
}

function noteHeight(text, perLine) {
  var len = String(text || '').length;
  var lines = Math.max(1, Math.ceil(len / perLine));
  return Math.max(22, lines * 15 + 8);
}

function sheetName(name) {
  var n = String(name || '主材明细').replace(/[\\/:*?[\]]/g, '');
  return n.slice(0, 28) || '主材明细';
}

// inp: { brand, projectName, mode, grade, old, priceVersion, date,
//        mainItems:[{name,qty,unit,price,subtotal,desc}], supplied:[{room,name,unit,qty}], pending:[str], fontSize }
function build(inp) {
  inp = inp || {};
  var rows = [];
  var heights = [];
  var merges = [];
  var seq = 0;

  function put(cells, h) {
    rows.push(cells);
    heights.push(h || 22);
    return rows.length;
  }
  function c(v, s) { return { v: v, s: s || 'body' }; }

  var mainList = (Array.isArray(inp.mainItems) ? inp.mainItems : []).filter(function (m) {
    return m && (Number(m.subtotal) || 0) > 0;
  });
  var supList = (Array.isArray(inp.supplied) ? inp.supplied : []).filter(Boolean);
  var pendingList = (Array.isArray(inp.pending) ? inp.pending : []).filter(Boolean);

  var mainSum = 0;
  mainList.forEach(function (m) { mainSum += Math.round(Number(m.subtotal) || 0); });

  // 表头
  var title = (String(inp.brand || '').trim() ? String(inp.brand).trim() + ' ' : '') + '主材与设备明细表';
  put([c(title, 'title')], 40);
  merges.push('A1:G1');
  var meta = '项目：' + (inp.projectName || '未关联项目') +
    '　口径：' + (inp.old ? '旧房' : '新房') + '·' + (inp.mode === 'half' ? '半包' : '全包') +
    '　' + (inp.date || '') +
    '　价格口径 v' + (inp.priceVersion || '');
  put([c(meta, 'meta')], 22);
  merges.push('A2:G2');

  function head() {
    put([c('序号', 'header'), c('名称', 'header'), c('数量', 'header'), c('单位', 'header'),
      c('单价/元', 'header'), c('金额/元', 'header'), c('供应与备注', 'header')], 26);
  }

  // 一、我方报价主材与设备
  if (mainList.length) {
    var s1 = put([c(CN_NUM[seq++] + '、我方报价主材与设备（计入报价）', 'section')], 26);
    merges.push('A' + s1 + ':G' + s1);
    head();
    mainList.forEach(function (m, i) {
      var note = m.desc || '我方报价';
      put([c(i + 1), c(m.name || '主材', 'body-left'), c(r1(m.qty)), c(m.unit || ''),
        c(Number(m.price) || 0, 'money'), c(Math.round(Number(m.subtotal) || 0), 'money'),
        c(note, 'note')], noteHeight(note, NOTE_CHARS_PER_LINE));
    });
    var t1 = put([c(''), c('合计：', 'total-label'), c(''), c(''), c(''), c(mainSum, 'money-bold'), c('')], 24);
    merges.push('B' + t1 + ':E' + t1);
  }

  // 二、业主自购（甲供）
  if (supList.length) {
    var s2 = put([c(CN_NUM[seq++] + '、业主自购（甲供，不计入报价）', 'section')], 26);
    merges.push('A' + s2 + ':G' + s2);
    head();
    supList.forEach(function (s, i) {
      var name = (s.room ? s.room + '·' : '') + (s.name || '');
      var note = '业主自购（甲供）';
      put([c(i + 1), c(name, 'body-left'), c(r1(s.qty)), c(s.unit || ''),
        c(''), c(''), c(note, 'note')], noteHeight(note, NOTE_CHARS_PER_LINE));
    });
  }

  // 三、待确认单价
  if (pendingList.length) {
    var s3 = put([c(CN_NUM[seq++] + '、待确认单价（确认后再计入）', 'section')], 26);
    merges.push('A' + s3 + ':G' + s3);
    head();
    pendingList.forEach(function (name, i) {
      var note = '含报价但未确认单价';
      put([c(i + 1), c(String(name), 'body-left'), c(''), c(''),
        c(''), c(''), c(note, 'note')], noteHeight(note, NOTE_CHARS_PER_LINE));
    });
  }

  // 无任何主材信息时给一句口径说明，避免空表
  if (!mainList.length && !supList.length && !pendingList.length) {
    var emptyNote = inp.mode === 'half'
      ? '半包不含主材：洁具、灯具、开关、门、地板、瓷砖、石材、地漏、五金默认业主自购（甲供）。'
      : '本次报价未登记主材与设备明细。';
    var en = put([c(emptyNote, 'note-free')], noteHeight(emptyNote, 56));
    merges.push('A' + en + ':G' + en);
  }

  var foot = '本表金额与报价单「主材及其他」章一致；甲供与待确认项不计入报价总额。实际以现场选样与合同为准。';
  var fr = put([c(foot, 'note-free')], noteHeight(foot, 56));
  merges.push('A' + fr + ':G' + fr);

  return {
    name: sheetName(inp.projectName ? inp.projectName + '主材明细' : '主材明细'),
    rows: rows,
    opts: {
      colWidths: COL_WIDTHS,
      rowHeights: heights,
      merges: merges,
      fontSize: inp.fontSize || 12,
      pageSetup: { paperSize: 9, orientation: 'portrait', left: 0.31, right: 0.31, top: 0.43, bottom: 0.43 }
    },
    stat: { main: mainSum }
  };
}

module.exports = {
  build: build,
  COL_WIDTHS: COL_WIDTHS
};
