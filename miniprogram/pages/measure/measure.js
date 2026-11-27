var roomId = 0;
// 厨房门模式（推拉/平开）是项目级口径，存在报价卡；量房页据此决定厨房逐间门行是否显示，
// 与报价页记录回显同口径，避免一边录一边不计价。
var kitchenDoorMode = 'slide';
var common = require('../../utils/common.js');
var timeUtil = require('../../utils/time.js');
var photoUtil = require('../../utils/photo.js');
var photoRefs = require('../../utils/photo-refs.js');
var privacyUtil = require('../../utils/privacy.js');
var demoUtil = require('../../utils/demo.js');
var brandUtil = require('../../utils/brand.js');
var watermarkUtil = require('../../utils/watermark.js');
var photoMark = require('../../utils/photo-watermark.js');
var photoConfirm = require('../../utils/photo-confirm.js');
var photoAlbum = require('../../utils/photo-album.js');
var aboutContent = require('../../utils/about-content.js');
// 带 pid 进来但项目已经不在本机列表时的统一兜底（文案与客户档案页一致）
var projectMissing = require('../../utils/project-missing.js');
var ROOM_TYPES = ["客厅", "餐厅", "主卧", "次卧", "儿童房", "书房", "厨房", "卫生间", "阳台", "露台", "玄关", "衣帽间", "自定义"];

// 项目里没记厨房门就按推拉；量房页各处统一走这一份口径
function kitchenDoorOf(p) {
  return p && p.quoteSetup && p.quoteSetup.mat && p.quoteSetup.mat.kitchenDoor === 'swing' ? 'swing' : 'slide';
}

function wmStyleName(key) {
  var name = '水印';
  photoConfirm.STYLES.forEach(function (s) { if (s.key === key) name = s.name; });
  return name;
}

// 展示路径可能是 meta.local 指的本地副本，而 meta 的键是云端 URL，直接查会落空
function photoMetaOf(room, path) {
  var m = (room && room.photoMeta) || {};
  if (m[path]) return m[path];
  var hit = null;
  Object.keys(m).forEach(function (k) {
    if (!hit && m[k] && m[k].local === path) hit = m[k];
  });
  return hit || {};
}

function today() {
  var d = new Date();
  return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
}
function nowTime() {
  var d = new Date();
  return String(d.getHours()).padStart(2, "0") + ":" + String(d.getMinutes()).padStart(2, "0");
}
function hasValue(v) {
  return String(v == null ? "" : v).trim() !== "";
}
function toNum(v) {
  var n = parseFloat(v);
  return isFinite(n) ? n : 0;
}

// 问题项：按区域给项。瓷砖类只在厨卫阳出现——这些空间的墙地面本来就是瓷砖；
// 干区给乳胶漆/木地板能对应上的问题，避免卧室、书房出现「瓷砖空鼓」这种不合场景的选项。
var TILE_ISSUES = ["墙砖空鼓", "地砖空鼓"];
var DRY_ISSUES = ["墙面发霉", "地板起拱", "水电老化", "墙面裂缝", "门窗破损", "吊顶脱落"];
var ISSUE_MAP = {
  "客厅": DRY_ISSUES,
  "主卧": DRY_ISSUES,
  "次卧": DRY_ISSUES,
  "儿童房": DRY_ISSUES,
  "书房": DRY_ISSUES,
  "餐厅": DRY_ISSUES,
  "玄关": DRY_ISSUES,
  "衣帽间": DRY_ISSUES,
  "厨房": ["漏水", "水管老化", "下水不畅", "燃气管道", "防水失效"].concat(TILE_ISSUES, ["墙面发霉", "门窗破损", "吊顶脱落"]),
  "卫生间": ["漏水", "水管老化", "下水不畅", "防水失效"].concat(TILE_ISSUES, ["墙面发霉", "门窗破损", "吊顶脱落"]),
  "阳台": ["漏水", "下水不畅", "防水失效"].concat(TILE_ISSUES, ["墙面发霉", "门窗破损", "吊顶脱落"]),
  "其他": DRY_ISSUES
};
function issuesFor(name) {
  var n = (name || "").trim();
  if (ISSUE_MAP[n]) return ISSUE_MAP[n];
  if (n.indexOf("厨") >= 0) return ISSUE_MAP["厨房"];
  if (n.indexOf("卫") >= 0 || n.indexOf("浴") >= 0) return ISSUE_MAP["卫生间"];
  if (n.indexOf("阳") >= 0 || n.indexOf("露") >= 0) return ISSUE_MAP["阳台"];
  return DRY_ISSUES;
}

function calcRoomData(r) {
  var lRaw = String(r.l == null ? "" : r.l).trim();
  var wRaw = String(r.w == null ? "" : r.w).trim();
  var hRaw = String(r.h == null ? "" : r.h).trim();
  var l = toNum(lRaw), w = toNum(wRaw);
  var h = hRaw === "" ? 2.75 : toNum(hRaw);
  var errL = "", errW = "", errH = "";

  if (hasValue(lRaw) && (!isFinite(parseFloat(lRaw)) || l <= 0 || l > 50)) errL = "请输入 0–50m 的尺寸";
  if (hasValue(wRaw) && (!isFinite(parseFloat(wRaw)) || w <= 0 || w > 50)) errW = "请输入 0–50m 的尺寸";
  if (hasValue(lRaw) && !hasValue(wRaw) && !errL) errW = "请补填宽度";
  if (hasValue(wRaw) && !hasValue(lRaw) && !errW) errL = "请补填长度";
  if (hRaw !== "" && (!isFinite(parseFloat(hRaw)) || h <= 0 || h > 6)) errH = "层高需在 0–6m 之间";

  var valid = !errL && !errW && !errH && l > 0 && w > 0;
  r.errL = errL;
  r.errW = errW;
  r.errH = errH;
  r.valid = valid;
  r.incomplete = !valid;
  r.hEff = h;
  r.statusText = valid ? "尺寸已完成" : (hasValue(lRaw) || hasValue(wRaw) ? "尺寸未完成，不计入合计" : "尺寸未填写，不计入合计");
  r.floorArea = valid ? (l * w).toFixed(1) : "0.0";
  // 墙面按计价口径（厨卫阳周长×2.4、干区地面×3），和报价、材料、拆除自动量同源。
  // 层高只作现场记录，不再参与面积，避免量房显示和报价对不上。
  r.wallArea = valid ? demoUtil.dimsOf(r).wall.toFixed(1) : "0.0";
  return r;
}

function roomDisplayName(r) {
  if (r.type === "自定义") return (r.custom || "").trim() || "自定义";
  return r.type || r.name || "未命名";
}

// 拆改清单的 chips 与数量行：WXML 里不能算表达式，全部在这里算好。
function syncDemoChips(r) {
  var dm = demoUtil.normalize(r);
  var keys = demoUtil.partsFor(r.name || "");
  Object.keys(dm).forEach(function (k) {
    if (keys.indexOf(k) < 0) keys.push(k);
  });
  keys.sort(function (a, b) { return demoUtil.PARTS[a].order - demoUtil.PARTS[b].order; });
  r.demoChips = keys.map(function (k) {
    return { k: k, label: demoUtil.PARTS[k].label, on: !!dm[k] };
  });
  r.demoCount = keys.filter(function (k) { return !!dm[k]; }).length;
  // 自动量由房间尺寸决定，勾选芯片已经能看到选了哪些，不再重复铺数量输入行；
  // 只有隔墙/旧橱柜这类要师傅手填的项才保留输入框。
  r.demoRows = keys.filter(function (k) {
    return !!dm[k] && demoUtil.PARTS[k].src === 'manual';
  }).map(function (k) {
    var v = dm[k], p = demoUtil.PARTS[k];
    return {
      k: k, label: p.label, unit: p.unit,
      qty: typeof v.raw === "string" ? v.raw : String(v.qty)
    };
  });
  r.isKitchen = demoUtil.partsFor(r.name || "").indexOf("cabinet") >= 0;
  syncFinishChips(r);
  syncRepRows(r);
  return r;
}

// 做法与更换项：WXML 只负责渲染，选中态在 JS 里算好。
// 「不动」不再是芯片，未选就是不动；老房间的空值仍按默认做法显示为已选。
function syncFinishChips(r) {
  var opts = demoUtil.finishesFor(r.name || "");
  var st = demoUtil.finishState(r);
  var chips = function (list, val) {
    return list.filter(function (o) { return o.k !== 'none'; }).map(function (o) {
      return { k: o.k, label: o.label, on: val === o.k };
    });
  };
  r.finishOpts = {
    floor: chips(opts.floor, st.floor),
    wall: chips(opts.wall, st.wall)
  };
  // 局部修补默认方案里本来包含，现改为量房勾选才计
  r.repairSupported = demoUtil.supportsRepair(r);
  r.repairOn = !!r.wallRepair;
  // 砖缝处理只对贴砖地面开放：默认填缝，选美缝才按墙地砖面积加价
  var jt = demoUtil.jointOf(r);
  r.jointOpts = jt ? [
    { k: 'grout', label: '填缝', on: jt === 'grout' },
    { k: 'seam', label: '美缝', on: jt === 'seam' }
  ] : [];
  return r;
}

function syncRepRows(r) {
  // 行结构（门开关、窗逐扇面积、其余数量）统一由 utils/demo.js 生成，
  // 报价页调整同一批更换项时复用同一份口径。
  // 只渲染选中的更换项；没选的当业主自购，不占屏也不进报价。
  var rows = demoUtil.repRows(r, kitchenDoorMode);
  r.repChips = demoUtil.repChipView(rows);
  r.repRows = rows.filter(function (x) { return x.on; });
  var dev = demoUtil.deviceRows(r);
  r.devChips = dev.chips;
  r.devRows = dev.rows;
  return r;
}

// 折叠起来时用一行摘要交代做法/更换项，避免用户以为没记。
// 文案口径放 utils/demo.js：报价页也能改更换项，两边必须用同一份。
function syncFinishSummary(r) {
  return demoUtil.syncSummary(r, kitchenDoorMode);
}

// WXML 不支持 indexOf 之类的表达式，选中态必须在 JS 里算好再渲染。
function syncIssueChips(r) {
  var issues = r.issues || [];
  r.issueChips = (r.issueOpts || []).map(function (opt) {
    return { text: opt, on: issues.indexOf(opt) >= 0 };
  });
  return r;
}

function applyRoomType(r, type) {
  r.type = type;
  r.typeIndex = ROOM_TYPES.indexOf(type);
  if (type !== "自定义") r.custom = "";
  r.name = roomDisplayName(r);
  var opts = issuesFor(r.name).slice();
  (r.issues || []).forEach(function (i) {
    if (opts.indexOf(i) < 0) opts.push(i);
  });
  r.issueOpts = opts;
  // 房间类型决定能拆什么（厨房才有橱柜、卫生间才有洁具），chips 要跟着换
  if (r.demo || r.demoChips) syncDemoChips(r);
  syncFinishChips(r);
  syncFinishSummary(r);
  return syncIssueChips(r);
}

function normalizeRoom(r) {
  if (!r || typeof r !== "object") r = {};
  var rid = parseInt(r.id, 10);
  if (!isFinite(rid) || rid <= 0) {
    roomId++;
    r.id = roomId;
  } else {
    r.id = rid;
  }
  var type = r.type;
  if (ROOM_TYPES.indexOf(type) < 0) {
    if (r.name && ROOM_TYPES.indexOf(r.name) >= 0) type = r.name;
    else if (r.name) type = "自定义";
    else type = "客厅";
  }
  if (type === "自定义") {
    if (r.custom == null) r.custom = "";
    if (!r.custom && r.name && r.name !== "自定义" && ROOM_TYPES.indexOf(r.name) < 0) r.custom = r.name;
  } else {
    r.custom = "";
  }
  r.type = type;
  r.typeIndex = ROOM_TYPES.indexOf(type);
  r.name = roomDisplayName(r);
  r.l = r.l == null ? "" : String(r.l);
  r.w = r.w == null ? "" : String(r.w);
  r.h = r.h == null ? "" : String(r.h);
  r.note = r.note || "";
  r.issues = r.issues || [];
  r.photos = r.photos || [];
  r.photoMeta = r.photoMeta || {};
  // 问题项按当前房间类型重算：配置改了以后旧项目也能拿到新清单，
  // 已经勾过的问题（包括自定义）继续保留，不因换配置而丢。
  var issueOpts = issuesFor(r.name).slice();
  (r.issues || []).forEach(function (i) {
    if (issueOpts.indexOf(i) < 0) issueOpts.push(i);
  });
  r.issueOpts = issueOpts;
  syncIssueChips(r);
  if (r.open == null) r.open = true;
  // 橱柜沿用旧的 cabinetLen 字段；门/窗/洁具是同一套「数量 + 甲供|含报价」
  r.cabinetLen = r.cabinetLen == null ? "" : String(r.cabinetLen);
  ['doorQty', 'winQty', 'fixQty'].forEach(function (k) {
    r[k] = r[k] == null ? "" : String(r[k]);
  });
  // 每间可有多扇窗：逐扇记宽×高，面积相加后写回 winQty 供报价使用
  r.windows = (Array.isArray(r.windows) ? r.windows : []).map(function (x) {
    return {
      w: x && x.w != null ? String(x.w) : '',
      h: x && x.h != null ? String(x.h) : ''
    };
  });
  // 更换项/设备的供应方式不再由量房页决定：勾选即我方报价，不选即业主自购。
  // 旧版本把空值写成业主自购，这里一次性迁掉，避免升级后历史项被当成甲供。
  demoUtil.migrateRepSupply(r);
  // 空值=按默认；改过房间类型后失效的旧做法（如客厅木地板改成厨房）清回默认
  var finState = demoUtil.finishState(r);
  if (!finState.floorSet) r.floorFinish = '';
  if (!finState.wallSet) r.wallFinish = '';
  // 地面不贴砖就没有砖缝口径，清掉失效的美缝选择，避免重新贴砖时自动变回美缝
  if (!demoUtil.jointOf(r)) r.joint = '';
  calcRoomData(r);
  // 尺寸算完才有 hEff，自动数量放在这之后补
  demoUtil.syncAuto(r);
  syncDemoChips(r);
  // 房间内分区折叠：首屏先给尺寸，「问题与拆改」默认收起；
  // 旧数据里由默认值展开的（没记 touched）也收起来，用户手动展开过才记住。
  if (r.issuesOpen == null || (r.issuesOpen === true && !r.issuesOpenTouched)) r.issuesOpen = false;
  if (r.mediaOpen == null) r.mediaOpen = true;
  if (r.finishOpen == null) {
    r.finishOpen = !!(r.floorFinish === 'wood' || r.floorFinish === 'none' ||
      r.wallFinish === 'wallcloth' || r.wallFinish === 'none' ||
      (r.repRows || []).length || (r.devRows || []).length);
  }
  syncFinishSummary(r);
  return r;
}

function syncRoomId(rooms) {
  (rooms || []).forEach(function (r) {
    var id = parseInt(r.id, 10);
    if (isFinite(id) && id > roomId) roomId = id;
  });
}

// 旧草稿/旧项目里可能已有重复 id（模块级计数归零、字符串 id 等历史原因）。
// 重复 id 会让云端按 room id 合并时把两个房间并成一个，所以在加载时就地改号：
// 先取最大 id，重复/非法的从最大值往后顺延，保证本页新加的房间也不会撞。
function ensureRoomIds(rooms) {
  var max = 0;
  (rooms || []).forEach(function (r) {
    var id = parseInt(r.id, 10);
    if (isFinite(id) && id > max) max = id;
  });
  var seen = {};
  (rooms || []).forEach(function (r) {
    var id = parseInt(r.id, 10);
    if (!isFinite(id) || id <= 0 || seen[id]) r.id = ++max;
    else seen[id] = true;
  });
  roomId = max;
  return rooms;
}

// 房间级同步时间：每次内容修改都更新，合并时据此取新版本
function touchRoom(r) {
  if (r) r.updatedAt = Date.now();
  return r;
}

function mergeDeleted(a, b) {
  var out = {};
  [a, b].forEach(function (m) {
    Object.keys(m || {}).forEach(function (k) {
      var t = Number(m[k]) || 0;
      if (!out[k] || t > out[k]) out[k] = t;
    });
  });
  return out;
}

function mkRoom(name) {
  roomId++;
  var type = ROOM_TYPES.indexOf(name) >= 0 ? name : (name ? "自定义" : "客厅");
  var custom = type === "自定义" && name !== "自定义" ? name : "";
  return normalizeRoom({
    id: roomId, type: type, custom: custom, name: name || type,
    l: "", w: "", h: "2.75", note: "",
    floorArea: "0.0", wallArea: "0.0",
    photos: [], photoMeta: {}, issues: [],
    issueOpts: issuesFor(name || type), open: true, updatedAt: Date.now(),
    // 新房间按新口径：做法不选=不动；老房间没有这个标记，继续按默认做法计入
    finishVer: demoUtil.FINISH_VER
  });
}

// 户型模板：一键添加房间（只用于首次空列表）
var LAYOUT_TYPES = ["单间公寓", "一室一厅", "两室一厅", "两室两厅", "两室两厅两卫", "三室一厅", "三室两厅", "三室两厅两卫", "四室两厅", "四室两厅两卫", "复式", "LOFT", "别墅"];
var LAYOUT_PRESETS = {
  "单间公寓": ["主卧", "厨房", "卫生间"],
  "一室一厅": ["客厅", "主卧", "厨房", "卫生间"],
  "两室一厅": ["客厅", "主卧", "次卧", "厨房", "卫生间", "阳台"],
  "两室两厅": ["客厅", "餐厅", "主卧", "次卧", "厨房", "卫生间", "阳台"],
  "两室两厅两卫": ["客厅", "餐厅", "主卧", "次卧", "厨房", "卫生间", "卫生间", "阳台"],
  "三室一厅": ["客厅", "主卧", "次卧", "书房", "厨房", "卫生间", "阳台"],
  "三室两厅": ["客厅", "餐厅", "主卧", "次卧", "书房", "厨房", "卫生间", "阳台"],
  "三室两厅两卫": ["客厅", "餐厅", "主卧", "次卧", "书房", "厨房", "卫生间", "卫生间", "阳台"],
  "四室两厅": ["客厅", "餐厅", "主卧", "次卧", "儿童房", "书房", "厨房", "卫生间", "阳台"],
  "四室两厅两卫": ["客厅", "餐厅", "主卧", "次卧", "儿童房", "书房", "厨房", "卫生间", "卫生间", "阳台"],
  "复式": ["客厅", "餐厅", "主卧", "次卧", "书房", "厨房", "卫生间", "卫生间", "阳台"],
  "LOFT": ["客厅", "餐厅", "主卧", "次卧", "厨房", "卫生间", "卫生间", "阳台"],
  "别墅": ["客厅", "餐厅", "主卧", "次卧", "儿童房", "书房", "衣帽间", "厨房", "卫生间", "卫生间", "阳台"]
};

function layoutIndex(layout) {
  return layout ? LAYOUT_TYPES.indexOf(layout) : -1;
}

// 页面不声明第三方语音插件；如后续在后台开通并配置 plugins，再恢复语音入口。

Page({
  data: {
    pid: "", name: "", phone: "", addr: "", surveyor: "",
    // 项目不存在兜底：nfFresh 非空才显示「按新客户重新量房」
    notFound: false, nfPid: '', nfText: '', nfFresh: '',
    infoOpen: true,
    date: today(), time: nowTime(), layout: "",
    lat: "", lng: "",
    locText: "",
    // 原来默认塞「客厅+主卧」两个空房间：只想量一居室得先删一个。
    // 改成一个起步，下面有「+ 添加房间」和常用房间快捷标签，多空间点一下就加。
    rooms: [mkRoom("客厅")],
    sumRooms: 0, totalRooms: 1, incompleteRooms: 0,
    sumFloor: "0.0", sumWall: "0.0",
    demoCount: 0, repCount: 0,
    roomTypes: ROOM_TYPES,
    layoutTypes: LAYOUT_TYPES,
    layoutIdx: -1,
    savedList: [],
    wm: null,
    exportH: 1200,
    wmCanvasW: 1, wmCanvasH: 1,
    saveStateText: "未保存",
    wmStyles: photoConfirm.STYLES,
    wmBar: { visible: false, style: '', count: 0 },
    postModal: false, postPrivate: false, postVersion: "short", postText: "",
    exportModal: false, exportPrivate: false,
    // 离线时照片改读本地副本：localMap 是「云端 URL → 本地路径」的映射
    useLocal: false, localMap: {}
  },

  markDirty() {
    this._dirty = true;
    if (this.data.saveStateText !== "保存中…") this.setData({ saveStateText: "保存中…" });
    this.scheduleDraft();
  },
  scheduleDraft() {
    var that = this;
    if (this._draftTimer) clearTimeout(this._draftTimer);
    this._draftTimer = setTimeout(function () {
      that._draftTimer = null;
      that.saveDraft();
    }, 600);
  },
  // 保存状态文案：原先一律"已存本机"，草稿和真正归档到项目分不出来。
  // 有 pid 说明已经归到某个项目下，没有就只是本机草稿，师傅换设备或清缓存会丢。
  setSaveState(ok) {
    var txt = this.data.pid ? "已存入项目" : "仅存草稿";
    this.setData({ saveStateText: ok ? txt : "保存失败" });
  },

  // 草稿只有一个槽位：保存项目A时不能把首页那份还没归属的草稿顺手清掉。
  // prePid 是保存前表单的归属——首页草稿存成新项目后，要清的正是它自己那份。
  // 不传 prePid 时按「表单归属没变」处理，不能退化成空串：
  // 空串会匹配上首页那份未归属草稿，等于又把别人的草稿清了。
  clearDraftFor(pid, prePid) {
    try {
      var d = wx.getStorageSync("measure-draft");
      if (!d) return;
      var pre = (prePid === undefined || prePid === null) ? pid : prePid;
      var dp = String(d.pid || '');
      if (dp === String(pid || '') || dp === String(pre || '')) {
        wx.removeStorageSync("measure-draft");
      }
    } catch (e) { /* 读不到草稿就不动它 */ }
  },

  saveDraft() {
    // 兜底态下这份表单不属于任何项目；measure-draft 是全局单槽，
    // 写下去就会把用户真正在录的那份量房草稿顶掉，且挂在找不回来的 pid 上。
    if (this.data.notFound) return false;
    if (this.data.pid && !getApp().getProject(this.data.pid)) {
      projectMissing.check(this, { pid: this.data.pid }, '也可以按新客户重新量房');
      return false;
    }
    try {
      wx.setStorageSync("measure-draft", {
        pid: this.data.pid,
        name: this.data.name, phone: this.data.phone, addr: this.data.addr,
        surveyor: this.data.surveyor,
        date: this.data.date, time: this.data.time,
        layout: this.data.layout, lat: this.data.lat, lng: this.data.lng,
        rooms: this.data.rooms,
        deletedRooms: this._deletedRooms || {},
        updatedAt: Date.now()
      });
      this.setSaveState(true);
      return true;
    } catch (e) {
      this.setData({ saveStateText: "保存失败" });
      return false;
    }
  },
  flushSave() {
    if (this._draftTimer) {
      clearTimeout(this._draftTimer);
      this._draftTimer = null;
    }
    // 只是查看项目不应触发保存和云同步
    if (!this._dirty) return;
    if (this.data.pid) {
      if (this.saveRecordSilent()) {
        this.clearDraftFor(this.data.pid);
        this._dirty = false;
        this.setSaveState(true);
        return;
      }
    }
    if (this.saveDraft()) this._dirty = false;
  },

  onName(e) {
    var that = this;
    this.setData({ name: e.detail.value }, function () { that.markDirty(); });
  },
  onPhone(e) {
    var that = this;
    this.setData({ phone: e.detail.value }, function () { that.markDirty(); });
  },
  onAddr(e) {
    var that = this;
    this.setData({ addr: e.detail.value }, function () { that.markDirty(); });
  },
  onSurveyor(e) {
    var that = this;
    this.setData({ surveyor: e.detail.value }, function () { that.markDirty(); });
  },
  onLayout(e) {
    var idx = Number(e.detail.value);
    var layout = this.data.layoutTypes[idx];
    var that = this;
    // 选择户型后，若当前是空列表，提示一键添加房间
    this.setData({ layout: layout, layoutIdx: idx }, function () { that.markDirty(); });
    if (this.data.rooms.length === 0 && LAYOUT_PRESETS[layout]) {
      wx.showModal({
        title: '按户型添加房间',
        content: '是否按"' + layout + '"一键添加' + LAYOUT_PRESETS[layout].length + '个房间？',
        confirmText: '添加', cancelText: '手动添加',
        success(res) {
          if (res.confirm) that.applyPreset(layout);
        }
      });
    }
  },
  applyPresetBtn() {
    if (!this.data.layout) { wx.showToast({ title: '请先选择户型', icon: 'none' }); return; }
    this.applyPreset(this.data.layout);
  },
  applyPreset(layout) {
    if (this.data.rooms.length > 0) {
      wx.showToast({ title: '已有房间，请逐个添加', icon: 'none' });
      return;
    }
    var preset = LAYOUT_PRESETS[layout] || [];
    var rooms = preset.map(function (n, i) {
      var r = mkRoom(n);
      r.h = "2.75";
      r.open = i === 0;
      return r;
    });
    this.setData({ rooms: rooms });
    this.recalc();
    this.markDirty();
    wx.showToast({ title: '已按户型添加' + rooms.length + '间', icon: 'success' });
  },
  onDate(e) {
    var that = this;
    this.setData({ date: e.detail.value }, function () { that.markDirty(); });
  },
  onTime(e) {
    var that = this;
    this.setData({ time: e.detail.value }, function () { that.markDirty(); });
  },

  // 选点失败原来一律提示「请检查定位权限」，但真实原因有四种：
  // 手机定位总开关、微信没有位置权限、隐私指引未同意、微信版本不支持。
  // 先做一次预检，能直接区分的就不要等接口报错。
  pickLocation() {
    var that = this;
    if (wx.getSystemSetting) {
      try {
        var sys = wx.getSystemSetting();
        if (sys && sys.locationEnabled === false) {
          this.showLocationHelp('system');
          return;
        }
      } catch (e) {}
    }
    if (wx.getSetting) {
      wx.getSetting({
        success(res) {
          if (res.authSetting && res.authSetting['scope.userLocation'] === false) {
            that.showLocationHelp('denied');
          } else {
            that.openLocationPicker();
          }
        },
        fail() { that.openLocationPicker(); }
      });
      return;
    }
    this.openLocationPicker();
  },

  openLocationPicker() {
    var that = this;
    wx.chooseLocation({
      success(res) {
        that.applyLocation(res.latitude, res.longitude, res);
      },
      fail(res) {
        that.onLocationFail(res);
      }
    });
  },

  onLocationFail(res) {
    var msg = String((res && (res.errMsg || res.errno)) || '');
    if (msg.indexOf('cancel') >= 0) return;
    if (/privacy/i.test(msg)) { this.showLocationHelp('privacy'); return; }
    if (/system permission|location service|location switch|location disabled/i.test(msg)) {
      this.showLocationHelp('system'); return;
    }
    if (/auth|authorize|permission denied/i.test(msg)) { this.showLocationHelp('denied'); return; }
    if (/not support|api need to be declared|invalid/i.test(msg)) {
      wx.showToast({ title: '当前微信版本不支持地图选点，请升级微信', icon: 'none' });
      return;
    }
    this.showLocationHelp('unknown', msg);
  },

  showLocationHelp(kind, raw) {
    var that = this;
    if (kind === 'privacy') {
      // 2.30.0 基础库没有 requirePrivacyAuthorize，让微信原生隐私弹窗自动处理：
      // 先打开隐私指引让用户同意，同意后重试 chooseLocation 即可
      wx.showModal({
        title: '需要先同意隐私保护',
        content: '地图选点会使用位置信息，请先查看并同意《小程序隐私保护指引》，然后再尝试选点。',
        confirmText: '查看指引',
        cancelText: '取消',
        success(r) {
          if (r.confirm) {
            privacyUtil.openContract();
          }
        }
      });
      return;
    }
    if (kind === 'system') {
      wx.showModal({
        title: '手机定位未开启',
        content: '请到手机设置里打开定位服务，并允许微信使用位置，然后再选点。也可以直接在上方手填小区/地址，保存和报价不受影响。',
        showCancel: false,
        confirmText: '知道了'
      });
      return;
    }
    if (kind === 'denied') {
      wx.showModal({
        title: '定位权限未开启',
        content: '地图选点需要位置权限。也可以直接在上方手填小区/地址，保存和报价不受影响。',
        confirmText: '去设置',
        cancelText: '手填地址',
        success(r) {
          if (!r.confirm || !wx.openSetting) return;
          wx.openSetting({
            success(setting) {
              if (setting.authSetting && setting.authSetting['scope.userLocation']) {
                that.openLocationPicker();
              }
            }
          });
        }
      });
      return;
    }
    // 现场排障：把微信原始报错摆出来，不然「选点失败」四个字定性不了是权限、隐私还是地图服务
    wx.showModal({
      title: '选点失败',
      content: '可以直接在上方手填小区/地址，保存和报价不受影响。\n\n微信返回：' + (raw || '无错误信息') + '\n（截图给开发者可加快定位问题）',
      showCancel: false,
      confirmText: '知道了'
    });
  },

  applyLocation(lat, lng, res) {
    var that = this;
    var la = Number(lat), ln = Number(lng);
    // 原来直接把 30.572815, 114.305238 这种原始坐标摆在页面上，师傅看不懂也不知道对不对。
    // 改成能读懂的说法，坐标只保留 2 位（约 1km 精度）够核对位置，也不会占半行。
    var text = '已记录现场位置 ' + la.toFixed(2) + '°N ' + ln.toFixed(2) + '°E（用于核对照片拍摄地）';
    var patch = {
      lat: la.toFixed(6),
      lng: ln.toFixed(6),
      locText: text
    };
    // 选点顺手把小区名带进地址：否则师傅选完点还得再手打一遍地址。
    var picked = String((res && (res.name || res.address)) || '').trim();
    if (picked && !hasValue(this.data.addr)) patch.addr = picked;
    this.setData(patch, function () {
      that.markDirty();
    });
    wx.showToast({ title: '定位成功', icon: 'success' });
  },

  // 从项目/草稿载入时补上位置文案（老数据只有坐标没有文案）
  syncLocText(lat, lng) {
    if (!lat || !lng) {
      this.setData({ locText: '' });
      return;
    }
    this.setData({
      locText: '已记录现场位置 ' + Number(lat).toFixed(2) + '°N ' + Number(lng).toFixed(2) + '°E（用于核对照片拍摄地）'
    });
  },

  calcRoom(r) {
    return calcRoomData(r);
  },

  onRoom(e) {
    var idx = e.currentTarget.dataset.idx, k = e.currentTarget.dataset.k;
    var rooms = this.data.rooms;
    rooms[idx][k] = e.detail.value;
    // 层高只作用于当前房间；新增房间时再沿用第一间的高度
    calcRoomData(rooms[idx]);
    touchRoom(rooms[idx]);
    // 原写法：这里整树 setData 一次，紧接着 recalc() 又整树 setData 一次
    // = 每敲一个字符传输两遍全房间数据。现在只推这一间房 + 汇总值。
    this.recalc(idx);
    this.markDirty();
  },
  onRoomType(e) {
    var idx = e.currentTarget.dataset.idx;
    var type = this.data.roomTypes[Number(e.detail.value)];
    if (!type) return;
    var rooms = this.data.rooms;
    applyRoomType(rooms[idx], type);
    touchRoom(rooms[idx]);
    // 墙面口径按房间类型分（厨卫阳周长×2.4、干区地面×3），门/设备行也随类型换。
    // 只 setData 会留着旧类型的墙面面积、更换项和合计，量房与报价当场对不上。
    this.recalc(idx);
    this.markDirty();
  },
  onCustomName(e) {
    var idx = e.currentTarget.dataset.idx;
    var rooms = this.data.rooms;
    rooms[idx].custom = e.detail.value;
    applyRoomType(rooms[idx], "自定义");
    touchRoom(rooms[idx]);
    // 自定义名同样决定干湿区口径（含「厨」「卫」「阳」走湿区），不能只刷这一间房的文本
    this.recalc(idx);
    this.markDirty();
  },
  onNote(e) {
    var idx = e.currentTarget.dataset.idx;
    var rooms = this.data.rooms;
    rooms[idx].note = e.detail.value;
    touchRoom(rooms[idx]);
    this.patchRoom(idx);
    this.markDirty();
  },

  toggleRoom(e) {
    var idx = e.currentTarget.dataset.idx;
    var rooms = this.data.rooms;
    rooms[idx].open = !rooms[idx].open;
    this.setData({ rooms: rooms });
  },

  toggleInfo() {
    wx.vibrateShort({type:'light'});
    this.setData({ infoOpen: !this.data.infoOpen });
  },

  // 房间内分区折叠：数据仍完整保存，只收起界面
  toggleSection(e) {
    var idx = e.currentTarget.dataset.idx;
    var sec = e.currentTarget.dataset.sec;
    var rooms = this.data.rooms;
    var r = rooms[idx];
    if (!r) return;
    var key = sec + 'Open';
    r[key] = !r[key];
    // 手动展开/收起过就不再按默认值重算
    if (sec === 'issues') r.issuesOpenTouched = true;
    this.setData({ rooms: rooms });
  },

  moveRoom(e) {
    var idx = e.currentTarget.dataset.idx;
    var dir = Number(e.currentTarget.dataset.dir);
    var target = idx + dir;
    // 到头不再静默：现场戴着手套点错一下看不出差别，就会以为排序坏了
    if (target < 0 || target >= this.data.rooms.length) {
      wx.showToast({ title: this.data.rooms.length < 2 ? '只有一间房，不用排序' : (target < 0 ? '已经是第一间' : '已经是最后一间'), icon: 'none' });
      return;
    }
    wx.vibrateShort({type:'light'});
    var rooms = this.data.rooms;
    var tmp = rooms[idx];
    rooms[idx] = rooms[target];
    rooms[target] = tmp;
    this.setData({ rooms: rooms });
    this.markDirty();
  },

  previewPhoto(e) {
    var p = e.currentTarget.dataset.p;
    var idx = e.currentTarget.dataset.idx;
    var room = this.data.rooms[idx];
    wx.previewImage({
      current: p,
      urls: room && room.photos && room.photos.length ? room.photos : [p]
    });
  },

  // 问题勾选
  toggleIssue(e) {
    var idx = e.currentTarget.dataset.idx, issue = e.currentTarget.dataset.issue;
    var rooms = this.data.rooms;
    var arr = rooms[idx].issues || [];
    var i = arr.indexOf(issue);
    if (i >= 0) {
      arr.splice(i, 1);
    } else {
      arr.push(issue);
      // 联动提示：勾了问题项后，提示拍对应部位照片
      var tips = {
        '漏水': '💡 建议拍天花板/墙角漏水部位',
        '渗水': '💡 建议拍墙面渗水痕迹',
        '发霉': '💡 建议拍发霉墙面特写',
        '瓷砖空鼓': '💡 建议拍空鼓瓷砖部位',
        '墙面开裂': '💡 建议拍裂缝走向全景+特写',
        '墙皮脱落': '💡 建议拍脱落范围',
        '电路老化': '💡 建议拍配电箱+电线现状',
        '水管老化': '💡 建议拍水管接口位置',
        '门窗损坏': '💡 建议拍门窗开合状态',
        '地面不平': '💡 建议拍地面水平差'
      };
      var tip = null;
      for (var k in tips) { if (issue.indexOf(k) >= 0) { tip = tips[k]; break; } }
      if (tip) {
        setTimeout(function() { wx.showToast({ title: tip, icon: 'none', duration: 2500 }); }, 100);
      }
    }
    rooms[idx].issues = arr;
    syncIssueChips(rooms[idx]);
    touchRoom(rooms[idx]);
    this.setData({ rooms: rooms });
    this.markDirty();
  },

  // 拆改清单勾选：勾上就按房间尺寸带出数量，取消就整项移除；
  // 地砖↔木地板互斥由 demoUtil.toggle 统一处理
  toggleDemoPart(e) {
    var idx = e.currentTarget.dataset.idx, k = e.currentTarget.dataset.k;
    var rooms = this.data.rooms;
    var r = rooms[idx];
    if (!r || !demoUtil.PARTS[k]) return;
    demoUtil.toggle(r, k);
    syncDemoChips(r);
    touchRoom(r);
    this.recalc(idx);
    this.markDirty();
  },

  // 手改数量：保留输入原文，避免小数点被 Number 吃掉
  onDemoQty(e) {
    var idx = e.currentTarget.dataset.idx, k = e.currentTarget.dataset.k;
    var rooms = this.data.rooms;
    var r = rooms[idx];
    if (!r) return;
    var dm = demoUtil.normalize(r);
    if (!dm[k]) return;
    var raw = String(e.detail.value == null ? '' : e.detail.value);
    var v = parseFloat(raw);
    if (!isFinite(v) || v < 0) v = 0;
    if (v > 9999) v = 9999;
    dm[k] = { on: true, qty: Math.round(v * 10) / 10, auto: false, raw: raw };
    r.demo = dm;
    syncDemoChips(r);
    touchRoom(r);
    this.recalc(idx);
    this.markDirty();
  },

  onRepQty(e) {
    var idx = e.currentTarget.dataset.idx, k = e.currentTarget.dataset.k;
    var rooms = this.data.rooms;
    var r = rooms[idx];
    var f = demoUtil.REP_FIELDS[k];
    if (!r || !f) return;
    var raw = String(e.detail.value == null ? '' : e.detail.value);
    var v = parseFloat(raw);
    var max = k === 'window' ? 200 : (k === 'cabinet' ? 60 : 30);
    if (k === 'door') max = demoUtil.doorTypeOf(r) === 'slide' ? 200 : 30;
    if (!isFinite(v) || v < 0) raw = '';
    else if (v > max) raw = String(max);
    r[f[0]] = raw;
    syncRepRows(r);
    touchRoom(r);
    this.recalc(idx);
    this.markDirty();
  },

  // 门只分「不换 / 换（1 樘）」，数量不用师傅填
  toggleRep(e) {
    var idx = e.currentTarget.dataset.idx, k = e.currentTarget.dataset.k;
    var r = this.data.rooms[idx];
    if (!r || k !== 'door') return;
    var on = !(parseFloat(r.doorQty) > 0);
    r.doorQty = on ? '1' : '';
    // 关→开清掉上次关闭写的自购标记，否则同一开关两次打开默认口径不一样
    if (on) delete r.doorSupply;
    syncRepRows(r);
    syncFinishSummary(r);
    touchRoom(r);
    this.setData({ rooms: this.data.rooms });
    this.markDirty();
  },

  // 门型：卫生间/厨房默认平开门（钛镁合金）；推拉门按㎡，厨房、卧室、阳台都可选。
  // 同为樘（木门/平开门）换型保留数量；樘↔㎡ 单位不同，旧数量不能沿用，清空重填。
  setDoorType(e) {
    var idx = e.currentTarget.dataset.idx;
    var t = e.currentTarget.dataset.t;
    var r = this.data.rooms[idx];
    if (!r || !demoUtil.DOORS[t]) return;
    var prevUnit = demoUtil.DOORS[r.doorType] ? demoUtil.DOORS[r.doorType].unit : '';
    r.doorType = t;
    if (prevUnit && prevUnit !== demoUtil.DOORS[t].unit) r.doorQty = '';
    syncRepRows(r);
    syncFinishSummary(r);
    touchRoom(r);
    this.recalc(idx);
    this.markDirty();
  },

  // 窗户：每间可有多扇，逐扇录宽×高，面积自动汇总到更换项
  addWindow(e) {
    var idx = e.currentTarget.dataset.idx;
    var rooms = this.data.rooms;
    var r = rooms[idx];
    if (!r) return;
    r.windows = r.windows || [];
    r.windows.push({ w: '', h: '' });
    // 补录尺寸后以逐扇汇总为准，旧的整间面积作废，避免重复计
    r.winQty = '';
    syncRepRows(r);
    syncFinishSummary(r);
    touchRoom(r);
    this.setData({ rooms: rooms });
    this.markDirty();
  },

  onWinDim(e) {
    var idx = e.currentTarget.dataset.idx;
    var i = parseInt(e.currentTarget.dataset.i, 10);
    var f = e.currentTarget.dataset.f === 'h' ? 'h' : 'w';
    var rooms = this.data.rooms;
    var r = rooms[idx];
    if (!r || !r.windows || !r.windows[i]) return;
    var raw = String(e.detail.value == null ? '' : e.detail.value);
    var max = f === 'w' ? 20 : 10;
    // 打「0.8」要经过 0 → 0. → 0.8 三次按键，中途把非正数清成空串就永远录不进小于 1m 的窗。
    // 数字前缀原样留着，只有非法字符才清空；超上限仍按上限截。
    if (raw !== '' && !/^\d*\.?\d*$/.test(raw)) raw = '';
    else if (parseFloat(raw) > max) raw = String(max);
    r.windows[i][f] = raw;
    syncRepRows(r);
    syncFinishSummary(r);
    touchRoom(r);
    this.recalc(idx);
    this.markDirty();
  },

  delWindow(e) {
    var idx = e.currentTarget.dataset.idx;
    var i = parseInt(e.currentTarget.dataset.i, 10);
    var rooms = this.data.rooms;
    var r = rooms[idx];
    if (!r || !r.windows || !r.windows[i]) return;
    r.windows.splice(i, 1);
    if (!r.windows.length) r.winQty = '';
    syncRepRows(r);
    syncFinishSummary(r);
    touchRoom(r);
    this.recalc(idx);
    this.markDirty();
  },

  // 更换项芯片：选中即我方报价并展开数量/窗尺寸；不选=业主自购，不进报价
  toggleRepItem(e) {
    var idx = e.currentTarget.dataset.idx, k = e.currentTarget.dataset.k;
    var rooms = this.data.rooms;
    var r = rooms[idx];
    if (!r || !demoUtil.REP_FIELDS[k]) return;
    demoUtil.setRepOn(r, k, !demoUtil.repOnOf(r, k));
    syncRepRows(r);
    syncFinishSummary(r);
    touchRoom(r);
    this.recalc(idx);
    this.markDirty();
  },

  // 设备：点 chip 记 1 件（即我方报价），再点清空；只改数量，单价走「我的 → 报价口径」
  toggleDevice(e) {
    var idx = e.currentTarget.dataset.idx, k = e.currentTarget.dataset.k;
    var r = this.data.rooms[idx];
    if (!r || !demoUtil.DEVICES[k]) return;
    var cur = demoUtil.deviceItems(r).filter(function (x) { return x.k === k; })[0];
    demoUtil.setDevice(r, k, 'qty', cur ? '' : '1');
    syncRepRows(r);
    syncFinishSummary(r);
    touchRoom(r);
    this.recalc(idx);
    this.markDirty();
  },

  onDeviceQty(e) {
    var idx = e.currentTarget.dataset.idx, k = e.currentTarget.dataset.k;
    var r = this.data.rooms[idx];
    if (!r) return;
    demoUtil.setDevice(r, k, 'qty', e.detail.value);
    syncRepRows(r);
    syncFinishSummary(r);
    touchRoom(r);
    this.recalc(idx);
    this.markDirty();
  },

  setFloorFinish(e) {
    var idx = e.currentTarget.dataset.idx, k = e.currentTarget.dataset.k;
    var rooms = this.data.rooms;
    var r = rooms[idx];
    if (!r) return;
    var ok = demoUtil.finishesFor(r.name).floor.some(function (o) { return o.k === k; });
    if (!ok) return;
    // 老房间第一次改做法：先把当前生效的贴砖/乳胶漆固化，避免另一面被新口径改成「不动」
    if (!demoUtil.isFinishV2(r)) {
      var st = demoUtil.finishState(r);
      r.floorFinish = st.floor;
      r.wallFinish = st.wall;
      r.finishVer = demoUtil.FINISH_VER;
    }
    // 再点一次已选项 = 不做
    r.floorFinish = r.floorFinish === k ? '' : k;
    // 地面不贴砖就没有砖缝口径，清掉旧的美缝选择
    if (demoUtil.jointOf(r) === '') r.joint = '';
    syncFinishChips(r);
    syncFinishSummary(r);
    touchRoom(r);
    this.recalc(idx);
    this.markDirty();
  },

  setWallFinish(e) {
    var idx = e.currentTarget.dataset.idx, k = e.currentTarget.dataset.k;
    var rooms = this.data.rooms;
    var r = rooms[idx];
    if (!r) return;
    var ok = demoUtil.finishesFor(r.name).wall.some(function (o) { return o.k === k; });
    if (!ok) return;
    if (!demoUtil.isFinishV2(r)) {
      var st = demoUtil.finishState(r);
      r.floorFinish = st.floor;
      r.wallFinish = st.wall;
      r.finishVer = demoUtil.FINISH_VER;
    }
    // 再点一次已选项 = 不做
    r.wallFinish = r.wallFinish === k ? '' : k;
    syncFinishChips(r);
    syncFinishSummary(r);
    touchRoom(r);
    this.recalc(idx);
    this.markDirty();
  },

  // 墙面局部修补：默认方案原来就含这项，现在量房勾选才计入报价
  toggleRepair(e) {
    var idx = e.currentTarget.dataset.idx;
    var rooms = this.data.rooms;
    var r = rooms[idx];
    if (!r || !demoUtil.supportsRepair(r)) return;
    r.wallRepair = !r.wallRepair;
    syncFinishChips(r);
    syncFinishSummary(r);
    touchRoom(r);
    this.recalc(idx);
    this.markDirty();
  },

  // 砖缝二选一：填缝是默认，美缝按该空间墙地砖总面积计价
  setJoint(e) {
    var idx = e.currentTarget.dataset.idx, k = e.currentTarget.dataset.k;
    var rooms = this.data.rooms;
    var r = rooms[idx];
    if (!r || !demoUtil.jointOf(r)) return;
    demoUtil.setJoint(r, k);
    syncFinishChips(r);
    syncFinishSummary(r);
    touchRoom(r);
    this.setData({ rooms: rooms });
    this.markDirty();
  },

  // 自定义问题项：输入后加入该房间选项并自动勾选
  addCustomIssue(e) {
    var idx = e.currentTarget.dataset.idx;
    var that = this;
    wx.showModal({
      title: '自定义问题项',
      editable: true,
      placeholderText: '如：烟道串味 / 地暖老化',
      success(res) {
        if (!res.confirm || !res.content) return;
        var text = res.content.trim();
        if (!text) return;
        var rooms = that.data.rooms;
        var opts = rooms[idx].issueOpts || [];
        if (opts.indexOf(text) < 0) opts.push(text);
        if ((rooms[idx].issues || []).indexOf(text) < 0) rooms[idx].issues.push(text);
        rooms[idx].issueOpts = opts;
        syncIssueChips(rooms[idx]);
        touchRoom(rooms[idx]);
        that.setData({ rooms: rooms });
        that.markDirty();
        wx.showToast({ title: '已添加并勾选', icon: 'success' });
      }
    });
  },

  addRoom() {
    var h = this.data.rooms.length ? (this.data.rooms[0].h || "2.75") : "2.75";
    var r = mkRoom("客厅");
    r.h = h;
    r.open = true;
    this.data.rooms.push(r);
    this.setData({ rooms: this.data.rooms });
    this.recalc();
    this.markDirty();
  },

  addPhoto(e) {
    var idx = e.currentTarget.dataset.idx;
    var src = e.currentTarget.dataset.src || 'album';
    var that = this;
    var rooms = this.data.rooms;
    if (rooms[idx].photos && rooms[idx].photos.length >= 9) {
      wx.showToast({ title: '每间最多9张照片', icon: 'none' });
      return;
    }
    wx.chooseMedia({
      count: 9 - (rooms[idx].photos ? rooms[idx].photos.length : 0),
      mediaType: ['image'],
      sourceType: [src],
      sizeType: ['compressed'],
      success(res) {
        var files = res.tempFiles || [];
        if (!files.length) return;
        var wm = brandUtil.getWatermark();
        var addedAt = Date.now();
        var roomName = (that.data.rooms[idx] && that.data.rooms[idx].name) || '未命名';
        var info = { time: watermarkUtil.timeText(addedAt), label: roomName, project: that.data.addr || '' };
        var source = src === 'camera' ? 'camera' : 'album';
        var i = 0;
        var warned = false;
        var entries = [];

        function done() {
          wx.hideLoading();
          that.markDirty();
          if (entries.length) {
            that.showWmBar({ roomIdx: idx, items: entries, style: wm.style, busy: false });
          }
        }
        function attach(path, temp, entry) {
          var rooms = that.data.rooms;
          if (!rooms[idx]) return;
          rooms[idx].photos = rooms[idx].photos || [];
          rooms[idx].photoMeta = rooms[idx].photoMeta || {};
          rooms[idx].photos.push(path);
          rooms[idx].photoMeta[path] = {
            addedAt: addedAt,
            source: source,
            address: that.data.addr || '',
            geo: (that.data.lat && that.data.lng) ? (that.data.lat + ',' + that.data.lng) : '',
            roomName: roomName
          };
          if (entry) entry.saved = path;
          touchRoom(rooms[idx]);
          that.setData({ rooms: rooms });
          if (temp && !warned) {
            warned = true;
            wx.showToast({
              title: '存储空间不足，本次照片可能只保留到下次启动',
              icon: 'none',
              duration: 3000
            });
          }
        }
        function step() {
          if (i >= files.length) { done(); return; }
          var f = files[i++];
          var entry = { src: f.tempFilePath, info: info, saved: '' };
          entries.push(entry);
          wx.showLoading({
            title: files.length > 1 ? ('处理照片 ' + i + '/' + files.length) : '照片处理中',
            mask: true
          });
          // 先把水印压进照片，再持久化：后续预览、上传、导出拿到的都是同一张带水印图
          photoMark.burn(that, f.tempFilePath, wm, info).then(function (marked) {
            // 持久化：把临时文件存成本地永久文件
            wx.getFileSystemManager().saveFile({
              tempFilePath: marked,
              success(saveRes) {
                attach(saveRes.savedFilePath || marked, false, entry);
                step();
              },
              fail() {
                attach(marked, true, entry);
                step();
              }
            });
          });
        }
        step();
      }
    });
  },

  showWmBar(batch) {
    this.__wmBatch = batch;
    this.setData({ wmBar: { visible: true, style: batch.style, count: batch.items.length } });
  },

  closeWmBar() {
    this.__wmBatch = null;
    this.setData({ 'wmBar.visible': false });
  },

  // 换样式只重烧这一批照片，不改全局水印设置
  changeWmStyle(e) {
    var style = e.currentTarget.dataset.s;
    var batch = this.__wmBatch;
    if (!batch || batch.busy || !style || style === batch.style) return;
    var known = false;
    photoConfirm.STYLES.forEach(function (s) { if (s.key === style) known = true; });
    if (!known) return;
    var that = this;
    var wm = Object.assign({}, brandUtil.getWatermark(), { style: style });
    batch.busy = true;
    wx.showLoading({ title: '重新加水印', mask: true });
    photoConfirm.reburnAll(this, batch, wm).then(function (pairs) {
      var rooms = that.data.rooms;
      var room = rooms[batch.roomIdx];
      if (room) {
        pairs.forEach(function (p) {
          photoConfirm.swapPath(room.photos, room.photoMeta, p.old, p.next);
        });
        touchRoom(room);
        that.setData({ rooms: rooms });
      }
      batch.style = style;
      batch.busy = false;
      wx.hideLoading();
      that.setData({ wmBar: { visible: true, style: style, count: batch.items.length } });
      that.markDirty();
      wx.showToast({ title: '已换成' + wmStyleName(style), icon: 'none' });
    }, function () {
      batch.busy = false;
      wx.hideLoading();
      wx.showToast({ title: '换样式失败', icon: 'none' });
    });
  },

  openWmPhoto() {
    var batch = this.__wmBatch;
    if (!batch) return;
    var urls = batch.items.map(function (it) { return it.saved; }).filter(function (p) { return !!p; });
    if (!urls.length) return;
    wx.previewImage({ urls: urls, current: urls[0] });
  },

  // 刚拍完这批直接存手机：此刻注意力就在照片上，比事后翻相册再找省事得多
  saveWmBatch() {
    var batch = this.__wmBatch;
    if (!batch) return;
    var items = batch.items.filter(function (it) { return !!it.saved; }).map(function (it) {
      return { src: it.saved, label: (it.info && it.info.label) || '' };
    });
    if (!items.length) {
      wx.showToast({ title: '照片还在处理，请稍候', icon: 'none' });
      return;
    }
    photoAlbum.saveToAlbum(items);
  },

  // 长按照片出保存菜单；删除仍走角标，不放进菜单免得误触
  onPhotoMenu(e) {
    var idx = e.currentTarget.dataset.idx;
    var path = e.currentTarget.dataset.p;
    var room = this.data.rooms[idx];
    if (!room || !path) return;
    var meta = photoMetaOf(room, path);
    var that = this;
    wx.showActionSheet({
      itemList: ['存到手机相册', '按小区命名发送文件', '打开项目相册'],
      success(res) {
        var item = { src: path, meta: meta, label: meta.roomName || room.name, at: meta.addedAt };
        if (res.tapIndex === 0) photoAlbum.saveToAlbum([item]);
        else if (res.tapIndex === 1) photoAlbum.exportNamed([item], that.data.addr);
        else that.goAlbum();
      }
    });
  },

  goAlbum() {
    var pid = this.data.pid;
    wx.navigateTo({ url: '/pages/album/album' + (pid ? '?pid=' + encodeURIComponent(pid) : '') });
  },

  saveRoomPhotos(e) {
    var idx = e.currentTarget.dataset.idx;
    var room = this.data.rooms[idx];
    if (!room || !(room.photos || []).length) return;
    var local = this.data.localMap || {};
    var items = room.photos.map(function (p) {
      var meta = photoMetaOf(room, p);
      var src = (meta.local && !photoUtil.isNetOk()) ? meta.local : (local[p] || p);
      return { src: src, meta: meta, label: meta.roomName || room.name, at: meta.addedAt };
    });
    photoAlbum.saveToAlbum(items);
  },

  // 量房照片上云：仅在开启云同步时上传；成功后回写 URL 并再次保存项目。
  // 结果分三档给调用方：noop 本轮没传（没开同步/没本地照片/另起了一条链）、
  // saved 回写落地、failed 照片已上云但项目里的路径没换过来（存储写不下）。
  uploadRoomPhotos(pid) {
    var that = this;
    if (!pid) return Promise.resolve('noop');
    var api = require('../../utils/api.js');
    if (!api.syncWanted()) return Promise.resolve('noop');
    // 同一项目的补传没落地前不再起第二条链：连点两次保存会把同一批本地照片各传一遍，
    // 两条链再按各自出发时的旧快照回写，白耗流量还可能把已换好的路径盖回去。
    this._roomUploading = this._roomUploading || {};
    if (this._roomUploading[pid]) return Promise.resolve('noop');
    this._roomUploading[pid] = true;
    var release = function () { delete that._roomUploading[pid]; };

    // 上传期间用户可能清空重录或切到别的客户，记下「本地路径 → 云端 URL」，
    // 收尾时按路径回写原项目，而不是把当前页面的房间树整棵灌进去。
    var uploaded = {};
    var chain = Promise.resolve();
    (this.data.rooms || []).forEach(function (room, idx) {
      (room.photos || []).forEach(function (path) {
        if (typeof path !== 'string' || path.indexOf('https://') === 0) return;
        chain = chain.then(function () {
          return api.uploadPhoto(path, pid, 'room').then(function (url) {
            if (!url) return;
            uploaded[path] = url;
            if (that.data.pid !== pid) return;
            var rooms = that.data.rooms;
            if (!rooms[idx] || !rooms[idx].photos) return;
            var i = rooms[idx].photos.indexOf(path);
            if (i >= 0) {
              rooms[idx].photos[i] = url;
              if (rooms[idx].photoMeta && rooms[idx].photoMeta[path]) {
                rooms[idx].photoMeta[url] = rooms[idx].photoMeta[path];
                delete rooms[idx].photoMeta[path];
              }
              // 本地文件留作副本，离线时还能看到照片；不再 unlink
              if (rooms[idx].photoMeta) {
                photoUtil.keepLocalCopy(rooms[idx].photoMeta, url, path);
              }
              that.setData({ rooms: rooms });
            }
          });
        });
      });
    });

    return chain.then(function () {
      release();
      if (!Object.keys(uploaded).length) return 'noop';
      var app = getApp();
      var p = app.getProject(pid);
      if (!p || !Array.isArray(p.rooms)) return 'failed';
      // 只换照片路径：报价页可能已经改过同一间房的现场数据，整树覆盖会抹掉那些改动
      p.rooms.forEach(function (r) {
        if (!r || !Array.isArray(r.photos)) return;
        var hit = false;
        r.photos.forEach(function (ph, i) {
          var url = uploaded[ph];
          if (!url) return;
          hit = true;
          r.photos[i] = url;
          if (r.photoMeta && r.photoMeta[ph]) {
            r.photoMeta[url] = r.photoMeta[ph];
            delete r.photoMeta[ph];
          }
          if (r.photoMeta) photoUtil.keepLocalCopy(r.photoMeta, url, ph);
        });
        if (hit) r.updatedAt = Date.now();
      });
      // 照片已经传上去了，但回写可能因存储写满而失败：如实返回，
      // 否则页面按「已同步」显示，重进又变回本地路径。
      return app.saveProject(p) ? 'saved' : 'failed';
    }, function (e) {
      release();
      throw e;
    });
  },
  delPhoto(e) {
    var idx = e.currentTarget.dataset.idx, pi = e.currentTarget.dataset.pi;
    var rooms = this.data.rooms;
    var path = rooms[idx].photos[pi];
    rooms[idx].photos.splice(pi, 1);
    if (rooms[idx].photoMeta) {
      unlinkLocal(path, rooms[idx].photoMeta);
      delete rooms[idx].photoMeta[path];
    } else {
      unlinkLocal(path);
    }
    touchRoom(rooms[idx]);
    this.setData({ rooms: rooms });
    this.markDirty();
  },
  delRoom(e) {
    var idx = e.currentTarget.dataset.idx;
    var that = this;
    wx.showModal({
      title: '删除房间', content: '确认删除"' + (this.data.rooms[idx].name || '未命名') + '"？',
      success(res) {
        if (res.confirm) {
          var rooms = that.data.rooms;
          var removed = rooms[idx];
          (removed.photos || []).forEach(function (p) { unlinkLocal(p, removed.photoMeta); });
          // 记录删除时间，云端合并时不再把该房间加回来
          if (removed && removed.id != null) {
            that._deletedRooms = that._deletedRooms || {};
            that._deletedRooms[String(removed.id)] = Date.now();
          }
          rooms.splice(idx, 1);
          that.setData({ rooms: rooms });
          that.recalc();
          that.markDirty();
        }
      }
    });
  },

  // 传 onlyIdx 时只把「那一间房」推给渲染层 —— 用于输入框逐字输入，
  // 避免每次按键都把整棵房间树（含所有房间的照片）传一遍。
  // 不传则整树刷新，用于增删改房间、套用户型等结构性变更。
  recalc(onlyIdx) {
    var sf = 0, sw = 0, valid = 0, incomplete = 0;
    var rooms = this.data.rooms || [];
    rooms.forEach(function (r) {
      calcRoomData(r);
      if (r.demo) demoUtil.syncAuto(r);
      syncDemoChips(r);
      if (r.valid) {
        valid++;
        sf += parseFloat(r.floorArea) || 0;
        sw += parseFloat(r.wallArea) || 0;
      } else {
        incomplete++;
      }
    });
    var demoSum = demoUtil.totals(rooms);
    var repCount = 0;
    rooms.forEach(function (r) {
      repCount += demoUtil.replacements(r, kitchenDoorMode).length;
    });
    var patch = {
      sumRooms: valid,
      totalRooms: rooms.length,
      incompleteRooms: incomplete,
      sumFloor: sf.toFixed(1),
      sumWall: sw.toFixed(1),
      demoCount: demoSum.length,
      repCount: repCount
    };
    if (typeof onlyIdx === 'number' && rooms[onlyIdx]) {
      // 路径级写入：只传输这一间房，而不是整个数组
      patch['rooms[' + onlyIdx + ']'] = rooms[onlyIdx];
    } else {
      patch.rooms = rooms;
    }
    this.setData(patch);
    this.syncLocalMap(rooms);
  },

  // 不涉及面积的纯文本输入（房间名、备注）用：只刷新这一间房
  patchRoom(idx) {
    var patch = {};
    patch['rooms[' + idx + ']'] = this.data.rooms[idx];
    this.setData(patch);
  },

  // 照片上云后 photoMeta 会多出本地副本路径，同步进展示映射
  syncLocalMap(rooms) {
    var map = this.data.localMap || {};
    var changed = false;
    (rooms || []).forEach(function (r) {
      var meta = r.photoMeta || {};
      Object.keys(meta).forEach(function (k) {
        if (meta[k] && meta[k].local && map[k] !== meta[k].local) {
          map[k] = meta[k].local;
          changed = true;
        }
      });
    });
    if (changed) this.setData({ localMap: map });
  },

  goQuote() {
    this.recalc();
    // 口径修复：量房地面合计 ≠ 建筑面积，按空间精算模式带过去
    var da = common.fromRooms(this.data.rooms);
    var prePid = this.data.pid || '';
    var pid = this.data.pid || getApp().newPid();
    getApp().setHandoff('measureDetail', da, pid);
    getApp().setHandoff('measureArea', parseFloat(this.data.sumFloor) || 0, pid);
    getApp().setCurrentProject(pid);
    this.setData({ pid: pid });
    // 静默归档量房阶段（不弹toast，避免与下面的确认框叠加）
    if (this.saveRecordSilent(pid)) {
      this.clearDraftFor(pid, prePid);
      this._dirty = false;
    }
    var tip = '已按各房间实测面积精算：厨房' + da.k.toFixed(1) + '㎡、卫生间' + da.b.toFixed(1) +
      '㎡、客卧' + da.l.toFixed(1) + '㎡、阳台' + da.bal.toFixed(1) + '㎡。量房面积≠建筑面积，可到报价页核对。';
    var incomplete = this.data.incompleteRooms || 0;
    // 原来每次点「去报价」都弹一整屏长文案：高频操作被做成了摩擦。
    // 改成首次说明一次口径，之后只在「还有房间没量完」这种真需要提醒时才拦一下。
    var firstTime = !wx.getStorageSync('quote-tip-shown');
    if (!firstTime && !incomplete) {
      wx.navigateTo({ url: '/pages/quote/quote?from=measure&pid=' + pid });
      return;
    }
    try { wx.setStorageSync('quote-tip-shown', 1); } catch (e) {}
    if (incomplete) tip = '还有 ' + incomplete + ' 间未完成尺寸，未计入报价。\n\n' + tip;
    wx.showModal({
      title: '带入报价',
      content: tip,
      showCancel: false,
      confirmText: '去报价',
      success() { wx.navigateTo({ url: '/pages/quote/quote?from=measure&pid=' + pid }); }
    });
  },

  goMaterial() {
    wx.vibrateShort({type:'light'});
    var da = common.fromRooms(this.data.rooms);
    getApp().setHandoff('measureDetail', da, this.data.pid || '');
    getApp().setHandoff('measureArea', parseFloat(this.data.sumFloor) || 0, this.data.pid || '');
    var url = '/pages/material/material?from=measure';
    if (this.data.pid) url += '&pid=' + this.data.pid;
    wx.navigateTo({ url: url });
  },

  goHistory() {
    wx.vibrateShort({type:'light'});
    wx.navigateTo({ url: '/pages/history/history' });
  },

  // 设置品牌水印
  setBrand() {
    wx.vibrateShort({ type: 'light' });
    wx.navigateTo({ url: '/pages/watermark/watermark' });
  },

  // 生成适合朋友圈/小红书/公众号的配文：默认脱敏，先预览可编辑再复制
  genPostText() {
    wx.vibrateShort({type:'light'});
    var validRooms = this.data.rooms.filter(function (r) { return r.valid; });
    if (!validRooms.length) {
      wx.showToast({ title: '请先填写至少一间房的完整尺寸', icon: 'none' });
      return;
    }
    this._postSeed = null;
    this.setData({ postModal: true, postPrivate: false, postVersion: "short" }, () => {
      this.refreshPostText();
    });
  },

  makePostSeed() {
    if (this._postSeed) return this._postSeed;
    var comp = getApp().getCompany();
    var city = comp.city || "本地";
    var phone = comp.phone || "";
    var phoneFmt = phone ? phone.replace(/(\d{3})(\d{4})(\d{4})/, '$1-$2-$3') : "";
    var openings = [
      `今天在${city}跑了一天工地，刚量完一套房。`,
      `下午去${city}量房，老房子一进门就知道有故事。`,
      `今天接了个${this.data.layout || '老房翻新'}的活，先来现场量个房。`,
      `跑工地日常：${city}这套房量完了，跟大家聊聊。`,
      `今天又去${city}量了一套老房，顺手把现场记了下来。`
    ];
    var middles = [
      `老房子翻新，怕的不是花钱，是花了钱还踩坑。防水做几遍、水电换不换、墙面铲到哪一层，这些看不见的地方才是真功夫。`,
      `很多业主第一次装修，担心报价不透明。这次的尺寸、现场照片和估算都留在小程序里，业主随时能翻看。`,
      `量房不是拿尺子量个面积就完了。哪里有梁、哪里有柱子、水管走哪根线，这些都要现场记清楚，后面报价才准。`,
      `老房翻新跟新房不一样，拆改的地方多。墙面基层好不好、防水漏不漏、电线是不是国标，都得现场看了才知道。`,
      `做装修这行，口碑比广告管用。每个施工节点都拍照留档，业主随时能看到工地进展。`
    ];
    // 承诺类文案只用公司自己填的核心优势，模板不替师傅许「不转包 / 闭口价 / 免费」
    var promise = aboutContent.promiseLine(comp, 3);
    var promiseHead = promise ? promise + '。' : '';
    var endings = [
      `如果你家也是老房子想翻新，可以约我们上门量房，出个大概报价，不装也没关系。${phoneFmt ? '📞 ' + phoneFmt : ''}`,
      `${promiseHead}要装修的朋友可以先量个房聊聊。${phoneFmt ? '📞 ' + phoneFmt : ''}`,
      `${promiseHead}有需要随时联系。${phoneFmt ? '📞 ' + phoneFmt : ''}`,
      `老房翻新这事，找对人比找便宜的重要。欢迎来工地看我们做的活。${phoneFmt ? '📞 ' + phoneFmt : ''}`
    ];
    var pick = function (arr) { return arr[Math.floor(Math.random() * arr.length)]; };
    this._postSeed = {
      opening: pick(openings),
      middle: pick(middles),
      ending: pick(endings),
      city: city
    };
    return this._postSeed;
  },

  buildPostText(privateMode, version) {
    var d = this.data;
    var seed = this.makePostSeed();
    var validRooms = d.rooms.filter(function (r) { return r.valid; });
    var issues = [];
    d.rooms.forEach(function (r) { if (r.issues) issues = issues.concat(r.issues); });
    var issueStr = issues.length ? issues.join('、') : '整体状况比预想的好';
    var incomplete = d.incompleteRooms || 0;
    var prefix = privateMode
      ? `客户：${d.name || '未填写'}\n地址：${d.addr || '未填写'}\n\n`
      : '';
    var shortText = prefix + seed.opening + '\n\n';
    // 对外只出套内净面积总量，不逐间列面积
    shortText += `📐 已完成${validRooms.length}间房 · 套内净面积${d.sumFloor}㎡` + (incomplete ? `（另有${incomplete}间未完成）` : '') + '\n';
    shortText += `\n🔍 ${issueStr}\n\n${seed.middle}\n\n${seed.ending}\n\n`;
    shortText += `#${seed.city}旧房翻新 #${seed.city}装修 #老房改造`;

    if (version === 'short') return shortText;

    var longText = prefix + seed.opening + '\n\n';
    longText += `房子是${d.layout || '老户型'}，已完成${validRooms.length}间，套内净面积总共${d.sumFloor}㎡。\n`;
    if (incomplete) longText += `\n另有${incomplete}间未完成尺寸，暂未计入。\n`;
    longText += `\n现场主要问题：${issueStr}。\n\n`;
    if (privateMode) {
      validRooms.forEach(function (r) {
        if (r.note) longText += `▫️ ${r.name}备注：${r.note}\n`;
      });
      if (validRooms.some(function (r) { return r.note; })) longText += '\n';
    }
    longText += `${seed.middle}\n\n${seed.ending}`;
    return longText;
  },

  refreshPostText() {
    this.setData({ postText: this.buildPostText(this.data.postPrivate, this.data.postVersion) });
  },
  onPostPrivacy(e) {
    this.setData({ postPrivate: e.detail.value }, () => this.refreshPostText());
  },
  setPostVersion(e) {
    var version = e.currentTarget.dataset.version === 'long' ? 'long' : 'short';
    this.setData({ postVersion: version }, () => this.refreshPostText());
  },
  onPostEdit(e) {
    this.setData({ postText: e.detail.value });
  },
  closePostModal() {
    this.setData({ postModal: false });
  },
  copyPostText() {
    wx.setClipboardData({
      data: this.data.postText,
      success: () => {
        wx.showToast({ title: '文案已复制', icon: 'success' });
      }
    });
  },
  noop() { /* wxml 里 catchtap 需要一个占位处理器，防止冒泡到卡片 */ },
  exportImage() {
    wx.vibrateShort({type:'medium'});
    // 默认脱敏：客户资料与照片地点不进公开图，客户授权后才开完整导出
    this.setData({ exportModal: true, exportPrivate: false });
  },

  onExportPrivacy(e) {
    this.setData({ exportPrivate: !!e.detail.value });
  },

  closeExportModal() {
    this.setData({ exportModal: false });
  },

  confirmExportImage() {
    this.setData({ exportModal: false });
    this.doExportImage();
  },

  // 公开版与内部版共用一份绘图数据：高度计算和绘制读同一份，
  // 脱敏不会只藏文字却留下空行，页脚也不会压住内容
  exportView() {
    var d = this.data;
    var city = String(getApp().getCompany().city || '').trim();
    if (d.exportPrivate) return Object.assign({}, d, { showClient: true, city: city });
    var rooms = (d.rooms || []).map(function (r) {
      var meta = {};
      Object.keys(r.photoMeta || {}).forEach(function (k) {
        var m = r.photoMeta[k] || {};
        meta[k] = { source: m.source, addedAt: m.addedAt, roomName: m.roomName };
      });
      return Object.assign({}, r, { photoMeta: meta, note: '' });
    });
    return Object.assign({}, d, {
      showClient: false,
      city: city,
      name: '', addr: '', phone: '', surveyor: '',
      rooms: rooms
    });
  },

  doExportImage() {
    var d = this.exportView();
    var that = this;

    // 画布按长图导出，照片过多会超出 Canvas 尺寸上限；限制总量并在图中注明。
    var plan = buildPhotoPlan(d);
    var allPhotos = [];
    plan.forEach(function(list) {
      list.forEach(function(p) { allPhotos.push(p); });
    });

    // 与页面显示同口径：断网或已切本地副本时导出也读本地文件；
    // 云图加载失败再试一次本地副本，不让照片悄悄少几张
    var localMap = d.localMap || {};
    var loadPromises = allPhotos.map(function(p) {
      var local = localMap[p] || '';
      var src = photoUtil.pickSrc(p, { local: local }, d.useLocal);
      return new Promise(function(resolve) {
        wx.getImageInfo({
          src: src,
          success: resolve,
          fail: function() {
            if (local && src !== local) {
              wx.getImageInfo({ src: local, success: resolve, fail: function() { resolve(null); } });
            } else {
              resolve(null);
            }
          }
        });
      });
    });

    wx.showLoading({ title: '生成图片中...' });
    Promise.all(loadPromises).then(function(images) {
      var imgMap = {};
      images.forEach(function(img, i) {
        if (img) imgMap[allPhotos[i]] = img;
      });

      var wm = that.data.wm || brandUtil.getWatermark();
      var H = exportHeight(d, plan, wm);
      that.setData({ exportH: H }, function() {
        setTimeout(function() { that.drawExport(d, imgMap, H, plan, wm); }, 60);
      });
    }).catch(function() {
      wx.hideLoading();
      wx.showToast({ title: '生成失败，请重试', icon: 'none' });
    });
  },

  drawExport(d, imgMap, H, plan, wm) {
    var that = this;
    var ctx = wx.createCanvasContext('exportCanvas', that);
    var W = 750, y = 40;

    ctx.setFillStyle('#ffffff');
    ctx.fillRect(0, 0, W, H);

    ctx.setFillStyle('#c0392b');
    ctx.setFontSize(36);
    ctx.setTextAlign('center');
    ctx.fillText('现场量房', W/2, y);
    y += 50;
    ctx.setFillStyle('#999');
    ctx.setFontSize(22);
    ctx.fillText(d.date + ' ' + d.time, W/2, y);
    y += 40;

    ctx.setFillStyle('#333');
    ctx.setFontSize(26);
    ctx.setTextAlign('left');
    if (d.showClient) {
      drawClipped(ctx, '客户：' + (d.name || '未填写'), 40, y, 670);
      y += 36;
      drawClipped(ctx, '地址：' + (d.addr || '未填写'), 40, y, 670);
      y += 36;
      if (d.phone) { ctx.fillText('电话：' + d.phone, 40, y); y += 36; }
      if (d.surveyor) { ctx.fillText('量房人：' + d.surveyor, 40, y); y += 36; }
    } else if (d.city) {
      // 公开版与分享文案同口径：只留城市，不留客户与详细地址
      drawClipped(ctx, '城市：' + d.city, 40, y, 670);
      y += 36;
    }
    if (d.layout) { ctx.fillText('户型：' + d.layout, 40, y); y += 36; }
    y += 20;

    d.rooms.forEach(function(r, ri) {
      ctx.setFillStyle('#111');
      ctx.setFontSize(28);
      if (r.valid) {
        drawClipped(ctx, r.name + '  ' + r.l + 'm × ' + r.w + 'm × ' + (r.hEff || r.h || '2.75') + 'm', 40, y, 670);
      } else {
        drawClipped(ctx, r.name + '  （' + (r.statusText || '尺寸未完成，不计入合计') + '）', 40, y, 670);
      }
      y += 34;
      if (r.valid) {
        ctx.setFillStyle('#c0392b');
        ctx.setFontSize(22);
        ctx.fillText('地面 ' + r.floorArea + '㎡ · 计价墙面 ' + r.wallArea + '㎡', 60, y);
      } else {
        ctx.setFillStyle('#c0392b');
        ctx.setFontSize(20);
        ctx.fillText('未计入汇总', 60, y);
      }
      y += 30;
      if (r.issues && r.issues.length) {
        ctx.setFillStyle('#e67e22');
        drawClipped(ctx, '问题：' + r.issues.join('、'), 60, y, 630);
        y += 30;
      }
      var demoList = demoUtil.selected(r);
      if (demoList.length) {
        ctx.setFillStyle('#8e44ad');
        drawClipped(ctx, '拆除：' + demoList.map(function (x) { return x.label + x.qty + x.unit; }).join('、'), 60, y, 630);
        y += 30;
      }
      if (r.finishText) {
        ctx.setFillStyle('#8e44ad');
        drawClipped(ctx, '做法：' + r.finishText, 60, y, 630);
        y += 30;
      }
      if (r.repText) {
        ctx.setFillStyle('#8e44ad');
        drawClipped(ctx, '更换：' + r.repText, 60, y, 630);
        y += 30;
      }
      if (r.note) {
        ctx.setFillStyle('#666');
        drawClipped(ctx, '备注：' + r.note, 60, y, 630);
        y += 30;
      }
      var shown = (plan && plan[ri]) || [];
      if (shown.length) {
        shown.forEach(function(p, pi) {
          var img = imgMap[p];
          if (!img) return;
          var row = Math.floor(pi / 4);
          var col = pi % 4;
          var px = 60 + col * 110;
          var py = y + row * 120;
          ctx.drawImage(img.path, px, py, 100, 100);
          var meta = r.photoMeta && r.photoMeta[p];
          if (meta) {
            var stamp = (meta.source === 'camera' ? '采集 ' : '添加 ') + photoStamp(meta.addedAt);
            var loc = meta.address ? meta.address + (meta.roomName ? '·' + meta.roomName : '') : (meta.roomName || '');
            ctx.setFillStyle('rgba(0,0,0,0.55)');
            ctx.fillRect(px, py + 78, 100, 22);
            ctx.setFillStyle('#ffffff');
            ctx.setTextAlign('left');
            ctx.setFontSize(9);
            ctx.fillText(clipCanvasText(ctx, stamp, 94), px + 3, py + 88);
            if (loc) {
              ctx.setFontSize(8);
              ctx.fillText(clipCanvasText(ctx, loc, 94), px + 3, py + 97);
            }
          }
        });
        y += Math.ceil(shown.length / 4) * 120;
      }
      var hidden = (r.photos || []).length - shown.length;
      if (hidden > 0) {
        ctx.setFillStyle('#999');
        ctx.setFontSize(18);
        ctx.setTextAlign('left');
        ctx.fillText('另有 ' + hidden + ' 张照片未在图中展示，可在项目内查看', 60, y);
        y += 30;
      }
      y += 10;
    });

    y += 20;
    ctx.setFillStyle('#c0392b');
    ctx.setFontSize(28);
    ctx.setTextAlign('left');
    var sumText = '汇总：已完成' + d.sumRooms + '间 · 地面' + d.sumFloor + '㎡ · 计价墙面' + d.sumWall + '㎡';
    if (d.incompleteRooms) sumText += ' · 未完成' + d.incompleteRooms + '间';
    // 「未完成 N 间」比其余汇总更重要，超宽时先降字号，别让它被省略号吃掉
    if (ctx.measureText && ctx.measureText(sumText).width > 670) ctx.setFontSize(22);
    drawClipped(ctx, sumText, 40, y, 670);
    y += 36;
    ctx.setFillStyle('#999');
    ctx.setFontSize(20);
    drawClipped(ctx, '墙面为计价口径：厨卫阳周长×2.4，干区地面×3；层高仅作记录', 40, y, 670);
    y += 34;

    watermarkUtil.draw(ctx, wm || brandUtil.getWatermark(), W, H, d.date);

    ctx.draw(false, function() {
      setTimeout(function() {
        wx.canvasToTempFilePath({
          canvasId: 'exportCanvas',
          x: 0, y: 0, width: W, height: H,
          destWidth: W, destHeight: H,
          success: function(res) {
            wx.hideLoading();
            wx.saveImageToPhotosAlbum({
              filePath: res.tempFilePath,
              success: function() {
                wx.showModal({
                  title: '已保存到相册',
                  content: d.showClient
                    ? '图片含客户姓名、地址与电话，请仅在客户授权范围内使用。'
                    : '已隐藏客户信息与照片地点，可发朋友圈、小红书或公众号。',
                  showCancel: false
                });
              },
              fail: function() {
                wx.previewImage({ urls: [res.tempFilePath] });
              }
            });
          },
          fail: function() {
            wx.hideLoading();
            wx.showToast({ title: '生成失败', icon: 'none' });
          }
        }, that);
      }, 200);
    });
  },

  clearAll() {
    wx.showModal({
      title: "确认清空", content: "将清除当前所有房间和照片，不可恢复",
      success: (res) => {
        if (res.confirm) {
          if (this._draftTimer) {
            clearTimeout(this._draftTimer);
            this._draftTimer = null;
          }
          this._dirty = false;
          var curPid = this.data.pid || '';
          // 本页的照片可能仍被已保存的项目记录引用（清空不删项目记录），
          // 直接 unlink 会让那一户的照片变成永久破图，所以先算一遍引用表。
          // 草稿本身本次就丢弃，不能算进引用，否则孤儿文件永远删不掉。
          var keep = photoRefs.collectStorageRefs({ includeDraft: false });
          (this.data.rooms || []).forEach(function (r) {
            (r.photos || []).forEach(function (p) {
              if (photoRefs.isReferenced(keep, p, r.photoMeta)) return;
              unlinkLocal(p, r.photoMeta);
            });
          });
          this.setData({
            pid: "", name: "", phone: "", addr: "", surveyor: "",
            date: today(), time: nowTime(),
            layout: "", layoutIdx: -1, lat: "", lng: "",
            rooms: [mkRoom("客厅")], exportH: 1200,
            saveStateText: "未保存"
          });
          getApp().setCurrentProject('');
          this.clearDraftFor(curPid);
          this.recalc();
        }
      }
    });
  },

  copyList() {
    wx.vibrateShort({type:'light'});
    var lines = ["【量房记录单 · 内部使用】", "公开分享前请先脱敏", ""];
    if (this.data.name) lines.push("客户：" + this.data.name);
    if (this.data.phone) lines.push("电话：" + this.data.phone);
    if (this.data.addr) lines.push("地址：" + this.data.addr);
    lines.push("时间：" + this.data.date + " " + this.data.time);
    if (this.data.surveyor) lines.push("量房人：" + this.data.surveyor);
    if (this.data.lat) lines.push("定位：" + this.data.lat + "," + this.data.lng);
    if (this.data.layout) lines.push("户型：" + this.data.layout);
    lines.push("");
    this.data.rooms.forEach(function (r) {
      if (r.valid) {
        lines.push(r.name + "：" + r.l + "m × " + r.w + "m × " + (r.hEff || r.h || "2.75") + "m");
        lines.push("  地面 " + r.floorArea + "㎡ · 计价墙面 " + r.wallArea + "㎡");
      } else {
        lines.push(r.name + "：" + (r.statusText || "尺寸未完成，不计入合计"));
      }
      if (r.issues && r.issues.length) lines.push("  问题：" + r.issues.join("、"));
      var demoList = demoUtil.selected(r);
      if (demoList.length) {
        lines.push("  拆除：" + demoList.map(function (x) { return x.label + " " + x.qty + x.unit; }).join("、"));
      }
      if (r.finishText) lines.push("  做法：" + r.finishText);
      if (r.repText) lines.push("  更换：" + r.repText);
      if (r.note) lines.push("  备注：" + r.note);
    });
    lines.push("");
    var sum = "汇总：已完成" + this.data.sumRooms + "间 · 地面" + this.data.sumFloor + "㎡ · 计价墙面" + this.data.sumWall + "㎡";
    if (this.data.incompleteRooms) sum += " · 未完成" + this.data.incompleteRooms + "间未计入";
    lines.push(sum);
    lines.push("墙面口径：厨卫阳周长×2.4，干区地面×3；层高仅作记录");
    if (this.data.demoCount || this.data.repCount) {
      var extra = [];
      if (this.data.demoCount) extra.push("拆除 " + this.data.demoCount + " 项");
      if (this.data.repCount) extra.push("更换 " + this.data.repCount + " 项");
      lines.push("拆改：" + extra.join(" · "));
    }
    wx.setClipboardData({ data: lines.join("\n") });
  },

  // 多客户单：保存为项目（量房阶段归档）
  saveRecord() {
    // 客户名留空时自动填"客户+日期"，不强制
    var name = this.data.name || ('客户' + this.data.date.replace(/-/g, ''));
    if (!this.data.name) this.setData({ name: name });
    var prePid = this.data.pid || '';
    var ok = this.saveRecordSilent();
    if (ok) {
      this.clearDraftFor(this.data.pid, prePid);
      this._dirty = false;
    }
    this.setSaveState(ok);
    wx.showToast({ title: ok ? '已保存到项目' : '存储已满，请删除旧单', icon: ok ? 'success' : 'none' });
  },

  // 静默保存（不弹toast，供 goQuote / onHide 调用）
  saveRecordSilent(forcePid) {
    var name = this.data.name || ('客户' + this.data.date.replace(/-/g, ''));
    if (!name) return false;
    var app = getApp();
    var pid = forcePid || this.data.pid || app.newPid();
    var old = app.getProject(pid) || {};
    var sf = 0, sw = 0;
    this.data.rooms.forEach(function (r) {
      if (r.valid) {
        sf += parseFloat(r.floorArea) || 0;
        sw += parseFloat(r.wallArea) || 0;
      }
    });
    try {
      var proj = {
        pid: pid,
        name: name, phone: this.data.phone, addr: this.data.addr,
        surveyor: this.data.surveyor,
        date: this.data.date, time: this.data.time,
        layout: this.data.layout, lat: this.data.lat, lng: this.data.lng,
        rooms: this.data.rooms,
        sumFloor: sf.toFixed(1), sumWall: sw.toFixed(1),
        totalRooms: this.data.rooms.length, incompleteRooms: this.data.incompleteRooms,
        quote: old.quote || null, material: old.material || null,
        // 报价口径与逐项改价存在项目里，量房再存一次不能把它们抹掉
        quoteSetup: old.quoteSetup || null,
        quoteEdits: old.quoteEdits || null,
        construction: old.construction || {},
        constructionMeta: old.constructionMeta || {},
        constructionState: old.constructionState || {},
        deletedRooms: mergeDeleted(old.deletedRooms, this._deletedRooms),
        sectionTimes: Object.assign({}, old.sectionTimes || {}, { measure: Date.now() })
      };
      var ok = app.saveProject(proj);
      if (ok) {
        this.setData({ pid: pid, saveStateText: "已存入项目" });
        // 保存成功后，把本地照片异步上传云端（传失败保留本地路径，不影响这次保存）。
        // 但照片已上云、路径却没写回项目的那种失败必须说一句：
        // 状态行停在「已存入项目」，云端与另一台设备上的量房单其实缺照片。
        var self = this;
        this.uploadRoomPhotos(pid).then(function (r) {
          if (r === 'failed') self.setData({ saveStateText: '照片已上传，路径没写回' });
        }, function () {});
      }
      return ok;
    } catch (e) {
      return false;
    }
  },

  // 更多：底栏精简后，存入项目/导出/复制/文案/项目列表/清空都收在这里
  // 注意：微信 showActionSheet 的 itemList 上限 6 项，超了会直接 fail。
  // 「分享小程序」已移除——页面已定义 onShareAppMessage，从右上角菜单分享即可。
  openMore() {
    var that = this;
    var items = ['存入项目', '导出图片', '复制清单', '发圈文案', '装修项目', '清空当前'];
    if (items.length > 6) {
      // 防御：万一以后加项超限，退回自定义弹层而不是静默失效
      wx.showToast({ title: '菜单项过多，请简化', icon: 'none' });
      return;
    }
    wx.showActionSheet({
      itemList: items,
      success(res) {
        var i = res.tapIndex;
        if (i === 0) that.saveRecord();
        else if (i === 1) that.exportImage();
        else if (i === 2) that.copyList();
        else if (i === 3) that.genPostText();
        else if (i === 4) that.goHistory();
        else if (i === 5) that.clearAll();
      }
    });
  },

  // 分享
  onShareAppMessage() {
    var url = '/pages/measure/measure';
    if (this.data.pid) url += '?pid=' + this.data.pid;
    return {
      title: '现场量房 · 地面' + this.data.sumFloor + '㎡',
      path: url
    };
  },

  applyMeasureData(src) {
    var s = src || {};
    var rooms = (s.rooms && s.rooms.length ? s.rooms : [mkRoom("客厅"), mkRoom("主卧")]).map(normalizeRoom);
    ensureRoomIds(rooms);
    this._deletedRooms = mergeDeleted(null, s.deletedRooms);
    this.setData({
      pid: s.pid || "",
      name: s.name || "", phone: s.phone || "", addr: s.addr || "",
      surveyor: s.surveyor || "",
      // 有客户资料就收起基本信息，首屏先给房间；新单子则展开提示填写
      infoOpen: !((s.name || "").trim() || (s.addr || "").trim()),
      date: s.date || today(),
      time: s.time || nowTime(),
      layout: s.layout || "", layoutIdx: layoutIndex(s.layout || ""),
      lat: s.lat || "", lng: s.lng || "",
      rooms: rooms,
      saveStateText: s.pid ? "已存入项目" : "仅存草稿"
    });
    this.syncLocText(s.lat, s.lng);
    this.recalc();
  },

  // 水印配置是导出图的覆盖项；没设置过才跟随公司信息
  refreshBrand() {
    try {
      this.setData({ wm: brandUtil.getWatermark() });
    } catch (e) {}
  },

  onLoad(opt) {
    if (getApp().guardOwnerPage()) return;
    if (projectMissing.check(this, opt, '也可以按新客户重新量房')) return;
    // roomId 是模块级变量，页面销毁后不会重新加载模块，
    // 不归零的话第二次进页面会从上次的最大值继续累加；
    // 用户清空数据重录时 id 从 1 开始，却可能与云端残留的同 id 房间错误合并。
    // 归零后由 applyMeasureData → ensureRoomIds 按当前房间实际 id 恢复；
    // 没有草稿/项目直接开新单时也要同步一次，否则新加房间会从 1 开始和初始房间撞 id。
    roomId = 0;
    syncRoomId(this.data.rooms);
    // 厨房门模式同样是模块级变量：上一单选了平开，这单没带 pid 就会沿用平开，
    // 厨房门行按错的口径显示。先归默认，再由项目/草稿所属项目恢复。
    kitchenDoorMode = 'slide';
    // 兼容旧入口：tab=brand 曾用于打开水印设置弹窗，现改跳独立页
    if (opt && opt.tab === 'brand') {
      wx.navigateTo({ url: '/pages/watermark/watermark' });
    }
    // 读品牌配置；未单独设置时跟随公司信息
    this.refreshBrand();
    this._deletedRooms = {};

    var draft = null;
    try { draft = wx.getStorageSync("measure-draft") || null; } catch (e) {}

    // 项目制：从历史项目进入时，恢复该项目量房数据；同一项目有更新的草稿时优先草稿
    if (opt && opt.pid) {
      var p = getApp().getProject(opt.pid);
      kitchenDoorMode = kitchenDoorOf(p);
      if (p && p.rooms) {
        var projectTime = timeUtil.parseTime(p.updatedAt);
        var draftTime = (draft && draft.pid === p.pid) ? (draft.updatedAt || 0) : 0;
        if (draft && draft.pid === p.pid && draftTime > projectTime) {
          this.applyMeasureData(draft);
          this._dirty = true;
          wx.showToast({ title: '已恢复未提交的录入', icon: 'none' });
        } else {
          this.applyMeasureData(p);
        }
        return;
      }
      if (draft && draft.pid === opt.pid && draft.rooms) {
        this.applyMeasureData(draft);
        this._dirty = true;
        return;
      }
      this.setData({ pid: opt.pid });
      this.recalc();
      return;
    }

    if (draft && draft.rooms) {
      // 草稿可能属于某个项目（从项目页进来后又退出重进），门模式跟着那份项目走
      kitchenDoorMode = kitchenDoorOf(draft.pid ? getApp().getProject(draft.pid) : null);
      this.applyMeasureData(draft);
      this._dirty = true;
      return;
    }
    this.recalc();
  },
  onShow() {
    if (this.data.notFound) return;
    this.refreshBrand();
    this.flushSave();
    this.watchPhotoSource();
    // 报价卡里切过厨房门模式后回到量房页，逐间门行要跟着变
    if (this.data.pid) {
      var p = getApp().getProject(this.data.pid);
      var kd = kitchenDoorOf(p);
      if (kd !== kitchenDoorMode) {
        kitchenDoorMode = kd;
        this.recalc();
      }
    }
  },

  // 兜底页出口：回上一页；或丢掉脏 pid，按新开一单量房（走本页无 pid 的入口分支）
  nfBack() { projectMissing.back(); },
  nfStartFresh() { projectMissing.freshStart(this); },

  // 云端图加载不出来（弱网/服务端异常）：整体切到本地副本，不再显示白图
  onImgError() {
    if (this.data.useLocal) return;
    this.setData({ useLocal: true });
  },

  // 构建「云端 URL → 本地副本」映射，并监听断网/恢复
  watchPhotoSource() {
    var map = {};
    (this.data.rooms || []).forEach(function (r) {
      var meta = r.photoMeta || {};
      Object.keys(meta).forEach(function (k) {
        if (meta[k] && meta[k].local) map[k] = meta[k].local;
      });
    });
    this.setData({ localMap: map, useLocal: !photoUtil.isNetOk() });
    if (this._netHandler) return;
    var that = this;
    this._netHandler = photoUtil.onNetChange(function (ok) {
      that.setData({ useLocal: !ok });
    });
  },
  onHide() {
    this.flushSave();
  },
  onUnload() {
    if (this._netHandler) photoUtil.offNetChange(this._netHandler);
    this.flushSave();
  },
})

// 真正删除（用户主动删照片/删房间/清空）才调这里：
// 传的是云端 URL 时，连它的本地副本一起删，避免留下永远用不到的文件。
function unlinkLocal(path, meta) {
  if (!path || typeof path !== 'string') return;
  var fs = wx.getFileSystemManager();
  function rm(p) {
    if (!p || typeof p !== 'string' || p.indexOf('https://') === 0) return;
    try { fs.unlink({ filePath: p, fail: function () { /* 清不掉的残留照片不影响本次导出 */ } }); } catch (e) {}
  }
  if (path.indexOf('https://') === 0) {
    rm(meta && meta[path] ? meta[path].local : '');
    return;
  }
  rm(path);
}

// 导出画布高度必须与 drawExport 的绘制顺序一致，否则页脚会压住内容。
function exportHeight(d, plan, wm) {
  var h = 40 + 50 + 40;
  if (d.showClient) {
    h += 36 + 36 + (d.phone ? 36 : 0) + (d.surveyor ? 36 : 0);
  } else if (d.city) {
    h += 36;
  }
  h += (d.layout ? 36 : 0) + 20;
  (d.rooms || []).forEach(function (r, ri) {
    h += 34 + 30;
    if (r.issues && r.issues.length) h += 30;
    if (demoUtil.selected(r).length) h += 30;
    if (r.finishText) h += 30;
    if (r.repText) h += 30;
    if (r.note) h += 30;
    var shown = (plan && plan[ri]) || [];
    if (shown.length) h += Math.ceil(shown.length / 4) * 120;
    if ((r.photos || []).length > shown.length) h += 30;
    h += 10;
  });
  h += 20 + 50 + watermarkUtil.reserve(wm || {}, d.date);
  return Math.ceil(h);
}

// 每间最多 8 张、整张图最多 36 张，兼顾信息量与画布尺寸上限。
var EXPORT_PHOTOS_PER_ROOM = 8;
var EXPORT_PHOTOS_TOTAL = 36;

function buildPhotoPlan(d) {
  var left = EXPORT_PHOTOS_TOTAL;
  return (d.rooms || []).map(function (r) {
    var allow = Math.max(0, Math.min(EXPORT_PHOTOS_PER_ROOM, left));
    var list = (r.photos || []).slice(0, allow);
    left -= list.length;
    return list;
  });
}

function drawClipped(ctx, text, x, y, maxWidth) {
  var t = String(text || '');
  if (!ctx.measureText) {
    ctx.fillText(t, x, y);
    return;
  }
  if (ctx.measureText(t).width <= maxWidth) {
    ctx.fillText(t, x, y);
    return;
  }
  while (t.length > 1 && ctx.measureText(t + '…').width > maxWidth) {
    t = t.slice(0, -1);
  }
  ctx.fillText(t + '…', x, y);
}

function clipCanvasText(ctx, text, maxWidth) {
  var t = String(text || '');
  if (!ctx.measureText) return t;
  while (t.length > 1 && ctx.measureText(t).width > maxWidth) t = t.slice(0, -1);
  return t;
}

function photoStamp(ts) {
  var t = ts ? new Date(ts) : new Date();
  if (isNaN(t.getTime())) t = new Date();
  var p = function (n) { return String(n).padStart(2, '0'); };
  return p(t.getMonth() + 1) + '-' + p(t.getDate()) + ' ' + p(t.getHours()) + ':' + p(t.getMinutes());
}
