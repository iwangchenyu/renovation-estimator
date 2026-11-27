// 单项报价参考表：把服务端价目表（空间→分类→项目）摊成一张可转发的单价参考表，
// 每间空间一章，逐行列分类/项目/单价/单位/是否默认方案/备注，供对外沟通与留档。
// 单价直接取价目表原值，不做任何系数换算。

var COL_WIDTHS = [6, 14, 30, 10, 8, 8, 34];
var NOTE_CHARS_PER_LINE = 26;  // G 列（宽 34）一行大约放得下的汉字数
var CN_NUM = ['一', '二', '三', '四', '五', '六', '七', '八', '九', '十',
  '十一', '十二', '十三', '十四', '十五'];

function noteHeight(text, perLine) {
  var len = String(text || '').length;
  var lines = Math.max(1, Math.ceil(len / perLine));
  return Math.max(22, lines * 15 + 8);
}

function sheetName(name) {
  var n = String(name || '价目参考').replace(/[\\/:*?[\]]/g, '');
  return n.slice(0, 28) || '价目参考';
}

// inp: { brand, priceVersion, date, fontSize,
//        rooms: [{ id, name, cats: [{ id, name, items: [{ name, price, unit, desc, keep }] }] }] }
function build(inp) {
  inp = inp || {};
  var rooms = Array.isArray(inp.rooms) ? inp.rooms : [];
  var rows = [];
  var heights = [];
  var merges = [];
  var seq = 0;
  var itemCount = 0;

  function put(cells, h) {
    rows.push(cells);
    heights.push(h || 22);
    return rows.length;
  }
  function c(v, s) { return { v: v, s: s || 'body' }; }

  var title = (String(inp.brand || '').trim() ? String(inp.brand).trim() + ' ' : '') + '单项报价参考表';
  put([c(title, 'title')], 40);
  merges.push('A1:G1');
  var meta = '共 ' + rooms.length + ' 个空间　' + (inp.date || '') + '　价格口径 v' + (inp.priceVersion || '');
  put([c(meta, 'meta')], 22);
  merges.push('A2:G2');

  rooms.forEach(function (room) {
    var cats = Array.isArray(room.cats) ? room.cats : [];
    var items = [];
    cats.forEach(function (cat) {
      (cat.items || []).forEach(function (it) {
        items.push({ cat: cat.name, name: it.name, price: it.price, unit: it.unit, desc: it.desc, keep: it.keep });
      });
    });
    if (!items.length) return;
    itemCount += items.length;
    var sr = put([c(CN_NUM[seq++] + '、' + (room.name || '空间'), 'section')], 26);
    merges.push('A' + sr + ':G' + sr);
    put([c('序号', 'header'), c('分类', 'header'), c('项目', 'header'), c('单价/元', 'header'),
      c('单位', 'header'), c('默认', 'header'), c('备注', 'header')], 26);
    items.forEach(function (it, i) {
      var note = it.desc || '';
      put([c(i + 1), c(it.cat || '', 'body-left'), c(it.name || '', 'body-left'),
        c(Number(it.price) || 0, 'money'), c(it.unit || ''), c(it.keep ? '是' : ''),
        c(note, 'note')], noteHeight(note, NOTE_CHARS_PER_LINE));
    });
  });

  if (!itemCount) {
    var emptyNote = '价目表为空：请先开启云同步并以有调价权限的账号读取。';
    var en = put([c(emptyNote, 'note-free')], noteHeight(emptyNote, 56));
    merges.push('A' + en + ':G' + en);
  }

  var foot = '「默认」列标记该项目是否进入「整体装修」默认报价方案；单价为价目表原值，实际以现场量房与合同为准。';
  var fr = put([c(foot, 'note-free')], noteHeight(foot, 56));
  merges.push('A' + fr + ':G' + fr);

  return {
    name: sheetName('单项报价参考表'),
    rows: rows,
    opts: {
      colWidths: COL_WIDTHS,
      rowHeights: heights,
      merges: merges,
      fontSize: inp.fontSize || 12,
      pageSetup: { paperSize: 9, orientation: 'portrait', left: 0.31, right: 0.31, top: 0.43, bottom: 0.43 }
    },
    stat: { items: itemCount, rooms: rooms.length }
  };
}

module.exports = {
  build: build,
  COL_WIDTHS: COL_WIDTHS
};
