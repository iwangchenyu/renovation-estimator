// 跨页面公共小工具：消除各页面里重复定义的 NODE_KEYS / num / formatNow。
// 这些原本在 history.js、sites.js、project.js、material.js、quote.js、sync.js 里各写一份。

// 施工节点顺序：拆改 / 水电 / 贴砖 / 木工 / 油漆 / 竣工
var NODE_KEYS = ['demolish', 'water', 'tile', 'wood', 'paint', 'finish'];
var demoUtil = require('./demo.js');

// 节点显示名。原来 construction.js 里另写了一份带「阶段」后缀的，
// 进度时间轴要的是短名，统一放这里，避免两处各改一半。
var NODE_LABELS = {
  demolish: '拆改',
  water: '水电',
  tile: '瓦工',
  wood: '木工',
  paint: '漆工',
  finish: '竣工'
};

// 节点是否完成：师傅显式标记（constructionState）优先；
// 老项目没有标记时，退回「有照片即完成」的旧口径，避免升级后进度归零。
function nodeDone(p, key) {
  var st = p && p.constructionState;
  if (st && st[key] && typeof st[key].done === 'boolean') return st[key].done;
  var arr = (p && p.construction && p.construction[key]) || [];
  return arr.length > 0;
}

// 量房房间 → 报价/材料使用的空间面积口径。
// 房间名可改，所以按名称关键字归类；厨房/卫生间/阳台单列，其余归客卧。
// 原先量房页和项目页各写一份，口径容易走散，统一放这里。
// 量房页的房间名（主卧/次卧/书房/玄关…）归到价目表里的 7 个空间。
function serverRoomType(name) {
  var n = String(name || '');
  if (n.indexOf('厨') >= 0) return '厨房';
  if (n.indexOf('卫') >= 0 || n.indexOf('浴') >= 0) return '卫生间';
  if (n.indexOf('阳') >= 0 || n.indexOf('露') >= 0) return '阳台';
  if (n.indexOf('餐') >= 0) return '餐厅';
  if (n.indexOf('卧') >= 0 || n.indexOf('书房') >= 0 || n.indexOf('儿童') >= 0) return '卧室';
  // 玄关/走廊/衣帽间按「餐厅」的干区口径计价：客厅口径会按单项多收一笔窗帘盒。
  if (n.indexOf('客厅') >= 0) return '客厅';
  if (n.indexOf('玄关') >= 0 || n.indexOf('门厅') >= 0 || n.indexOf('走廊') >= 0 ||
    n.indexOf('过道') >= 0 || n.indexOf('衣帽') >= 0 || n.indexOf('储物') >= 0) return '餐厅';
  // 自定义房名（茶室/影音室等）同样按餐厅口径，落到「其他」会整间不计价。
  return '餐厅';
}

function fromRooms(rooms, kitchenDoor) {
  var da = { k: 0, b: 0, l: 0, bal: 0, rooms: [], bathCount: 0 };
  (rooms || []).forEach(function (r) {
    demoUtil.migrateRepSupply(r);
    var n = (r && r.name) || '';
    var fa = parseFloat(r && r.floorArea) || 0;
    if (fa <= 0) return;
    var type = serverRoomType(n);
    // 逐间尺寸给服务端算工程量：湿区墙面=周长×2.4，客卧墙面=面积×3
    var lw = parseFloat(r && r.l) || 0;
    var ww = parseFloat(r && r.w) || 0;
    if (lw > 0 && ww > 0) {
      var rr = { t: type, l: lw, w: ww };
      // 拆改怎么拆是现场记的，报价要按记录走，所以逐间带上
      var ds = demoUtil.selected(r);
      if (ds.length) {
        rr.demo = ds.map(function (x) { return { k: x.k, q: x.qty }; });
      }
      // 做法：只送非默认项（木地板/壁布/不动），服务端据此换项或扣减默认瓷砖/乳胶漆
      var fin = demoUtil.finishOf(r);
      if (fin.floor) rr.floor = fin.floor;
      if (fin.wall) rr.wall = fin.wall;
      if (fin.repair) rr.repair = 1;
      // 砖缝：贴砖地面选了美缝才上报；缺省＝填缝，服务端按默认方案计填缝剂
      if (demoUtil.jointOf(r) === 'seam') rr.joint = 'seam';
      // 更换项：老记录里业主自购的也要送，报价页与导出要列甲供清单
      var reps = demoUtil.replacements(r, kitchenDoor);
      if (reps.length) {
        rr.rep = reps.map(function (x) {
          var o = { k: x.k, q: x.qty, s: x.supply };
          // 门带上门型：老服务端会忽略 t，新服务端按木门/平开门/推拉门分别计价
          if (x.k === 'door') o.t = demoUtil.doorTypeOf(r, kitchenDoor);
          return o;
        });
      }
      // 设备：填了数量即我方报价；单价优先用报价卡项目价，量房只记数量
      var devs = demoUtil.deviceItems(r);
      if (devs.length) {
        rr.dev = devs.map(function (x) { return { k: x.k, q: x.qty, p: x.price, s: 'b' }; });
      }
      // 老服务端只认 cabinet：含报价的橱柜保留一份，避免新旧服务端混用时漏价
      reps.forEach(function (x) {
        if (x.k === 'cabinet' && x.supply === 'b') rr.cabinet = x.qty;
      });
      da.rooms.push(rr);
    }
    if (type === '卫生间') da.bathCount++;
    // 按归类后的空间累加：露台已被归到阳台，不能再按房间名判断
    if (type === '厨房') { da.k += fa; return; }
    if (type === '卫生间') { da.b += fa; return; }
    if (type === '阳台') { da.bal += fa; return; }
    da.l += fa;
  });
  return da;
}

function hasArea(da) {
  return !!(da && (da.k || da.b || da.l || da.bal));
}

// 逐间拆除记录单独下发给服务端：面积切「手动录入」时 rooms 不发，
// 拆除仍要按现场记录计价；空数组代表整户不做拆除，不套默认整间拆。
// 不要求房间有长宽：拆除数量是现场直接记的，没尺寸也要算。
function demoPlanRooms(rooms) {
  var out = [];
  (rooms || []).forEach(function (r) {
    if (!r) return;
    var ds = demoUtil.selected(r);
    if (!ds.length) return;
    out.push({
      t: serverRoomType(r.name),
      demo: ds.map(function (x) { return { k: x.k, q: x.qty }; })
    });
  });
  return out;
}

// 全包瓷砖面积：与服务端 mp_main_material_plan 的统计口径一致。
// 只算有长宽的逐间记录（服务端同样跳过没尺寸的），
// 湿区=地面+墙面（周长×2.4），干区=地面-木地板-不动，按 0.1㎡ 取整。
// seam=选了美缝的贴砖面积：地面必含，湿区墙面也贴砖时一并计入。
function tileTotals(rooms) {
  var wetFloor = 0, wetWall = 0, dryFloor = 0;
  var skipWetFloor = 0, skipWetWall = 0, skipDryFloor = 0, wood = 0, seam = 0;
  (rooms || []).forEach(function (r) {
    var l = parseFloat(r && r.l) || 0;
    var w = parseFloat(r && r.w) || 0;
    if (l <= 0 || w <= 0 || l > 50 || w > 50) return;
    var type = serverRoomType(r && r.name);
    var floor = l * w;
    var wall = 2 * (l + w) * 2.4;
    var st = demoUtil.finishState(r);
    if (type === '厨房' || type === '卫生间' || type === '阳台') {
      wetFloor += floor;
      wetWall += wall;
      if (st.floor === 'none') skipWetFloor += floor;
      // 阳台选乳胶漆后墙面不贴砖，主材瓷砖不再算这部分
      if (st.wall === 'none' || (st.wall === 'paint' && type === '阳台')) skipWetWall += wall;
    } else {
      dryFloor += floor;
      if (st.floor === 'none') skipDryFloor += floor;
      else if (st.floor === 'wood') wood += floor;
    }
    if (demoUtil.jointOf(r) === 'seam') {
      seam += floor;
      if (type !== '客厅' && type !== '卧室' && type !== '餐厅' && st.wall === 'tile') seam += wall;
    }
  });
  var r1 = function (v) { return Math.max(0, Math.round(v * 10) / 10); };
  return {
    wet: r1(wetFloor + wetWall - skipWetFloor - skipWetWall),
    dry: r1(dryFloor - wood - skipDryFloor),
    seam: r1(seam)
  };
}

// 材料测算用的逐间铺贴口径：做法/砖缝规则与 tileTotals 一致，
// 但按采购品类拆开——湿区墙地砖、阳台墙地砖、干区地面砖/木地板、
// 乳胶漆/壁布、填缝与美缝面积，材料页不再靠面积系数猜。
function tileLay(rooms) {
  var L = {
    k: 0, b: 0, bal: 0, l: 0, bathCount: 0,
    kFloor: 0, kWall: 0, bFloor: 0, bWall: 0,
    balFloor: 0, balWall: 0, wetPaint: 0,
    dryTile: 0, dryWood: 0, dryPaint: 0, dryCloth: 0,
    floorNone: 0, wallNone: 0,
    seam: 0, grout: 0, tiled: 0
  };
  (rooms || []).forEach(function (r) {
    var l = parseFloat(r && r.l) || 0;
    var w = parseFloat(r && r.w) || 0;
    if (l <= 0 || w <= 0 || l > 50 || w > 50) return;
    var type = serverRoomType(r && r.name);
    var floor = l * w;
    // 湿区墙面按周长×2.4，与报价计价同一口径
    var wall = 2 * (l + w) * 2.4;
    var st = demoUtil.finishState(r);
    var floorTile = st.floor === 'tile';
    var wallTile = st.wall === 'tile';
    var wet = type === '厨房' || type === '卫生间' || type === '阳台';
    if (type === '厨房') {
      L.k += floor;
      if (floorTile) L.kFloor += floor;
      if (wallTile) L.kWall += wall;
    } else if (type === '卫生间') {
      L.b += floor;
      L.bathCount++;
      if (floorTile) L.bFloor += floor;
      if (wallTile) L.bWall += wall;
    } else if (type === '阳台') {
      L.bal += floor;
      if (floorTile) L.balFloor += floor;
      if (wallTile) L.balWall += wall;
    } else {
      L.l += floor;
      if (floorTile) L.dryTile += floor;
      else if (st.floor === 'wood') L.dryWood += floor;
      else L.floorNone += floor;
    }
    if (wet) {
      if (st.wall === 'none') L.wallNone += wall;
      // 阳台墙面选乳胶漆：材料按乳胶漆算，不再出墙砖
      else if (st.wall === 'paint') L.wetPaint += wall;
      if (st.floor === 'none') L.floorNone += floor;
    } else {
      if (st.wall === 'paint') L.dryPaint += floor * 3.5;
      else if (st.wall === 'wallcloth') L.dryCloth += floor * 3;
      else L.wallNone += floor * 3;
    }
    // 砖缝跟着实际贴砖面走：地面贴砖必有缝，湿区墙面贴砖也算；
    // 美缝仍只在报价页可选（地面贴砖），其余一律填缝，和服务端计价一致。
    var joint = demoUtil.jointOf(r);
    var jointArea = (floorTile ? floor : 0) + (wallTile ? wall : 0);
    if (jointArea > 0) {
      if (joint === 'seam') L.seam += jointArea;
      else L.grout += jointArea;
    }
  });
  L.tiled = L.kFloor + L.kWall + L.bFloor + L.bWall +
    L.balFloor + L.balWall + L.dryTile;
  var r1 = function (v) { return Math.max(0, Math.round(v * 10) / 10); };
  Object.keys(L).forEach(function (k) {
    if (k !== 'bathCount') L[k] = r1(L[k]);
  });
  return L;
}

// 价目表按空间类型合并计价（主卧/次卧都归「卧室」），报价行只回类型名。
// 按实际房间给类型配展示名，客户看到的房名才和量房对得上。
function roomTypeLabels(rooms) {
  var map = {};
  (rooms || []).forEach(function (r) {
    if (!r) return;
    var name = String(r.name || '').trim();
    if (!name) return;
    var type = serverRoomType(name);
    var l = Number(r.l) || 0;
    var w = Number(r.w) || 0;
    var area = Number(r.floorArea) || (l > 0 && w > 0 ? l * w : 0);
    if (!map[type]) map[type] = [];
    map[type].push({
      name: name,
      area: area > 0 ? Math.round(area * 10) / 10 : 0
    });
  });
  return map;
}

// 单间就标实际房名；同类型的多间把房名和面积都列出来，金额口径不变。
function roomTypeLabel(type, map) {
  var list = (map && map[type]) || [];
  if (!list.length) return type;
  var picked = [];
  var seen = {};
  list.forEach(function (x) {
    if (seen[x.name]) return;
    seen[x.name] = 1;
    picked.push(x);
  });
  if (picked.length === 1) {
    var one = picked[0];
    if (one.name === type) return type;
    return type + '（' + one.name + (one.area > 0 ? ' ' + one.area + '㎡' : '') + '）';
  }
  var parts = picked.map(function (x) {
    if (x.name === type) return x.name;
    return x.name + (x.area > 0 ? ' ' + x.area + '㎡' : '');
  });
  return type + '（' + parts.join('、') + '）';
}

// 把数值夹在 [min, max] 区间内；非数字时回退到 min
function num(v, min, max) {
  var n = Number(v);
  if (!isFinite(n)) n = min;
  return Math.min(max, Math.max(min, n));
}

// 当前时间，格式 M-D HH:mm（用于"上次同步"等展示）
function formatNow() {
  var now = new Date();
  return (now.getMonth() + 1) + '-' + now.getDate() + ' ' +
    (now.getHours() < 10 ? '0' : '') + now.getHours() + ':' +
    (now.getMinutes() < 10 ? '0' : '') + now.getMinutes();
}

module.exports = {
  NODE_KEYS: NODE_KEYS,
  NODE_LABELS: NODE_LABELS,
  nodeDone: nodeDone,
  fromRooms: fromRooms,
  demoPlanRooms: demoPlanRooms,
  serverRoomType: serverRoomType,
  roomTypeLabels: roomTypeLabels,
  roomTypeLabel: roomTypeLabel,
  tileTotals: tileTotals,
  tileLay: tileLay,
  hasArea: hasArea,
  num: num,
  formatNow: formatNow
};
