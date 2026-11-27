var TILE = {
  "400x400": { area: 0.16, box: 4, label: "400×400", ws: 0.06 },
  "600x600": { area: 0.36, box: 4, label: "600×600", ws: 0.06 },
  "800x800": { area: 0.64, box: 3, label: "800×800", ws: 0.06 },
  "400x800": { area: 0.32, box: 3, label: "400×800", ws: 0.08 },
  "600x1200": { area: 0.72, box: 2, label: "600×1200", ws: 0.08 },
  "750x1500": { area: 1.125, box: 2, label: "750×1500", ws: 0.08 },
  "300x300": { area: 0.09, box: 15, label: "300×300", ws: 0.05 },
  "300x600": { area: 0.18, box: 8, label: "300×600", ws: 0.05 }
};
var FLOOR_TILES = ["400x400", "600x600", "800x800", "600x1200", "750x1500", "300x300"];
var WALL_TILES = ["400x800", "300x600", "600x1200"];

var common = require('../../utils/common.js');
var xlsx = require('../../utils/xlsx.js');
// 带 pid 进来但项目已经不在本机列表时的统一兜底（文案与客户档案页一致）
var projectMissing = require('../../utils/project-missing.js');
var num = common.num;

// 输入期间保留原文，失焦再按位数取整钳位；空串保持为空交给计算前的校验
function fixedNum(v, min, max, digits) {
  var s = String(v == null ? '' : v).trim();
  if (!s) return '';
  var p = Math.pow(10, digits);
  return Math.round(num(s, min, max) * p) / p;
}
function areaValue(v) { return fixedNum(v, 0, 1000, 1); }
function one(v) { return Math.round((Number(v) || 0) * 10) / 10; }

// 草稿按项目分槽：改完 A 再改 B，回到 A 时手改的面积还在，不被 B 的草稿顶掉
function draftKey(pid) { return 'material-state:' + (pid || ''); }

// 量房签名：面积/尺寸/做法/砖缝任一变化，材料草稿里的面积就该跟着重算
function roomsSig(rooms) {
  return (rooms || []).map(function (r) {
    return [r.name || '', r.l || '', r.w || '', r.floorArea || '',
      r.floorFinish || '', r.wallFinish || '', r.joint || '', r.finishVer || ''].join('/');
  }).join(';');
}

// 把「量房做法」翻译成一行提示，让师傅知道哪些面积没按默认算
function layTipOf(lay) {
  var parts = [];
  if (lay.floorNone > 0) parts.push('地面不动' + lay.floorNone.toFixed(1) + '㎡');
  if (lay.wallNone > 0) parts.push('墙面不动' + lay.wallNone.toFixed(1) + '㎡');
  if (lay.dryWood > 0) parts.push('木地板' + lay.dryWood.toFixed(1) + '㎡');
  if (lay.dryCloth > 0) parts.push('壁布' + lay.dryCloth.toFixed(1) + '㎡');
  if (lay.seam > 0) parts.push('美缝' + lay.seam.toFixed(1) + '㎡');
  if (lay.grout > 0) parts.push('填缝' + lay.grout.toFixed(1) + '㎡');
  if (!parts.length) {
    return lay.tiled > 0
      ? '已按量房做法：全部贴砖 · 默认填缝'
      : '量房记录里没有贴砖面积，请核对地面/墙面做法';
  }
  return '已按量房做法：' + parts.join(' · ');
}

Page({
  data: {
    mode: "whole", area: 80, bathCount: 1,
    localSpace: "kitchen", lf: 6, lw: 18, joint: "grout",
    paintPack: "18",
    floorTileIdx: 2, wallTileIdx: 0,
    floorTileOpts: FLOOR_TILES.map(function (k) { return { k: k, label: TILE[k].label }; }),
    wallTileOpts: WALL_TILES.map(function (k) { return { k: k, label: TILE[k].label }; }),
    spaces: [
      { k: "kitchen", label: "厨房" }, { k: "bath", label: "卫生间" },
      { k: "room", label: "客厅卧室" }, { k: "balcony", label: "阳台" },
      { k: "wall", label: "墙面" }, { k: "floor", label: "地面" }
    ],
    cfgFloor: true, cfgWall: true, wallLabel: "墙面展开面积(㎡)",
    showFloorTile: true, showWallTile: true, showPaint: true,
    showResult: false, summary: "", groups: [],
    hasDetail: false, detailAreas: {}, pid: "",
    // 项目不存在兜底：nfFresh 非空才显示「按新客户重新测算」
    notFound: false, nfPid: '', nfText: '', nfFresh: '',
    lay: null, laySig: "", layTip: "",
    archiveState: ""
  },

  onLoad(opt) {
    if (getApp().guardOwnerPage()) return;
    if (projectMissing.check(this, opt, '也可以按新客户重新测算')) return;
    // 项目制：从报价/项目进入时携带项目ID
    if (opt && opt.pid) this.setData({ pid: opt.pid });
    var restored = false, draftSig = "";
    try {
      var s = wx.getStorageSync(draftKey(this.data.pid));
      // 旧版单槽草稿只在 pid 对得上时认一次，保存后即迁入项目槽
      if (!s) {
        var legacy = wx.getStorageSync('material-state');
        if (legacy && (legacy.pid || '') === (this.data.pid || '')) s = legacy;
      }
      // 只认新版草稿，避免旧版默认 80㎡ 盖掉项目量房数据
      if (s && s.draftV >= 2 && (s.pid || '') === (this.data.pid || '')) {
        delete s.lay;
        draftSig = s.laySig || "";
        this.setData(s);
        restored = true;
      }
    } catch (e) {}
    // 从报价/量房页带入面积；没有暂存时按项目量房数据回填
    var carried = this.applyHandoff(opt);
    var fresh = this.syncLayFromProject();
    if (restored && !carried && fresh && draftSig !== this.data.laySig &&
      this.fillDetailFromProject()) {
      // 量房改过：草稿里的面积已过期，按最新量房重算；手选的砖规格/漆包装保留
      wx.showToast({ title: '量房已更新，面积已按最新量房重算', icon: 'none' });
    } else if (!carried && !restored) {
      this.prefillFromProject();
    }
    this.applyParam();
  },

  // 兜底页出口：回上一页；或丢掉脏 pid，把材料页当独立测算工具重新开一次
  nfBack() { projectMissing.back(); },
  nfStartFresh() { projectMissing.freshStart(this); },

  // 读取跨页暂存（报价/量房的面积）。返回是否带入了可用数据
  applyHandoff(opt) {
    if (!opt || (opt.from !== 'quote' && opt.from !== 'measure')) return false;
    var app = getApp();
    var pid = this.data.pid || '';
    var da = app.takeHandoff(opt.from === 'quote' ? 'quoteDetailAreas' : 'measureDetail', pid);
    var area = app.takeHandoff(opt.from === 'quote' ? 'quoteArea' : 'measureArea', pid);
    if (common.hasArea(da)) {
      var d = { mode: 'whole', hasDetail: true, detailAreas: { k: da.k || '', b: da.b || '', l: da.l || '', bal: da.bal || '' } };
      if (da.b) d.bathCount = Math.max(1, Math.round(da.b / 8));
      this.setData(d);
      wx.showToast({ title: '已按量房空间面积精算', icon: 'none' });
      return true;
    }
    if (Number(area) > 0) {
      this.setData({ mode: 'whole', hasDetail: false, area: Number(area) });
      wx.showToast({ title: '已带入量房面积', icon: 'none' });
      return true;
    }
    return false;
  },

  // 从项目量房读取逐间做法，算出各品类的材料量；面积仍按四类汇总回填
  syncLayFromProject() {
    if (!this.data.pid) return false;
    var p = getApp().getProject(this.data.pid);
    if (!p) return false;
    var rooms = p.rooms || [];
    var lay = common.tileLay(rooms);
    var hasDim = lay.k + lay.b + lay.l + lay.bal > 0;
    this.setData({
      lay: hasDim ? lay : null,
      laySig: roomsSig(rooms),
      layTip: hasDim ? layTipOf(lay) : ''
    });
    return hasDim;
  },

  // 返回 'detail' / 'area' / false，调用方据此决定提示文案
  fillDetailFromProject() {
    var p = getApp().getProject(this.data.pid);
    if (!p) return false;
    var da = common.fromRooms(p.rooms);
    if (common.hasArea(da)) {
      this.setData({
        mode: 'whole', hasDetail: true,
        detailAreas: { k: one(da.k) || '', b: one(da.b) || '', l: one(da.l) || '', bal: one(da.bal) || '' },
        bathCount: Math.max(1, Math.round(da.b / 8))
      });
      return 'detail';
    }
    var sum = parseFloat(p.sumFloor) || 0;
    if (sum > 0) {
      this.setData({ mode: 'whole', hasDetail: false, area: Math.round(sum) });
      return 'area';
    }
    return false;
  },

  // 首页/项目直接进入时没有跨页数据，用项目已存的量房面积回填，避免默认 80㎡
  prefillFromProject() {
    if (!this.data.pid) return false;
    var filled = this.fillDetailFromProject();
    if (!filled) return false;
    wx.showToast({
      title: filled === 'detail' ? '已按项目量房面积回填' : '已按项目面积回填',
      icon: 'none'
    });
    return true;
  },
  saveDraft() {
    // 项目不存在的兜底态下没有可保存的输入，别让空表单占掉草稿槽
    if (this.data.notFound) return;
    if (this._draftTimer) { clearTimeout(this._draftTimer); this._draftTimer = null; }
    try {
      var d = this.data;
      wx.setStorageSync(draftKey(d.pid), {
        draftV: 3,
        pid: d.pid || '',
        mode: d.mode, area: d.area, bathCount: d.bathCount,
        hasDetail: d.hasDetail, detailAreas: d.detailAreas,
        localSpace: d.localSpace, lf: d.lf, lw: d.lw, joint: d.joint,
        paintPack: d.paintPack,
        floorTileIdx: d.floorTileIdx, wallTileIdx: d.wallTileIdx,
        // 记下量房签名：下次进来若量房改过，草稿面积自动让位
        laySig: d.laySig || ''
      });
    } catch (e) {}
  },
  scheduleDraft() {
    if (this._draftTimer) clearTimeout(this._draftTimer);
    var that = this;
    this._draftTimer = setTimeout(function () { that.saveDraft(); }, 600);
  },
  onHide() { this.saveDraft(); },
  onUnload() { this.saveDraft(); },

  setMode(e) {
    this.setData({ mode: e.currentTarget.dataset.v });
    this.applyParam();
    this.scheduleDraft();
  },
  setNoDetail() { this.setData({ hasDetail: false }); this.scheduleDraft(); },
  setHasDetail() { this.setData({ hasDetail: true }); this.scheduleDraft(); },
  setPaint(e) { this.setData({ paintPack: e.currentTarget.dataset.v }); this.scheduleDraft(); },
  // 局部模式没有逐间记录，砖缝口径由这里选；默认填缝，和报价默认一致
  setJoint(e) { this.setData({ joint: e.currentTarget.dataset.v }); this.scheduleDraft(); },
  // 输入框只存原文，失焦再钳位取整，保证能录入 12.5㎡ 这类带小数的面积
  onArea(e) { this.setData({ area: e.detail.value }); this.scheduleDraft(); },
  onAreaBlur() { this.setData({ area: areaValue(this.data.area) }); this.scheduleDraft(); },
  onBath(e) { this.setData({ bathCount: Math.max(1, Math.min(3, Number(e.detail.value) || 1)) }); this.scheduleDraft(); },
  // 步进与输入框同范围钳位，避免点 +/- 把已填的大值悄悄改小；
  // 到界不再是闷着不动，说一句范围，界外的手输值原样保留。
  incArea() {
    var v = Math.round((Number(this.data.area) || 0) * 10) / 10;
    if (v >= 1000) { wx.showToast({ title: '面积上限 1000㎡，超出请按空间分别估算', icon: 'none' }); return; }
    this.setData({ area: Math.min(1000, v + 1) }); this.scheduleDraft();
  },
  decArea() {
    var v = Math.round((Number(this.data.area) || 0) * 10) / 10;
    if (v <= 0) { wx.showToast({ title: '面积不能小于 0㎡', icon: 'none' }); return; }
    this.setData({ area: Math.max(0, v - 1) }); this.scheduleDraft();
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
  onLf(e) { this.setData({ lf: e.detail.value }); this.scheduleDraft(); },
  onLw(e) { this.setData({ lw: e.detail.value }); this.scheduleDraft(); },
  onLfBlur() { this.setData({ lf: areaValue(this.data.lf) }); this.scheduleDraft(); },
  onLwBlur() { this.setData({ lw: areaValue(this.data.lw) }); this.scheduleDraft(); },
  incLf() { this.setData({ lf: Math.min(1000, +(Number(this.data.lf || 0) + 0.5).toFixed(1)) }); this.scheduleDraft(); },
  decLf() { this.setData({ lf: Math.max(0, +(Number(this.data.lf || 0) - 0.5).toFixed(1)) }); this.scheduleDraft(); },
  incLw() { this.setData({ lw: Math.min(1000, +(Number(this.data.lw || 0) + 0.5).toFixed(1)) }); this.scheduleDraft(); },
  decLw() { this.setData({ lw: Math.max(0, +(Number(this.data.lw || 0) - 0.5).toFixed(1)) }); this.scheduleDraft(); },

  setLocalSpace(e) {
    this.setData({ localSpace: e.currentTarget.dataset.k });
    this.applyParam();
    this.scheduleDraft();
  },
  onFloorTile(e) { this.setData({ floorTileIdx: Number(e.detail.value) }); this.scheduleDraft(); },
  onWallTile(e) { this.setData({ wallTileIdx: Number(e.detail.value) }); this.scheduleDraft(); },

  applyParam() {
    var d = this.data, show = { floortile: true, walltile: true, paint: true };
    var cfgFloor = true, cfgWall = true, wallLabel = "墙面展开面积(㎡)";
    if (d.mode === "local") {
      if (d.localSpace === "wall") {
        show.floortile = show.walltile = false; show.paint = true;
        cfgFloor = false; cfgWall = true; wallLabel = "墙面面积(㎡，扣15%门窗)";
      } else if (d.localSpace === "floor") {
        show.floortile = true; show.walltile = show.paint = false;
        cfgFloor = true; cfgWall = false;
      } else if (d.localSpace === "room") {
        show.floortile = true; show.walltile = false; show.paint = true;
        cfgFloor = true; cfgWall = true; wallLabel = "墙面展开面积(㎡，扣15%门窗)";
      } else if (d.localSpace === "balcony") {
        show.floortile = true; show.walltile = true; show.paint = false;
        cfgFloor = true; cfgWall = true; wallLabel = "墙面面积(㎡，含30cm上翻)";
      } else {
        show.floortile = show.walltile = true; show.paint = false;
        cfgFloor = true; cfgWall = true;
        wallLabel = d.localSpace === "bath" ? "墙面展开面积(㎡，含1.8m上翻)" : "墙面展开面积(㎡)";
      }
    }
    this.setData({
      showFloorTile: show.floortile, showWallTile: show.walltile, showPaint: show.paint,
      cfgFloor: cfgFloor, cfgWall: cfgWall, wallLabel: wallLabel
    });
  },

  tileRow(area, specKey, title, note, price, group) {
    var t = TILE[specKey];
    area = Math.max(0, Number(area) || 0);
    var waste = t.ws;
    var pieces = Math.ceil((area / t.area) * (1 + waste));
    var boxes = Math.ceil(pieces / t.box);
    return {
      name: title, num: pieces + "片",
      unit: "约" + boxes + "整箱(" + t.label + "，每箱" + t.box + "片)",
      note: note + "，损耗" + Math.round(waste * 100) + "%",
      brand: "广东砖，现场排版下料", price: price || "", group: group || "hard"
    };
  },

  paintCans(area) {
    var perCan = this.data.paintPack === "18" ? (18 * 13 / 3) : (5 * 13 / 3);
    return Math.ceil(Math.max(0, Number(area) || 0) / perCan);
  },

  seamRow(area) {
    return {
      name: "美缝剂", num: Math.ceil(area / 10) + "支", unit: "砖缝",
      note: "按量房选了美缝的贴砖面积", brand: "防霉美缝",
      price: "¥15-30/支", group: "hard"
    };
  },

  // 填缝剂按 1.5kg/㎡ 估，5kg/袋；与美缝分开列，不再把所有砖缝都算成美缝
  groutRow(area) {
    var kg = area * 1.5;
    return {
      name: "瓷砖填缝剂", num: Math.ceil(kg / 5) + "袋",
      unit: "约" + Math.round(kg) + "kg(5kg/袋)",
      note: "按填缝贴砖面积", brand: "防霉填缝剂",
      price: "¥30-60/袋", group: "hard"
    };
  },

  jointRow(area) {
    if (!(area > 0)) return null;
    return this.data.joint === "seam" ? this.seamRow(area) : this.groutRow(area);
  },

  calc() {
    wx.vibrateShort({type:'medium'});
    var d = this, rows = [], summary = "";
    var ftKey = FLOOR_TILES[d.data.floorTileIdx], wtKey = WALL_TILES[d.data.wallTileIdx];

    if (d.data.mode === "whole") {
      var da = d.data.detailAreas || {};
      var K = num(da.k, 0, 1000), B = num(da.b, 0, 1000), LIVE = num(da.l, 0, 1000), BAL = num(da.bal, 0, 1000);
      var A = num(d.data.area, 0, 1000);
      var hasDetail = d.data.hasDetail && (K + B + LIVE + BAL > 0);
      if (!hasDetail && (!A || A < 10)) { wx.showToast({ title: '请填写有效面积', icon: 'none' }); return; }
      var nBath = d.data.bathCount;
      // 空间精算：厨房K/卫生间B/客卧LIVE/阳台BAL；否则按建面经验比例
      var kitchenArea = hasDetail ? K : A * 0.10;
      var bathArea = hasDetail ? B : A * 0.06 * nBath;
      var wetArea = kitchenArea + bathArea;
      // 阳台按湿区单列：地面砖/墙砖/防水，不再并进客卧面积
      var balArea = hasDetail ? BAL : A * 0.05;
      var liveArea = hasDetail ? LIVE : Math.max(0, A - wetArea - balArea);
      var totalSpace = hasDetail ? (K + B + LIVE + BAL) : A;
      // 有量房逐间做法时，按各品类占该空间的比例算量；手改面积后按比例同步
      var lay = hasDetail ? d.data.lay : null;
      var useLay = !!(lay && (lay.k + lay.b + lay.l + lay.bal > 0));
      var share = function (part, whole, dflt) {
        return useLay && whole > 0 ? part / whole : dflt;
      };
      var wetFloor = kitchenArea * share(lay && lay.kFloor, lay && lay.k, 1) +
        bathArea * share(lay && lay.bFloor, lay && lay.b, 1);
      var wetWall = kitchenArea * share(lay && lay.kWall, lay && lay.k, 2.4) +
        bathArea * share(lay && lay.bWall, lay && lay.b, 2.4);
      var dryTile = liveArea * share(lay && lay.dryTile, lay && lay.l, 1);
      var dryWood = liveArea * share(lay && lay.dryWood, lay && lay.l, 0);
      var dryCloth = liveArea * share(lay && lay.dryCloth, lay && lay.l, 0);
      var paintArea = liveArea * share(lay && lay.dryPaint, lay && lay.l, 3.5) +
        (useLay && lay.bal > 0 ? balArea * (lay.wetPaint / lay.bal) : 0);
      var balFloor = balArea * share(lay && lay.balFloor, lay && lay.bal, 1);
      // 墙砖口径与服务端一致：阳台周长×2.4，只有面积时按正方形估周长
      var balWall = useLay && lay.bal > 0
        ? balArea * (lay.balWall / lay.bal)
        : (balArea > 0 ? 4 * Math.sqrt(balArea) * 2.4 : 0);
      // 砖缝按量房逐间的填缝/美缝比例分列；没有逐间做法时按报价默认填缝
      var tiled = wetFloor + wetWall + balFloor + balWall + dryTile;
      var seamArea = 0, groutArea = tiled;
      if (useLay && lay.tiled > 0) {
        seamArea = tiled * (lay.seam / lay.tiled);
        groutArea = tiled * (lay.grout / lay.tiled);
      }
      // 只填部分空间时不再输出 0㎡/0kg 的荒谬行
      if (dryTile > 0) rows.push(d.tileRow(dryTile, ftKey, "客餐厅地面瓷砖", "客餐厅+卧室贴砖地面", "¥60-120/㎡"));
      if (wetFloor > 0) rows.push(d.tileRow(wetFloor, "400x400", "厨卫地砖", "厨房+卫生间地面", "¥40-70/㎡"));
      if (wetWall > 0) rows.push(d.tileRow(wetWall, wtKey, "厨卫墙砖", "厨卫墙面", "¥50-90/㎡"));
      if (wetFloor + wetWall > 0) {
        // 防水含墙面30cm上翻：墙展开按2.4m高，30cm≈12%
        var kg = (wetFloor + wetWall * 0.12) * 1.8 * 2;
        rows.push({ name: "厨卫防水", num: Math.round(kg) + "kg", unit: "约" + Math.ceil(kg / 18) + "桶(18kg/桶，两遍)", note: "地面+墙面30cm上翻", brand: "雨虹柔性防水", price: "¥80-120/桶", group: "hard" });
      }
      if (balFloor > 0) rows.push(d.tileRow(balFloor, "400x400", "阳台地面砖", "阳台地面", "¥40-70/㎡"));
      if (balWall > 0) rows.push(d.tileRow(balWall, wtKey, "阳台墙砖", "阳台墙面(周长×2.4)", "¥50-90/㎡"));
      if (balFloor + balWall > 0) {
        // 与局部阳台同口径：地面+墙面30cm上翻（墙展开2.4m，30cm≈12%）
        var kgBal = (balFloor + balWall * 0.12) * 1.8 * 2;
        rows.push({ name: "阳台防水", num: Math.round(kgBal) + "kg", unit: "约" + Math.ceil(kgBal / 18) + "桶", note: "地面+墙面30cm上翻", brand: "雨虹柔性防水", price: "¥80-120/桶", group: "hard" });
      }
      if (groutArea > 0) rows.push(d.groutRow(groutArea));
      if (seamArea > 0) rows.push(d.seamRow(seamArea));
      if (dryWood > 0) {
        rows.push({ name: "木地板", num: Math.ceil(dryWood * 1.05) + "㎡", unit: "按量房木地板面积，含5%损耗", note: "做法：地面木地板", brand: "以选样为准", price: "", group: "hard" });
      }
      // 乳胶漆默认只刷客卧；阳台选了墙面乳胶漆时一并计入。壁布/不动的房间不刷漆
      if (paintArea > 0) {
        rows.push({ name: "乳胶漆(墙+顶)", num: d.paintCans(paintArea) + "桶", unit: d.data.paintPack + "L装，约" + Math.round(paintArea) + "㎡", note: "立邦净味漆三遍", brand: "立邦净味漆", price: d.data.paintPack === "18" ? "¥600-1200/桶" : "¥180-350/桶", group: "wall" });
        rows.push({ name: "找平腻子", num: Math.ceil(paintArea / 9) + "袋", unit: "20kg/袋刮2-3遍", note: "奥维环保腻子", brand: "配立邦漆", price: "¥35-60/袋", group: "wall" });
      }
      if (dryCloth > 0) {
        rows.push({ name: "壁布", num: Math.ceil(dryCloth * 1.1) + "㎡", unit: "墙面展开面积，含10%损耗", note: "做法：墙面壁布", brand: "以选样为准", price: "", group: "wall" });
      }
      rows.push({ name: "冷水管20mm", num: Math.round(totalSpace * 1.1) + "米", unit: "日丰管走顶", note: "冷水支管", brand: "日丰管", price: "¥15-22/米", group: "elec" });
      rows.push({ name: "热水管25mm", num: Math.round(totalSpace * 0.7) + "米", unit: "日丰管走顶", note: "热水支管", brand: "日丰管", price: "¥18-25/米", group: "elec" });
      rows.push({ name: "照明线1.5²", num: Math.round(totalSpace * 0.7) + "米", unit: "津成国标", note: "照明回路", brand: "津成电缆", price: "¥2.5-3.5/米", group: "elec" });
      rows.push({ name: "插座线2.5²", num: Math.round(totalSpace * 1.6) + "米", unit: "津成国标", note: "插座回路", brand: "津成电缆", price: "¥4.5-6.5/米", group: "elec" });
      rows.push({ name: "空调线4²", num: Math.round(totalSpace * 0.5) + "米", unit: "津成国标", note: "大功率回路", brand: "津成电缆", price: "¥8-11/米", group: "elec" });
      rows.push({ name: "开关插座", num: Math.ceil(totalSpace / 9) + "个", unit: "公牛", note: "按面积估个数", brand: "公牛开关", price: "¥15-40/个", group: "elec" });
      summary = (hasDetail ? (useLay ? "按量房做法" : "空间精算") : "建面" + A + "㎡") +
        " · 厨" + kitchenArea.toFixed(1) + "㎡ · 卫" + bathArea.toFixed(1) + "㎡(" + nBath + "间)" +
        (balArea > 0 ? " · 阳台" + balArea.toFixed(1) + "㎡" : "") +
        " · " + d.data.paintPack + "L漆";
    } else {
      var lf = num(d.data.lf, 0, 1000), lw = num(d.data.lw, 0, 1000), ls = d.data.localSpace;
      var needLf = ls !== "wall", needLw = ls !== "floor";
      if ((needLf && lf <= 0) || (needLw && lw <= 0)) {
        wx.showToast({ title: '请填写有效的长宽尺寸', icon: 'none' });
        return;
      }
      if (ls === "kitchen") {
        rows.push(d.tileRow(lf, ftKey, "厨房地面砖", "厨房地面", "¥40-70/㎡"));
        rows.push(d.tileRow(lw, wtKey, "厨房墙砖", "墙面展开", "¥50-90/㎡"));
        var jk = d.jointRow(lf + lw); if (jk) rows.push(jk);
      } else if (ls === "bath") {
        rows.push(d.tileRow(lf, ftKey, "卫生间地面砖", "卫生间地面", "¥40-70/㎡"));
        rows.push(d.tileRow(lw, wtKey, "卫生间墙砖", "墙面展开", "¥50-90/㎡"));
        // 墙面1.8m上翻：墙展开按2.4m高，1.8m≈75%
        var kgb = (lf + lw * 0.75) * 1.8 * 2;
        rows.push({ name: "卫生间防水", num: Math.round(kgb) + "kg", unit: "约" + Math.ceil(kgb / 18) + "桶", note: "地面+墙面1.8m上翻", brand: "雨虹柔性防水", price: "¥80-120/桶", group: "hard" });
        var jb = d.jointRow(lf + lw); if (jb) rows.push(jb);
      } else if (ls === "room") {
        rows.push(d.tileRow(lf, ftKey, "客厅卧室地面", "地面面积", "¥60-120/㎡"));
        var rArea = lw * 0.85;
        rows.push({ name: "乳胶漆", num: d.paintCans(rArea) + "桶", unit: d.data.paintPack + "L装约" + Math.round(rArea) + "㎡", note: "扣15%门窗立邦三遍", brand: "立邦净味漆", price: d.data.paintPack === "18" ? "¥600-1200/桶" : "¥180-350/桶", group: "wall" });
        rows.push({ name: "找平腻子", num: Math.ceil(rArea / 9) + "袋", unit: "20kg/袋刮2-3遍", note: "奥维环保腻子", brand: "配立邦漆", price: "¥35-60/袋", group: "wall" });
        var jr = d.jointRow(lf); if (jr) rows.push(jr);
      } else if (ls === "balcony") {
        rows.push(d.tileRow(lf, ftKey, "阳台地面砖", "阳台地面", "¥40-70/㎡"));
        rows.push(d.tileRow(lw, wtKey, "阳台墙砖", "墙面展开", "¥50-90/㎡"));
        // 与厨卫同口径：地面+墙面30cm上翻（墙展开2.4m，30cm≈12%），系数统一1.8
        var kgb2 = (lf + lw * 0.12) * 1.8 * 2;
        rows.push({ name: "阳台防水", num: Math.round(kgb2) + "kg", unit: "约" + Math.ceil(kgb2 / 18) + "桶", note: "地面+墙面30cm上翻", brand: "雨虹柔性防水", price: "¥80-120/桶", group: "hard" });
        var jbal = d.jointRow(lf + lw); if (jbal) rows.push(jbal);
      } else if (ls === "wall") {
        var area = lw * 0.85;
        rows.push({ name: "乳胶漆", num: d.paintCans(area) + "桶", unit: d.data.paintPack + "L装约" + Math.round(area) + "㎡", note: "扣15%门窗立邦三遍", brand: "立邦净味漆", price: d.data.paintPack === "18" ? "¥600-1200/桶" : "¥180-350/桶", group: "wall" });
        rows.push({ name: "找平腻子", num: Math.ceil(area / 9) + "袋", unit: "20kg/袋刮2-3遍", note: "奥维环保腻子", brand: "配立邦漆", price: "¥35-60/袋", group: "wall" });
      } else if (ls === "floor") {
        rows.push(d.tileRow(lf, ftKey, "地面铺砖", "地面面积", "¥40-120/㎡"));
        var jf = d.jointRow(lf); if (jf) rows.push(jf);
      }
      summary = "局部·" + ({ kitchen: "厨房", bath: "卫生间", room: "客厅卧室", balcony: "阳台", wall: "墙面", floor: "地面" })[ls];
    }

    var groups = [
      { key: "hard", icon: "/assets/ic-material.png", title: "主材(贴砖/防水/砖缝)", items: rows.filter(function (r) { return r.group === "hard"; }) },
      { key: "wall", icon: "/assets/ic-paint.png", title: "墙面(漆/腻子)", items: rows.filter(function (r) { return r.group === "wall"; }) },
      { key: "elec", icon: "/assets/ic-elec.png", title: "水电(管材/电线)", items: rows.filter(function (r) { return r.group === "elec"; }) }
    ].filter(function (g) { return g.items.length; });

    d.setData({ showResult: true, summary: summary, groups: groups });
    // 项目制：材料结果自动归档到当前项目（若有）
    d.archiveMaterial();
    wx.pageScrollTo({ scrollTop: 0 });
  },

  archiveMaterial(opts) {
    if (!this.data.pid) return false;
    var app = getApp();
    var p = app.getProject(this.data.pid);
    if (!p) {
      // 项目读不到（存储写满、项目被删）时不能落到默认的「已存入项目」
      this.setData({ archiveState: 'kept' });
      return false;
    }
    var that = this;
    var write = function () {
      p.material = { summary: that.data.summary, groups: that.data.groups, matAt: new Date().toLocaleString() };
      p.sectionTimes = Object.assign({}, p.sectionTimes || {}, { material: Date.now() });
      var ok = app.saveProject(p);
      that.setData({ archiveState: ok ? 'saved' : 'kept' });
      return ok;
    };
    // 覆盖已有清单前先问一句：材料页算完会自动存档，默认 80㎡ 曾静默盖掉真实数据
    if (p.material && (!opts || opts.confirm !== false)) {
      wx.showModal({
        title: '覆盖项目清单',
        content: '项目里已有材料清单，是否用本次结果替换？',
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
  },

  // 用户点了「保留」之后，仍可从结果区手动覆盖
  saveToProject() {
    if (!this.data.pid || !this.data.showResult) return;
    if (this.archiveMaterial({ confirm: false })) {
      wx.showToast({ title: '已更新项目清单', icon: 'success' });
    }
  },

  // 从首页直接进材料页时没有项目：现场建档，结果才有地方落
  saveAsProject() {
    wx.vibrateShort({type:'light'});
    if (this.data.pid) { wx.showToast({ title: '已存入当前项目', icon: 'none' }); return; }
    if (!this.data.showResult) { wx.showToast({ title: '请先估算', icon: 'none' }); return; }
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
        that.archiveMaterial();
        that.saveDraft();
        wx.showToast({ title: '已存为项目', icon: 'success' });
      }
    });
  },

  copyList() {
    var lines = ["【材料采购清单】", ""];
    this.data.groups.forEach(function (g) {
      lines.push(g.title);
      g.items.forEach(function (m) { lines.push(m.name + "：" + m.num + " " + m.unit); });
    });
    wx.setClipboardData({ data: lines.join("\n") });
  },

  // 采购清单导出和报价单同一套引擎：师傅拿去给材料商比价/打印
  exportMaterial() {
    wx.vibrateShort({type:'medium'});
    if (!this.data.showResult) { wx.showToast({ title: '请先估算', icon: 'none' }); return; }
    var d = this.data;
    var comp = getApp().getCompany();
    var p = d.pid ? getApp().getProject(d.pid) : null;
    var dt = new Date();
    var stamp = '' + dt.getFullYear() + ('0' + (dt.getMonth() + 1)).slice(-2) + ('0' + dt.getDate()).slice(-2);
    var rows = [
      ['材料采购清单'],
      ['品牌', comp.brand || '装修助手', '项目', (p && p.name) || '未关联项目'],
      ['估算口径', d.summary || '', '导出日期', dt.toLocaleDateString()],
      [],
      ['序号', '分类', '材料', '数量', '规格与说明', '参考价']
    ];
    var no = 0;
    d.groups.forEach(function (g) {
      g.items.forEach(function (m) {
        no++;
        rows.push([no, g.title, m.name, m.num, m.unit + ' · ' + m.note + ' · ' + m.brand, m.price || '']);
      });
    });
    rows.push([]);
    rows.push(['', '说明', '理论用量已按品类含 5%~10% 施工损耗（壁布 10%），实际采购建议再备 5% 余量（切割/破损/补料）']);
    rows.push(['', '说明', '参考价仅供询价，不含运费、上楼费和税费，以材料商实际报价为准']);

    wx.showLoading({ title: '生成表格...', mask: true });
    xlsx.exportFile('材料清单-' + stamp + '.xlsx', [{
      name: '材料清单',
      rows: rows,
      opts: {
        colWidths: [6, 22, 24, 16, 52, 18],
        boldRows: { 0: 1, 4: 1 },
        merges: ['A1:F1']
      }
    }], function (r) {
      wx.hideLoading();
      if (r.ok) wx.showToast({ title: '已生成，可右上角转发', icon: 'none' });
      else wx.showToast({ title: r.msg || '导出失败', icon: 'none' });
    });
  },

  goQuote() {
    wx.vibrateShort({type:'light'});
    var d = this.data, pid = d.pid || '';
    if (d.mode === 'whole') {
      getApp().setHandoff('quoteArea', Number(d.area) || 0, pid);
      getApp().setHandoff('quoteDetailAreas', (d.hasDetail && d.detailAreas) ? d.detailAreas : null, pid);
    } else {
      // 局部翻新不带面积过去。不清掉上一次整体模式留下的值，
      // 报价页会在 10 分钟内吃到旧面积，把局部翻新按整体计价。
      getApp().clearHandoff('quoteArea');
      getApp().clearHandoff('quoteDetailAreas');
    }
    var url = '/pages/quote/quote?from=material';
    if (d.pid) url += '&pid=' + d.pid;
    wx.navigateTo({ url: url });
  },

  goMeasure() {
    wx.vibrateShort({type:'light'});
    var url = '/pages/measure/measure?from=material';
    if (this.data.pid) url += '&pid=' + this.data.pid;
    wx.navigateTo({ url: url });
  },

  goBack() { this.setData({ showResult: false }); },

  onShareAppMessage() {
    return require('../../utils/share.js').appCard('装修材料用量 · 按房间尺寸自动算');
  }
})
