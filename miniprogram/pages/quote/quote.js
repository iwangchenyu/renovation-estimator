var priceUtil = require('../../utils/price.js');
var xlsx = require('../../utils/xlsx.js');
var quoteSheet = require('../../utils/quote-sheet.js');
var quoteTpl = require('../../utils/quote-template.js');
var mainSheet = require('../../utils/main-sheet.js');
var GRADE = {
  eco: { label: "经济实用" },
  mid: { label: "中档品质" },
  lux: { label: "高档用材" }
};
// 全包 = 半包 × 1.6（加墙地砖/开关插座；门窗橱柜洁具甲供，不进系数）
var FULL_RATIO = 1.6;

// 局部翻新项目与价目见 utils/local-plan.js：默认值随版本发布，
// 装修公司可在「报价口径」里改单价，改后存本机覆盖，每次进页面重新读取。
var localPlan = require('../../utils/local-plan.js');
var LOCAL_ORDER = localPlan.ORDER;
// 主材与设备默认单价同样在「报价口径」里配：卡里的单价优先，没有才取这里的值
var matPrice = require('../../utils/mat-price.js');
// 水电按户起步价：2500 含 10 点，超出按强电→弱电→水路各自单价加收
var waterPrice = require('../../utils/water-price.js');

var common = require('../../utils/common.js');
var demoUtil = require('../../utils/demo.js');
var quoteGroups = require('../../utils/quote-groups.js');
// 带 pid 进来但项目已经不在本机列表时的统一兜底（文案与客户档案页一致）
var projectMissing = require('../../utils/project-missing.js');
var num = common.num;

// 空间精算录的是套内面积，报价按建筑面积计价
// 面积保留 1 位小数：套内 89.6㎡ 与 90㎡ 的报价差不少，不该被取整吞掉
function detailBuild(da) {
  var inner = 0;
  ['k', 'b', 'l', 'bal'].forEach(function (key) {
    inner += Number((da || {})[key]) || 0;
  });
  return { inner: Math.round(inner * 10) / 10, build: Math.round(inner * priceUtil.INNER_TO_BUILD * 10) / 10 };
}

// 输入期间保留原始文本（否则 "12." 会被 Number 吃掉小数点，等于只能输整数），
// 失焦再按位数取整并钳位；空串保留为空，交给计算前的校验提示。
function fixedNum(v, min, max, digits) {
  var s = String(v == null ? '' : v).trim();
  if (!s) return '';
  var p = Math.pow(10, digits);
  return Math.round(num(s, min, max) * p) / p;
}
function areaValue(v) { return fixedNum(v, 0, 1000, 1); }
function dimValue(v) { return fixedNum(v, 0, 1000, 2); }

// 主金额已经是这个数时，下面那行中值就是重复信息，不再渲染
function sameMoney(a, b) {
  var ma = String(a || "").match(/(\d+(?:\.\d+)?)\s*万/);
  var mb = String(b || "").match(/(\d+(?:\.\d+)?)\s*万/);
  return !!ma && !!mb && parseFloat(ma[1]) === parseFloat(mb[1]);
}

var WATER_POINTS = [
  { k: 'strong', label: '强电点位', unit: '点' },
  { k: 'weak', label: '弱电点位', unit: '点' },
  { k: 'pipe', label: '水路点位', unit: '点' }
];

function money2(n) {
  return Math.round((Number(n) || 0) * 100) / 100;
}

// 点位可能是 0.5 点（小数位极少），只保留一位且去掉 .0
function pointText(n) {
  return String(Math.round((Number(n) || 0) * 10) / 10);
}

// 报价卡合计：优先用上一次在卡里手改的值，没有再按量房记录汇总。
function buildMat(rooms, saved) {
  var P = matPrice.get();
  // 厨房门默认推拉(㎡)，可切平开(樘)；随 mat 一起持久化
  var kitchenDoor = saved && saved.mat && saved.mat.kitchenDoor === 'swing' ? 'swing' : 'slide';
  var base = demoUtil.matDefaults(rooms, kitchenDoor);
  // 有厨房时推拉门面积默认挂我方报价：不挂的话首屏确认项不会触发，厨房门会被静默漏掉
  var hasKitchen = (rooms || []).some(function (r) { return demoUtil.isKitchenRoom(r); });
  var sm = saved && saved.mat && typeof saved.mat === 'object' ? saved.mat : {};
  var sd = sm.doors && typeof sm.doors === 'object' ? sm.doors : {};
  var doors = demoUtil.DOOR_ORDER.map(function (k) {
    var d = sd[k] && typeof sd[k] === 'object' ? sd[k] : null;
    var b = base.doors[k] || { qty: 0, supply: 'a' };
    // 厨房有推拉门时先挂我方报价，首屏确认项才会出现；其他房间录了推拉门面积同样默认计价
    var defSupply = b.qty > 0 || (k === 'slide' && hasKitchen) ? 'b' : 'a';
    return {
      k: k,
      label: demoUtil.DOORS[k].label,
      unit: demoUtil.DOORS[k].unit,
      qty: d && d.qty != null ? String(d.qty) : (b.qty > 0 ? String(b.qty) : ''),
      price: d && parseFloat(d.price) > 0 ? String(d.price) : String(P.door[k]),
      // 无历史选择时：量房已带数量的门默认我方报价，全包才不至于漏计主材
      supply: d ? (d.supply === 'a' ? 'a' : 'b') : defSupply
    };
  });
  var sw = sm.win && typeof sm.win === 'object' ? sm.win : null;
  var win = {
    qty: sw && sw.qty != null ? String(sw.qty) : (base.win.qty > 0 ? String(base.win.qty) : ''),
    price: sw && parseFloat(sw.price) > 0 ? String(sw.price) : String(P.window),
    supply: sw ? (sw.supply === 'a' ? 'a' : 'b') : (base.win.qty > 0 ? 'b' : 'a')
  };
  var sdv = sm.dev && typeof sm.dev === 'object' ? sm.dev : {};
  var dev = Object.keys(demoUtil.DEVICES).sort(function (a, b) {
    return demoUtil.DEVICES[a].order - demoUtil.DEVICES[b].order;
  }).map(function (k) {
    var d = sdv[k] && typeof sdv[k] === 'object' ? sdv[k] : null;
    var b = base.dev[k] || { qty: 0, price: 0 };
    return {
      k: k,
      label: demoUtil.DEVICES[k].label,
      unit: demoUtil.DEVICES[k].unit,
      qty: d && d.qty != null ? String(d.qty) : (b.qty > 0 ? String(b.qty) : ''),
      price: d && parseFloat(d.price) > 0 ? String(d.price) : (b.price > 0 ? String(b.price) : String(P.dev[k])),
      // 设备不再有甲供开关：填了数量就是我方报价，单价默认取「我的 → 报价口径」
      supply: 'b'
    };
  });
  var swp = sm.water && typeof sm.water === 'object' ? sm.water : {};
  var water = WATER_POINTS.map(function (w) {
    var d = swp[w.k] && typeof swp[w.k] === 'object' ? swp[w.k] : null;
    return {
      k: w.k,
      label: w.label,
      unit: w.unit,
      qty: d && d.qty != null ? String(d.qty) : '',
      price: d && parseFloat(d.price) > 0 ? String(d.price) : String(P.water[w.k])
    };
  });
  return { doors: doors, win: win, dev: dev, water: water, kitchenDoor: kitchenDoor };
}

// 一行合计文案 + 卡头摘要；金额只在含报价时提示，避免把甲供数量当成钱。
function matView(mat, tiles) {
  var lines = [];
  var total = 0;
  // 瓷砖面积按量房做法统计，单价在服务端「全包主材明细」里，卡内只回显数量
  var tileText = (tiles || []).filter(function (t) {
    return t.qty > 0;
  }).map(function (t) {
    return t.label + ' ' + t.qty + t.unit + (t.on ? '' : '（本次不含）');
  }).join('、');
  if (tileText) lines.push({ k: 'tile', label: '瓷砖', text: tileText });
  // 只列我方报价项：业主自购不占报价卡版面，需要时在卡内点按钮加入。
  var doorText = (mat.doors || []).filter(function (d) {
    return d.supply === 'b' && (parseFloat(d.qty) || 0) > 0;
  }).map(function (d) {
    var q = parseFloat(d.qty) || 0;
    var p = parseFloat(d.price) || 0;
    if (p > 0) total += q * p;
    return d.label + ' ' + q + d.unit + (p > 0 ? '（' + p + '元/' + d.unit + '）' : '（待定价）');
  }).join('、');
  if (doorText) lines.push({ k: 'door', label: '门', text: doorText });
  var wq = parseFloat(mat.win.qty) || 0;
  var wp = parseFloat(mat.win.price) || 0;
  if (wq > 0 && mat.win.supply === 'b') {
    if (wp > 0) total += wq * wp;
    lines.push({
      k: 'win', label: '窗',
      text: wq + '㎡' + (wp > 0 ? '（' + wp + '元/㎡）' : '（待定价）')
    });
  }
  var devText = (mat.dev || []).filter(function (d) {
    return (parseFloat(d.qty) || 0) > 0;
  }).map(function (d) {
    var q = parseFloat(d.qty) || 0;
    var p = parseFloat(d.price) || 0;
    if (p > 0) total += q * p;
    return d.label + ' ' + q + d.unit + (p > 0 ? '（' + p + '元/' + d.unit + '）' : '（待定价）');
  }).join('、');
  if (devText) lines.push({ k: 'dev', label: '设备', text: devText });
  // 水电点位单独成段展示和录入，摘要里不再重复一行。
  // 点位不足起步价含点数时整段按起步价计，超出部分才按类别单价加收。
  var wquote = waterPrice.quote(mat.water || []);
  var waterTotal = wquote.total;
  var waterMeta;
  if (!wquote.hasPoints) {
    waterMeta = '未填点位 · 按户包干 ' + wquote.price + ' 元';
  } else if (wquote.extraPoints <= 0) {
    waterMeta = '共 ' + pointText(wquote.used) + ' 点 · 起步价 ' + wquote.price + ' 元（含 ' + wquote.points + ' 点）';
  } else if (wquote.unpricedExtra) {
    waterMeta = '共 ' + pointText(wquote.used) + ' 点 · 起步 ' + wquote.price + ' + 超出 ' + pointText(wquote.extraPoints) + ' 点（单价待确认）';
  } else {
    waterMeta = '共 ' + pointText(wquote.used) + ' 点 · 起步 ' + wquote.price + ' + 超出 ' + pointText(wquote.extraPoints) +
      ' 点 ' + wquote.extraAmount + ' 元 = ' + wquote.total + ' 元';
  }
  // 已登记≠已计价：摘要要同时给出「几类登记」和「几类真的我方报价」，
  // 否则全选业主自购时看着登记齐全、合计却是 0，用户看不出问题。
  var doorHasB = (mat.doors || []).some(function (d) { return (parseFloat(d.qty) || 0) > 0 && d.supply === 'b'; });
  var winHasB = (parseFloat(mat.win.qty) || 0) > 0 && mat.win.supply === 'b';
  var devHasB = (mat.dev || []).some(function (d) { return (parseFloat(d.qty) || 0) > 0; });
  var tileHasB = (tiles || []).some(function (t) { return t.qty > 0 && t.on; });
  var pricedLines = (doorHasB ? 1 : 0) + (winHasB ? 1 : 0) + (devHasB ? 1 : 0) + (tileHasB ? 1 : 0);
  // 业主自购项不占行但仍有数量，摘要里按「已登记」计数，避免全自购时显示未登记
  var doorAny = (mat.doors || []).some(function (d) { return (parseFloat(d.qty) || 0) > 0; });
  var winAny = wq > 0;
  var tileAny = (tiles || []).some(function (t) { return t.qty > 0; });
  var registered = (doorAny ? 1 : 0) + (winAny ? 1 : 0) + (devHasB ? 1 : 0) + (tileAny ? 1 : 0);
  var meta = registered ? registered + ' 类已登记 · 其中 ' + pricedLines + ' 类我方报价' : '未登记';
  return {
    lines: lines,
    meta: meta,
    total: Math.round(total),
    waterTotal: Math.round(waterTotal),
    waterMeta: waterMeta
  };
}

// 瓷砖行只读：面积跟着量房做法走，是否含在报价里由「全包含主材」chips 控制
function tileRows(rooms, ms) {
  var t = common.tileTotals(rooms);
  var sel = ms || {};
  var rows = [];
  if (t.wet > 0) {
    rows.push({ k: 'wet', label: '厨卫阳墙地砖', qty: t.wet, unit: '㎡', on: sel['厨房卫生间阳台墙地砖'] !== false });
  }
  if (t.dry > 0) {
    rows.push({ k: 'dry', label: '客卧地面地砖', qty: t.dry, unit: '㎡', on: sel['客厅卧室地面地砖'] !== false });
  }
  return rows;
}

// 一间量房记录 → 报价页展示/编辑用的一行。ri 指回项目里 rooms 的下标，
// 报价页改门窗橱柜时按它写回同一份数据。
function makeRecord(r, i, kitchenDoor) {
  var l = parseFloat(r.l) || 0, w = parseFloat(r.w) || 0;
  var h = parseFloat(r.hEff || r.h) || 0;
  var dimText = '';
  if (l > 0 && w > 0) {
    dimText = '长 ' + l + ' × 宽 ' + w + (h > 0 ? ' × 高 ' + h : '') + ' m';
  }
  // 记录卡与拆除/计价同源：墙面用 dimsOf 口径（湿区周长×2.4、干区地面×3），
  // 不再拿实测层高算出一个和报价对不上的墙面面积
  var dims = demoUtil.dimsOf(r);
  var floor = dims.floor > 0 ? dims.floor : (parseFloat(r.floorArea) || 0);
  var wall = dims.wall;
  floor = Math.round(floor * 10) / 10;
  var issues = Array.isArray(r.issues) ? r.issues : [];
  var demo = demoUtil.selected(r);
  var reps = demoUtil.replacements(r, kitchenDoor);
  var dev = demoUtil.deviceRows(r);
  var repRows = demoUtil.repRows(r, kitchenDoor);
  var finSt = demoUtil.finishState(r);
  var finLb = demoUtil.finishLabels(finSt);
  var finishes = [];
  if (demoUtil.isFinishV2(r)) {
    // 新口径：地面/墙面都写清楚，避免「没选」被误读成漏项
    if (finLb.floor) finishes.push(finLb.floor);
    if (finLb.wall) finishes.push(finLb.wall);
  } else {
    // 老房间只交代偏离默认的做法；读生效值而不是原始字段，
    // 否则换过房间类型后失效的「木地板/壁布」还会写在现场记录里
    if (finSt.floor === 'wood') finishes.push('地面木地板');
    else if (finSt.floor === 'none') finishes.push('地面不动');
    if (finSt.wall === 'wallcloth') finishes.push('墙面壁布');
    else if (finSt.wall === 'none') finishes.push('墙面不动');
  }
  // 砖缝口径：新口径把填缝/美缝写出来；老房间只在显式改美缝时提示
  var jointLb = demoUtil.jointLabel(r);
  if (jointLb && (demoUtil.isFinishV2(r) || jointLb === '美缝')) finishes.push(jointLb);
  // 局部修补以前默认就有，现在勾选才出，报价页要跟量房摘要同一口径
  if (r.wallRepair && demoUtil.supportsRepair(r)) finishes.push('墙面局部修补');
  var photos = Array.isArray(r.photos) ? r.photos.length : 0;
  var winText = (Array.isArray(r.windows) ? r.windows : []).map(function (x, wi) {
    var ww = parseFloat(x.w) || 0, wh = parseFloat(x.h) || 0;
    var area = ww > 0 && wh > 0 ? Math.round(ww * wh * 10) / 10 : 0;
    return '窗 ' + (wi + 1) + ' ' + (x.w || '?') + '×' + (x.h || '?') + 'm' + (area > 0 ? ' ' + area + '㎡' : '');
  }).join('、');
  return {
    key: 'r' + i,
    ri: i,
    name: r.name || '未命名',
    dimText: dimText,
    areaText: floor > 0
      ? '地面 ' + floor + '㎡' + (wall > 0 ? ' · 墙面 ' + wall + '㎡' : '')
      : '尺寸未填，按总建面计价',
    issuesText: issues.join('、'),
    demoText: demo.map(function (x) { return x.label + ' ' + x.qty + x.unit; }).join('、'),
    finishText: finishes.join(' · '),
    winText: winText,
    repText: reps.map(function (x) {
      return x.label + ' ' + x.qty + x.unit + (x.supply === 'a' ? '（业主自购）' : '');
    }).join('、'),
    // 编辑态只给已选中的更换项；不选＝业主自购，不占屏也不进报价
    repRows: repRows.filter(function (x) { return x.on; }),
    repChips: demoUtil.repChipView(repRows),
    // 拆除清单：编辑态给 chips + 数量行，写回 room.demo 与量房页同源
    demoChips: demoUtil.demoChipView(r).chips,
    demoRows: demoUtil.demoChipView(r).rows,
    // 设备清单：收起时一行摘要，编辑态给 chips + 数量行
    devChips: dev.chips,
    devRows: dev.rows,
    deviceText: demoUtil.deviceText(r),
    note: r.note || '',
    photoText: photos ? '现场照片 ' + photos + ' 张' : ''
  };
}

// 全包主材可选项：与服务端 mp_main_material_plan 默认清单同名，未选=报价不含。
// 美缝已归到砖缝处理施工项，不在这里。
var MAIN_SEL = [
  { name: '厨房卫生间阳台墙地砖', label: '厨卫阳墙地砖' },
  { name: '客厅卧室地面地砖', label: '客卧地面地砖' },
  { name: '开关插座', label: '开关插座' }
];

function whDemoView(dm, split) {
  var keys = Object.keys(demoUtil.PARTS).sort(function (a, b) {
    return demoUtil.PARTS[a].order - demoUtil.PARTS[b].order;
  });
  return {
    chips: keys.map(function (k) {
      return { k: k, label: demoUtil.PARTS[k].label, on: !!(dm[k] && dm[k].on) };
    }),
    rows: keys.filter(function (k) { return dm[k] && dm[k].on; }).map(function (k) {
      var parts = split && split[k];
      return {
        k: k,
        label: demoUtil.PARTS[k].label,
        unit: demoUtil.PARTS[k].unit,
        // 输入框里正在敲的原文优先，否则每敲一位都会被 Number 改回去
        qty: typeof dm[k].raw === 'string' ? dm[k].raw : dm[k].qty,
        manual: !!dm[k].manual,
        // 聚合数量旁边给出逐间来源，师傅能自己验算总数
        detail: parts && parts.length ? parts.map(function (p) {
          return p.name + ' ' + (Math.round(p.qty * 100) / 100);
        }).join(' + ') : ''
      };
    })
  };
}

function mainSelView(ms) {
  return MAIN_SEL.map(function (m) {
    return { name: m.name, label: m.label, on: (ms || {})[m.name] !== false };
  });
}

function roomsMeta(rooms, kitchenDoor) {
  var sumFloor = 0, issues = 0, demos = 0, reps = 0, devs = 0;
  (rooms || []).forEach(function (r) {
    if (!r) return;
    var l = parseFloat(r.l) || 0, w = parseFloat(r.w) || 0;
    sumFloor += l > 0 && w > 0 ? l * w : (parseFloat(r.floorArea) || 0);
    issues += Array.isArray(r.issues) ? r.issues.length : 0;
    demos += demoUtil.selected(r).length;
    reps += demoUtil.replacements(r, kitchenDoor).length;
    devs += demoUtil.deviceItems(r).length;
  });
  var meta = [];
  if ((rooms || []).length) meta.push(rooms.length + '间');
  if (sumFloor > 0) meta.push((Math.round(sumFloor * 10) / 10) + '㎡');
  if (issues) meta.push('问题' + issues);
  if (demos) meta.push('拆改' + demos);
  if (reps) meta.push('更换' + reps);
  if (devs) meta.push('设备' + devs);
  return meta.join(' · ');
}

Page({
  data: {
    scope: "whole", whHouse: "old", whMode: "full", whGrade: "mid", whInput: "build",
    whArea: 80, bathCount: 1, whWater: true,
    lcMode: "full", lcGrade: "mid", lcDemo: true, lcWater: true, lcSpaces: {}, activeSpaces: [],
    spaces: [],
    dims: {}, detailAreas: {},
    // 面积来源：areaFromMeasure=当前生效口径；areaSourceChoice=用户显式选择(null/manual/measure)
    areaFromMeasure: false, areaSourceChoice: null, hasMeasure: false, measureInner: 0, measureBuild: 0,
    // 量房数据已生效：范围/面积/拆除/记录都是现场已填过的，表单可收起来
    measureReady: false, whDemoEdit: false,
    showResult: false, summary: "", resultLabel: "", mainLabel: "", mainRange: "", fullRange: "", resultMid: "",
    halfRange: "", subLabel: "半包参考（人工+辅材）", subRange: "", isFullMode: true,
    sourceTip: "", quoteSource: "", detailRows: [], exportH: 600,
    quoteKind: "", calcGrade: "", calcIsFull: true, calcFactor: 1, calcAligned: false, calcOld: false, calcVer: 0, priceVersion: priceUtil.PRICE_VERSION,
    hasCabinet: false,
    hasSupplied: false, suppliedText: "",
    hasPending: false, pendingText: "",
    // 保修、付款方式、税金口径由公司在报价单模板里填，留空则费用说明不出现该行
    warranty: "", payment: "", tax: "",
    mainGroupTitle: "主材（全包含）",
    showDetail: false,
    pid: "",
    // 项目不存在兜底：nfFresh 非空才显示「按新客户重新填」
    notFound: false, nfPid: '', nfText: '', nfFresh: '',
    archiveState: "",
    // 量房记录：报价只吃掉尺寸/拆改/做法/更换，问题与备注要能回看
    // 量房记录默认折叠，避免把表单首页撑得过长
    records: [], hasRecords: false, recordsOpen: false, recordMeta: "",
    // 旧房项目级自选拆除 + 全包主材自选（v5 入参）
    // whDemo 始终按量房记录现算；whDemoOverride 只记师傅手改过的那几项
    whDemo: {}, whDemoOverride: {}, whDemoChips: [], whDemoRows: [], whDemoMissingText: '',
    mainSel: {}, mainSelChips: [], serverCalcVer: 0, calcVerTip: "",
    // 现场数据可在这里再确认：门/窗/橱柜/洁具改动写回项目量房数据
    recEdit: false, recDirty: false,
    // 主材与设备：项目级合计，门分木门/平开门/推拉门，窗按总面积，设备与水电点位同卡录入
    setup: { switchBrand: '', switchCount: '', switchPrice: '', windowPrice: '', fixturePrice: '', switchSupply: 'b' },
    mat: { doors: [], win: {}, dev: [], water: [] },
    matEdit: false, matTouched: false, matLines: [], matMeta: '', matTotal: 0, matFocus: false,
    matDoorsOn: [], matDoorsOff: [], matWinOn: false, matDevOn: [], matDevOff: [], matSwitchOn: true,
    matTiles: [], matWaterTotal: 0, matWaterMeta: ''
  },

  onLoad(opt) {
    if (getApp().guardOwnerPage()) return;
    if (projectMissing.check(this, opt, '也可以按新客户重新填')) return;
    // 项目制：从量房/项目进入时携带项目ID
    if (opt && opt.pid) this.setData({ pid: opt.pid });
    this._plan = localPlan.getPlan();
    // 开关面板单价先按「报价口径」的默认值，项目里存过价的由 loadRecords 覆盖
    this.setData({ 'setup.switchPrice': String(matPrice.get().switch) });
    this.setData({ spaces: this.spaceChips() });
    // 已有草稿或跨页带来的面积才算「有输入」，否则按项目量房数据回填
    var restored = false;
    var draftWater = null;
    try {
      var s = wx.getStorageSync("quote-state");
      // 草稿按项目隔离；只认新版草稿，避免旧版默认 80㎡ 盖掉项目量房数据
      if (s && s.draftV === 2 && (s.pid || '') === (this.data.pid || '')) {
        if (s.lcSpaces) {
          // 旧版本多选绑定错误，草稿里可能留下 undefined 键，读回时清掉
          delete s.lcSpaces['undefined'];
          var P0 = this.plan();
          s.activeSpaces = LOCAL_ORDER.filter(function (k) { return s.lcSpaces[k]; })
            .map(function (k) { return { k: k, label: P0[k].label, dim: P0[k].dim, unit: P0[k].unit, tip: P0[k].tip, main: P0[k].main }; });
        }
        if (typeof s.lcDemo !== "boolean") s.lcDemo = true;
        if (typeof s.lcWater !== "boolean") s.lcWater = true;
        // 面积生效口径每次按量房记录重算，草稿只留用户的显式选择
        delete s.areaFromMeasure;
        if (s.areaSourceChoice !== 'manual' && s.areaSourceChoice !== 'measure') delete s.areaSourceChoice;
        // 项目级拆除/主材自选：只回读结构合法的对象，其余交给 loadRecords 按量房重算
        // 旧草稿的 whDemo/whDemoTouched 是冻结快照，丢弃后按量房记录重新聚合
        delete s.whDemo;
        delete s.whDemoTouched;
        if (!s.whDemoOverride || typeof s.whDemoOverride !== 'object') delete s.whDemoOverride;
        if (!s.mainSel || typeof s.mainSel !== 'object') delete s.mainSel;
        if (Array.isArray(s.matWater)) draftWater = s.matWater;
        // 旧草稿可能没选范围：补默认值，但不当作有效草稿，仍让项目量房数据优先
        restored = !!s.scope;
        if (!s.scope) s.scope = 'whole';
        this.setData(s);
      }
    } catch (e) {}
    // 从量房页带来面积（口径：按空间精算模式）
    if (opt && opt.from === 'measure') {
      var pid = (opt && opt.pid) || '';
      var detail = getApp().takeHandoff('measureDetail', pid);
      var measuredArea = getApp().takeHandoff('measureArea', pid);
      if (common.hasArea(detail)) {
        restored = true;
        this._measureRooms = Array.isArray(detail.rooms) ? detail.rooms : null;
        this._demoRooms = common.demoPlanRooms(detail.rooms || []);
        this.setData({
          scope: 'whole', whHouse: 'old', whInput: 'detail',
          whArea: detailBuild(detail).build,
          detailAreas: { k: detail.k || '', b: detail.b || '', l: detail.l || '', bal: detail.bal || '' },
          bathCount: Math.max(1, detail.bathCount || Math.round((detail.b || 0) / 8))
        });
        wx.showToast({ title: '已带入量房各空间面积', icon: 'none' });
      } else if (measuredArea > 0) {
        restored = true;
        // 量房汇总给的是套内地面面积，报价按建筑面积算，换算后再填
        var buildArea = Math.round(measuredArea * priceUtil.INNER_TO_BUILD * 10) / 10;
        this.setData({ scope: 'whole', whHouse: 'old', whInput: 'build', whArea: buildArea });
        wx.showToast({ title: '已按量房面积换算建面约' + buildArea + '㎡', icon: 'none' });
      }
    }
    // 从材料页带回当前材料测算的面积
    if (opt && opt.from === 'material') {
      var mpid = (opt && opt.pid) || '';
      var mDetail = getApp().takeHandoff('quoteDetailAreas', mpid);
      var mArea = getApp().takeHandoff('quoteArea', mpid);
      if (common.hasArea(mDetail)) {
        restored = true;
        this.setData({
          scope: 'whole', whHouse: 'old', whInput: 'detail',
          whArea: detailBuild(mDetail).build,
          detailAreas: { k: mDetail.k || '', b: mDetail.b || '', l: mDetail.l || '', bal: mDetail.bal || '' },
          bathCount: Math.max(1, Math.round((mDetail.b || 0) / 8))
        });
      } else if (mArea > 0) {
        restored = true;
        this.setData({ scope: 'whole', whHouse: 'old', whInput: 'build', whArea: Math.round(mArea * 10) / 10 });
      }
    }
    // 首页/项目直接进入时没有草稿和跨页数据：按项目量房数据回填，避免用默认 80㎡ 计价
    if (this.data.pid && !restored) {
      this.prefillFromProject();
    }
    // 无项目时也要有门窗/设备的默认行与水电点位行，局部翻新可先填点位
    if (!this.data.pid) {
      var m0 = buildMat([], null);
      (draftWater || []).forEach(function (w) {
        var t = m0.water.filter(function (x) { return x.k === w.k; })[0];
        if (!t) return;
        if (w.qty != null) t.qty = String(w.qty);
        if (w.price != null) t.price = String(w.price);
      });
      this.setData({ mat: m0 });
      this.refreshMatView();
    }
  },

  onShow() {
    if (this.data.notFound) return;
    // 单价可能在「报价口径」里改过，回到报价页时重新读一次
    this._plan = localPlan.getPlan();
    // 商务条款在「报价单模板」里填，改完回来费用说明要跟着变
    var terms = quoteTpl.get();
    this.setData({
      warranty: quoteTpl.warranty(terms),
      payment: String(terms.payment || '').trim(),
      tax: quoteTpl.tax(terms)
    });
    if (this.data.pid) this.loadRecords();
    // 结果页还挂着时去改了量房或口径单价，回来必须提示金额已过时：
    // 结果页与表单页互斥渲染，用户看不到「数字已经不对了」，错报价就这么递到客户手上。
    if (this.data.showResult && this._calcSig && this.calcSignature() !== this._calcSig) {
      this.setData({ recDirty: true });
    }
  },

  // 兜底页出口：回上一页；或丢掉脏 pid，把报价页当独立计算器重新开一次
  nfBack() { projectMissing.back(); },
  nfStartFresh() { projectMissing.freshStart(this); },

  plan() {
    if (!this._plan) this._plan = localPlan.getPlan();
    return this._plan;
  },

  spaceChips() {
    var P = this.plan();
    return LOCAL_ORDER.map(function (k) { return { k: k, label: P[k].label }; });
  },

  // 无跨页数据时，用当前项目已存的房间面积回填
  prefillFromProject(quiet) {
    var p = getApp().getProject(this.data.pid);
    if (!p) return false;
    var kd = p.quoteSetup && p.quoteSetup.mat && p.quoteSetup.mat.kitchenDoor === 'swing' ? 'swing' : 'slide';
    var da = common.fromRooms(p.rooms, kd);
    if (common.hasArea(da)) {
      this._measureRooms = Array.isArray(da.rooms) && da.rooms.length ? da.rooms : null;
      this._demoRooms = common.demoPlanRooms(p.rooms);
      this.setData({
        scope: 'whole', whHouse: 'old', whInput: 'detail',
        whArea: detailBuild(da).build,
        detailAreas: { k: da.k || '', b: da.b || '', l: da.l || '', bal: da.bal || '' },
        bathCount: Math.max(1, da.bathCount || Math.round(da.b / 8))
      });
      if (!quiet) wx.showToast({ title: '已按项目量房面积回填', icon: 'none' });
      return true;
    }
    var sum = parseFloat(p.sumFloor) || 0;
    if (sum > 0) {
      // sumFloor 是套内地面面积，需换成建筑面积再报价
      var buildArea = Math.round(sum * priceUtil.INNER_TO_BUILD);
      this.setData({ scope: 'whole', whHouse: 'old', whInput: 'build', whArea: buildArea });
      if (!quiet) wx.showToast({ title: '已按项目量房面积换算建面约' + buildArea + '㎡', icon: 'none' });
      return true;
    }
    return false;
  },
  // 量房记录回显：现场量了什么、哪些进了报价、哪些只是施工备注。
  loadRecords() {
    var p = getApp().getProject(this.data.pid);
    var rooms = p && Array.isArray(p.rooms) ? p.rooms : [];
    var saved = p && p.quoteSetup && typeof p.quoteSetup === 'object' ? p.quoteSetup : {};
    // 厨房门模式决定逐间门行是否出现，记录回显与 payload 要同口径
    var kd = saved.mat && saved.mat.kitchenDoor === 'swing' ? 'swing' : 'slide';
    var records = [];
    rooms.forEach(function (r, i) {
      if (!r) return;
      // 老房间遗留的「业主自购」标记清理一次，门/窗才按口径默认我方报价
      demoUtil.migrateRepSupply(r);
      records.push(makeRecord(r, i, kd));
    });
    // 开关插座有两个入口（主材自选 chips / 主材卡的是否我方报价），老数据可能只改过一处。
    // 任一处排除就按业主自购，并把两处对齐，否则卡上写着自购、报价里仍计整套主材。
    var ms = Object.assign({}, this.data.mainSel);
    var switchOff = saved.switchSupply === 'a' || ms['开关插座'] === false;
    ms['开关插座'] = !switchOff;
    var setup = {
      switchBrand: saved.switchBrand || '',
      switchCount: Number(saved.switchCount) > 0 ? String(saved.switchCount) : '',
      switchPrice: parseFloat(saved.switchPrice) > 0 ? String(saved.switchPrice) : String(matPrice.get().switch),
      windowPrice: saved.windowPrice == null ? '' : String(saved.windowPrice),
      fixturePrice: saved.fixturePrice == null ? '' : String(saved.fixturePrice),
      switchSupply: switchOff ? 'a' : 'b'
    };
    var mat = buildMat(rooms, saved);
    var tiles = tileRows(rooms, ms);
    var mv = matView(mat, tiles);
    // 量房面积快照：有记录时面积口径默认来自量房，避免和逐间记录脱钩
    var da = common.fromRooms(rooms, kd);
    // 逐间 payload 也从项目最新记录重建：草稿恢复会跳过 prefillFromProject，
    // 只靠 onLoad 赋值会让第二次进入时 rooms 为空、拆改/做法整包丢失
    this._measureRooms = common.hasArea(da) && Array.isArray(da.rooms) && da.rooms.length ? da.rooms : null;
    // 拆除单独成包：跟着现场记录走，不受面积口径和长宽是否填写影响
    this._demoRooms = common.demoPlanRooms(rooms);
    var snap = null;
    if (common.hasArea(da)) {
      var mb = detailBuild(da);
      snap = {
        detailAreas: { k: da.k || '', b: da.b || '', l: da.l || '', bal: da.bal || '' },
        whArea: mb.build,
        bathCount: Math.max(1, da.bathCount || Math.round((da.b || 0) / 8))
      };
      this._measureSnap = snap;
    } else {
      this._measureSnap = null;
    }
    // 项目级自选拆除：每次加载都按量房逐间 demo 现算，师傅手改的项用
    // whDemoOverride 覆盖。以前整卡冻结在草稿里，量房补了阳台也不再加数量。
    var pd = demoUtil.projectDemo(rooms);
    this._whDemoBase = pd.items;
    this._whDemoSplit = pd.split;
    this.data.whDemo = demoUtil.applyDemoOverride(pd.items, this.data.whDemoOverride);
    var missing = demoUtil.demoMissing(rooms);
    var wd = whDemoView(this.data.whDemo, this._whDemoSplit);
    // 逐间面积 + 记录齐全才算量房数据可用；只换算建面的项目入口不收起表单
    var measureReady = !!snap && records.length > 0;
    this.setData({
      records: records,
      hasRecords: records.length > 0,
      measureReady: measureReady,
      recordMeta: roomsMeta(rooms, kd),
      hasMeasure: !!snap,
      measureInner: snap ? detailBuild(da).inner : 0,
      measureBuild: snap ? snap.whArea : 0,
      whDemoChips: wd.chips,
      whDemoRows: wd.rows,
      whDemoMissingText: missing.length
        ? '有尺寸但没勾拆除项：' + missing.join('、') + '。墙砖/地砖会少算，可在量房记录里补勾。'
        : '',
      mainSel: ms,
      mainSelChips: mainSelView(ms),
      setup: setup,
      mat: mat,
      matTouched: !!(saved && saved.matEdited),
      matTiles: tiles,
      matLines: mv.lines,
      matMeta: mv.meta,
      matTotal: mv.total,
      matWaterTotal: mv.waterTotal,
      matWaterMeta: mv.waterMeta
    });
    // 主材卡分区视图（我方报价行 / 可加入的业主自购项）
    this.refreshMatView();
    // 有量房记录且用户没显式选手动时锁定量房口径；显式选过手动的尊重用户选择
    if (snap) {
      if (this.data.areaSourceChoice !== 'manual') {
        this.setData({
          areaFromMeasure: true, whInput: 'detail',
          detailAreas: snap.detailAreas, whArea: snap.whArea
        });
      } else {
        this.setData({ areaFromMeasure: false });
      }
    } else {
      this.setData({ areaFromMeasure: false });
    }
  },

  toggleRecords() {
    this.setData({ recordsOpen: !this.data.recordsOpen });
  },

  // 项目级自选拆除：量房已带出时先收起 chip，点「调整拆除项」再展开
  toggleWhDemoEdit() {
    wx.vibrateShort({ type: 'light' });
    this.setData({ whDemoEdit: !this.data.whDemoEdit });
  },

  // 按「量房聚合 + 手改覆盖」重建拆除卡，手改项只影响自己一行
  refreshWhDemo() {
    var dm = demoUtil.applyDemoOverride(this._whDemoBase || {}, this.data.whDemoOverride || {});
    var v = whDemoView(dm, this._whDemoSplit);
    this.setData({ whDemo: dm, whDemoChips: v.chips, whDemoRows: v.rows });
  },

  // 项目级自选拆除：勾选时按量房面积带出初始数量，取消则移除；
  // 有手改才发 demo_plan，没改的项目继续吃逐间记录
  toggleWhDemo(e) {
    wx.vibrateShort({ type: 'light' });
    var k = e.currentTarget.dataset.k;
    if (!demoUtil.PARTS[k]) return;
    var base = (this._whDemoBase || {})[k];
    var cur = this.data.whDemo[k];
    var ov = Object.assign({}, this.data.whDemoOverride);
    if (cur && cur.on) {
      // 量房带出的项取消勾选才需要记一条 off；本来没有的项直接删掉覆盖
      if (base) ov[k] = { on: false };
      else delete ov[k];
    } else if (base) {
      // 之前手改关掉的项，重新勾选=回到量房口径
      delete ov[k];
    } else {
      ov[k] = { on: true, qty: demoUtil.suggestQty(k, this.data.detailAreas, this.data.whInput === 'detail') };
    }
    this.setData({ whDemoOverride: ov, whDemoEdit: true });
    this.refreshWhDemo();
    this.scheduleDraft();
  },

  onWhDemoQty(e) {
    var k = e.currentTarget.dataset.k;
    if (!demoUtil.PARTS[k]) return;
    if (!this.data.whDemo[k]) return;
    // 保留原文，12.5㎡ 拆除量不该被 Number 抹成整数；计算处统一 parseFloat
    var raw = String(e.detail.value == null ? '' : e.detail.value);
    var q = parseFloat(raw);
    var ov = Object.assign({}, this.data.whDemoOverride);
    var base = (this._whDemoBase || {})[k];
    if (raw === '' || !isFinite(q) || q < 0) {
      // 清空=回到量房自动量，而不是记一个 0
      delete ov[k];
    } else {
      q = Math.min(q, 100000);
      if (base && Math.abs(base.qty - q) < 0.001) delete ov[k];
      else ov[k] = { on: true, qty: q, raw: raw };
    }
    this.setData({ whDemoOverride: ov, whDemoEdit: true });
    this.refreshWhDemo();
    this.scheduleDraft();
  },

  // 恢复单项：丢掉手改，回到量房逐间合计
  resetWhDemo(e) {
    wx.vibrateShort({ type: 'light' });
    var k = e.currentTarget.dataset.k;
    var ov = Object.assign({}, this.data.whDemoOverride);
    delete ov[k];
    this.setData({ whDemoOverride: ov });
    this.refreshWhDemo();
    this.scheduleDraft();
  },

  // 全包主材自选：默认全含，取消勾选=报价不含该项（发 main_exclude）
  toggleMainSel(e) {
    wx.vibrateShort({ type: 'light' });
    var name = e.currentTarget.dataset.name;
    var ms = Object.assign({}, this.data.mainSel);
    ms[name] = ms[name] === false ? true : false;
    var p = this.data.pid ? getApp().getProject(this.data.pid) : null;
    var rooms = p && Array.isArray(p.rooms) ? p.rooms : [];
    var patch = {
      mainSel: ms,
      mainSelChips: mainSelView(ms),
      matTiles: tileRows(rooms, ms)
    };
    // 开关插座与主材卡的「是否我方报价」是同一个开关，取消勾选即业主自购
    if (name === '开关插座') patch['setup.switchSupply'] = ms[name] === false ? 'a' : 'b';
    this.setData(patch);
    if (name === '开关插座') this.scheduleSetupSave();
    this.refreshMatView();
    this.scheduleDraft();
  },

  toggleRecEdit() {
    wx.vibrateShort({ type: 'light' });
    var on = !this.data.recEdit;
    // 点「编辑」时顺手展开，别让用户对着折叠条找输入框
    this.setData({ recEdit: on, recordsOpen: on ? true : this.data.recordsOpen });
  },

  // 报价页改一项现场数据：直接写回项目里的同一间房，量房页/导出读的也是这份。
  // 必须用 recRoom 拿到的那份项目对象落盘——getProject 每次返回存储副本，
  // 重新取一份会把刚改的门窗数量丢掉。
  afterRecChange(p, ri) {
    if (!p) p = getApp().getProject(this.data.pid);
    var r = p && Array.isArray(p.rooms) ? p.rooms[ri] : null;
    if (!r) return;
    var kd = (this.data.mat || {}).kitchenDoor || 'slide';
    // 逐扇尺寸要把合计写回 winQty，必须赶在落盘前，否则报价带着旧窗面积
    demoUtil.repRows(r, kd);
    r.updatedAt = Date.now();
    demoUtil.syncSummary(r, kd);
    if (!getApp().saveProject(p)) {
      // 没落库就当场说，并停在这里：否则页面按新数显示，退出重进又变回去，师傅以为存上了
      wx.showToast({ title: '保存失败，请重试', icon: 'none' });
      return false;
    }
    // 重新估算用的是逐间工程量，改完必须同步到 _measureRooms
    var da = common.fromRooms(p.rooms, kd);
    if (common.hasArea(da)) {
      this._measureRooms = Array.isArray(da.rooms) && da.rooms.length ? da.rooms : null;
    }
    this._demoRooms = common.demoPlanRooms(p.rooms);
    var records = this.data.records.slice();
    for (var i = 0; i < records.length; i++) {
      if (records[i].key === 'r' + ri) { records[i] = makeRecord(r, ri, kd); break; }
    }
    this.setData({
      records: records,
      recordMeta: roomsMeta(p.rooms, kd),
      recDirty: true
    });
  },

  recRoom(e) {
    var ri = parseInt(e.currentTarget.dataset.ri, 10);
    var p = getApp().getProject(this.data.pid);
    var r = p && Array.isArray(p.rooms) ? p.rooms[ri] : null;
    return r ? { p: p, r: r, ri: ri } : null;
  },

  // 更换项芯片：不选＝不用管（业主自购）；选中才展开数量与窗尺寸
  toggleRecRep(e) {
    var t = this.recRoom(e);
    if (!t) return;
    var k = e.currentTarget.dataset.k;
    if (!demoUtil.REP_FIELDS[k]) return;
    demoUtil.setRepOn(t.r, k, !demoUtil.repOnOf(t.r, k));
    this.afterRecChange(t.p, t.ri);
  },

  // 门每间最多 1 樘：开关只决定换不换
  toggleRecDoor(e) {
    var t = this.recRoom(e);
    if (!t) return;
    var on = (parseFloat(t.r.doorQty) || 0) > 0;
    t.r.doorQty = on ? '' : '1';
    // 关→开清掉上次关闭写的自购标记，否则同一开关两次打开默认口径不一样
    if (!on) delete t.r.doorSupply;
    this.afterRecChange(t.p, t.ri);
  },

  addRecWindow(e) {
    var t = this.recRoom(e);
    if (!t) return;
    t.r.windows = Array.isArray(t.r.windows) ? t.r.windows : [];
    if (t.r.windows.length >= 30) {
      wx.showToast({ title: '每间最多 30 扇窗', icon: 'none' });
      return;
    }
    t.r.windows.push({ w: '', h: '' });
    // 补录尺寸后以逐扇汇总为准，旧的整间面积作废，避免重复计
    t.r.winQty = '';
    this.afterRecChange(t.p, t.ri);
  },

  onRecWinDim(e) {
    var t = this.recRoom(e);
    if (!t) return;
    var wi = parseInt(e.currentTarget.dataset.i, 10);
    var f = e.currentTarget.dataset.f === 'h' ? 'h' : 'w';
    if (!t.r.windows || !t.r.windows[wi]) return;
    var raw = String(e.detail.value == null ? '' : e.detail.value);
    var max = f === 'w' ? 20 : 10;
    // 与量房页同口径：0 → 0. → 0.8 的中间态不能清空，否则小于 1m 的窗录不进去
    if (raw !== '' && !/^\d*\.?\d*$/.test(raw)) raw = '';
    else if (parseFloat(raw) > max) raw = String(max);
    t.r.windows[wi][f] = raw;
    this.afterRecChange(t.p, t.ri);
  },

  delRecWindow(e) {
    var t = this.recRoom(e);
    if (!t) return;
    var wi = parseInt(e.currentTarget.dataset.i, 10);
    if (!t.r.windows || !t.r.windows[wi]) return;
    t.r.windows.splice(wi, 1);
    if (!t.r.windows.length) t.r.winQty = '';
    this.afterRecChange(t.p, t.ri);
  },

  onRecRepQty(e) {
    var t = this.recRoom(e);
    if (!t) return;
    var k = e.currentTarget.dataset.k;
    var f = demoUtil.REP_FIELDS[k];
    if (!f) return;
    var raw = String(e.detail.value == null ? '' : e.detail.value);
    var v = parseFloat(raw);
    var max = k === 'window' ? 200 : (k === 'cabinet' ? 60 : 30);
    if (!isFinite(v) || v < 0) raw = '';
    else if (v > max) raw = String(max);
    t.r[f[0]] = raw;
    this.afterRecChange(t.p, t.ri);
  },

  // 设备清单：chip 记 1 件/清空（即我方报价），数量与单价直接写回 room.devices
  toggleRecDevice(e) {
    var t = this.recRoom(e);
    if (!t) return;
    var k = e.currentTarget.dataset.k;
    if (!demoUtil.DEVICES[k]) return;
    var cur = demoUtil.deviceItems(t.r).filter(function (x) { return x.k === k; })[0];
    demoUtil.setDevice(t.r, k, 'qty', cur ? '' : '1');
    this.afterRecChange(t.p, t.ri);
  },

  onRecDevQty(e) {
    var t = this.recRoom(e);
    if (!t) return;
    demoUtil.setDevice(t.r, e.currentTarget.dataset.k, 'qty', e.detail.value);
    this.afterRecChange(t.p, t.ri);
  },

  // 拆除清单：chip 勾上按尺寸带出数量、再点一次整项移除，与量房页同一份数据
  toggleRecDemo(e) {
    var t = this.recRoom(e);
    if (!t) return;
    var k = e.currentTarget.dataset.k;
    if (!demoUtil.PARTS[k]) return;
    demoUtil.toggle(t.r, k);
    this.afterRecChange(t.p, t.ri);
  },

  // 手改数量：toggle 只认勾选语义，写数量必须走 normalize，否则整项被删掉
  onRecDemoQty(e) {
    var t = this.recRoom(e);
    if (!t) return;
    var k = e.currentTarget.dataset.k;
    if (!demoUtil.PARTS[k]) return;
    var dm = demoUtil.normalize(t.r);
    if (!dm[k]) return;
    var raw = String(e.detail.value == null ? '' : e.detail.value);
    var v = parseFloat(raw);
    if (!isFinite(v) || v < 0) v = 0;
    if (v > 9999) v = 9999;
    dm[k] = { on: true, qty: Math.round(v * 10) / 10, auto: false, raw: raw };
    t.r.demo = dm;
    this.afterRecChange(t.p, t.ri);
  },

  // 开关面板与窗/洁具单价：直接写回项目，估算时随 payload 发给服务端。
  // 数量/单价留空表示沿用服务端价目，不覆盖。
  onSetupText(e) {
    var f = e.currentTarget.dataset.f;
    if (!f) return;
    var s = Object.assign({}, this.data.setup || {});
    s[f] = String(e.detail.value == null ? '' : e.detail.value).slice(0, 12);
    this.setData({ setup: s });
    this.scheduleSetupSave();
  },

  onSetupNum(e) {
    var f = e.currentTarget.dataset.f;
    if (!f) return;
    var max = { switchCount: 200, switchPrice: 500, windowPrice: 3000, fixturePrice: 50000 }[f] || 100000;
    var raw = String(e.detail.value == null ? '' : e.detail.value);
    var v = parseFloat(raw);
    if (!isFinite(v) || v < 0) raw = '';
    else if (v > max) raw = String(max);
    var s = Object.assign({}, this.data.setup || {});
    s[f] = raw;
    this.setData({ setup: s });
    this.scheduleSetupSave();
  },

  scheduleSetupSave() {
    if (this._setupTimer) clearTimeout(this._setupTimer);
    var that = this;
    this._setupTimer = setTimeout(function () { that.saveSetup(); }, 500);
  },

  saveSetup() {
    if (this._setupTimer) { clearTimeout(this._setupTimer); this._setupTimer = null; }
    if (!this.data.pid) return;
    var p = getApp().getProject(this.data.pid);
    if (!p) return;
    var s = this.data.setup || {};
    var m = this.data.mat || {};
    var mat = {
      doors: {},
      win: { qty: Number(m.win && m.win.qty) || 0, price: Number(m.win && m.win.price) || 0, supply: m.win && m.win.supply === 'a' ? 'a' : 'b' },
      dev: {},
      water: {}
    };
    (m.doors || []).forEach(function (d) {
      mat.doors[d.k] = { qty: Number(d.qty) || 0, price: Number(d.price) || 0, supply: d.supply === 'a' ? 'a' : 'b' };
    });
    (m.dev || []).forEach(function (d) {
      mat.dev[d.k] = { qty: Number(d.qty) || 0, price: Number(d.price) || 0, supply: 'b' };
    });
    (m.water || []).forEach(function (w) {
      mat.water[w.k] = { qty: Number(w.qty) || 0, price: Number(w.price) || 0 };
    });
    p.quoteSetup = {
      switchBrand: String(s.switchBrand || '').trim().slice(0, 12),
      switchCount: Number(s.switchCount) || 0,
      switchPrice: Number(s.switchPrice) || 0,
      windowPrice: Number(m.win && m.win.price) || 0,
      fixturePrice: Number(s.fixturePrice) || 0,
      switchSupply: s.switchSupply === 'a' ? 'a' : 'b',
      // 门窗/设备没手改过就每次按 rooms 重算，避免量房改了以后卡住旧数；
      // 水电点位量房推不出来，始终随卡保存。
      mat: {
        doors: this.data.matTouched ? mat.doors : null,
        win: this.data.matTouched ? mat.win : null,
        dev: this.data.matTouched ? mat.dev : null,
        water: mat.water,
        // 门模式在 m（页面态）上，不在上面那个刚拼出来的 mat 里——读错了就永远存成推拉
        kitchenDoor: m.kitchenDoor === 'swing' ? 'swing' : 'slide'
      },
      matEdited: this.data.matTouched,
      updatedAt: Date.now()
    };
    if (!getApp().saveProject(p)) wx.showToast({ title: '保存失败，请重试', icon: 'none' });
  },

  // 发给服务端的主材与设备参数；数量或单价为 0 时不传，保持价目表默认口径
  setupPayload() {
    var s = this.data.setup || {};
    var out = {};
    var count = Math.round(Number(s.switchCount) || 0);
    var price = Math.round((Number(s.switchPrice) || 0) * 100) / 100;
    // 开关面板卡只在全包展示；半包不传，避免旧项目残留的点位数混进半包报价
    var isFull = (this.data.whMode || 'full') === 'full';
    if (isFull && s.switchSupply !== 'a' && count > 0 && price > 0) {
      out.switch_panel = {
        brand: String(s.switchBrand || '').trim().slice(0, 12),
        count: Math.min(200, count),
        price: price
      };
    }
    var m = this.data.mat || {};
    var wp = Number(m.win && m.win.price) || 0;
    var fp = Number(s.fixturePrice) || 0;
    if (wp > 0 || fp > 0) out.rep_prices = { window: wp > 0 ? wp : 0, fixture: fp > 0 ? fp : 0 };
    return out;
  },

  // 项目级门窗/设备/水电点位：带上这个服务端就不再按逐间更换项重复计价。
  // 半包只传空数组占位（门窗设备不进半包报价），水电点位照常；全包按卡内合计，全 0 也照发。
  matPayload() {
    var m = this.data.mat || {};
    var isFull = (this.data.whMode || 'full') === 'full';
    var doors = [];
    var win = { q: 0, p: 0, s: 'b' };
    var dev = [];
    if (isFull) {
      doors = (m.doors || []).filter(function (d) {
        return (Number(d.qty) || 0) > 0;
      }).map(function (d) {
        return { t: d.k, q: Number(d.qty) || 0, p: money2(d.price), s: d.supply === 'a' ? 'a' : 'b' };
      });
      win = { q: Number(m.win && m.win.qty) || 0, p: money2(m.win && m.win.price), s: m.win && m.win.supply === 'a' ? 'a' : 'b' };
      dev = (m.dev || []).filter(function (d) {
        return (Number(d.qty) || 0) > 0;
      }).map(function (d) {
        return { k: d.k, q: Number(d.qty) || 0, p: money2(d.price), s: 'b' };
      });
    }
    var water = this.data.whWater ? (m.water || []).map(function (w) {
      return { k: w.k, q: Number(w.qty) || 0, p: money2(w.price) };
    }).filter(function (w) { return w.q > 0; }) : [];
    // 卡片全 0 也要发占位：不发服务端会退回逐间更换项，师傅在卡里清掉的门窗设备又被算回报价
    return { doors: doors, window: win, devices: dev, water: water };
  },

  toggleMatEdit() {
    wx.vibrateShort({ type: 'light' });
    var on = !this.data.matEdit;
    this.setData({ matEdit: on });
    if (on) this.refreshMatView();
  },

  refreshMatView() {
    var mat = this.data.mat || {};
    var setup = this.data.setup || {};
    var picked = this._devPicked || {};
    var mv = matView(mat, this.data.matTiles);
    var doorsOn = [], doorsOff = [], devOn = [], devOff = [];
    (mat.doors || []).forEach(function (d) {
      if (d.supply === 'b') doorsOn.push(d);
      else doorsOff.push({ k: d.k, label: d.label, unit: d.unit });
    });
    (mat.dev || []).forEach(function (d) {
      // 数量为空且不是刚点加入的设备＝业主自购，不占版面
      if ((parseFloat(d.qty) || 0) > 0 || picked[d.k]) devOn.push(d);
      else devOff.push({ k: d.k, label: d.label, unit: d.unit });
    });
    this.setData({
      matLines: mv.lines, matMeta: mv.meta, matTotal: mv.total,
      matWaterTotal: mv.waterTotal, matWaterMeta: mv.waterMeta,
      matDoorsOn: doorsOn, matDoorsOff: doorsOff,
      matWinOn: (mat.win || {}).supply === 'b',
      matDevOn: devOn, matDevOff: devOff,
      matSwitchOn: (setup.switchSupply || 'b') !== 'a'
    });
  },

  // 业主自购设备点按钮加入：默认 1 个，数量/单价接着填。
  addMatDev(e) {
    var k = e.currentTarget.dataset.k;
    this._devPicked = this._devPicked || {};
    this._devPicked[k] = true;
    var mat = this.cloneMat();
    var d = (mat.dev || []).filter(function (x) { return x.k === k; })[0];
    if (d && !(parseFloat(d.qty) > 0)) d.qty = '1';
    this.setData({ mat: mat, matTouched: true });
    this.refreshMatView();
    this.scheduleSetupSave();
  },

  // 设备移出报价：清空数量并收起，业主自购不再占版面。
  removeMatDev(e) {
    var k = e.currentTarget.dataset.k;
    if (this._devPicked) delete this._devPicked[k];
    var mat = this.cloneMat();
    var d = (mat.dev || []).filter(function (x) { return x.k === k; })[0];
    if (d) d.qty = '';
    this.setData({ mat: mat, matTouched: true });
    this.refreshMatView();
    this.scheduleSetupSave();
  },

  // 卡内数量/单价：按组定位到 mat.{doors|dev|water} 或 mat.win，改完整组回写。
  onMatNum(e) {
    var g = e.currentTarget.dataset.g;
    var k = e.currentTarget.dataset.k;
    var f = e.currentTarget.dataset.f;
    if (!g || !f) return;
    var raw = String(e.detail.value == null ? '' : e.detail.value);
    var v = parseFloat(raw);
    var maxQty = { door: 200, win: 200, dev: 60, water: 500 }[g] || 500;
    var maxPrice = { door: 50000, win: 5000, dev: 50000, water: 5000 }[g] || 50000;
    var max = f === 'price' ? maxPrice : maxQty;
    if (!isFinite(v) || v < 0) raw = '';
    else if (v > max) raw = String(max);
    var mat = this.cloneMat();
    if (g === 'win') {
      mat.win[f] = raw;
    } else if (g === 'door') {
      var d = (mat.doors || []).filter(function (x) { return x.k === k; })[0];
      if (d) d[f] = raw;
    } else if (g === 'dev') {
      var dv = (mat.dev || []).filter(function (x) { return x.k === k; })[0];
      if (dv) dv[f] = raw;
      // 正在编辑的设备保持展开，清空数量时不会突然收行
      if (f === 'qty' && dv) {
        this._devPicked = this._devPicked || {};
        this._devPicked[k] = true;
      }
    } else if (g === 'water') {
      var w = (mat.water || []).filter(function (x) { return x.k === k; })[0];
      if (w) w[f] = raw;
    }
    this.setData({ mat: mat, matTouched: g === 'water' ? this.data.matTouched : true });
    this.refreshMatView();
    this.scheduleSetupSave();
  },

  setMatSupply(e) {
    var g = e.currentTarget.dataset.g;
    var k = e.currentTarget.dataset.k;
    var s = e.currentTarget.dataset.s === 'a' ? 'a' : 'b';
    var mat = this.cloneMat();
    if (g === 'win') {
      mat.win.supply = s;
    } else if (g === 'door') {
      (mat.doors || []).forEach(function (d) { if (d.k === k) d.supply = s; });
    }
    this.setData({ mat: mat, matTouched: true });
    this.refreshMatView();
    this.scheduleSetupSave();
  },

  // 厨房门二选一：推拉按㎡录在「推拉门」行，平开按樘并入「平开门」行。
  // 切换只搬厨房这一间的量：切平开=平开门行+厨房门数，切推拉=平开门行-厨房门数并清空推拉行。
  setKitchenDoor(e) {
    var mode = e.currentTarget.dataset.m === 'swing' ? 'swing' : 'slide';
    var cur = (this.data.mat || {}).kitchenDoor || 'slide';
    if (mode === cur) return;
    var p = this.data.pid ? getApp().getProject(this.data.pid) : null;
    var rooms = p && Array.isArray(p.rooms) ? p.rooms : [];
    var kq = demoUtil.kitchenDoorQty(rooms);
    var mat = this.cloneMat();
    var alloy = (mat.doors || []).filter(function (d) { return d.k === 'alloy'; })[0];
    var slide = (mat.doors || []).filter(function (d) { return d.k === 'slide'; })[0];
    if (alloy) {
      var aq = parseFloat(alloy.qty) || 0;
      aq = mode === 'swing' ? aq + kq : Math.max(0, aq - kq);
      alloy.qty = aq > 0 ? String(Math.round(aq * 10) / 10) : '';
    }
    if (slide) {
      if (mode === 'swing') {
        // 平开时厨房门樘数已在平开门行，推拉行收回业主自购，避免完成度误报
        slide.qty = '';
        slide.supply = 'a';
      } else if (rooms.some(function (r) { return demoUtil.isKitchenRoom(r); })) {
        slide.supply = 'b';
      }
    }
    mat.kitchenDoor = mode;
    // 记录卡里的厨房门行随模式出现/消失，切换后立刻重建，别等下次进页面
    var records = this.data.records.map(function (rec) {
      return makeRecord(rooms[rec.ri], rec.ri, mode);
    });
    this.setData({ mat: mat, matTouched: true, records: records, recordMeta: roomsMeta(rooms, mode) });
    this.refreshMatView();
    this.scheduleSetupSave();
  },

  // 开关面板与门窗设备同口径：选中才我方报价并展开点位/单价，取消即业主自购。
  // 与「全包含主材」里的开关插座是同一件事，两处必须一起改。
  setSwitchSupply(e) {
    var s = e.currentTarget.dataset.s === 'a' ? 'a' : 'b';
    var ms = Object.assign({}, this.data.mainSel);
    ms['开关插座'] = s !== 'a';
    this.setData({ 'setup.switchSupply': s, mainSel: ms, mainSelChips: mainSelView(ms) });
    this.refreshMatView();
    this.scheduleSetupSave();
    this.scheduleDraft();
  },

  // 把卡里的数量恢复成量房合计；单价保留，是否我方报价保持卡内选择。
  applyRoomTotals() {
    var p = this.data.pid ? getApp().getProject(this.data.pid) : null;
    var rooms = p && Array.isArray(p.rooms) ? p.rooms : [];
    if (!rooms.length) return null;
    var base = demoUtil.matDefaults(rooms, (this.data.mat || {}).kitchenDoor || 'slide');
    var P = matPrice.get();
    var mat = this.cloneMat();
    (mat.doors || []).forEach(function (d) {
      var b = base.doors[d.k];
      d.qty = b && b.qty > 0 ? String(b.qty) : '';
    });
    mat.win.qty = base.win.qty > 0 ? String(base.win.qty) : '';
    (mat.dev || []).forEach(function (d) {
      var b = base.dev[d.k];
      d.qty = b && b.qty > 0 ? String(b.qty) : '';
      if (!Number(d.price)) d.price = String(b && b.price > 0 ? b.price : P.dev[d.k]);
    });
    return mat;
  },

  resetMat() {
    var mat = this.applyRoomTotals();
    if (!mat) { wx.showToast({ title: '当前项目没有量房记录', icon: 'none' }); return; }
    this.setData({ mat: mat, matTouched: false });
    this.refreshMatView();
    this.saveSetup();
    wx.showToast({ title: '已按量房记录重算', icon: 'none' });
  },

  cloneMat() {
    var m = this.data.mat || {};
    return JSON.parse(JSON.stringify({ doors: m.doors || [], win: m.win || {}, dev: m.dev || [], water: m.water || [], kitchenDoor: m.kitchenDoor || 'slide' }));
  },

  // 本次估算实际吃进去的输入指纹：量房快照、面积口径、档次/模式、逐间尺寸、
  // 主材设备数量单价、口径页单价。结果页显示期间这些数据变了就靠它识别。
  calcSignature() {
    var d = this.data || {};
    var P = this.plan() || {};
    var prices = Object.keys(P).sort().map(function (k) {
      var it = P[k] || {};
      return k + ':' + [it.wl, it.wh, it.fl, it.fh, it.dl, it.df].join('/');
    }).join(',');
    return JSON.stringify([
      d.scope, d.whHouse, d.whMode, d.lcMode, d.whGrade, d.lcGrade, d.lcDemo, d.lcWater,
      d.whInput, d.whArea, d.detailAreas, d.bathCount, d.dims, d.areaSourceChoice,
      (d.activeSpaces || []).map(function (s) { return s.k; }), d.lcSpaces,
      d.mainSel, d.setup, d.mat,
      this._measureSnap || null, this._measureRooms || null, this._demoRooms || null,
      prices
    ]);
  },

  // 改完现场数据按当前口径重算：逐间尺寸/拆改/更换都随 payload 重发。
  // recDirty 由 calc 成功回填结果时清掉，估算失败则提示条还在，方便再试。
  recalcFromRecords() {
    // 现场数据核对改的是量房记录，按改后的记录重建门窗/设备合计再算
    var mat = this.applyRoomTotals();
    if (mat) {
      this.setData({ mat: mat, matTouched: false });
      this.refreshMatView();
      this.saveSetup();
    }
    this.calc();
  },

  saveDraft() {
    // 兜底态下这份表单不属于任何项目，写进去只会把用户真正的报价草稿挤掉（quote-state 是单槽）
    if (this.data.notFound) return false;
    // pid 还挂着但项目已经没了：这份表单没处存，切兜底提示，别把别人的单槽草稿顶掉
    if (this.data.pid && !getApp().getProject(this.data.pid)) {
      projectMissing.check(this, { pid: this.data.pid }, '也可以按新客户重新填');
      return false;
    }
    if (this._draftTimer) { clearTimeout(this._draftTimer); this._draftTimer = null; }
    try {
      var d = this.data;
      wx.setStorageSync("quote-state", {
        draftV: 2,
        pid: d.pid || '',
        scope: d.scope, whHouse: d.whHouse, whMode: d.whMode, whGrade: d.whGrade,
        whInput: d.whInput, whArea: d.whArea, bathCount: d.bathCount, whWater: d.whWater,
        areaSourceChoice: d.areaSourceChoice,
        whDemoOverride: d.whDemoOverride, mainSel: d.mainSel,
        detailAreas: d.detailAreas, lcMode: d.lcMode, lcGrade: d.lcGrade, lcDemo: d.lcDemo,
        lcWater: d.lcWater, lcSpaces: d.lcSpaces, activeSpaces: d.activeSpaces, dims: d.dims,
        // 无项目时报价卡的数据也要能回显，至少保住水电点位
        matWater: d.mat && d.mat.water ? d.mat.water : []
      });
    } catch (e) {}
  },
  // 输入停顿后再落盘，避免每次按键都写 storage
  scheduleDraft() {
    if (this._draftTimer) clearTimeout(this._draftTimer);
    var that = this;
    this._draftTimer = setTimeout(function () { that.saveDraft(); }, 600);
  },
  onHide() { this.saveDraft(); this.saveSetup(); },
  onUnload() { this._pageGone = true; this.saveDraft(); this.saveSetup(); },

  setScope(e) { wx.vibrateShort({type:'light'}); this.setData({ scope: e.currentTarget.dataset.v }); this.scheduleDraft(); },
  setWhHouse(e) { this.setData({ whHouse: e.currentTarget.dataset.v }); this.scheduleDraft(); },
  setWhMode(e) { this.setData({ whMode: e.currentTarget.dataset.v }); this.scheduleDraft(); },
  setWhGrade(e) { this.setData({ whGrade: e.currentTarget.dataset.v }); this.scheduleDraft(); },
  setWhInput(e) { this.setData({ whInput: e.currentTarget.dataset.v }); this.scheduleDraft(); },
  // 面积来源显式切换：量房只读 ↔ 手动录入，避免静默丢弃量房逐间精度
  switchAreaManual() { this.setData({ areaSourceChoice: 'manual', areaFromMeasure: false }); this.scheduleDraft(); },
  switchAreaMeasure() {
    var s = this._measureSnap;
    if (!s) return;
    this.setData({
      areaSourceChoice: 'measure', areaFromMeasure: true, whInput: 'detail',
      detailAreas: { k: s.detailAreas.k, b: s.detailAreas.b, l: s.detailAreas.l, bal: s.detailAreas.bal },
      whArea: s.whArea, bathCount: s.bathCount
    });
    this.scheduleDraft();
  },
  setWhWater(e) { this.setData({ whWater: e.currentTarget.dataset.v === '1' }); this.scheduleDraft(); },

  autoFillAreas() {
    var area = Number(this.data.whArea) || 80;
    // 输入的建筑面积先按 80% 折成套内，再按常见户型比例分配：
    // 厨房10%、卫生间8%、客卧75%、阳台7%（合计正好等于套内面积）
    var inner = area * 0.8;
    var k = Math.round(inner * 0.10 * 10) / 10;
    var b = Math.round(inner * 0.08 * 10) / 10;
    var l = Math.round(inner * 0.75 * 10) / 10;
    var bal = Math.round(inner * 0.07 * 10) / 10;
    this.setData({
      whInput: 'detail',
      detailAreas: { k: k, b: b, l: l, bal: bal }
    });
    this.scheduleDraft();
    wx.showToast({ title: '已自动填充', icon: 'success' });
  },
  setLcMode(e) { this.setData({ lcMode: e.currentTarget.dataset.v }); this.scheduleDraft(); },
  setLcGrade(e) { this.setData({ lcGrade: e.currentTarget.dataset.v }); this.scheduleDraft(); },
  setLcDemo(e) { this.setData({ lcDemo: e.currentTarget.dataset.v === '1' }); this.scheduleDraft(); },
  setLcWater(e) { this.setData({ lcWater: e.currentTarget.dataset.v === '1' }); this.scheduleDraft(); },

  // 输入框只存原文，失焦再钳位取整，保证能录入 12.5㎡ 这类带小数的面积
  onArea(e) { this.setData({ whArea: e.detail.value }); this.scheduleDraft(); },
  onAreaBlur() { this.setData({ whArea: areaValue(this.data.whArea) }); this.scheduleDraft(); },
  onBath(e) { this.setData({ bathCount: Math.max(1, Math.min(3, Number(e.detail.value) || 1)) }); this.scheduleDraft(); },
  // 到界不再是「点了没反应」：说一句上限是多少，也不把界外的手输值悄悄拽回带内。
  // 输入框按 0~1000 收值，步进只在自己的 20~300 带里走，所以带外的值只能原样留着。
  incArea() {
    var v = Math.round((Number(this.data.whArea) || 0) * 10) / 10;
    if (v >= 300) { wx.showToast({ title: '面积上限 300㎡，超出请按空间分别估算', icon: 'none' }); return; }
    this.setData({ whArea: Math.min(300, v + 1) }); this.scheduleDraft();
  },
  decArea() {
    var v = Math.round((Number(this.data.whArea) || 0) * 10) / 10;
    if (v <= 20) { wx.showToast({ title: '面积已到下限 20㎡', icon: 'none' }); return; }
    this.setData({ whArea: Math.max(20, v - 1) }); this.scheduleDraft();
  },
  incBath() {
    if (Number(this.data.bathCount) >= 3) { wx.showToast({ title: '卫生间最多按 3 间计', icon: 'none' }); return; }
    this.setData({ bathCount: Math.min(3, (Number(this.data.bathCount) || 1) + 1) }); this.scheduleDraft();
  },
  decBath() {
    if (Number(this.data.bathCount) <= 1) { wx.showToast({ title: '至少保留 1 间卫生间', icon: 'none' }); return; }
    this.setData({ bathCount: Math.max(1, Number(this.data.bathCount) - 1) }); this.scheduleDraft();
  },

  onDetailArea(e) {
    var k = e.currentTarget.dataset.k;
    var da = Object.assign({}, this.data.detailAreas || {});
    da[k] = e.detail.value;
    this.setData({ detailAreas: da });
    this.scheduleDraft();
  },
  onDetailAreaBlur(e) {
    var k = e.currentTarget.dataset.k;
    var da = Object.assign({}, this.data.detailAreas || {});
    da[k] = areaValue(da[k]);
    this.setData({ detailAreas: da });
    this.scheduleDraft();
  },

  toggleSpace(e) {
    var k = e.currentTarget.dataset.k;
    if (!k || k === 'undefined') return;
    var P = this.plan();
    if (!P[k]) return;
    var s = Object.assign({}, this.data.lcSpaces || {});
    if (s[k]) delete s[k]; else s[k] = true;
    var active = LOCAL_ORDER.filter(function (x) { return s[x]; })
      .map(function (x) { return { k: x, label: P[x].label, dim: P[x].dim, unit: P[x].unit, tip: P[x].tip, main: P[x].main }; });
    this.setData({ lcSpaces: s, activeSpaces: active });
    this.scheduleDraft();
  },
  onDim(e) {
    var k = e.currentTarget.dataset.k;
    var d = Object.assign({}, this.data.dims);
    d[k] = e.detail.value;
    this.setData({ dims: d });
    this.scheduleDraft();
  },
  onDimBlur(e) {
    var k = e.currentTarget.dataset.k;
    var d = Object.assign({}, this.data.dims);
    d[k] = dimValue(d[k]);
    this.setData({ dims: d });
    this.scheduleDraft();
  },

  wan(v) { return Math.round(v / 1000) / 10; },
  fmt(v) { return v >= 10000 ? this.wan(v) + "万" : Math.round(v) + "元"; },

  // 明细展示分组：拆除/墙面顶面/厨卫阳/客厅卧室地面/水电/主材/其他费用，见 utils/quote-groups.js
  groupRows(rows) {
    var openMap = {};
    var list = (this.data.detailGroups && this.data.detailGroups.list) || [];
    list.forEach(function (g) { openMap[g.key] = !!g.open; });
    return quoteGroups.groupRows(rows, this.data.mainGroupTitle, openMap);
  },

  // 统一面积口径：空间精算录的是套内面积，按 80% 得房率换算成建筑面积
  wholeArea() {
    var d = this.data;
    if (d.whInput === "build") {
      var area = num(d.whArea, 0, 1000);
      if (area < 20) { wx.showToast({ title: "请输入 20–1000㎡ 的建筑面积", icon: "none" }); return null; }
      area = Math.round(area * 10) / 10;
      this.setData({ whArea: area });
      return { area: area, fromDetail: false };
    }
    var da = d.detailAreas || {};
    var ab = detailBuild(da);
    if (ab.inner <= 0) { wx.showToast({ title: "请填空间面积", icon: "none" }); return null; }
    if (ab.build < 20) { wx.showToast({ title: "空间面积合计太小，请检查", icon: "none" }); return null; }
    return { area: ab.build, inner: ab.inner, fromDetail: true };
  },

  // 估算前完成度：选了我方报价却没填单价的项会列待确认、不计入总价，
  // 静默估算会让总价偏低，先问一句再算。
  readinessGaps() {
    var d = this.data, gaps = [];
    var m = d.mat || {};
    // 选了我方报价却缺数量或单价：数量 0 会静默按不计价漏掉整樘门/整面窗
    (m.doors || []).forEach(function (x) {
      // 平开模式下厨房门樘数并入平开门行，推拉行不参与完成度检查
      if (x.k === 'slide' && (m.kitchenDoor || 'slide') === 'swing') return;
      if (x.supply === 'b' && (!(parseFloat(x.qty) > 0) || !(parseFloat(x.price) > 0))) gaps.push(x.label);
    });
    // 厨房门选平开时樘数来自量房逐间记录，平开门行有数但厨房没录也要提示
    var kp = d.pid ? getApp().getProject(d.pid) : null;
    var krooms = kp && Array.isArray(kp.rooms) ? kp.rooms : [];
    if (krooms.some(function (r) { return demoUtil.isKitchenRoom(r); })) {
      if ((m.kitchenDoor || 'slide') === 'swing') {
        var al = (m.doors || []).filter(function (x) { return x.k === 'alloy'; })[0];
        if (al && al.supply === 'b' && !(demoUtil.kitchenDoorQty(krooms) > 0)) gaps.push('厨房平开门数量');
      }
    }
    if (m.win && m.win.supply === 'b' && (!(parseFloat(m.win.qty) > 0) || !(parseFloat(m.win.price) > 0))) gaps.push('窗户总面积');
    // 设备填了数量就是我方报价，单价默认从报价口径带出；口径价也被清空才提示
    (m.dev || []).forEach(function (x) {
      if (parseFloat(x.qty) > 0 && !(parseFloat(x.price) > 0)) gaps.push(x.label);
    });
    // 水电只有超出起步价含点数的部分才依赖单价；含在起步价内的缺价不影响合计
    var wantWater = d.scope === 'local' ? d.lcWater : d.whWater;
    if (wantWater) {
      waterPrice.quote(m.water || []).extras.forEach(function (x) {
        if (x.price <= 0) gaps.push(x.label);
      });
    }
    var s = d.setup || {};
    if ((d.whMode || 'full') === 'full' && s.switchSupply === 'b' && (!(parseFloat(s.switchPrice) > 0) || !(parseFloat(s.switchCount) > 0))) gaps.push('开关面板');
    return gaps;
  },

  calc() {
    var self = this;
    var gaps = this.readinessGaps();
    if (!gaps.length) { this.calcAfterReadiness(); return; }
    wx.showModal({
      title: '估算前确认',
      content: '这些我方报价项还没填数量或单价，会列「待确认」不计入总价：\n' +
        gaps.slice(0, 6).join('、') + (gaps.length > 6 ? ' 等' + gaps.length + ' 项' : '') +
        '\n补好后再估算更准。',
      confirmText: '仍要估算',
      cancelText: '去补充',
      success(res) {
        if (res.confirm) { self.calcAfterReadiness(); return; }
        if (res.cancel) self.focusMatGaps();
      }
    });
  },

  // 打开主材与设备编辑态并滚到卡片，缺数量/单价的项都在这里补。
  focusMatGaps() {
    var self = this;
    if ((this.data.whMode || 'full') !== 'full') return;
    this.setData({ matEdit: true, matFocus: true }, function () {
      wx.pageScrollTo({ selector: '.mat-sec', offsetTop: -140, duration: 200 });
      setTimeout(function () { self.setData({ matFocus: false }); }, 1600);
    });
  },

  // 重新估算会按量房数据与服务端价目重算，手工改过的单项金额会被覆盖：
  // 有改价记录时先问一句，确认后再清掉，避免静默丢失。
  calcAfterReadiness() {
    var self = this;
    var p = this.data.pid ? getApp().getProject(this.data.pid) : null;
    var edits = p && Array.isArray(p.quoteEdits) ? p.quoteEdits : [];
    if (!edits.length) { this.calcWithLogin(); return; }
    wx.showModal({
      title: '重新估算',
      content: '本次会按量房数据重算，之前手工改过的 ' + edits.length + ' 项明细金额将被覆盖。',
      confirmText: '重算',
      cancelText: '取消',
      success(res) {
        if (!res.confirm) return;
        var cleared = true;
        try {
          var pp = getApp().getProject(self.data.pid);
          if (pp) {
            delete pp.quoteEdits;
            cleared = !!getApp().saveProject(pp);
          }
        } catch (e) { cleared = false; }
        // 改价记录还在库里就直接重算：重算会覆盖单项金额，那份「出事能恢复」的记录却没保住
        if (!cleared) {
          wx.showToast({ title: '保存失败，请重试', icon: 'none' });
          return;
        }
        self.calcWithLogin();
      }
    });
  },

  // 报价前先静默登录：服务端按令牌所属公司取配置；登录失败仍按默认公司算
  calcWithLogin() {
    var self = this;
    require('../../utils/api.js').ensureToken(false).then(function () {
      self.calcNow();
    }, function () {
      self.calcNow();
    });
  },

  calcNow() {
    wx.vibrateShort({type:'medium'});
    // 防重复点击：快速连点「估算」会并发多个请求、连弹多个 toast
    if (this._calculating) return;
    this._calculating = true;
    var d = this.data, self = this;
    var done = function () { self._calculating = false; };

    if (!d.scope) { wx.showToast({ title: "请先选范围", icon: "none" }); done(); return; }

    // 整体装修 → 统一走远程分项报价；空间精算模式先按得房率换算成建筑面积
    if (d.scope === "whole") {
      var info = this.wholeArea();
      if (!info) { done(); return; }
      this._areaInfo = info;
      var area = info.area;
      var fromDetail = info.fromDetail;
      var old = d.whHouse === "old" ? 1 : 0;
      var payload = {
        // v9：阳台墙面贴砖/乳胶漆二选一，局部修补只按勾选计；
        // v8：逐间砖缝（美缝/填缝）；v7：水电起步价（2500 含 10 点）；
        // v5：项目级自选拆除与全包主材剔除。老服务端按低版本处理，金额口径不会被新入参带偏。
        action: 'calc_quote', calc_ver: 9, area: area, old: old,
        mode: d.whMode || 'full', grade: d.whGrade || 'mid',
        bath_count: Math.max(1, Math.min(3, Number(d.bathCount) || 1)),
        water_electric: d.whWater ? 1 : 0
      };
      // 报价前确认的主材与设备参数；未填时不传，服务端保持价目表默认
      var setup = this.setupPayload();
      if (setup.switch_panel) payload.switch_panel = setup.switch_panel;
      if (setup.rep_prices) payload.rep_prices = setup.rep_prices;
      // 项目级门窗/设备/水电点位：整表覆盖，服务端不再吃逐间更换项（卡内全 0 也照发）
      var matPlan = this.matPayload();
      if (matPlan) payload.mat_plan = matPlan;
      // 水电起步价随项目下发：服务端按同一口径拆起步价与超出点位
      if (d.whWater) {
        var ws = waterPrice.getStart();
        payload.water_start = { price: ws.price, points: ws.points };
      }
      // 拆除以报价卡为准：逐间记录单独下发（手动面积口径也照发），
      // 空列表=整户不做拆除，不让服务端再按房型补默认整间拆
      if (old && Array.isArray(this._demoRooms)) {
        payload.demo_done = 1;
        payload.demo_rooms = this._demoRooms;
      }
      // 有手改才发项目级拆除：demo_plan 是整表覆盖，未手改时让服务端按逐间记录聚合
      var sentDemoPlan = false;
      var ovKeys = Object.keys(d.whDemoOverride || {});
      if (old && ovKeys.length) {
        var demoPlan = [];
        Object.keys(d.whDemo || {}).forEach(function (k) {
          var it = d.whDemo[k];
          var q = it && it.on ? (parseFloat(it.qty) || 0) : 0;
          if (q > 0) demoPlan.push({ k: k, q: q });
        });
        payload.demo_plan = demoPlan;
        sentDemoPlan = true;
      }
      // 全包主材自选：未勾选的项进 main_exclude，服务端从全包主材里剔除
      var sentMainExclude = false;
      if ((d.whMode || 'full') !== 'half') {
        var mainExclude = MAIN_SEL.filter(function (m) {
          return d.mainSel && d.mainSel[m.name] === false;
        }).map(function (m) { return m.name; });
        if (mainExclude.length) { payload.main_exclude = mainExclude; sentMainExclude = true; }
      }
      // 逐间数据只在面积口径=量房时发送：用户切手动录面积后，
      // 再发 rooms 会被服务端优先采用，刚填的汇总面积就白改了
      var roomsForCalc = fromDetail && d.areaSourceChoice !== 'manual' ? (this._measureRooms || null) : null;
      // 服务端按价目空间合并（主卧/次卧都算「卧室」），展示时用实际房名还原
      this._roomLabelMap = roomsForCalc ? common.roomTypeLabels(roomsForCalc) : null;
      this._sentSelfSel = sentDemoPlan || sentMainExclude;
      // v6：地面/墙面「不动」要靠服务端扣量，老服务端会按默认做法计价，得提示。
      // 只按真正发出去的 rooms 判断，手动口径下不发 rooms 就不该弹这个提示
      this._sentSkip = !!(roomsForCalc && roomsForCalc.some(function (r) {
        return r.floor === 'none' || r.wall === 'none';
      }));
      // v8：选了美缝要靠服务端扣掉同空间的填缝剂，旧服务端会两边都收
      this._sentJoint = !!(roomsForCalc && roomsForCalc.some(function (r) {
        return r.joint === 'seam';
      }));
      // v9：阳台改乳胶漆、局部修补勾选都靠服务端换项/扣减，旧服务端会照默认全贴砖+修补双收
      this._sentFinishV9 = !!(roomsForCalc && roomsForCalc.some(function (r) {
        return r.wall === 'paint' || r.repair === 1;
      }));
      if (fromDetail) {
        // 把实测的四个空间面积一起送过去，服务端按实测面积算，不再按固定占比拆建面
        var da0 = d.detailAreas || {};
        payload.detail = {
          k: Number(da0.k) || 0, b: Number(da0.b) || 0,
          l: Number(da0.l) || 0, bal: Number(da0.bal) || 0
        };
        // 量房页带来的逐间尺寸：湿区墙面按真实周长×2.4，比 4√A 估算更准
        if (roomsForCalc && roomsForCalc.length) {
          payload.rooms = roomsForCalc;
        }
      }
      wx.showLoading({ title: "计算分项报价...", mask: true });
      // 带上登录令牌，服务端才能按所属公司取报价配置；未登录仍按默认公司算
      var calcToken = require('../../utils/api.js').getToken();
      if (calcToken) payload.token = calcToken;
      // 序号守卫：离开页面或重发请求后，迟到的响应不能再写界面/存档/弹覆盖框
      var seq = (this._calcSeq = (this._calcSeq || 0) + 1);
      var stale = function () { return self._pageGone || seq !== self._calcSeq; };
      wx.request({
        // 域名统一由 api.js 管理，不再在这里写死
        url: require('../../utils/api.js').BASE,
        method: 'POST',
        data: payload,
        header: { 'content-type': 'application/json' },
        timeout: 15000,
        success(res) {
          wx.hideLoading();
          done();
          if (stale()) return;
          if (res.data && res.data.ok && Array.isArray(res.data.rooms) && Number(res.data.total) > 0) {
            var isV2 = Number(res.data.calc_ver) >= 2;
            // 类型名用于分组/导出章节，display 只用于展示；
            // 面积不是逐间口径时不做换算，避免把估算分摊当成实测房名面积。
            var roomLabelMap = res.data.area_mode === 'rooms' ? self._roomLabelMap : null;
            res.data.rooms.forEach(function(room) {
              room.type = room.type || room.name;
              room.display = roomLabelMap ? common.roomTypeLabel(room.name, roomLabelMap) : room.name;
            });
            var remoteRows = [];
            var laborSum = 0;
            res.data.rooms.forEach(function(room, roomIdx) {
              var cats = Array.isArray(room.categories) ? room.categories : [];
              // 批腻子、填缝这类项目在顶面/墙面/地面各挂一行，单价也不同；
              // 同一间房里重名时补分类后缀，否则会被看成重复计价。
              var nameCount = {};
              cats.forEach(function(cat) {
                (Array.isArray(cat.items) ? cat.items : []).forEach(function(it) {
                  var nm = String(it.name || '');
                  nameCount[nm] = (nameCount[nm] || 0) + 1;
                });
              });
              cats.forEach(function(cat, catIdx) {
                var items = Array.isArray(cat.items) ? cat.items : [];
                var catLabel = String(cat.name || '').replace(/项目$/, '');
                items.forEach(function(it, itemIdx) {
                  var isRemove = String(cat.name || '').indexOf('拆除') >= 0 ||
                    String(it.name || '').indexOf('拆除') >= 0;
                  var sub = Number(it.subtotal);
                  if (isFinite(sub)) laborSum += Math.round(sub);
                  var itemName = String(it.name || '项目');
                  if (nameCount[itemName] > 1 && catLabel) itemName += '（' + catLabel + '）';
                  remoteRows.push({
                    n: (room.display || room.name || '空间') + '·' + itemName,
                    v: isFinite(sub) ? '约' + self.fmt(sub) : '按现场',
                    g: isRemove ? 'remove' : 'work',
                    l: isFinite(sub) ? Math.round(sub) : 0,
                    h: isFinite(sub) ? Math.round(sub) : 0,
                    // 手工改价后按这个坐标回写到原始分项，导出的明细表才不会还是旧价
                    gi: [roomIdx, catIdx, itemIdx]
                  });
                });
              });
            });
            var total = Number(res.data.total);
            var halfTotal = Number(res.data.half_total) || 0;
            var fullRatio = halfTotal > 0 ? total / halfTotal : 1;
            // 服务端只按一个标准卫生间计价，第二卫起按同一间追加固定项。
            // v2 已按逐间/按间数生成工程量，再做追加就是重复计价。
            var byDetail = res.data.area_mode === 'detail' || res.data.area_mode === 'rooms';
            var extraBath = isV2 ? 0 : (byDetail ? 0 : Math.max(0, (Number(d.bathCount) || 1) - 1));
            var bathRoom = null;
            res.data.rooms.forEach(function (room) {
              if (!bathRoom && room.name === '卫生间') bathRoom = room;
            });
            var bathExtraRaw = 0;
            if (extraBath > 0 && bathRoom && Number(bathRoom.total) > 0) {
              bathExtraRaw = Number(bathRoom.total) * extraBath;
              var rawSum = 0;
              res.data.rooms.forEach(function (room) { rawSum += Number(room.total) || 0; });
              // half_total 已乘旧房/管理费/档次，追加部分按同一比例放大
              var ratio = rawSum > 0 ? halfTotal / rawSum : 1;
              halfTotal += Math.round(bathExtraRaw * ratio);
              total = Math.round(halfTotal * fullRatio);
              remoteRows.push({
                n: '额外卫生间×' + extraBath,
                v: '约' + self.fmt(bathExtraRaw),
                g: 'work',
                l: Math.round(bathExtraRaw),
                h: Math.round(bathExtraRaw)
              });
            }
            // 全包主材明细：服务端单独下发，不参与旧房/管理费/档次系数
            var mainItems = isV2 && Array.isArray(res.data.main_items) ? res.data.main_items : [];
            var mainSum = 0;
            mainItems.forEach(function (m, mi) {
              var sub = Number(m.subtotal) || 0;
              mainSum += Math.round(sub);
              remoteRows.push({
                n: m.name,
                v: '约' + self.fmt(sub),
                g: 'main',
                l: Math.round(sub),
                h: Math.round(sub),
                mk: mi
              });
            });
            var rowSum = 0;
            remoteRows.forEach(function (r) { rowSum += r.l; });
            // v2 的明细系数只放大人工辅材；主材按面价原样计入，不再乘系数
            var remoteFactor = isV2
              ? (laborSum > 0 ? halfTotal / laborSum : 1)
              : (rowSum > 0 ? total / rowSum : 1);
            var isFull = res.data.mode !== 'half';
            var gradeLabel = { eco: '经济', mid: '中档', lux: '高端' }[res.data.grade] || '中档';
            var summary = '整体装修·' + (old ? '旧房' : '新房') + '·' + (isFull ? '全包' : '半包') + '·' + gradeLabel + '·分项估算';
            var mainRange = '约' + self.wan(total) + '万';
            // 主金额已是同一个数时，中值那行是重复信息，置空不渲染
            var midText = '参考总价约' + self.wan(total) + '万';
            if (sameMoney(mainRange, midText)) midText = '';
            var halfRange = isFull && halfTotal > 0
              ? '约' + self.wan(halfTotal) + '万'
              : '';
            var duration = '约' + (old ? 45 : 40) + '~60天';
            var version = res.data.price_version || priceUtil.PRICE_VERSION;
            var gradeMap = { eco: '经济', mid: '中档', lux: '高端' };
            var sourceTip;
            if (isV2) {
              var modeTip = res.data.area_mode === 'rooms' ? '按量房逐间尺寸精算'
                : (fromDetail ? '按各空间面积精算' : '按建面比例估算');
              sourceTip = modeTip + '：厨卫阳墙面=周长×2.4，客卧墙面=面积×3';
            } else {
              sourceTip = fromDetail
                ? (byDetail
                  ? '按量房各空间实测面积计价（套内 ' + info.inner + '㎡，建面约 ' + area + '㎡）'
                  : '按量房套内 ' + info.inner + '㎡ 换算建面约 ' + area + '㎡')
                : '';
            }
            if (bathExtraRaw > 0) {
              sourceTip += (sourceTip ? '；' : '') + '第2卫起按标准卫生间追加';
            }
            // 量房记了、价目表里没有对应项目的项不能静默吞掉：
            // 甲供（业主自购）与待确认分开列，避免看成分项价格。
            var cabinetLen = Number(res.data.cabinet_len) || 0;
            // 和量房页拆改 chip 同一套动作词，避免和更换项的「门/窗」重名
            var partLabel = {
              tileFloor: '拆地砖', woodFloor: '拆木地板', tileWall: '拆墙砖', putty: demoUtil.PARTS.putty.label,
              ceiling: '拆吊顶', cornice: '拆石膏线', skirting: '拆踢脚线', partition: '拆隔墙',
              wallCabinet: '拆吊柜', cabinet: '拆旧橱柜', toilet: '拆马桶', basin: '拆洗手盆',
              shower: '拆花洒', pipeBox: '拆包管', door: '拆门', window: '拆窗', radiator: '拆暖气片'
            };
            var repLabel = {
              door: '门', window: '窗', cabinet: '橱柜（定做）', fixture: '洁具（新）',
              toilet: '马桶', basin: '洗手池', shower: '花洒',
              heater: '浴霸', floorDrain: '地漏', valve: '阀门'
            };
            // 壁布在全包按单价进主材；半包或未配价时仍在待确认，按干区墙面（地面×3）的量交代清楚
            var clothArea = 0;
            (roomsForCalc || []).forEach(function (r) {
              if (!r) return;
              var t = common.serverRoomType(r.name);
              if (t === '厨房' || t === '卫生间' || t === '阳台') return;
              var l = Number(r.l) || 0;
              var w = Number(r.w) || 0;
              if (l <= 0 || w <= 0) return;
              if (demoUtil.finishState(r).wall === 'wallcloth') clothArea += l * w * 3;
            });
            clothArea = Math.round(clothArea * 10) / 10;
            var unpriced = Array.isArray(res.data.demo_unpriced) ? res.data.demo_unpriced : [];
            // 待确认项也把现场记的数量/单位带出来，师傅补价时不用回量房页翻。
            var demoAgg = self.data.whDemo || {};
            var pending = unpriced.map(function (x) {
              var seg = String(x || '').split('·');
              var k = seg[1];
              var part = partLabel[k] || k || '';
              var base = seg[0] ? seg[0] + '·' + part : part;
              var it = demoAgg[k];
              var meta = demoUtil.PARTS[k];
              if (it && Number(it.qty) > 0 && meta) base += ' ' + it.qty + meta.unit;
              return base;
            }).concat(
              (Array.isArray(res.data.rep_unpriced) ? res.data.rep_unpriced : []).map(function (x) {
                var seg = String(x || '').split('·');
                var part = repLabel[seg[1]] || seg[1] || '';
                return seg[0] ? seg[0] + '·' + part : part;
              }),
              (Array.isArray(res.data.finish_unpriced) ? res.data.finish_unpriced : []).map(function (x) {
                // 半包或服务端未配壁布单价时按选样另计；把墙面面积带出来，客户知道量在哪
                if (String(x) === '墙面壁布' && clothArea > 0) {
                  return '墙面壁布 ' + clothArea + '㎡（按选样另计）';
                }
                return x;
              })
            );
            if (pending.length) {
              sourceTip += (sourceTip ? '；' : '') + '待确认：' + pending.slice(0, 3).join('、') +
                (pending.length > 3 ? ' 等' : '');
            }
            var suppliedText = (Array.isArray(res.data.supplied) ? res.data.supplied : []).map(function (x) {
              return x.room + '·' + x.name + ' ' + x.qty + x.unit;
            }).join('、');
            // 导出明细表要的是带数量/单价/备注的原始分项，摘要行丢了这些信息；
            // 追加的第 2 个卫生间在明细里按整间复算，才能和总价对得上。
            var sheetRooms = res.data.rooms;
            if (extraBath > 0 && bathRoom) {
              sheetRooms = res.data.rooms.slice();
              for (var bi = 0; bi < extraBath; bi++) sheetRooms.push(bathRoom);
            }
            self._calcRooms = sheetRooms;
            self._calcMain = mainItems;
            // 服务端未按 v5 计价却收到了自选拆除/主材入参时，明确提示本次不按自选口径
            var srvVer = Number(res.data.calc_ver) || 0;
            var verTip = (self._sentSelfSel && srvVer < 5)
              ? '当前服务端未按自选口径计价（拆除/主材选择本次未生效），请稍后重试或联系管理员升级'
              : ((self._sentSkip && srvVer < 6)
                ? '当前服务端未支持「地面/墙面不动」，本次仍按默认做法计价，请稍后重试或联系管理员升级'
                : ((self._sentJoint && srvVer < 8)
                  ? '当前服务端未支持「美缝/填缝」选择，本次仍按默认填缝计价，请稍后重试或联系管理员升级'
                  : ((self._sentFinishV9 && srvVer < 9)
                    ? '当前服务端未支持「阳台墙面乳胶漆/墙面局部修补」，本次仍按默认做法计价，请稍后重试或联系管理员升级'
                    : '')));
            // 客户版导出要按结构列甲供清单与待确认项，不能只留一行摘要文字
            self._calcSupplied = Array.isArray(res.data.supplied) ? res.data.supplied : [];
            self._calcPending = pending.slice();
            self._calcMeta = {
              old: !!old,
              mode: isFull ? 'full' : 'half',
              grade: res.data.grade,
              calcVer: isV2 ? 2 : 1,
              halfTotal: halfTotal,
              mainTotal: mainSum,
              total: total,
              area: area,
              inner: info.inner || 0
            };
            self.setData({
              showResult: true,
              recDirty: false,
              summary: summary,
              sourceTip: sourceTip,
              serverCalcVer: srvVer,
              calcVerTip: verTip,
              quoteSource: 'remote',
              quoteKind: 'remote',
              calcFactor: remoteFactor,
              calcGrade: gradeMap[res.data.grade] || '',
              calcIsFull: isFull,
              calcAligned: false,
              calcVer: isV2 ? 2 : 1,
              priceVersion: version,
              resultLabel: (isFull ? '全包' : '半包') + '参考区间（分项估算）',
              mainLabel: (isFull ? '全包' : '半包') + '参考（' + gradeLabel + '）',
              mainRange: mainRange,
              fullRange: mainRange,
              resultMid: midText,
              halfRange: halfRange,
              subLabel: '半包参考（人工+辅材）',
              subRange: halfRange,
              isFullMode: isFull,
              hasCabinet: cabinetLen > 0,
              hasSupplied: !!suppliedText,
              suppliedText: suppliedText,
              hasPending: pending.length > 0,
              pendingText: pending.join('、'),
              mainGroupTitle: isFull ? '主材（全包含）' : '主材更换（我方报价）',
              duration: duration,
              detailRows: remoteRows,
              detailGroups: self.groupRows(remoteRows)
            });
            self._calcSig = self.calcSignature();
            self.archiveQuote({
              summary: summary,
              mode: isFull ? 'full' : 'half',
              mainRange: mainRange,
              fullRange: mainRange,
              halfRange: halfRange,
              duration: duration,
              detailRows: remoteRows,
              // 存档保留原始分项与口径，历史报价也能再导 6 列明细单
              sheet: {
                rooms: sheetRooms,
                mainItems: mainItems,
                supplied: self._calcSupplied || [],
                pending: pending.slice(),
                meta: self._calcMeta
              },
              quoteAt: new Date().toLocaleString(),
              source: 'remote',
              kind: 'remote',
              priceVersion: version,
              calc: { factor: remoteFactor, extraBath: extraBath }
            });
            wx.pageScrollTo({ scrollTop: 0 });
          } else {
            // 远程失败 → fallback 本地计算
            self.calcFallback();
          }
        },
        fail() {
          wx.hideLoading();
          done();
          if (stale()) return;
          self.calcFallback();
        }
      });
      return;
    }

    // 局部翻新 → 本地计算
    this.calcLocal();
    done();
  },

  // 分项报价不可用：明确告知已改用本地经验估算
  calcFallback() {
    this.calcLocal(true);
    // hideLoading 与 showToast 紧挨着调用时，某些微信版本上 toast 会被 loading
    // 的关闭动画盖住，这里错开一点
    setTimeout(function () {
      wx.showToast({ title: '分项服务不可用，已改用本地估算', icon: 'none' });
    }, 350);
  },

  calcLocal(fallback) {
    var d = this.data, rows = [];
    var self = this;
    // 本地估算没有分项明细，清掉上一次远程计算留下的原始分项，避免导出串数据
    this._calcRooms = null;
    this._calcMeta = null;
    this._calcMain = null;
    var isLocal = d.scope === "local";
    var isFull = (isLocal ? d.lcMode : d.whMode) === "full";
    var totalL = 0, totalH = 0, halfL = 0, halfH = 0;
    var summary = "", gradeLabel = "", duration = "";
    var shortMap = { eco: "经济", mid: "中档", lux: "高端" };

    if (!isLocal) {
      // 离线兜底同样按服务端口径：每㎡成本 + 每户固定项，再乘管理费/旧房/档次，全包 ×1.6
      var info = this._areaInfo || this.wholeArea();
      if (!info) return;
      var raw = info.area * priceUtil.BASE_HALF_RATE + priceUtil.BASE_HALF_FIXED;
      rows.push({ n: "整体装修（建面约" + info.area + "㎡）", v: "约" + self.fmt(raw), g: "work" });
      var extraBath = Math.max(0, (Number(d.bathCount) || 1) - 1);
      if (extraBath > 0) {
        var eb = extraBath * priceUtil.EXTRA_BATH_RAW;
        raw += eb;
        rows.push({ n: "额外卫生间×" + extraBath, v: "约" + self.fmt(eb), g: "work" });
      }
      var fee = (d.whHouse === "old" ? priceUtil.OLD_SURCHARGE : 1) * priceUtil.MGMT_FEE *
        (priceUtil.GRADE_FACTOR[d.whGrade] || 1);
      halfL = Math.round(raw * fee);
      halfH = halfL;
      totalL = isFull ? Math.round(halfL * FULL_RATIO) : halfL;
      totalH = totalL;
      // 兜底明细只列原始成本，改价重算时再按系数还原（calcAligned）
      rows.forEach(function (r) {
        var amt = priceUtil.parseAmount(r.v);
        r.l = amt.l;
        r.h = amt.h;
      });
      gradeLabel = (GRADE[d.whGrade] || GRADE.mid).label;
      summary = "整体装修·" + (d.whHouse === "old" ? "旧房" : "新房") + "·" +
        (isFull ? "全包" : "半包") + "·" + gradeLabel;
      var baseArea = info.area;
      var extra = Math.max(0, Math.round((baseArea - 80) / 10));
      var dLow = 35 + extra * 3, dHigh = 50 + extra * 4;
      if (d.whHouse === "old") { dLow += 5; dHigh += 8; }
      duration = "约" + dLow + "~" + dHigh + "天";
    } else {
      var P = this.plan();
      var keys = LOCAL_ORDER.filter(function (k) { return d.lcSpaces && d.lcSpaces[k]; });
      if (!keys.length) { wx.showToast({ title: "请选翻新空间", icon: "none" }); return; }
      var missing = "";
      keys.forEach(function (k) {
        if (!(num(d.dims && d.dims[k], 0, 1000) > 0)) missing = missing || k;
      });
      if (missing) { wx.showToast({ title: "请填" + P[missing].dim, icon: "none" }); return; }

      var bn = Math.max(1, Math.min(3, Number(d.bathCount) || 1));
      var gf = priceUtil.GRADE_FACTOR[d.lcGrade] || 1;
      var workL = 0, workH = 0, demoL = 0, demoH = 0, mainL = 0, mainH = 0;
      var daysL = 0, daysH = 0;
      keys.forEach(function (kk) {
        var p = P[kk];
        var s = num(d.dims[kk], 0, 1000);
        var mul = p.perBath ? bn : 1;
        var suffix = mul > 1 ? "×" + mul + "间" : "";
        var wl = Math.round(s * p.wl + p.fl * mul);
        var wh = Math.round(s * p.wh + p.fh * mul);
        workL += wl; workH += wh;
        rows.push({ n: p.label + suffix, v: "约" + self.fmt(wl) + "~" + self.fmt(wh), g: "work", l: wl, h: wh });
        if (d.lcDemo && (p.dl || p.df)) {
          var dl = Math.round(s * p.dl + p.df * mul);
          demoL += dl; demoH += dl;
          rows.push({ n: p.demoName + suffix, v: "约" + self.fmt(dl), g: "remove", l: dl, h: dl });
        }
        if (isFull) {
          // 主材按半包施工费的 60% 计，档次系数只作用在主材上
          var ml = Math.round(wl * (FULL_RATIO - 1) * gf);
          var mh = Math.round(wh * (FULL_RATIO - 1) * gf);
          mainL += ml; mainH += mh;
          rows.push({ n: p.short + "主材", v: "约" + self.fmt(ml) + "~" + self.fmt(mh), g: "main", l: ml, h: mh });
        }
        daysL += p.days[0]; daysH += p.days[1];
      });
      // 局部翻新的水电同样按「起步价含点位 + 超出加收」；0 点按户包干，
      // 与整体报价、服务端口径保持一致。
      if (d.lcWater) {
        var waterAmt = waterPrice.quote((d.mat && d.mat.water) || []).total;
        workL += waterAmt; workH += waterAmt;
        rows.push({ n: "水电改造", v: "约" + self.fmt(waterAmt), g: "work", l: waterAmt, h: waterAmt });
      }
      var mgL = Math.round((workL + demoL + mainL) * 0.05);
      var mgH = Math.round((workH + demoH + mainH) * 0.05);
      rows.push({ n: "管理费(5%)", v: "约" + self.fmt(mgL) + "~" + self.fmt(mgH), g: "other", l: mgL, h: mgH });
      totalL = workL + demoL + mainL + mgL;
      totalH = workH + demoH + mainH + mgH;
      halfL = workL + demoL + Math.round((workL + demoL) * 0.05);
      halfH = workH + demoH + Math.round((workH + demoH) * 0.05);
      gradeLabel = isFull ? (GRADE[d.lcGrade] || GRADE.mid).label : "人工+辅材";
      summary = "局部翻新·" + (isFull ? "全包·" + gradeLabel : "半包");
      if (daysL > 0) {
        // 多空间可并行，压缩 30%
        var dLow2 = Math.round(daysL * 0.7), dHigh2 = Math.round(daysH * 0.7);
        if (dLow2 < 5) { dLow2 = 5; dHigh2 = 8; }
        duration = "约" + dLow2 + "~" + dHigh2 + "天";
      }
    }

    var mainRange = totalL === totalH
      ? "约" + this.wan(totalL) + "万"
      : this.wan(totalL) + "万 ~ " + this.wan(totalH) + "万";
    var halfRange;
    if (isFull) {
      halfRange = halfL === halfH
        ? "约" + this.wan(halfL) + "万"
        : "约" + this.wan(halfL) + "万 ~ " + this.wan(halfH) + "万";
    } else {
      halfRange = mainRange;
    }
    var mainLabel = isLocal
      ? (isFull ? "全包参考区间（" + gradeLabel + "）" : "半包参考区间（人工+辅材）")
      : (isFull ? "全包" : "半包") + "参考区间（" + gradeLabel + "）";
    var resultMid = "参考中值约" + this.wan((totalL + totalH) / 2) + "万";
    if (sameMoney(mainRange, resultMid)) resultMid = "";
    this.setData({
      showResult: true,
      recDirty: false,
      summary: summary,
      sourceTip: fallback ? '分项报价服务暂不可用，以下为本地经验估算' : '',
      quoteSource: fallback ? 'local-fallback' : 'local',
      quoteKind: 'local',
      calcGrade: isLocal ? d.lcGrade : d.whGrade,
      calcIsFull: isFull,
      calcFactor: 1,
      calcAligned: !isLocal,
      calcOld: d.whHouse === "old",
      priceVersion: priceUtil.PRICE_VERSION,
      resultLabel: mainLabel,
      mainLabel: mainLabel,
      mainRange: mainRange,
      fullRange: mainRange,
      resultMid: resultMid,
      halfRange: halfRange,
      subLabel: "半包参考（人工+辅材）",
      subRange: isFull ? halfRange : "",
      isFullMode: isFull,
      hasCabinet: false,
      hasSupplied: false,
      suppliedText: "",
      hasPending: false,
      pendingText: "",
      mainGroupTitle: isFull ? "主材（全包含）" : "主材更换（我方报价）",
      duration: duration,
      detailRows: rows,
      detailGroups: this.groupRows(rows),
      brandGradeLabel: shortMap[isLocal ? d.lcGrade : d.whGrade] || "中档"
    });
    this._calcSig = this.calcSignature();
    this.archiveQuote({
      summary: summary,
      mode: isFull ? "full" : "half",
      mainRange: mainRange,
      fullRange: mainRange,
      halfRange: halfRange,
      duration: duration,
      detailRows: rows,
      quoteAt: new Date().toLocaleString(),
      source: fallback ? 'local-fallback' : 'local',
      kind: 'local',
      priceVersion: priceUtil.PRICE_VERSION,
      calc: { grade: isLocal ? d.lcGrade : d.whGrade, isFull: isFull, aligned: !isLocal, old: d.whHouse === "old" }
    });
    wx.pageScrollTo({ scrollTop: 0 });
  },

  goBack() { this.setData({ showResult: false }); },
  // 结果已存进项目：直接去项目页看/分享，省得再从首页翻
  goProject() {
    if (!this.data.pid) return;
    wx.navigateTo({ url: '/pages/project/project?pid=' + encodeURIComponent(this.data.pid) });
  },
  toggleDetail() { this.setData({ showDetail: !this.data.showDetail }); },

  toggleDetailGroup(e) {
    var i = Number(e.currentTarget.dataset.gi);
    var list = (this.data.detailGroups && this.data.detailGroups.list) || [];
    if (!list[i]) return;
    // 数组下标必须用 [i] 写法：点号数字路径在部分基础库下会把数组变成对象
    var patch = {};
    patch['detailGroups.list[' + i + '].open'] = !list[i].open;
    this.setData(patch);
  },
  goMaterial() {
    wx.vibrateShort({type:'light'});
    var d = this.data;
    var hp = d.pid || '';
    var whole = d.scope === 'whole';
    getApp().setHandoff('quoteArea', whole ? (Number(d.whArea) || 0) : 0, hp);
    // 空间精算模式下把4个空间面积一并带过去
    getApp().setHandoff('quoteDetailAreas', (whole && d.whInput === 'detail' && d.detailAreas) ? d.detailAreas : null, hp);
    getApp().setHandoff('quoteGrade', d.whGrade || d.lcGrade || '', hp);
    var url = '/pages/material/material?from=quote';
    if (d.pid) url += '&pid=' + d.pid;
    wx.navigateTo({ url: url });
  },
  goMeasure() {
    wx.vibrateShort({type:'light'});
    var url = '/pages/measure/measure?from=quote';
    if (this.data.pid) url += '&pid=' + this.data.pid;
    wx.navigateTo({ url: url });
  },

  copyQuote() {
    wx.vibrateShort({type:'light'});
    var d = this.data;
    var lines = ["【装修预算参考】", ""];
    lines.push(d.summary);
    if (d.sourceTip) lines.push('说明：' + d.sourceTip);
    lines.push("价格口径：v" + (d.priceVersion || priceUtil.PRICE_VERSION));
    lines.push("");
    lines.push(d.mainLabel + "：" + d.mainRange);
    if (d.subRange) lines.push(d.subLabel + "：" + d.subRange);
    if (d.duration) lines.push("工期预估：" + d.duration);
    lines.push("");
    lines.push("费用构成：");
    d.detailRows.forEach(function(r) { lines.push("· " + (r.n || "") + "：" + (r.v || r)); });
    if (d.hasSupplied) { lines.push(""); lines.push("甲供（业主自购）：" + d.suppliedText); }
    if (d.hasPending) lines.push("待确认单价：" + d.pendingText);
    wx.setClipboardData({ data: lines.join("\n") });
  },

  // 手动调整某分项金额：回写数值并重算总价区间
  editDetail(e) {
    var gi = Number(e.currentTarget.dataset.gi);
    var i = Number(e.currentTarget.dataset.i);
    var grp = ((this.data.detailGroups || {}).list || [])[gi];
    var item = grp && grp.rows[i];
    if (!item) return;
    var that = this;
    wx.showModal({
      title: '调整：' + item.n,
      editable: true,
      // 明细里金额按「万」显示（1.2万），这里却只认「元」，师傅照着屏幕输就变成 1.2 元。
      // 现在两种都能认：写 12000 是 12000 元，写 1.2万 / 1.2w 也是 12000 元。
      placeholderText: '当前 ' + item.v + '，可输 12000 或 1.2万',
      success(res) {
        if (!res.confirm || !res.content) return;
        var raw = String(res.content).trim();
        var m = raw.match(/^([\d.]+)\s*(万|w|W)$/);
        var v = m ? (parseFloat(m[1]) * 10000) : Number(raw.replace(/[^\d.]/g, ''));
        if (!v || v <= 0) { wx.showToast({ title: '请输入有效数字', icon: 'none' }); return; }
        // 多敲一个 0 就是十倍报价：单项封顶 100 万，超了先让用户核对位数
        if (v > 1000000) { wx.showToast({ title: '金额超过 100 万，请核对位数', icon: 'none' }); return; }
        item.v = '¥' + Math.round(v).toLocaleString();
        item.l = Math.round(v);
        item.h = Math.round(v);
        item.adjusted = true;
        that.recalcDetail();
        wx.showToast({ title: '已调整并重算总价', icon: 'success' });
      }
    });
  },

  // 按当前明细重算总价：本地口径重新应用档次/全包系数，远程口径保留服务端系数
  recalcDetail() {
    var d = this.data;
    var rows = d.detailRows || [];
    if (!rows.length) return;
    var self = this;
    var mainRange, halfRange, mid, isFull;

    if (d.quoteKind === 'local') {
      isFull = d.calcIsFull !== false;
      // 管理费按其他分项重新计提；手工改过管理费则保留人工值
      var mgmt = null;
      rows.forEach(function (r) {
        if (!r.adjusted && String(r.n || '').indexOf('管理费') === 0) mgmt = r;
      });
      var sumL = 0, sumH = 0;
      rows.forEach(function (r) {
        if (r === mgmt) return;
        sumL += Number(r.l) || 0;
        sumH += Number(r.h) || 0;
      });
      if (mgmt) {
        mgmt.l = Math.round(sumL * 0.05);
        mgmt.h = Math.round(sumH * 0.05);
        mgmt.v = '约' + self.fmt(mgmt.l) + '~' + self.fmt(mgmt.h);
        sumL += mgmt.l;
        sumH += mgmt.h;
      }
      var fL = sumL, fH = sumH;
      if (d.calcAligned) {
        // 整体报价的本地兜底：明细是原始成本，重算时再乘管理费/旧房/档次/全包系数
        var fee = (d.calcOld ? priceUtil.OLD_SURCHARGE : 1) * priceUtil.MGMT_FEE *
          (priceUtil.GRADE_FACTOR[d.calcGrade] || 1);
        fL = Math.round(sumL * fee * (isFull ? FULL_RATIO : 1));
        fH = Math.round(sumH * fee * (isFull ? FULL_RATIO : 1));
      }
      mainRange = fL === fH
        ? '约' + self.wan(fL) + '万'
        : self.wan(fL) + '万 ~ ' + self.wan(fH) + '万';
      if (isFull) {
        var mainL = 0, mainH = 0;
        rows.forEach(function (r) {
          if (r.g === '主材' || r.g === 'main') { mainL += Number(r.l) || 0; mainH += Number(r.h) || 0; }
        });
        // 局部翻新明细是最终金额：全包差额即主材及其管理费；整体兜底仍按 1.6 反算
        var hL = d.calcAligned ? Math.round(fL / FULL_RATIO) : Math.round(fL - mainL * 1.05);
        var hH = d.calcAligned ? Math.round(fH / FULL_RATIO) : Math.round(fH - mainH * 1.05);
        halfRange = hL === hH
          ? '约' + self.wan(hL) + '万'
          : '约' + self.wan(hL) + '万 ~ ' + self.wan(hH) + '万';
      } else {
        halfRange = mainRange;
      }
      mid = '参考中值约' + self.wan((fL + fH) / 2) + '万';
    } else {
      var labor = 0, mainSum = 0;
      rows.forEach(function (r) {
        var amt = Number(r.l) || 0;
        if (r.g === 'main' || r.g === '主材') mainSum += amt;
        else labor += amt;
      });
      var factor = Number(d.calcFactor) || 1;
      // v2：主材按面价原样计入，系数只放大人工辅材；旧口径整体乘系数
      var half = Number(d.calcVer) >= 2 ? Math.round(labor * factor) : 0;
      var total = Number(d.calcVer) >= 2
        ? half + mainSum
        : Math.round((labor + mainSum) * factor);
      // 手工改过的金额要回写到原始分项，否则导出的明细表仍是改价前的数字
      this.syncEditsToSheet(rows);
      if (this._calcMeta) {
        if (Number(d.calcVer) >= 2) {
          this._calcMeta.halfTotal = half;
          this._calcMeta.mainTotal = mainSum;
        }
        this._calcMeta.total = total;
      }
      // 半包报价改完明细仍是半包：写死 true 会把结果区翻成全包，还多出一行半包参考
      isFull = d.calcIsFull !== false;
      mainRange = '约' + self.wan(total) + '万';
      halfRange = '约' + self.wan(Number(d.calcVer) >= 2 ? half : Math.round(total * 0.6)) + '万';
      mid = '参考总价约' + self.wan(total) + '万';
    }
    if (mid && sameMoney(mainRange, mid)) mid = '';

    this.setData({
      detailRows: rows,
      detailGroups: this.groupRows(rows),
      mainRange: mainRange,
      fullRange: mainRange,
      resultMid: mid,
      halfRange: halfRange,
      subRange: isFull ? halfRange : '',
      isFullMode: isFull
    });
    // 手工调明细是直接改这份已存档的报价，逐次弹确认没法用，这里保持静默落库
    if (this.data.pid) this.archiveQuote(this.buildQuotePayload(), { confirm: false });
    this.persistEdits();
  },

  // 手工改价随项目保存：下次进页面能看出改过哪几项，重新估算前也会拿它做提醒。
  persistEdits() {
    if (!this.data.pid) return;
    var edits = [];
    (this.data.detailRows || []).forEach(function (r) {
      if (!r.adjusted) return;
      edits.push({
        gi: Array.isArray(r.gi) ? r.gi : null,
        mk: r.mk == null ? null : r.mk,
        n: r.n || '',
        amount: Number(r.l) || 0
      });
    });
    try {
      var p = getApp().getProject(this.data.pid);
      if (!p) return;
      if (edits.length) p.quoteEdits = edits;
      else delete p.quoteEdits;
      // 这里静默落库，但写失败必须说出来：下次进页面看不出改过价，重新估算也不会再提醒
      if (!getApp().saveProject(p)) wx.showToast({ title: '改价未保存，请重试', icon: 'none' });
    } catch (e) {}
  },

  // 手工调价回写：只改被调过的那一条，同名不同面的项目不会被一起改掉
  syncEditsToSheet(rows) {
    var rooms = this._calcRooms || [];
    var mains = this._calcMain || [];
    rows.forEach(function (r) {
      if (!r.adjusted) return;
      var amt = Number(r.l) || 0;
      if (r.g === 'main' || r.g === '主材') {
        var m = mains[r.mk];
        if (!m) return;
        var mq = Number(m.qty) || 1;
        m.qty = mq;
        m.price = Math.round((amt / mq) * 100) / 100;
        m.subtotal = amt;
        return;
      }
      var g = r.gi;
      if (!g) return;
      var room = rooms[g[0]];
      var cat = room && room.categories && room.categories[g[1]];
      var it = cat && cat.items && cat.items[g[2]];
      if (!it) return;
      var qty = Number(it.qty) || 0;
      it.subtotal = amt;
      if (qty > 0) it.price = Math.round((amt / qty) * 100) / 100;
    });
  },

  // 6 列明细单要的是带数量/单价/备注的原始分项。存档是整份替换，静默重算和
  // 「存为项目」不带 sheet 就会把它抹掉，历史报价再导出只剩摘要行。
  quoteSheet() {
    if (this._calcRooms && this._calcRooms.length && this._calcMeta) {
      return {
        rooms: this._calcRooms,
        mainItems: this._calcMain || [],
        supplied: this._calcSupplied || [],
        pending: this._calcPending || [],
        meta: this._calcMeta
      };
    }
    // 本次没算过（回显存档后直接改价）：沿用项目里已存的那份，别把明细单来源清空。
    // 本地估算没有原始分项，也不能把上一次远程报价的明细单混进来。
    if (this.data.quoteKind === 'local') return null;
    var p = this.data.pid ? getApp().getProject(this.data.pid) : null;
    return (p && p.quote && p.quote.sheet) || null;
  },

  buildQuotePayload() {
    var d = this.data;
    var out = {
      summary: d.summary,
      mode: d.isFullMode ? 'full' : 'half',
      mainRange: d.mainRange,
      fullRange: d.fullRange,
      halfRange: d.halfRange,
      duration: d.duration,
      detailRows: d.detailRows,
      quoteAt: new Date().toLocaleString(),
      source: d.quoteSource || '',
      kind: d.quoteKind || '',
      priceVersion: d.priceVersion || priceUtil.PRICE_VERSION,
      calc: d.quoteKind === 'local'
        ? { grade: d.calcGrade, isFull: d.calcIsFull, aligned: !!d.calcAligned, old: !!d.calcOld }
        : { factor: d.calcFactor }
    };
    var sheet = this.quoteSheet();
    if (sheet) out.sheet = sheet;
    return out;
  },

  exportQuote() {
    wx.vibrateShort({type:'medium'});
    if (!this.data.showResult) { wx.showToast({ title: '请先估算', icon: 'none' }); return; }
    var that = this;
    wx.showActionSheet({
      itemList: ['导出图片（发微信）', '导出 Excel（存档/打印）', '主材明细 Excel（采购/对账）', '客户成交版 Excel（签字生效）', '复制报价文字'],
      success(res) {
        if (res.tapIndex === 0) that.exportQuoteImage();
        else if (res.tapIndex === 1) that.exportQuoteXlsx();
        else if (res.tapIndex === 2) that.exportMainXlsx();
        else if (res.tapIndex === 3) that.exportQuoteXlsx({ final: true });
        else if (res.tapIndex === 4) that.copyQuote();
      }
    });
  },

  // 导出主材与设备明细表：我方报价主材带数量单价并出合计，甲供与待确认只列清单
  exportMainXlsx() {
    var d = this.data;
    if (!d.showResult) { wx.showToast({ title: '请先估算', icon: 'none' }); return; }
    var comp = getApp().getCompany();
    var p = d.pid ? getApp().getProject(d.pid) : null;
    var meta = this._calcMeta || {};
    var dt = new Date();
    var stamp = '' + dt.getFullYear() + ('0' + (dt.getMonth() + 1)).slice(-2) + ('0' + dt.getDate()).slice(-2);
    var fileName = '主材明细-' + stamp + '.xlsx';
    var tplCfg = quoteTpl.get();
    var sheet = mainSheet.build({
      brand: comp.brand || '',
      projectName: (p && p.name) || '',
      mode: meta.mode || (d.isFullMode === false ? 'half' : 'full'),
      old: meta.old,
      priceVersion: d.priceVersion || priceUtil.PRICE_VERSION,
      date: dt.toLocaleDateString(),
      mainItems: this._calcMain || [],
      supplied: this._calcSupplied || [],
      pending: this._calcPending || [],
      fontSize: quoteTpl.bodyPt(tplCfg.fontSize)
    });
    wx.showLoading({ title: '生成表格...', mask: true });
    xlsx.exportFile(fileName, [sheet], function (r) {
      wx.hideLoading();
      if (r.ok) wx.showToast({ title: '已生成，可右上角转发', icon: 'none' });
      else wx.showToast({ title: r.msg || '导出失败', icon: 'none' });
    });
  },

  // 导出 Excel 版报价单：客户版按 2608 六列结构，带客户信息、甲供清单、
  // 商务条款与签字栏，可直接打印或转发；不含现场照片。
  exportQuoteXlsx(opts) {
    var fin = !!(opts && opts.final);
    var d = this.data;
    if (!d.showResult) { wx.showToast({ title: '请先估算', icon: 'none' }); return; }
    // 成交版是直接发业主的成交价格文件：不允许带未定价项，也不允许本地估算兜底数
    if (fin) {
      var pend = (this._calcPending || []).filter(Boolean);
      if (pend.length) {
        wx.showToast({ title: '还有待确认单价：' + pend.slice(0, 3).join('、'), icon: 'none' });
        return;
      }
      if (d.quoteKind !== 'remote') {
        wx.showToast({ title: '当前为本地估算，请联网重新估算后再导成交版', icon: 'none' });
        return;
      }
      if (!(this._calcRooms && this._calcRooms.length && this._calcMeta)) {
        wx.showToast({ title: '成交版需要完整明细，历史报价请导存档版', icon: 'none' });
        return;
      }
    }
    var comp = getApp().getCompany();
    var p = d.pid ? getApp().getProject(d.pid) : null;
    var dt = new Date();
    var stamp = '' + dt.getFullYear() + ('0' + (dt.getMonth() + 1)).slice(-2) + ('0' + dt.getDate()).slice(-2);
    var fileName = (fin ? '成交报价单-' : '报价单-') + stamp + '.xlsx';
    var done = function (r) {
      wx.hideLoading();
      if (r.ok) wx.showToast({ title: '已生成，可右上角转发', icon: 'none' });
      else wx.showToast({ title: r.msg || '导出失败', icon: 'none' });
    };

    // 分项明细齐全时按师傅的表格样式出 6 列明细单；历史报价只剩摘要行就退回汇总版
    if (this._calcRooms && this._calcRooms.length && this._calcMeta) {
      var meta = this._calcMeta;
      var tplCfg = quoteTpl.get();
      var sheet = quoteSheet.build({
        brand: comp.brand || '',
        projectName: (p && p.name) || '',
        area: meta.area || d.whArea,
        inner: meta.inner || 0,
        old: meta.old,
        mode: meta.mode,
        grade: meta.grade,
        priceVersion: d.priceVersion || priceUtil.PRICE_VERSION,
        rooms: this._calcRooms,
        mainItems: this._calcMain || [],
        supplied: this._calcSupplied || [],
        pending: this._calcPending || [],
        duration: d.duration || '',
        customer: p ? { name: p.name || '', phone: p.phone || '', addr: p.addr || '' } : null,
        halfTotal: meta.halfTotal,
        total: meta.total,
        date: dt.toLocaleDateString(),
        final: fin,
        tpl: tplCfg,
        fontSize: quoteTpl.bodyPt(tplCfg.fontSize)
      });
      wx.showLoading({ title: '生成表格...', mask: true });
      xlsx.exportFile(fileName, [sheet], done);
      return;
    }

    var isFull = d.isFullMode !== false;
    var mainLabel = d.mainLabel || d.resultLabel || '参考报价';
    var gLabel = { remove: '拆除', work: '施工', main: '主材', other: '其他', 拆除: '拆除', 施工: '施工', 主材: '主材', 其他: '其他' };
    var rows = [];
    var bold = { 0: 1, 4: 1 };

    rows.push([quoteTpl.title(comp.brand || '')]);
    rows.push(['品牌', comp.brand || '装修助手', '项目', (p && p.name) || '未关联项目']);
    rows.push(['客户', (p && p.name) || '未填', '电话', (p && p.phone) || '未填']);
    if (p && p.addr) rows.push(['地址', p.addr, '', '']);
    rows.push(['报价口径', d.summary || '', '报价时间', new Date().toLocaleDateString()]);
    rows.push(['计价方式', mainLabel, '工期', d.duration || '—']);
    rows.push(['类别', '费用项目', '金额（元）', '备注']);
    rows.push([]);

    (d.detailRows || []).forEach(function (r) {
      var lo = Number(r.l) || 0;
      var hi = Number(r.h) || 0;
      var mid = Math.round((lo + hi) / 2);
      rows.push([gLabel[r.g] || '施工', r.n || '', mid, lo !== hi ? '区间中值' : '']);
    });

    rows.push([]);
    bold[rows.length] = 1;
    rows.push(['', mainLabel, d.mainRange || '', '']);
    if (d.subRange) {
      rows.push(['', d.subLabel || '半包参考', d.subRange, '']);
    }
    if (d.resultMid) {
      rows.push(['', '参考中值', d.resultMid.replace(/^参考(总价|中值)/, ''), '']);
    }

    rows.push([]);
    rows.push(['说明', '本表为参考报价，' + (d.tax ? d.tax + '，' : '') + '以实际选样与合同为准']);
    rows.push(['', '垃圾清运费 650 元/户、材料上楼费 760 元/户、开关面板安装 650 元/户']);
    rows.push(['', isFull
      ? '全包含「主材及其他」列出的主材与设备；未列出的门、窗、洁具、灯具、五金默认业主自购（甲供）'
      : '半包不含主材：洁具、灯具、开关、门、地板、瓷砖、石材、地漏、五金默认业主自购（甲供）；标「我方报价」的更换项已单列']);
    if (d.hasSupplied) rows.push(['', '甲供（业主自购）：' + d.suppliedText]);
    if (d.hasPending) rows.push(['', '待确认单价：' + d.pendingText]);
    if (d.sourceTip) rows.push(['', d.sourceTip]);
    rows.push(['', '价格口径 v' + (d.priceVersion || priceUtil.PRICE_VERSION)]);

    wx.showLoading({ title: '生成表格...', mask: true });
    xlsx.exportFile(fileName, [{
      name: '报价单',
      rows: rows,
      opts: {
        colWidths: [14, 46, 16, 22],
        boldRows: bold,
        numberCols: { 2: 1 },
        merges: ['A1:D1']
      }
    }], done);
  },

  // 导出图片版报价单
  exportQuoteImage() {
    wx.vibrateShort({type:'medium'});
    var d = this.data;
    if (!d.showResult) { wx.showToast({ title: '请先估算', icon: 'none' }); return; }
    var that = this;
    var allRows = d.detailRows || [];
    var MAX_ROWS = 24;
    var rows = allRows.slice(0, MAX_ROWS);
    var hidden = allRows.length - rows.length;
    var mainLabel = d.mainLabel || d.resultLabel || '参考区间';
    var mainRange = d.mainRange || d.fullRange;
    var hasSub = !!d.subRange;
    var W = 750;
    var tplCfg = quoteTpl.get();
    var imgTitle = quoteTpl.title(getApp().getCompany().brand || '', tplCfg);
    // 自定义标题最多 30 字，按字数收字号，避免超出图片宽度
    var titleFs = Math.max(20, Math.min(32, Math.floor(660 / Math.max(1, imgTitle.length))));

    // 与下方绘制使用同一套纵向布局，避免页脚压住明细或画布截断
    var y0 = 210;
    y0 += 45 + 35 + 38;
    if (d.sourceTip) y0 += 32;
    if (hasSub) y0 += 38;
    if (d.duration) y0 += 34;
    var dividerY = y0 + 6;
    var rowsTop = dividerY + 40;
    var H = Math.max(560, rowsTop + rows.length * 44 + (hidden ? 44 : 0) + 100);

    this.setData({ exportH: H }, function () {
      wx.showLoading({ title: '生成报价图...' });
      var ctx = wx.createCanvasContext('quoteCanvas', that);

      ctx.setFillStyle('#ffffff');
      ctx.fillRect(0, 0, W, H);

      ctx.setFillStyle('#c0392b');
      ctx.fillRect(0, 0, W, 140);
      ctx.setFillStyle('#ffffff');
      ctx.setFontSize(titleFs);
      ctx.setTextAlign('center');
      ctx.fillText(imgTitle, W / 2, 60);
      ctx.setFontSize(22);
      ctx.fillText(d.summary || '', W / 2, 100);

      ctx.setFillStyle('#999');
      ctx.setFontSize(20);
      ctx.setTextAlign('right');
      ctx.fillText(new Date().toLocaleDateString(), W - 40, 170);
      ctx.setTextAlign('left');
      ctx.setFillStyle('#b0b0b0');
      ctx.setFontSize(18);
      ctx.fillText('价格口径 v' + (d.priceVersion || priceUtil.PRICE_VERSION), 40, 170);

      var y = 210;
      ctx.setTextAlign('left');
      ctx.setFillStyle('#c0392b');
      ctx.setFontSize(22);
      ctx.fillText(mainLabel, 40, y);
      y += 45;
      ctx.setFillStyle('#1a1a1a');
      ctx.setFontSize(36);
      ctx.fillText(mainRange, 40, y);
      y += 35;
      ctx.setFillStyle('#888');
      ctx.setFontSize(20);
      ctx.fillText(d.resultMid || '', 40, y);
      y += 38;
      if (d.sourceTip) {
        ctx.setFillStyle('#b9770e');
        ctx.setFontSize(18);
        ctx.fillText(d.sourceTip, 40, y);
        y += 32;
      }
      if (hasSub) {
        ctx.setFillStyle('#666');
        ctx.setFontSize(22);
        ctx.fillText(d.subLabel + '：' + d.subRange, 40, y);
        y += 38;
      }
      if (d.duration) {
        ctx.setFillStyle('#666');
        ctx.setFontSize(22);
        ctx.fillText('工期预估：' + d.duration, 40, y);
        y += 34;
      }

      ctx.setStrokeStyle('#eee');
      ctx.beginPath();
      ctx.moveTo(40, dividerY);
      ctx.lineTo(W - 40, dividerY);
      ctx.stroke();

      y = rowsTop;
      ctx.setFillStyle('#333');
      ctx.setFontSize(24);
      ctx.fillText('费用构成', 40, y);
      y += 36;
      rows.forEach(function (r) {
        var name = String(r.n || '');
        if (name.length > 28) name = name.slice(0, 27) + '…';
        ctx.setFillStyle('#555');
        ctx.setFontSize(22);
        ctx.fillText(name, 40, y);
        ctx.setTextAlign('right');
        ctx.fillText(r.v || '', W - 40, y);
        ctx.setTextAlign('left');
        y += 44;
      });
      if (hidden) {
        ctx.setFillStyle('#999');
        ctx.setFontSize(20);
        // 原来写"完整明细见小程序"，可业主根本没有被分享的途径，等于一句空话。
        // 改成留联系电话，想看完整版可以直接问。
        var comp0 = getApp().getCompany();
        var tail = comp0.phone ? '，完整明细请联系 ' + comp0.phone : '，完整明细请向施工方索取';
        ctx.fillText('共 ' + allRows.length + ' 项，图中展示前 ' + MAX_ROWS + ' 项' + tail, 40, y);
      }

      var comp = getApp().getCompany();
      var phoneFmt = String(comp.phone || '').replace(/(\d{3})(\d{4})(\d{4})/, '$1-$2-$3');
      var footer = comp.brand || '装修助手';
      if (phoneFmt) footer += ' · 量房咨询 ' + phoneFmt;
      ctx.setFillStyle('#c0392b');
      ctx.fillRect(0, H - 60, W, 60);
      ctx.setFillStyle('#fff');
      ctx.setFontSize(22);
      ctx.setTextAlign('center');
      ctx.fillText(footer, W / 2, H - 22);

      ctx.draw(false, function () {
        setTimeout(function () {
          wx.canvasToTempFilePath({
            canvasId: 'quoteCanvas',
            x: 0, y: 0, width: W, height: H,
            destWidth: W * 2, destHeight: H * 2,
            success: function (res) {
              wx.hideLoading();
              wx.saveImageToPhotosAlbum({
                filePath: res.tempFilePath,
                success: function () {
                  wx.showModal({
                    title: '已保存到相册',
                    content: '报价图已保存，可发微信给业主查看。',
                    showCancel: false
                  });
                },
                fail: function () {
                  wx.previewImage({ urls: [res.tempFilePath] });
                }
              });
            },
            fail: function () {
              wx.hideLoading();
              wx.showToast({ title: '生成失败', icon: 'none' });
            }
          }, that);
        }, 400);
      });
    });
  },

  archiveQuote(quote, opts) {
    if (!this.data.pid) return false;
    try {
      var app = getApp();
      var p = app.getProject(this.data.pid);
      if (!p) {
        // 项目读不到（存储写满、项目被删）时不能落到默认的「已存入项目」
        this.setData({ archiveState: 'kept' });
        return false;
      }
      this._lastQuotePayload = quote;
      var that = this;
      var write = function () {
        p.quote = quote;
        p.sectionTimes = Object.assign({}, p.sectionTimes || {}, { quote: Date.now() });
        var ok = app.saveProject(p);
        that.setData({ archiveState: ok ? 'saved' : 'kept' });
        return ok;
      };
      // 覆盖已有报价前先问一句，避免用默认面积算出的结果静默替换真实报价
      if (p.quote && (!opts || opts.confirm !== false)) {
        wx.showModal({
          title: '覆盖项目报价',
          content: '项目里已有报价记录，是否用本次估算替换？',
          confirmText: '覆盖',
          cancelText: '保留',
          success: function (res) {
            if (res.confirm) write();
            else that.setData({ archiveState: 'kept' });
          }
        });
        return true;
      }
      return write();
    } catch (e) { return false; }
  },

  // 用户点了「保留」之后，仍可从结果区手动覆盖
  saveToProject() {
    if (!this.data.pid || !this.data.showResult) return;
    if (this.archiveQuote(this._lastQuotePayload || this.buildQuotePayload(), { confirm: false })) {
      wx.showToast({ title: '已更新项目报价', icon: 'success' });
    }
  },

  // 从首页直接进报价时没有项目，算完的结果存不下来：
  // 这里现场建一个项目再归档，后面的材料、施工、分享都挂在这个 pid 上。
  saveAsProject() {
    wx.vibrateShort({type:'light'});
    var d = this.data;
    if (!d.showResult) { wx.showToast({ title: '请先估算', icon: 'none' }); return; }
    if (d.pid) { wx.showToast({ title: '已存入当前项目', icon: 'none' }); return; }
    var that = this;
    wx.showModal({
      title: '存为项目',
      editable: true,
      placeholderText: '客户称呼（可留空）',
      confirmText: '保存',
      success(res) {
        if (!res.confirm) return;
        var pid = getApp().createProject(String(res.content || '').trim());
        if (!pid) { wx.showToast({ title: '保存失败，请重试', icon: 'none' }); return; }
        that.setData({ pid: pid });
        getApp().setCurrentProject(pid);
        that.archiveQuote(that.buildQuotePayload());
        that.saveDraft();
        wx.showToast({ title: '已存为项目', icon: 'success' });
      }
    });
  },

  // 报价明细里有客户姓名/电话，转发链接只给首页，不带任何项目参数
  onShareAppMessage() {
    return require('../../utils/share.js').appCard('装修报价免费估 · 面积一填就出明细');
  }
})
