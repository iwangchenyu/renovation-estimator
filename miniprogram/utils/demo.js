// 量房拆改清单：逐间记录要拆什么、多少。
// 这里只管「拆哪些、多少」，不含单价——单价由服务端价目表决定，
// 客户端写死价格会和服务端调价漂移（见 utils/local-plan.js 的同类教训）。

// 标签带动作词：同一个「门/窗」在拆改清单里是拆旧，在更换项里是新做，
// 只写材料名会被当成同一件事重复勾选。
var PARTS = {
  tileFloor: { label: '拆地砖', unit: '㎡', src: 'floor', order: 1 },
  woodFloor: { label: '拆木地板', unit: '㎡', src: 'floor', order: 2 },
  tileWall: { label: '拆墙砖', unit: '㎡', src: 'wall', order: 3 },
  putty: { label: '铲腻子（墙+顶）', unit: '㎡', src: 'topwall', order: 4 },
  ceiling: { label: '拆吊顶', unit: '㎡', src: 'floor', order: 5 },
  cornice: { label: '拆石膏线', unit: 'm', src: 'peri', order: 6 },
  skirting: { label: '拆踢脚线', unit: 'm', src: 'peri', order: 7 },
  partition: { label: '拆隔墙', unit: '㎡', src: 'manual', order: 8 },
  wallCabinet: { label: '拆吊柜', unit: '组', src: 'count', order: 9 },
  cabinet: { label: '拆旧橱柜', unit: 'm', src: 'manual', order: 10 },
  toilet: { label: '拆马桶', unit: '套', src: 'count', order: 11 },
  basin: { label: '拆洗手盆', unit: '套', src: 'count', order: 12 },
  shower: { label: '拆花洒', unit: '套', src: 'count', order: 13 },
  pipeBox: { label: '拆包管', unit: '项', src: 'once', order: 14 },
  door: { label: '拆门', unit: '樘', src: 'count', order: 15 },
  window: { label: '拆窗', unit: '樘', src: 'count', order: 16 },
  radiator: { label: '拆暖气片', unit: '组', src: 'count', order: 17 }
};

// 干区与湿区能拆的东西不一样：厨房没有踢脚线，卫生间没有木地板；
// 厨卫墙面本来就是瓷砖，不存在「铲腻子」，腻子只留给干区和阳台顶面。
var DRY = ['tileFloor', 'woodFloor', 'putty', 'ceiling', 'cornice', 'skirting',
  'door', 'window', 'partition', 'radiator'];
var WET = ['tileFloor', 'tileWall', 'ceiling', 'door', 'window', 'pipeBox'];
var BALCONY = ['tileFloor', 'tileWall', 'putty', 'ceiling', 'door', 'window', 'pipeBox'];
var EXTRA = { '厨房': ['wallCabinet', 'cabinet'], '卫生间': ['toilet', 'basin', 'shower'] };

// 地面旧材质只可能是一种：勾了地砖又勾木地板，拆除会重复计价
var EXCLUSIVE = { tileFloor: 'woodFloor', woodFloor: 'tileFloor' };

// 做法：只记客户选什么，单价仍由服务端价目表决定。
// finishVer=2 起「不选=不动」，选中的做法才进报价；老房间保留「不选=按默认计入」，
// 避免升级后历史项目的地面/墙面工程量被悄悄扣掉。
var FINISH_VER = 2;
var FLOOR_FINISH = [
  { k: 'tile', label: '贴砖', dflt: true },
  { k: 'wood', label: '木地板' },
  { k: 'none', label: '地面不动' }
];
var WALL_FINISH = [
  { k: 'paint', label: '乳胶漆', dflt: true },
  { k: 'wallcloth', label: '壁布' },
  { k: 'none', label: '墙面不动' }
];
var WET_FLOOR_FINISH = [
  { k: 'tile', label: '贴砖', dflt: true },
  { k: 'none', label: '地面不动' }
];
var WET_WALL_FINISH = [
  { k: 'tile', label: '贴砖', dflt: true },
  { k: 'none', label: '墙面不动' }
];
// 阳台墙面有贴砖和乳胶漆两种现场做法，只能二选一：
// 默认贴砖，选乳胶漆后服务端扣掉墙砖链路，避免两套做法同时计价。
var BALCONY_WALL_FINISH = [
  { k: 'tile', label: '贴砖', dflt: true },
  { k: 'paint', label: '乳胶漆' },
  { k: 'none', label: '墙面不动' }
];

// 设备：马桶/洗手池/花洒/浴霸/地漏/阀门。勾选＝我方报价，不选＝业主自购，
// 量房只记数量；单价统一取「我的 → 报价口径」，报价卡可按项目微调。
var DEVICES = {
  toilet: { label: '马桶', unit: '套', order: 1 },
  basin: { label: '洗手池', unit: '套', order: 2 },
  shower: { label: '花洒', unit: '套', order: 3 },
  heater: { label: '浴霸', unit: '台', order: 4 },
  floorDrain: { label: '地漏', unit: '个', order: 5 },
  valve: { label: '阀门', unit: '个', order: 6 }
};
// 单件超过这个数多半是填错单位（例如把总价填成单价），输入框直接截断
var DEVICE_PRICE_MAX = {
  toilet: 20000, basin: 10000, shower: 10000,
  heater: 5000, floorDrain: 1000, valve: 1000
};
var DEVICE_QTY_MAX = 30;

// 门按现场常见三类拆：木门、平开门（即钛镁合金门，按樘）、推拉门（按㎡）。
// 推拉门不限厨房，卧室、阳台也可能用。
var DOORS = {
  wood: { label: '木门', unit: '樘' },
  alloy: { label: '平开门', unit: '樘' },
  slide: { label: '推拉门', unit: '㎡' }
};
var DOOR_ORDER = ['wood', 'alloy', 'slide'];
var DOOR_QTY_MAX = { wood: 30, alloy: 30, slide: 200 };

// 没单独选过门型时按房间推默认：卫生间/阳台平开门（钛镁合金），其余木门。
// 厨房门由项目级 kitchenDoor 模式决定：平开(swing)归平开门按樘；
// 推拉(slide,默认)按㎡在报价卡单独录，返回 null 表示不占逐间门数(樘)。
function doorTypeOf(room, kitchenDoor) {
  var t = room && room.doorType;
  if (DOORS[t]) return t;
  var kind = kindOf(room && room.name);
  // 仅报价卡显式选「推拉」时厨房不占逐间门数(樘)；未传模式或选「平开」仍按合金樘计，
  // 保证量房/更换项等不传模式的调用点行为不变。
  if (kind === '厨房') return kitchenDoor === 'slide' ? null : 'alloy';
  if (kind === '卫生间' || kind === '阳台') return 'alloy';
  return 'wood';
}

function isKitchenRoom(room) {
  return kindOf(room && room.name) === '厨房';
}

// 厨房逐间录的门数(樘)，切「平开」时并入平开门行、切「推拉」时从中扣回。
function kitchenDoorQty(rooms) {
  var q = 0;
  (rooms || []).forEach(function (r) {
    if (!isKitchenRoom(r)) return;
    q += parseFloat(r && r.doorQty) || 0;
  });
  return r1(q);
}

// 更换项：勾选＝我方报价，不选＝业主自购；老记录的 supply 只用于兼容历史报价
var REP_ITEMS = {
  door: { label: '门', unit: '樘' },
  window: { label: '窗', unit: '㎡' },
  cabinet: { label: '橱柜（定做）', unit: '米' },
  fixture: { label: '洁具（新）', unit: '件' }
};
var REP_FIELDS = {
  door: ['doorQty', 'doorSupply'],
  window: ['winQty', 'winSupply'],
  cabinet: ['cabinetLen', 'cabinetSupply'],
  fixture: ['fixQty', 'fixSupply']
};

function kindOf(name) {
  var n = String(name || '');
  if (n.indexOf('厨') >= 0) return '厨房';
  if (n.indexOf('卫') >= 0 || n.indexOf('浴') >= 0) return '卫生间';
  // 露台与阳台同口径：墙地砖、周长×2.4、平开门（钛镁合金）
  if (n.indexOf('阳') >= 0 || n.indexOf('露') >= 0) return '阳台';
  return '干区';
}

function partsFor(name) {
  var kind = kindOf(name);
  var list = (kind === '干区' ? DRY : kind === '阳台' ? BALCONY : WET).slice();
  (EXTRA[kind] || []).forEach(function (k) { list.push(k); });
  return list.sort(function (a, b) { return PARTS[a].order - PARTS[b].order; });
}

// 做法按空间类型给选项：干区可换木地板/壁布，湿区固定贴砖；
// 两类都允许显式选「不动」，整体装修里个别空间不做也能如实进报价。
function finishesFor(name) {
  var kind = kindOf(name);
  if (kind === '干区') return { floor: FLOOR_FINISH, wall: WALL_FINISH };
  if (kind === '阳台') return { floor: WET_FLOOR_FINISH, wall: BALCONY_WALL_FINISH };
  return { floor: WET_FLOOR_FINISH, wall: WET_WALL_FINISH };
}

function finishDefault(list) {
  for (var i = 0; i < list.length; i++) {
    if (list[i].dflt) return list[i].k;
  }
  return list[0].k;
}

function hasFinishOption(list, k) {
  for (var i = 0; i < list.length; i++) {
    if (list[i].k === k) return true;
  }
  return false;
}

// 新口径房间：finishVer=2 起，没选做法就是「不动」。
// 老房间没有这个字段，继续按「没选=默认贴砖/乳胶漆」解释，避免历史报价被悄悄扣量。
function isFinishV2(room) {
  return Number(room && room.finishVer) === FINISH_VER;
}

// 生效做法：空值按版本口径显示；setFlags 区分「显式选过」和「还没选」。
// 改过房间类型后旧做法可能失效（例如客厅木地板改成厨房），这里统一回口径默认。
function finishState(room) {
  var opts = finishesFor(room && room.name);
  var f = room && room.floorFinish;
  var w = room && room.wallFinish;
  var fOk = hasFinishOption(opts.floor, f);
  var wOk = hasFinishOption(opts.wall, w);
  var base = isFinishV2(room) ? 'none' : null;
  return {
    floor: fOk ? f : (base || finishDefault(opts.floor)),
    wall: wOk ? w : (base || finishDefault(opts.wall)),
    floorSet: fOk,
    wallSet: wOk
  };
}

// 量房只记「选的什么」，返回服务端能直接用的 key。
// 新口径必须显式上报 none（服务端据此扣量）；贴砖/乳胶漆仍走默认，不重复传。
function finishOf(room) {
  var st = finishState(room);
  var out = {};
  if (st.floor === 'none' || st.floor === 'wood') out.floor = st.floor;
  // 乳胶漆是干区默认做法，不用重复上报；阳台要显式发，服务端才知道该扣掉墙砖
  if (st.wall === 'none' || st.wall === 'wallcloth' ||
    (st.wall === 'paint' && kindOf(room && room.name) === '阳台')) {
    out.wall = st.wall;
  }
  // 墙面局部修补：默认方案里本来就有，现在改为量房勾选才计
  if (room && room.wallRepair && supportsRepair(room)) out.repair = 1;
  return out;
}

// 默认方案里带「局部修补刷乳胶漆」的空间：干区和阳台。
// 只有刷漆墙面才有修补面：干区默认刷漆，阳台要在墙面做法里选乳胶漆。
// 厨卫默认方案没有这一项，不提供勾选，避免勾了也不出价。
function supportsRepair(room) {
  var name = typeof room === 'string' ? room : (room && room.name);
  var kind = kindOf(name);
  if (kind !== '干区' && kind !== '阳台') return false;
  if (typeof room === 'string') return true;
  return finishState(room).wall === 'paint';
}

// 做法文案：地面/墙面各一句，摘要、导出与报价页共用
function finishLabels(st) {
  var f = { tile: '地面贴砖', wood: '地面木地板', none: '地面不动' };
  var w = { paint: '墙面乳胶漆', wallcloth: '墙面壁布', tile: '墙面贴砖', none: '墙面不动' };
  return {
    floor: f[st && st.floor] || '',
    wall: w[st && st.wall] || ''
  };
}

// 砖缝处理：只有贴砖地面才有这个选项；默认填缝，选了美缝才按墙地砖面积加价。
// 存 room.joint = 'seam' | 'grout'，缺省按填缝解释，老项目不用迁移。
function jointOf(room) {
  var st = finishState(room);
  if (st.floor !== 'tile') return '';
  return room && room.joint === 'seam' ? 'seam' : 'grout';
}

function jointLabel(room) {
  var j = jointOf(room);
  return j === 'seam' ? '美缝' : (j === 'grout' ? '填缝' : '');
}

function setJoint(room, k) {
  if (!room || !jointOf(room)) return room;
  room.joint = k === 'seam' ? 'seam' : 'grout';
  return room;
}

function repsFor(name) {
  var kind = kindOf(name);
  var list = ['door', 'window'];
  if (kind === '厨房') list.push('cabinet');
  if (kind === '卫生间') list.push('fixture');
  return list;
}

// 窗户按宽×高逐扇记录，汇总成更换项面积（㎡）。
// 每间房都可能有多扇窗，尺寸不同，所以不能只留一个整间面积。
function winArea(room) {
  var list = room && Array.isArray(room.windows) ? room.windows : [];
  var sum = 0;
  list.forEach(function (x) {
    var w = parseFloat(x && x.w) || 0;
    var h = parseFloat(x && x.h) || 0;
    if (w > 0 && h > 0) sum += w * h;
  });
  return r1(sum);
}

// 更换项供应方式：门/窗/橱柜/洁具都是「勾选即我方报价」。
// 老数据里显式记过业主自购的橱柜/洁具保留原样，避免升级后历史报价突然加价。
function repSupplyOf(room, k) {
  if (k === 'door' || k === 'window') return 'b';
  var v = room && room[REP_FIELDS[k][1]];
  return v === 'a' ? 'a' : 'b';
}

// 10-31~11-04 期间量房页会把空的门窗供应方式强制写成「业主自购」，
// 盖掉了上面的默认口径，选中更换项后仍显示业主自购。
// 老房间加载时清一次这层遗留（supVer 标记只跑一次），之后显式选的自购继续保留。
var REP_SUP_VER = 1;
function migrateRepSupply(room) {
  if (!room) return room;
  if (Number(room.supVer) >= REP_SUP_VER) return room;
  ['doorSupply', 'winSupply'].forEach(function (k) {
    if (room[k] === 'a') delete room[k];
  });
  room.supVer = REP_SUP_VER;
  return room;
}

function repHasData(room, k) {
  if (!room) return false;
  if (k === 'window') {
    return (Array.isArray(room.windows) && room.windows.length > 0) ||
      (parseFloat(room.winQty) || 0) > 0;
  }
  var f = REP_FIELDS[k];
  return !!f && (parseFloat(room[f[0]]) || 0) > 0;
}

// 更换项是否“选中”：显式选过看 repOn，老记录按已录数量/窗尺寸推断。
// 选中后才显示数量与窗尺寸，不选就当业主自购、不记录。
function repOnOf(room, k) {
  if (!room || !REP_FIELDS[k]) return false;
  var all = room.repOn && typeof room.repOn === 'object' ? room.repOn : null;
  if (all && all[k] === true) return true;
  return repHasData(room, k);
}

// 选中：门默认 1 樘、窗先给一扇空尺寸；供应方式不写死，
// 门/窗/橱柜/洁具都按「勾选即我方报价」。
// 取消：清掉该项数据，避免隐藏的旧数量继续进报价。
function setRepOn(room, k, on) {
  if (!room || !REP_FIELDS[k]) return null;
  var all = room.repOn && typeof room.repOn === 'object' ? room.repOn : {};
  var f = REP_FIELDS[k];
  if (on) {
    all[k] = true;
    if (k === 'door' && !((parseFloat(room.doorQty) || 0) > 0)) room.doorQty = '1';
    if (k === 'window' && !(Array.isArray(room.windows) && room.windows.length)) {
      room.windows = [{ w: '', h: '' }];
      room.winQty = '';
    }
  } else {
    all[k] = false;
    if (k === 'window') {
      room.windows = [];
      room.winQty = '';
    } else {
      room[f[0]] = '';
    }
  }
  delete room[f[1]];
  room.repOn = all;
  return all;
}

function repChipView(rows) {
  return (rows || []).map(function (x) {
    return { k: x.k, label: x.chipLabel || x.label, on: !!x.on };
  });
}

// 更换项展示行：门按门型填数量（推拉门按㎡），窗带逐扇尺寸与合计，其余按数量填。
// 有逐扇尺寸时把汇总写回 winQty，报价 payload 才能带上窗面积。
// 厨房门在项目级选「推拉」时按㎡在报价卡录，逐间的门(樘)行不再出现，避免录了不计价。
function repRows(room, kitchenDoor) {
  return repsFor(room && room.name).map(function (k) {
    var f = REP_FIELDS[k];
    var raw = room && room[f[0]];
    var row = {
      k: k, label: REP_ITEMS[k].label, chipLabel: REP_ITEMS[k].label, unit: REP_ITEMS[k].unit,
      qty: raw == null ? '' : String(raw),
      on: repOnOf(room, k),
      fixed: false,
      supply: repSupplyOf(room, k)
    };
    if (k === 'door') {
      var dt = doorTypeOf(room, kitchenDoor);
      if (!dt) return null;
      row.doorType = dt;
      row.doorTypeLabel = DOORS[dt].label;
      row.label = DOORS[dt].label;
      row.unit = DOORS[dt].unit;
      row.doorOpts = DOOR_ORDER.map(function (x) {
        return { k: x, label: DOORS[x].label, unit: DOORS[x].unit, on: x === dt };
      });
      return row;
    }
    if (k !== 'window') return row;
    var wins = (room && Array.isArray(room.windows) ? room.windows : []).map(function (x, i) {
      var w = parseFloat(x && x.w) || 0;
      var h = parseFloat(x && x.h) || 0;
      return {
        i: i,
        w: x && x.w != null ? String(x.w) : '',
        h: x && x.h != null ? String(x.h) : '',
        area: w > 0 && h > 0 ? r1(w * h) : 0
      };
    });
    var total = winArea(room);
    // 录了尺寸就以逐扇汇总为准；没尺寸的老项目仍沿用整间面积
    if (wins.length) room.winQty = total > 0 ? String(total) : '';
    row.qty = room.winQty == null ? '' : String(room.winQty);
    row.winList = wins;
    row.winTotal = total;
    row.winLegacy = !wins.length && (parseFloat(row.qty) || 0) > 0;
    row.valText = wins.length
      ? (total > 0 ? total + '㎡ · ' + wins.length + ' 扇' : wins.length + ' 扇待填尺寸')
      : (row.winLegacy ? row.qty + '㎡（旧记录）' : '未添加');
    row.winTip = wins.length
      ? '逐扇填宽×高，合计 ' + total + '㎡ 计入窗面积'
      : (row.winLegacy ? '补录宽×高后按逐扇合计；当前沿用旧记录 ' + row.qty + '㎡' : '逐扇填宽×高，合计同步到更换项窗面积');
    return row;
  }).filter(function (x) {
    if (!x) return false;
    // 洁具（新）已并入设备；只为老数据保留已录过数量的洁具行，避免旧报价丢项
    if (x.k === 'fixture' && !((parseFloat(room && room.fixQty) || 0) > 0)) return false;
    return true;
  });
}

function repChips(room, kitchenDoor) {
  return repChipView(repRows(room, kitchenDoor));
}

// 做法与更换项的摘要/抄单文案：量房页收起时显示，导出和报价页编辑后都要重算。
// 放在这里而不是页面里，改报价页的更换项时不会留下过期的「更换 N 项」。
function syncSummary(room, kitchenDoor) {
  if (!room) return room;
  var st = finishState(room);
  var v2 = isFinishV2(room);
  var labels = finishLabels(st);
  var jointLb = jointLabel(room);
  var parts = [];
  if (v2) {
    // 新口径没有「默认做法」，地面/墙面都要交代，否则收起后看不出哪边不做
    if (labels.floor) parts.push(labels.floor);
    if (labels.wall) parts.push(labels.wall);
    // 贴砖地面把砖缝处理也写出来，填缝/美缝直接对应报价里的两条口径
    if (jointLb) parts.push(jointLb);
  } else {
    if (st.floor === 'none') parts.push('地面不动');
    else if (st.floor === 'wood') parts.push('木地板');
    if (st.wall === 'none') parts.push('墙面不动');
    else if (st.wall === 'wallcloth') parts.push('壁布');
    // 老房间默认填缝，只有显式改美缝时才需要单独提示
    if (jointLb === '美缝') parts.push(jointLb);
  }
  if (room.wallRepair && supportsRepair(room)) parts.push('墙面局部修补');
  var reps = replacements(room, kitchenDoor);
  var owner = reps.filter(function (x) { return x.supply === 'a'; }).length;
  // 收起后也要知道记过更换项，不然门窗面积像没录
  if (reps.length) parts.push('更换 ' + reps.length + ' 项');
  if (owner) parts.push('业主自购 ' + owner + ' 项');
  var devs = deviceItems(room);
  if (devs.length) parts.push('设备 ' + devs.length + ' 项');
  room.deviceText = deviceText(room);
  room.finishSummary = parts.join(' · ') ||
    (kindOf(room.name) === '干区' ? '贴砖 · 乳胶漆' : '贴砖');
  // 导出/抄单用的整句：老口径只写非默认选择；新口径两边都写，避免客户把「不做」当成漏项
  var fs = [];
  if (v2) {
    if (labels.floor) fs.push(labels.floor);
    if (labels.wall) fs.push(labels.wall);
    if (jointLb) fs.push(jointLb);
  } else {
    if (st.floor === 'none') fs.push('地面不动');
    else if (st.floor === 'wood') fs.push('地面木地板');
    if (st.wall === 'none') fs.push('墙面不动');
    else if (st.wall === 'wallcloth') fs.push('墙面壁布');
    if (jointLb === '美缝') fs.push('美缝');
  }
  if (room.wallRepair && supportsRepair(room)) fs.push('墙面局部修补');
  room.finishText = fs.join(' · ');
  room.repText = reps.map(function (x) {
    return x.label + ' ' + x.qty + x.unit + (x.supply === 'a' ? '（业主自购）' : '');
  }).join('、');
  return room;
}

// 记了数量的更换项；老记录可能带 supply='a'（业主自购），仅用于兼容历史报价。
// 厨房门在项目级选「推拉」时按㎡在报价卡录，逐间的门(樘)不进摘要，避免带着不计价的数量。
function replacements(room, kitchenDoor) {
  var out = [];
  repsFor(room && room.name).forEach(function (k) {
    var f = REP_FIELDS[k];
    var q = parseFloat(room && room[f[0]]) || 0;
    if (q <= 0) return;
    var dt = k === 'door' ? doorTypeOf(room, kitchenDoor) : '';
    if (k === 'door' && !dt) return;
    out.push({
      k: k,
      label: dt ? DOORS[dt].label : REP_ITEMS[k].label,
      unit: dt ? DOORS[dt].unit : REP_ITEMS[k].unit,
      qty: r1(q),
      supply: repSupplyOf(room, k)
    });
  });
  return out;
}

// 不同空间能配的设备不同：卫生间六件齐全，厨房/阳台只有地漏与阀门。
// 干区不默认给设备行，避免客厅也刷一排「马桶」。
function devicesFor(name) {
  var kind = kindOf(name);
  if (kind === '卫生间') return ['toilet', 'basin', 'shower', 'heater', 'floorDrain', 'valve'];
  if (kind === '厨房' || kind === '阳台') return ['floorDrain', 'valve'];
  return [];
}

// 设备存 room.devices = {k:{qty,price}}，数量/单价保留输入原文，
// 输入框正在敲「1.」时不会被 Number 改回去。供应方式不再入档：有数量就是我方报价。
function normalizeDevices(room) {
  var src = room && room.devices && typeof room.devices === 'object' ? room.devices : {};
  var keys = devicesFor(room && room.name);
  // 房间类型改过之后，之前记过的设备不能悄悄消失
  Object.keys(src).forEach(function (k) {
    if (DEVICES[k] && keys.indexOf(k) < 0) keys.push(k);
  });
  keys.sort(function (a, b) { return DEVICES[a].order - DEVICES[b].order; });
  var out = {};
  keys.forEach(function (k) {
    var v = src[k] && typeof src[k] === 'object' ? src[k] : {};
    out[k] = {
      qty: v.qty == null ? '' : String(v.qty),
      price: v.price == null ? '' : String(v.price)
    };
  });
  return out;
}

// 设备编辑行：可选 chip + 已选数量行，量房页与报价页共用同一份结构。
function deviceRows(room) {
  var dm = normalizeDevices(room);
  var rows = Object.keys(dm).map(function (k) {
    var v = dm[k];
    var q = parseFloat(v.qty) || 0;
    return {
      k: k,
      label: DEVICES[k].label,
      unit: DEVICES[k].unit,
      qty: v.qty,
      price: v.price,
      on: q > 0
    };
  });
  return {
    chips: rows.map(function (x) { return { k: x.k, label: x.label, on: x.on }; }),
    rows: rows.filter(function (x) { return x.on; })
  };
}

// 写一项设备：字段 qty / price。数量为 0 时清空整条记录，避免遗留空行进报价。
function setDevice(room, k, field, value) {
  if (!room || !DEVICES[k]) return null;
  if (field !== 'qty' && field !== 'price') return room.devices || {};
  var all = room.devices && typeof room.devices === 'object' ? room.devices : {};
  var cur = all[k] && typeof all[k] === 'object' ? all[k] : {};
  var next = {
    qty: cur.qty == null ? '' : String(cur.qty),
    price: cur.price == null ? '' : String(cur.price)
  };
  var raw = String(value == null ? '' : value);
  var v = parseFloat(raw);
  var max = field === 'price' ? DEVICE_PRICE_MAX[k] : DEVICE_QTY_MAX;
  if (!isFinite(v) || v < 0) raw = '';
  else if (v > max) raw = String(max);
  next[field] = raw;
  if ((parseFloat(next.qty) || 0) <= 0) delete all[k];
  else all[k] = next;
  room.devices = all;
  return all;
}

// 记了数量的设备，供 payload、摘要与报价卡汇总使用。
function deviceItems(room) {
  var dm = normalizeDevices(room);
  return Object.keys(dm).filter(function (k) {
    return (parseFloat(dm[k].qty) || 0) > 0;
  }).map(function (k) {
    var price = parseFloat(dm[k].price) || 0;
    return {
      k: k,
      label: DEVICES[k].label,
      unit: DEVICES[k].unit,
      qty: r1(parseFloat(dm[k].qty)),
      price: Math.round(price * 100) / 100
    };
  });
}

// 收起时的一行摘要：现场只记数量，单价和供应方式不在这里体现。
function deviceText(room) {
  return deviceItems(room).map(function (x) {
    return x.label + ' ' + x.qty + x.unit;
  }).join('、');
}

// 报价卡「主材与设备」的初始合计：从量房记录按门型/窗面积/设备汇总。
// 用户在卡里改过之后以卡里的数为准，避免量房每保存一次就把手改覆盖回去。
function matDefaults(rooms, kitchenDoor) {
  var doors = { wood: { qty: 0, supply: 'b' }, alloy: { qty: 0, supply: 'b' }, slide: { qty: 0, supply: 'b' } };
  var win = { qty: 0, supply: 'b' };
  var dev = {};
  (rooms || []).forEach(function (r) {
    var q = parseFloat(r && r.doorQty) || 0;
    var dt = doorTypeOf(r, kitchenDoor);
    if (q > 0 && dt) {
      doors[dt].qty = r1(doors[dt].qty + q);
    }
    var wa = winArea(r);
    if (!wa) wa = parseFloat(r && r.winQty) || 0;
    win.qty = r1(win.qty + wa);
    deviceItems(r).forEach(function (x) {
      if (!dev[x.k]) dev[x.k] = { qty: 0, price: x.price };
      dev[x.k].qty = r1(dev[x.k].qty + x.qty);
      if (x.price > 0) dev[x.k].price = x.price;
    });
  });
  return { doors: doors, win: win, dev: dev };
}

function r1(n) {
  return Math.round((Number(n) || 0) * 10) / 10;
}

// 报价页项目级拆除：只录了四个空间面积、没有逐间长宽时，按面积给一个初始数量。
// 湿区墙面按 4√面积×2.4 估周长，干区铲腻子按地面×4（墙×3+顶），师傅可再改。
function suggestQty(key, areas, detailMode) {
  if (!detailMode) return 1;
  var a = areas || {};
  var n = function (v) { return Math.max(0, Number(v) || 0); };
  var k = n(a.k), b = n(a.b), l = n(a.l), bal = n(a.bal);
  if (k + b + l + bal <= 0) return 1;
  var wetWall = function (x) { return 4 * Math.sqrt(x) * 2.4; };
  var v = 0;
  if (key === 'tileFloor') v = k + b + bal;
  else if (key === 'woodFloor') v = l;
  else if (key === 'putty') v = l * 4;
  else if (key === 'tileWall') v = wetWall(k) + wetWall(b) + wetWall(bal);
  else if (key === 'cornice' || key === 'skirting') v = l * 1.15;
  else return 1;
  v = r1(v);
  return v > 0 ? v : 1;
}

// 长宽高 → 地面/墙面/顶+墙/周长，尺寸不全时一律返回 0
// 墙面口径与服务端计价一致：湿区周长×2.4、干区地面×3，拆/铲自动量不再与计价脱节
function dimsOf(room) {
  var l = parseFloat(room && room.l) || 0;
  var w = parseFloat(room && room.w) || 0;
  if (l <= 0 || w <= 0) return { floor: 0, wall: 0, topwall: 0, peri: 0 };
  var floor = l * w;
  var peri = 2 * (l + w);
  var wet = kindOf(room && room.name) !== '干区';
  var wall = wet ? peri * 2.4 : floor * 3;
  return { floor: r1(floor), wall: r1(wall), topwall: r1(floor + wall), peri: r1(peri) };
}

function autoQty(key, room) {
  var p = PARTS[key];
  if (!p) return 0;
  var dm = dimsOf(room);
  if (p.src === 'floor') return dm.floor;
  if (p.src === 'wall') return dm.wall;
  if (p.src === 'topwall') return dm.topwall;
  if (p.src === 'peri') return dm.peri;
  if (p.src === 'once') return 1;
  if (p.src === 'count') return 1;
  return 0;
}

// 旧项目/旧草稿里的 room 没有 demo 字段，统一补成 {key:{on,qty}}，
// 未知 key（以后删掉的部件）直接丢弃，避免把不认识的项带进报价。
function normalize(room) {
  var src = room && room.demo && typeof room.demo === 'object' ? room.demo : {};
  var out = {};
  Object.keys(src).forEach(function (k) {
    if (!PARTS[k]) return;
    var v = src[k];
    var on = !!(v && v.on);
    var qty = v && v.qty != null ? Number(v.qty) : 0;
    if (!isFinite(qty) || qty < 0) qty = 0;
    if (!on) return;
    var item = { on: true, qty: r1(qty), auto: PARTS[k].src !== 'manual' && !(v && v.auto === false) };
    // 输入框里正在敲的原文（如「3.」）留着，否则每敲一位就被 Number 改回去
    if (v && typeof v.raw === 'string') item.raw = v.raw;
    out[k] = item;
  });
  return out;
}

// 尺寸改了以后，自动带出的数量跟着刷新；师傅手改过的（auto=false）不动。
function syncAuto(room) {
  var dm = normalize(room);
  Object.keys(dm).forEach(function (k) {
    if (PARTS[k].src === 'manual') {
      dm[k].auto = false;
      return;
    }
    if (!dm[k].auto) return;
    dm[k].qty = autoQty(k, room);
    delete dm[k].raw;
  });
  if (room) room.demo = dm;
  return dm;
}

// 勾选/取消一个拆改项：勾上时按房间尺寸带出数量；互斥的地面材质自动让位，
// 免得客厅同时记「拆地砖」和「拆木地板」两笔拆除费。
function toggle(room, key) {
  var dm = normalize(room);
  if (dm[key]) {
    delete dm[key];
  } else {
    if (EXCLUSIVE[key]) delete dm[EXCLUSIVE[key]];
    dm[key] = {
      on: true,
      qty: autoQty(key, room),
      auto: PARTS[key].src !== 'manual'
    };
  }
  if (room) room.demo = dm;
  return dm;
}

// 选中且数量大于 0 的拆改项。这里不过滤房间类型：房间类型改过之后，
// 之前记下的拆除项不能悄悄消失（少一行拆除就是少收一笔钱）。
// 自动项按当前长宽现算：量房改了尺寸而没重算时，报价不能继续用旧数量；
// 没填尺寸的房间沿用记录里的数量，避免拆门/拆洁具这类不依赖面积的项被清掉。
function selected(room) {
  var dm = normalize(room);
  return Object.keys(dm).map(function (k) {
    var q = dm[k].auto ? autoQty(k, room) : dm[k].qty;
    if (q <= 0) q = dm[k].qty;
    return { k: k, qty: q };
  }).filter(function (x) {
    return x.qty > 0;
  }).sort(function (a, b) {
    return PARTS[a.k].order - PARTS[b.k].order;
  }).map(function (x) {
    return { k: x.k, label: PARTS[x.k].label, unit: PARTS[x.k].unit, qty: x.qty };
  });
}

// 全项目拆除合计：逐间 selected 累加，同时留一份逐间来源给报价页验算。
function projectDemo(rooms) {
  var items = {}, split = {};
  (rooms || []).forEach(function (r) {
    if (!r) return;
    var roomName = r.name || '未命名';
    selected(r).forEach(function (x) {
      var q = parseFloat(x.qty) || 0;
      if (q <= 0) return;
      if (!items[x.k]) items[x.k] = { on: true, qty: 0, rooms: 0 };
      if (!split[x.k]) split[x.k] = [];
      items[x.k].qty += q;
      items[x.k].rooms++;
      split[x.k].push({ name: roomName, qty: q });
    });
  });
  Object.keys(items).forEach(function (k) { items[k].qty = r1(items[k].qty); });
  return { items: items, split: split };
}

// 项目级手改只覆盖被改的那一项，其余继续跟量房记录走。
// ov[k] = {on:false} 取消自动项；{on:true,qty} 指定数量；没有条目=按量房。
function applyDemoOverride(items, ov) {
  var out = {};
  Object.keys(items || {}).forEach(function (k) {
    var it = items[k];
    out[k] = { on: true, qty: it.qty, rooms: it.rooms };
  });
  Object.keys(ov || {}).forEach(function (k) {
    if (!PARTS[k]) return;
    var v = ov[k] || {};
    if (!v.on) { delete out[k]; return; }
    var q = parseFloat(v.qty);
    if (!isFinite(q) || q < 0) q = items[k] ? items[k].qty : 0;
    out[k] = { on: true, qty: r1(q), manual: true };
    // 报价页输入框正在敲的原文跟着覆盖走，回显时才不会把「3.」抹成 3
    if (typeof v.raw === 'string') out[k].raw = v.raw;
  });
  return out;
}

// 有尺寸却没勾任何拆除项的湿区：拆墙砖/拆地砖少算多半是这里漏了阳台或卫生间。
// 只跳过「地面和墙面都显式选了不动」的房间；没选做法的新房间仍提示，
// 因为拆除是现场单独勾的，不勾就等于不做。
function demoMissing(rooms) {
  var miss = [];
  (rooms || []).forEach(function (r) {
    if (!r || kindOf(r.name) === '干区') return;
    if (dimsOf(r).floor <= 0) return;
    var st = finishState(r);
    if (st.floorSet && st.wallSet && st.floor === 'none' && st.wall === 'none') return;
    if (selected(r).length) return;
    miss.push(r.name || '未命名');
  });
  return miss;
}

// 编辑态拆除 chips/数量行：量房页与报价页现场核对共用同一份口径，
// 勾选项写回 room.demo，服务端按逐间拆改计价。
function demoChipView(room) {
  var dm = normalize(room);
  var keys = partsFor((room && room.name) || "");
  Object.keys(dm).forEach(function (k) {
    if (keys.indexOf(k) < 0) keys.push(k);
  });
  keys.sort(function (a, b) { return PARTS[a].order - PARTS[b].order; });
  return {
    chips: keys.map(function (k) {
      return { k: k, label: PARTS[k].label, on: !!dm[k] };
    }),
    rows: keys.filter(function (k) { return !!dm[k]; }).map(function (k) {
      var v = dm[k], p = PARTS[k];
      return {
        k: k, label: p.label, unit: p.unit,
        qty: typeof v.raw === "string" ? v.raw : String(v.qty),
        auto: !!v.auto
      };
    })
  };
}

// 全项目合计：按部件合并，用于量房汇总与报价说明
function totals(rooms) {
  var map = {}, order = [];
  (rooms || []).forEach(function (room) {
    selected(room).forEach(function (it) {
      if (!map[it.k]) {
        map[it.k] = { k: it.k, label: it.label, unit: it.unit, qty: 0 };
        order.push(it.k);
      }
      map[it.k].qty += it.qty;
    });
  });
  return order.sort(function (a, b) {
    return PARTS[a].order - PARTS[b].order;
  }).map(function (k) {
    var x = map[k];
    return { k: x.k, label: x.label, unit: x.unit, qty: r1(x.qty) };
  });
}

function typeOf(name) {
  var k = kindOf(name);
  if (k === '干区') {
    var n = String(name || '');
    if (n.indexOf('餐') >= 0) return '餐厅';
    if (n.indexOf('卧') >= 0 || n.indexOf('书房') >= 0 || n.indexOf('儿童') >= 0) return '卧室';
    return '客厅';
  }
  return k;
}

module.exports = {
  PARTS: PARTS,
  REP_ITEMS: REP_ITEMS,
  REP_FIELDS: REP_FIELDS,
  DEVICES: DEVICES,
  DEVICE_PRICE_MAX: DEVICE_PRICE_MAX,
  DOORS: DOORS,
  DOOR_ORDER: DOOR_ORDER,
  DOOR_QTY_MAX: DOOR_QTY_MAX,
  doorTypeOf: doorTypeOf,
  isKitchenRoom: isKitchenRoom,
  kitchenDoorQty: kitchenDoorQty,
  matDefaults: matDefaults,
  devicesFor: devicesFor,
  normalizeDevices: normalizeDevices,
  deviceRows: deviceRows,
  setDevice: setDevice,
  deviceItems: deviceItems,
  deviceText: deviceText,
  FLOOR_FINISH: FLOOR_FINISH,
  WALL_FINISH: WALL_FINISH,
  BALCONY_WALL_FINISH: BALCONY_WALL_FINISH,
  supportsRepair: supportsRepair,
  partsFor: partsFor,
  finishesFor: finishesFor,
  finishState: finishState,
  finishOf: finishOf,
  finishLabels: finishLabels,
  jointOf: jointOf,
  jointLabel: jointLabel,
  setJoint: setJoint,
  isFinishV2: isFinishV2,
  FINISH_VER: FINISH_VER,
  repsFor: repsFor,
  replacements: replacements,
  repRows: repRows,
  repChips: repChips,
  repChipView: repChipView,
  repOnOf: repOnOf,
  setRepOn: setRepOn,
  migrateRepSupply: migrateRepSupply,
  REP_SUP_VER: REP_SUP_VER,
  syncSummary: syncSummary,
  winArea: winArea,
  dimsOf: dimsOf,
  autoQty: autoQty,
  suggestQty: suggestQty,
  normalize: normalize,
  syncAuto: syncAuto,
  toggle: toggle,
  selected: selected,
  projectDemo: projectDemo,
  applyDemoOverride: applyDemoOverride,
  demoMissing: demoMissing,
  demoChipView: demoChipView,
  totals: totals,
  typeOf: typeOf
};
