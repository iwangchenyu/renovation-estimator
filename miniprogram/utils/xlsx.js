// 极简 xlsx 生成器：ZIP(store) + 一份内联字符串工作表。
// 小程序没有现成的表格库，引第三方库又会撑爆包体，这里只做报价单需要的能力：
// 多列、样式、行高、合并标题、A4 打印。不写 sharedStrings，字符串直接 inlineStr。
// 单元格既可以是原始值（老用法），也可以是 { v, s }：s 为数字表示样式索引，
// 为字符串时按 NAMED_STYLES 里的名字查表。

var crcTable = (function () {
  var t = [];
  for (var n = 0; n < 256; n++) {
    var c = n;
    for (var k = 0; k < 8; k++) {
      c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
    }
    t[n] = c >>> 0;
  }
  return t;
})();

function crc32(bytes) {
  var c = 0xffffffff;
  for (var i = 0; i < bytes.length; i++) {
    c = crcTable[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function utf8(str) {
  var out = [];
  for (var i = 0; i < str.length; i++) {
    var c = str.charCodeAt(i);
    if (c < 0x80) {
      out.push(c);
    } else if (c < 0x800) {
      out.push(0xc0 | (c >> 6), 0x80 | (c & 63));
    } else if (c >= 0xd800 && c <= 0xdbff && i + 1 < str.length) {
      var c2 = str.charCodeAt(++i);
      var cp = 0x10000 + ((c & 0x3ff) << 10) + (c2 & 0x3ff);
      out.push(0xf0 | (cp >> 18), 0x80 | ((cp >> 12) & 63), 0x80 | ((cp >> 6) & 63), 0x80 | (cp & 63));
    } else {
      out.push(0xe0 | (c >> 12), 0x80 | ((c >> 6) & 63), 0x80 | (c & 63));
    }
  }
  return out;
}

function esc(s) {
  return String(s == null ? '' : s)
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function colName(n) {
  var s = '';
  n = n + 1;
  while (n > 0) {
    var m = (n - 1) % 26;
    s = String.fromCharCode(65 + m) + s;
    n = Math.floor((n - 1) / 26);
  }
  return s;
}

// ZIP 用固定的 1980-01-01，输出可复现，不因导出时间不同产生无意义 diff
function dosDateTime() {
  return { time: 0, date: 0x21 };
}

function Writer() {
  this.bytes = [];
}
Writer.prototype.u16 = function (v) {
  this.bytes.push(v & 0xff, (v >>> 8) & 0xff);
};
Writer.prototype.u32 = function (v) {
  this.bytes.push(v & 0xff, (v >>> 8) & 0xff, (v >>> 16) & 0xff, (v >>> 24) & 0xff);
};
Writer.prototype.raw = function (arr) {
  for (var i = 0; i < arr.length; i++) this.bytes.push(arr[i] & 0xff);
};

function zip(files) {
  var w = new Writer();
  var central = [];
  var dt = dosDateTime();
  files.forEach(function (f) {
    var name = utf8(f.name);
    var data = f.data;
    var crc = crc32(data);
    var offset = w.bytes.length;
    w.u32(0x04034b50);
    w.u16(20);        // version needed
    w.u16(0x0800);    // UTF-8 flag
    w.u16(0);         // store
    w.u16(dt.time);
    w.u16(dt.date);
    w.u32(crc);
    w.u32(data.length);
    w.u32(data.length);
    w.u16(name.length);
    w.u16(0);
    w.raw(name);
    w.raw(data);
    central.push({ name: name, crc: crc, size: data.length, offset: offset });
  });
  var cdStart = w.bytes.length;
  central.forEach(function (c) {
    w.u32(0x02014b50);
    w.u16(20);        // version made by
    w.u16(20);        // version needed
    w.u16(0x0800);
    w.u16(0);         // store
    w.u16(dt.time);
    w.u16(dt.date);
    w.u32(c.crc);
    w.u32(c.size);
    w.u32(c.size);
    w.u16(c.name.length);
    w.u16(0);         // extra
    w.u16(0);         // comment
    w.u16(0);         // disk
    w.u16(0);         // internal attrs
    w.u32(0);         // external attrs
    w.u32(c.offset);
    w.raw(c.name);
  });
  var cdSize = w.bytes.length - cdStart;
  w.u32(0x06054b50);
  w.u16(0);
  w.u16(0);
  w.u16(central.length);
  w.u16(central.length);
  w.u32(cdSize);
  w.u32(cdStart);
  w.u16(0);
  return new Uint8Array(w.bytes);
}

function cellXml(ref, v, style) {
  var s = style ? ' s="' + style + '"' : '';
  if (v === null || v === undefined || v === '') {
    return '<c r="' + ref + '"' + s + '/>';
  }
  if (typeof v === 'number' && isFinite(v)) {
    return '<c r="' + ref + '"' + s + '><v>' + v + '</v></c>';
  }
  return '<c r="' + ref + '" t="inlineStr"' + s + '><is><t xml:space="preserve">' + esc(v) + '</t></is></c>';
}

// 样式名 → cellXfs 下标，与下方 STYLES 里的顺序一一对应
var NAMED_STYLES = {
  title: 3,
  section: 4,
  header: 5,
  body: 6,
  'body-left': 7,
  money: 8,
  'total-label': 9,
  'money-bold': 10,
  note: 11,
  'note-free': 12,
  meta: 13
};

function isCell(v) {
  return v !== null && typeof v === 'object' && !Array.isArray(v) &&
    (Object.prototype.hasOwnProperty.call(v, 'v') || Object.prototype.hasOwnProperty.call(v, 's'));
}

function styleIndex(s) {
  if (typeof s === 'number') return s;
  return NAMED_STYLES[s] || 0;
}

function sheetXml(sheet) {
  var rows = sheet.rows || [];
  var opts = sheet.opts || {};
  var bold = opts.boldRows || {};
  var nums = opts.numberCols || {};
  var cols = opts.colWidths || [];
  var heights = opts.rowHeights || {};
  var xml = ['<?xml version="1.0" encoding="UTF-8" standalone="yes"?>',
    '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">'];
  if (opts.pageSetup) {
    xml.push('<sheetPr><pageSetUpPr fitToPage="1"/></sheetPr>');
  }
  if (cols.length) {
    xml.push('<cols>');
    cols.forEach(function (w, i) {
      xml.push('<col min="' + (i + 1) + '" max="' + (i + 1) + '" width="' + w + '" customWidth="1"/>');
    });
    xml.push('</cols>');
  }
  xml.push('<sheetData>');
  rows.forEach(function (row, r) {
    var cells = [];
    (row || []).forEach(function (cell, c) {
      var v = cell;
      var style = 0;
      if (isCell(cell)) {
        v = cell.v;
        style = styleIndex(cell.s);
      } else {
        if (bold[r]) style = 1;
        if (nums[c] && typeof v === 'number') style = 2;
      }
      cells.push(cellXml(colName(c) + (r + 1), v, style));
    });
    var ht = heights[r + 1];
    var attr = ht ? ' ht="' + ht + '" customHeight="1"' : '';
    xml.push('<row r="' + (r + 1) + '"' + attr + '>' + cells.join('') + '</row>');
  });
  xml.push('</sheetData>');
  if (opts.merges && opts.merges.length) {
    xml.push('<mergeCells count="' + opts.merges.length + '">');
    opts.merges.forEach(function (m) {
      xml.push('<mergeCell ref="' + m + '"/>');
    });
    xml.push('</mergeCells>');
  }
  if (opts.pageSetup) {
    var ps = opts.pageSetup;
    xml.push('<pageMargins left="' + (ps.left || 0.31) + '" right="' + (ps.right || 0.31) +
      '" top="' + (ps.top || 0.43) + '" bottom="' + (ps.bottom || 0.43) +
      '" header="0.2" footer="0.2"/>');
    xml.push('<pageSetup paperSize="' + (ps.paperSize || 9) + '" orientation="' +
      (ps.orientation || 'portrait') + '" fitToWidth="1" fitToHeight="0" scale="100" ' +
      'horizontalDpi="0" verticalDpi="0"/>');
  }
  xml.push('</worksheet>');
  return utf8(xml.join(''));
}

var CONTENT_TYPES = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
  '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
  '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
  '<Default Extension="xml" ContentType="application/xml"/>' +
  '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>' +
  '<Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>' +
  '<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>' +
  '</Types>';

var ROOT_RELS = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
  '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
  '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>' +
  '</Relationships>';

var WORKBOOK_RELS = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
  '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
  '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>' +
  '<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>' +
  '</Relationships>';

// 样式表：0=常规 1=加粗 2=千分位 3=标题 4=章节 5=表头 6=正文 7=左对齐正文
// 8=金额 9=合计标签 10=加粗金额 11=备注 12=无框备注 13=说明行
// 字号以正文字号 b 为基准推导：常规/加粗 b-1、标题 b+8、备注 b-2、表头与正文 b
function stylesXml(bodySz) {
  var b = Number(bodySz) || 12;
  var base = b - 1, noteSz = b - 2, titleSz = b + 8;
  return '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
  '<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">' +
  '<numFmts count="2"><numFmt numFmtId="164" formatCode="#,##0"/><numFmt numFmtId="165" formatCode="#,##0.00"/></numFmts>' +
  '<fonts count="6">' +
  '<font><sz val="' + base + '"/><name val="宋体"/></font>' +
  '<font><b/><sz val="' + base + '"/><name val="宋体"/></font>' +
  '<font><b/><sz val="' + titleSz + '"/><name val="宋体"/></font>' +
  '<font><sz val="' + noteSz + '"/><name val="宋体"/></font>' +
  '<font><sz val="' + b + '"/><name val="宋体"/></font>' +
  '<font><b/><sz val="' + b + '"/><name val="宋体"/></font>' +
  '</fonts>' +
  '<fills count="4">' +
  '<fill><patternFill patternType="none"/></fill>' +
  '<fill><patternFill patternType="gray125"/></fill>' +
  '<fill><patternFill patternType="solid"><fgColor rgb="FFD9D9D9"/><bgColor indexed="64"/></patternFill></fill>' +
  '<fill><patternFill patternType="solid"><fgColor rgb="FFF2F2F2"/><bgColor indexed="64"/></patternFill></fill>' +
  '</fills>' +
  '<borders count="2">' +
  '<border><left/><right/><top/><bottom/><diagonal/></border>' +
  '<border><left style="thin"><color indexed="64"/></left><right style="thin"><color indexed="64"/></right>' +
  '<top style="thin"><color indexed="64"/></top><bottom style="thin"><color indexed="64"/></bottom><diagonal/></border>' +
  '</borders>' +
  '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>' +
  '<cellXfs count="14">' +
  '<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>' +
  '<xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/>' +
  '<xf numFmtId="164" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>' +
  '<xf numFmtId="0" fontId="2" fillId="0" borderId="0" xfId="0" applyFont="1" applyAlignment="1">' +
  '<alignment horizontal="center" vertical="center"/></xf>' +
  '<xf numFmtId="0" fontId="5" fillId="3" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1">' +
  '<alignment horizontal="left" vertical="center" wrapText="1"/></xf>' +
  '<xf numFmtId="0" fontId="1" fillId="2" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1">' +
  '<alignment horizontal="center" vertical="center" wrapText="1"/></xf>' +
  '<xf numFmtId="0" fontId="4" fillId="0" borderId="1" xfId="0" applyFont="1" applyBorder="1" applyAlignment="1">' +
  '<alignment horizontal="center" vertical="center" wrapText="1"/></xf>' +
  '<xf numFmtId="0" fontId="4" fillId="0" borderId="1" xfId="0" applyFont="1" applyBorder="1" applyAlignment="1">' +
  '<alignment horizontal="left" vertical="center" wrapText="1"/></xf>' +
  '<xf numFmtId="165" fontId="4" fillId="0" borderId="1" xfId="0" applyNumberFormat="1" applyFont="1" applyBorder="1" applyAlignment="1">' +
  '<alignment horizontal="center" vertical="center" wrapText="1"/></xf>' +
  '<xf numFmtId="0" fontId="5" fillId="0" borderId="1" xfId="0" applyFont="1" applyBorder="1" applyAlignment="1">' +
  '<alignment horizontal="right" vertical="center"/></xf>' +
  '<xf numFmtId="165" fontId="5" fillId="0" borderId="1" xfId="0" applyNumberFormat="1" applyFont="1" applyBorder="1" applyAlignment="1">' +
  '<alignment horizontal="center" vertical="center"/></xf>' +
  '<xf numFmtId="0" fontId="3" fillId="0" borderId="1" xfId="0" applyFont="1" applyBorder="1" applyAlignment="1">' +
  '<alignment horizontal="left" vertical="top" wrapText="1"/></xf>' +
  '<xf numFmtId="0" fontId="3" fillId="0" borderId="0" xfId="0" applyFont="1" applyAlignment="1">' +
  '<alignment horizontal="left" vertical="top" wrapText="1"/></xf>' +
  '<xf numFmtId="0" fontId="3" fillId="0" borderId="0" xfId="0" applyFont="1" applyAlignment="1">' +
  '<alignment horizontal="left" vertical="center"/></xf>' +
  '</cellXfs>' +
  '<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>' +
  '</styleSheet>';
}

// sheets: [{ name: '报价单', rows: [[...]], opts: {...} }]，当前只写第一张表
function build(sheets) {
  var sheet = sheets[0];
  var name = esc(sheet.name || 'Sheet1');
  var bodySz = (sheet.opts && sheet.opts.fontSize) || 12;
  var workbook = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" ' +
    'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">' +
    '<sheets><sheet name="' + name + '" sheetId="1" r:id="rId1"/></sheets>' +
    '</workbook>';
  return zip([
    { name: '[Content_Types].xml', data: utf8(CONTENT_TYPES) },
    { name: '_rels/.rels', data: utf8(ROOT_RELS) },
    { name: 'xl/workbook.xml', data: utf8(workbook) },
    { name: 'xl/_rels/workbook.xml.rels', data: utf8(WORKBOOK_RELS) },
    { name: 'xl/styles.xml', data: utf8(stylesXml(bodySz)) },
    { name: 'xl/worksheets/sheet1.xml', data: sheetXml(sheet) }
  ]);
}

// 写文件并用系统组件打开，showMenu 里可以直接转发给微信好友
function exportFile(fileName, sheets, cb) {
  var done = typeof cb === 'function' ? cb : function () { /* 调用方没传回调，结果不回收 */ };
  var data = build(sheets);
  var path = (wx.env.USER_DATA_PATH || '') + '/' + fileName;
  wx.getFileSystemManager().writeFile({
    filePath: path,
    data: data.buffer,
    success: function () {
      wx.openDocument({
        filePath: path,
        fileType: 'xlsx',
        showMenu: true,
        success: function () { done({ ok: true, path: path }); },
        fail: function (e) { done({ ok: false, msg: (e && e.errMsg) || '打开失败' }); }
      });
    },
    fail: function (e) { done({ ok: false, msg: (e && e.errMsg) || '写入失败' }); }
  });
}

module.exports = {
  build: build,
  exportFile: exportFile,
  // 无压缩打包：jpg 已经压过，再 deflate 只会白耗 CPU
  zip: zip
};
