// 拆改清单：数量口径一旦算错，报价里的拆除面积就跟着错，
// 这里锁住「按长宽高带数量」和「旧数据兼容」两条。
const test = require('node:test');
const assert = require('node:assert/strict');
const demo = require('../miniprogram/utils/demo.js');
const common = require('../miniprogram/utils/common.js');

function room(name, l, w, h) {
  return { name: name, l: String(l), w: String(w), h: String(h || 2.75) };
}

test('地面/墙面/周长按长宽高算，墙面口径与服务端一致', function () {
  const d = demo.dimsOf(room('厨房', 4, 2));
  assert.equal(d.floor, 8);
  assert.equal(d.peri, 12);
  assert.equal(d.wall, 28.8, '湿区墙面=周长×2.4');
  assert.equal(d.topwall, 36.8);
  const g = demo.dimsOf(room('客厅', 4, 2));
  assert.equal(g.wall, 24, '干区墙面=地面×3');
  assert.equal(g.topwall, 32);
  const t = demo.dimsOf(room('露台', 4, 2));
  assert.equal(t.wall, 28.8, '露台并入阳台湿区，墙面=周长×2.4');
});

test('尺寸不全时数量为 0，不产生半截拆除项', function () {
  const d = demo.dimsOf({ name: '客厅', l: '3', w: '' });
  assert.equal(d.floor, 0);
  assert.equal(d.wall, 0);
  assert.equal(demo.autoQty('tileFloor', { name: '客厅', l: '3', w: '' }), 0);
});

test('全包瓷砖面积：湿区含墙面，干区扣木地板与不动', function () {
  const rooms = [
    room('厨房', 3, 2), // 地面 6 + 墙面 24
    Object.assign(room('卫生间', 2, 2), { floorFinish: 'none' }), // 4 + 19.2 - 4
    room('客厅', 4, 3), // 12
    Object.assign(room('主卧', 4, 3), { floorFinish: 'wood' }),
    Object.assign(room('次卧', 3, 3), { floorFinish: 'none' })
  ];
  assert.deepEqual(common.tileTotals(rooms), { wet: 49.2, dry: 12, seam: 0 });
});

test('瓷砖面积跳过没长宽的空间，自定义房名按餐厅计入', function () {
  assert.deepEqual(common.tileTotals([{ name: '客厅', l: '4', w: '' }]), { wet: 0, dry: 0, seam: 0 });
  assert.deepEqual(common.tileTotals([room('多功能房', 2, 2)]), { wet: 0, dry: 4, seam: 0 });
  const r = common.tileTotals([Object.assign(room('厨房', 2, 2), { wallFinish: 'none' })]);
  assert.deepEqual(r, { wet: 4, dry: 0, seam: 0 });
});

test('美缝面积只统计选了美缝的贴砖空间，湿区含墙面', function () {
  const rooms = [
    Object.assign(room('厨房', 3, 2), { finishVer: demo.FINISH_VER, floorFinish: 'tile', wallFinish: 'tile', joint: 'seam' }),
    Object.assign(room('卫生间', 2, 2), { finishVer: demo.FINISH_VER, floorFinish: 'tile', wallFinish: 'tile' }),
    Object.assign(room('客厅', 4, 3), { finishVer: demo.FINISH_VER, floorFinish: 'tile', wallFinish: 'paint', joint: 'seam' }),
    Object.assign(room('主卧', 4, 3), { finishVer: demo.FINISH_VER, floorFinish: 'tile', wallFinish: 'paint', joint: 'seam' }),
    Object.assign(room('次卧', 4, 3), { finishVer: demo.FINISH_VER, floorFinish: 'wood', wallFinish: 'paint', joint: 'seam' })
  ];
  // 厨房 6+墙24、客厅 12、主卧 12；卫生间填缝、次卧木地板不算
  assert.equal(common.tileTotals(rooms).seam, 54);
});

test('砖缝：贴砖地面默认填缝，选美缝后摘要与抄单体现', function () {
  const r = { name: '厨房', finishVer: demo.FINISH_VER, floorFinish: 'tile', wallFinish: 'tile' };
  assert.equal(demo.jointOf(r), 'grout');
  assert.equal(demo.jointLabel(r), '填缝');
  demo.setJoint(r, 'seam');
  assert.equal(demo.jointOf(r), 'seam');
  demo.syncSummary(r);
  assert.equal(r.finishSummary, '地面贴砖 · 墙面贴砖 · 美缝');
  assert.equal(r.finishText, '地面贴砖 · 墙面贴砖 · 美缝');
  // 木地板/不动没有砖缝口径，误存的美缝选择不生效
  const w = { name: '客厅', floorFinish: 'wood', joint: 'seam' };
  assert.equal(demo.jointOf(w), '');
  demo.setJoint(w, 'seam');
  assert.equal(w.joint, 'seam', 'setJoint 不改非贴砖房间的原始字段');
  assert.equal(common.tileTotals([Object.assign(room('主卧', 4, 3), { finishVer: demo.FINISH_VER, floorFinish: 'wood', joint: 'seam' })]).seam, 0);
});

test('厨房可拆项含橱柜/吊柜，卫生间含洁具且不含木地板', function () {
  const k = demo.partsFor('厨房');
  const b = demo.partsFor('卫生间');
  assert.ok(k.indexOf('cabinet') >= 0);
  assert.ok(k.indexOf('wallCabinet') >= 0);
  assert.ok(k.indexOf('pipeBox') >= 0);
  assert.equal(b.indexOf('woodFloor'), -1);
  assert.ok(b.indexOf('toilet') >= 0);
  assert.ok(b.indexOf('basin') >= 0);
  assert.ok(b.indexOf('shower') >= 0);
  assert.ok(demo.partsFor('主卧').indexOf('woodFloor') >= 0);
  assert.ok(demo.partsFor('客厅').indexOf('radiator') >= 0);
});

test('厨卫墙面是瓷砖，不给铲腻子；阳台与干区保留腻子', function () {
  assert.equal(demo.partsFor('厨房').indexOf('putty'), -1);
  assert.equal(demo.partsFor('卫生间').indexOf('putty'), -1);
  assert.ok(demo.partsFor('阳台').indexOf('putty') >= 0);
  assert.ok(demo.partsFor('客厅').indexOf('putty') >= 0);
});

test('地面旧材质互斥：勾木地板会顶掉地砖', function () {
  const r = room('主卧', 4, 3);
  demo.toggle(r, 'tileFloor');
  assert.deepEqual(Object.keys(demo.normalize(r)), ['tileFloor']);
  demo.toggle(r, 'woodFloor');
  assert.deepEqual(Object.keys(demo.normalize(r)), ['woodFloor']);
  assert.equal(demo.normalize(r).woodFloor.qty, 12);
  demo.toggle(r, 'woodFloor');
  assert.deepEqual(Object.keys(demo.normalize(r)), []);
});

test('normalize 丢弃未知部件并补默认值', function () {
  const r = { name: '厨房', demo: { tileFloor: { on: true, qty: 7.1 }, bogus: { on: true, qty: 3 }, putty: { on: true } } };
  const out = demo.normalize(r);
  assert.deepEqual(Object.keys(out).sort(), ['putty', 'tileFloor']);
  assert.equal(out.tileFloor.qty, 7.1);
  assert.equal(out.putty.on, true);
});

test('未勾选的项不进 selected，改过房间类型也不丢已选项', function () {
  const r = {
    name: '客厅', l: '4', w: '3', h: '2.75',
    demo: { tileFloor: { on: true, qty: 12 }, cabinet: { on: true, qty: 3.2 }, putty: { on: false, qty: 41 } }
  };
  const list = demo.selected(r);
  assert.deepEqual(list.map(function (x) { return x.k; }), ['tileFloor', 'cabinet']);
});

test('全项目合计按部件合并并保留单位', function () {
  const rooms = [
    { name: '厨房', l: '4', w: '2', demo: { tileFloor: { on: true, qty: 8 } } },
    { name: '卫生间', l: '2', w: '1.5', demo: { tileFloor: { on: true, qty: 3 }, putty: { on: true, qty: 20 } } }
  ];
  const t = demo.totals(rooms);
  // putty 是自动量，按卫生间现状重算：3 + 2×(3.5)×2.4 = 19.8
  assert.deepEqual(t.map(function (x) { return [x.k, x.qty, x.unit]; }),
    [['tileFloor', 11, '㎡'], ['putty', 19.8, '㎡']]);
});

test('自动量跟着房间尺寸走：量房改了长宽，项目合计不再用旧数量', function () {
  const r = { name: '卫生间', l: '2', w: '1.5', demo: { tileFloor: { on: true, qty: 3 } } };
  assert.equal(demo.selected(r)[0].qty, 3);
  r.l = '3';
  assert.equal(demo.selected(r)[0].qty, 4.5);
  // 师傅手改过的（auto=false）不被尺寸覆盖
  const m = { name: '卫生间', l: '3', w: '1.5', demo: { tileFloor: { on: true, qty: 8, auto: false } } };
  assert.equal(demo.selected(m)[0].qty, 8);
});

test('拆墙砖/拆地砖按厨卫阳三间合计，逐间来源可验算', function () {
  const rooms = [
    { name: '厨房', l: '3', w: '2', demo: { tileFloor: { on: true, qty: 0 }, tileWall: { on: true, qty: 0 } } },
    { name: '卫生间', l: '2', w: '2', demo: { tileFloor: { on: true, qty: 0 }, tileWall: { on: true, qty: 0 } } },
    { name: '阳台', l: '3', w: '1.5', demo: { tileFloor: { on: true, qty: 0 }, tileWall: { on: true, qty: 0 } } }
  ];
  const pd = demo.projectDemo(rooms);
  assert.equal(pd.items.tileFloor.qty, 14.5);
  assert.equal(pd.items.tileWall.qty, 64.8);
  assert.deepEqual(pd.split.tileFloor.map(function (x) { return x.qty; }), [6, 4, 4.5]);
});

test('项目级手改只覆盖被改的那项，其余继续跟量房走', function () {
  const base = { tileFloor: { on: true, qty: 14.5, rooms: 3 }, tileWall: { on: true, qty: 64.8, rooms: 3 } };
  const off = demo.applyDemoOverride(base, { tileFloor: { on: false } });
  assert.equal(off.tileFloor, undefined);
  assert.equal(off.tileWall.qty, 64.8, '没改的项保持量房合计');

  const changed = demo.applyDemoOverride(base, { tileWall: { on: true, qty: 50, raw: '50' } });
  assert.equal(changed.tileWall.qty, 50);
  assert.equal(changed.tileWall.manual, true);
  assert.equal(changed.tileWall.raw, '50');
  assert.equal(changed.tileFloor.qty, 14.5);
});

test('湿区有尺寸却没勾拆除项时提示，干区和做法不动的空间不提示', function () {
  const miss = demo.demoMissing([
    { name: '厨房', l: '3', w: '2', demo: { tileFloor: { on: true, qty: 6 } } },
    { name: '卫生间', l: '2', w: '2', finishVer: demo.FINISH_VER },
    { name: '阳台', l: '3', w: '1.5', finishVer: demo.FINISH_VER, floorFinish: 'none', wallFinish: 'none' },
    { name: '客厅', l: '5', w: '4', finishVer: demo.FINISH_VER }
  ]);
  assert.deepEqual(miss, ['卫生间']);
});

test('做法按空间给选项：干区可换木地板/壁布，湿区固定贴砖，都支持「不动」', function () {
  const wet = demo.finishesFor('厨房');
  assert.deepEqual(wet.floor.map(function (x) { return x.k; }), ['tile', 'none']);
  assert.deepEqual(wet.wall.map(function (x) { return x.k; }), ['tile', 'none']);
  const dry = demo.finishesFor('主卧');
  assert.deepEqual(dry.floor.map(function (x) { return x.k; }), ['tile', 'wood', 'none']);
  assert.deepEqual(dry.wall.map(function (x) { return x.k; }), ['paint', 'wallcloth', 'none']);
  assert.deepEqual(demo.finishesFor('露台').floor.map(function (x) { return x.k; }), ['tile', 'none'], '露台并入阳台湿区');
});

test('finishOf 只带非默认做法，「不动」显式上报', function () {
  assert.deepEqual(demo.finishOf({ name: '客厅' }), {});
  assert.deepEqual(demo.finishOf({ name: '客厅', floorFinish: 'tile', wallFinish: 'paint' }), {});
  assert.deepEqual(demo.finishOf({ name: '客厅', floorFinish: 'wood', wallFinish: 'wallcloth' }),
    { floor: 'wood', wall: 'wallcloth' });
  assert.deepEqual(demo.finishOf({ name: '客厅', floorFinish: 'none' }), { floor: 'none' });
  assert.deepEqual(demo.finishOf({ name: '客厅', wallFinish: 'none' }), { wall: 'none' });
  assert.deepEqual(demo.finishOf({ name: '厨房', floorFinish: 'wood' }), {}, '湿区没有木地板，非法值忽略');
  assert.deepEqual(demo.finishOf({ name: '厨房', floorFinish: 'none', wallFinish: 'none' }),
    { floor: 'none', wall: 'none' });
});

test('finishState：空值按默认，显式选择单独标记', function () {
  assert.deepEqual(demo.finishState({ name: '主卧' }),
    { floor: 'tile', wall: 'paint', floorSet: false, wallSet: false });
  assert.deepEqual(demo.finishState({ name: '厨房' }),
    { floor: 'tile', wall: 'tile', floorSet: false, wallSet: false });
  assert.deepEqual(demo.finishState({ name: '主卧', floorFinish: 'none' }),
    { floor: 'none', wall: 'paint', floorSet: true, wallSet: false });
});

test('摘要与抄单文案体现「不动」', function () {
  const r = { name: '客厅', floorFinish: 'none' };
  demo.syncSummary(r);
  assert.equal(r.finishSummary, '地面不动');
  assert.equal(r.finishText, '地面不动');
  const wet = { name: '阳台' };
  demo.syncSummary(wet);
  assert.equal(wet.finishSummary, '贴砖');
});

test('更换项：勾选即我方报价；橱柜只归厨房、洁具只归卫生间', function () {
  const k = demo.replacements({ name: '厨房', doorQty: '2', doorSupply: 'b', winQty: '3.5', cabinetLen: '3.2', fixQty: '2' });
  assert.deepEqual(k.map(function (x) { return [x.k, x.qty, x.supply]; }),
    [['door', 2, 'b'], ['window', 3.5, 'b'], ['cabinet', 3.2, 'b']]);
  const b = demo.replacements({ name: '卫生间', doorQty: '1', fixQty: '2', fixSupply: 'b' });
  assert.deepEqual(b.map(function (x) { return [x.k, x.qty, x.supply]; }),
    [['door', 1, 'b'], ['fixture', 2, 'b']]);
  // 门窗勾选即我方报价，旧的业主自购标记不再生效；洁具只保留老记录里显式选过的自购
  assert.equal(demo.replacements({ name: '卫生间', doorQty: '1', doorSupply: 'a' })[0].supply, 'b');
  assert.equal(demo.replacements({ name: '卫生间', fixQty: '1', fixSupply: 'a' })[0].supply, 'a');
  assert.deepEqual(demo.replacements({ name: '客厅' }), []);
});

test('设备清单：卫生间六件齐全，厨房/阳台只有地漏与阀门，干区没有', function () {
  assert.deepEqual(demo.devicesFor('卫生间'), ['toilet', 'basin', 'shower', 'heater', 'floorDrain', 'valve']);
  assert.deepEqual(demo.devicesFor('厨房'), ['floorDrain', 'valve']);
  assert.deepEqual(demo.devicesFor('生活阳台'), ['floorDrain', 'valve']);
  assert.deepEqual(demo.devicesFor('客厅'), []);
});

test('设备只记数量与单价：数量为 0 清空整条，单价超上限截断', function () {
  const r = { name: '卫生间' };
  demo.setDevice(r, 'toilet', 'qty', '2');
  assert.equal(demo.deviceItems(r)[0].qty, 2);
  demo.setDevice(r, 'toilet', 'supply', 'a');
  assert.equal(r.devices.toilet.supply, undefined);
  demo.setDevice(r, 'toilet', 'price', '999999');
  assert.equal(r.devices.toilet.price, '20000');
  demo.setDevice(r, 'toilet', 'qty', '0');
  assert.equal(r.devices.toilet, undefined);
  assert.deepEqual(demo.deviceItems(r), []);
});

test('设备摘要只列名称与数量，老数据里的供应方式不再显示', function () {
  const r = {
    name: '卫生间',
    devices: {
      toilet: { qty: '1', price: '1800', supply: 'b' },
      basin: { qty: '1', price: '', supply: 'a' },
      floorDrain: { qty: '2', price: '', supply: 'a' }
    }
  };
  assert.equal(demo.deviceText(r), '马桶 1套、洗手池 1套、地漏 2个');
  assert.equal(demo.deviceItems(r).length, 3);
  assert.equal(demo.deviceItems(r)[0].k, 'toilet');
});

test('fromRooms 设备一律按我方报价送出，数量与历史单价照带', function () {
  const common = require('../miniprogram/utils/common.js');
  const da = common.fromRooms([{
    name: '卫生间', l: '2', w: '2', floorArea: '4',
    devices: {
      toilet: { qty: '1', price: '1800', supply: 'b' },
      floorDrain: { qty: '2', price: '', supply: 'a' }
    }
  }]);
  assert.deepEqual(da.rooms[0].dev, [
    { k: 'toilet', q: 1, p: 1800, s: 'b' },
    { k: 'floorDrain', q: 2, p: 0, s: 'b' }
  ]);
});

test('suggestQty：只录四个空间面积时按面积估算拆除数量', function () {
  const areas = { k: '6', b: '5', bal: '4', l: '60' };
  assert.equal(demo.suggestQty('tileFloor', areas, true), 15);
  assert.equal(demo.suggestQty('woodFloor', areas, true), 60);
  assert.equal(demo.suggestQty('putty', areas, true), 240);
  assert.equal(demo.suggestQty('tileWall', areas, true), 64.2);
  assert.equal(demo.suggestQty('skirting', areas, true), 69);
  // 按件/按间项没有面积口径，仍从 1 起手填
  assert.equal(demo.suggestQty('door', areas, true), 1);
  assert.equal(demo.suggestQty('ceiling', areas, true), 1);
});

test('suggestQty：非空间面积模式或面积为空时退回 1', function () {
  assert.equal(demo.suggestQty('tileFloor', { k: '6' }, false), 1);
  assert.equal(demo.suggestQty('putty', {}, true), 1);
  assert.equal(demo.suggestQty('putty', null, true), 1);
  assert.equal(demo.suggestQty('tileFloor', { k: '-6', b: '0' }, true), 1);
});

test('新口径房间：不选做法=不动，显式选择才按选择上报', function () {
  const r = { name: '客厅', finishVer: demo.FINISH_VER };
  assert.deepEqual(demo.finishState(r),
    { floor: 'none', wall: 'none', floorSet: false, wallSet: false });
  assert.deepEqual(demo.finishOf(r), { floor: 'none', wall: 'none' });
  assert.deepEqual(demo.finishOf({ name: '客厅', finishVer: 2, floorFinish: 'tile', wallFinish: 'paint' }), {});
  assert.deepEqual(demo.finishOf({ name: '客厅', finishVer: 2, floorFinish: 'wood' }),
    { floor: 'wood', wall: 'none' });
  demo.syncSummary(r);
  assert.equal(r.finishSummary, '地面不动 · 墙面不动');
  assert.equal(r.finishText, '地面不动 · 墙面不动');
  const tiled = { name: '厨房', finishVer: 2, floorFinish: 'tile', wallFinish: 'tile' };
  demo.syncSummary(tiled);
  assert.equal(tiled.finishSummary, '地面贴砖 · 墙面贴砖 · 填缝');
  assert.deepEqual(demo.finishOf(tiled), {});
});

test('老房间没有 finishVer：继续按默认计入，升级不扣历史报价', function () {
  assert.deepEqual(demo.finishState({ name: '厨房' }),
    { floor: 'tile', wall: 'tile', floorSet: false, wallSet: false });
  assert.deepEqual(demo.finishOf({ name: '厨房' }), {});
  assert.deepEqual(demo.finishOf({ name: '客厅', floorFinish: 'none' }), { floor: 'none' });
});

test('更换项：不选不出现，选中门默认 1 樘且我方报价，取消清空数据', function () {
  const r = { name: '主卧' };
  assert.deepEqual(demo.repRows(r).filter(function (x) { return x.on; }), []);
  assert.deepEqual(demo.repChips(r).map(function (x) { return [x.k, x.on]; }),
    [['door', false], ['window', false]]);
  demo.setRepOn(r, 'door', true);
  assert.equal(r.doorQty, '1');
  // 选中不写死供应方式：门/窗按口径默认我方报价
  assert.equal(r.doorSupply, undefined);
  assert.equal(demo.repRows(r).filter(function (x) { return x.k === 'door'; })[0].supply, 'b');
  assert.deepEqual(demo.repRows(r).filter(function (x) { return x.on; }).map(function (x) { return x.k; }),
    ['door']);
  demo.setRepOn(r, 'window', true);
  assert.equal(r.windows.length, 1);
  assert.equal(demo.repRows(r).filter(function (x) { return x.k === 'window'; })[0].supply, 'b');
  assert.equal(demo.repChips(r).filter(function (x) { return x.k === 'window'; })[0].on, true);
  demo.setRepOn(r, 'door', false);
  assert.equal(r.doorQty, '');
  assert.equal(r.doorSupply, undefined);
  assert.deepEqual(demo.repRows(r).filter(function (x) { return x.on; }).map(function (x) { return x.k; }),
    ['window']);
});

test('橱柜勾选即我方报价，老记录显式业主自购继续保留', function () {
  const r = { name: '厨房' };
  demo.setRepOn(r, 'cabinet', true);
  assert.equal(demo.repRows(r).filter(function (x) { return x.k === 'cabinet'; })[0].supply, 'b');
  r.cabinetSupply = 'a';
  assert.equal(demo.repRows(r).filter(function (x) { return x.k === 'cabinet'; })[0].supply, 'a');
});

test('新房间不再出现「洁具（新）」更换项，洁具由设备清单承接', function () {
  const r = { name: '卫生间' };
  assert.deepEqual(demo.repChips(r).map(function (x) { return x.k; }), ['door', 'window']);
  assert.deepEqual(demo.devicesFor(r.name), ['toilet', 'basin', 'shower', 'heater', 'floorDrain', 'valve']);
});

test('旧版强制写入的业主自购只迁移一次，残留标记不再生效', function () {
  const old = { name: '主卧', doorQty: '1', doorSupply: 'a', winQty: '2.4', winSupply: 'a' };
  demo.migrateRepSupply(old);
  assert.equal(old.doorSupply, undefined);
  assert.equal(old.winSupply, undefined);
  assert.equal(old.supVer, demo.REP_SUP_VER);
  assert.equal(demo.repRows(old).filter(function (x) { return x.k === 'door'; })[0].supply, 'b');
  // 迁过之后不再反复清数据；门窗即使残留 'a'，也按「勾选即我方报价」
  old.doorSupply = 'a';
  demo.migrateRepSupply(old);
  assert.equal(old.doorSupply, 'a');
  assert.equal(demo.repRows(old).filter(function (x) { return x.k === 'door'; })[0].supply, 'b');
  // 新房间带着版本号进来，不动它的数据
  const fresh = { name: '主卧', doorQty: '1', doorSupply: 'a', supVer: demo.REP_SUP_VER };
  demo.migrateRepSupply(fresh);
  assert.equal(fresh.doorSupply, 'a');
});

test('老记录的更换项按已录数量视为已选', function () {
  const r = { name: '卫生间', doorQty: '1', winQty: '2.5', fixQty: '2' };
  assert.deepEqual(demo.repChips(r).filter(function (x) { return x.on; }).map(function (x) { return x.k; }),
    ['door', 'window', 'fixture']);
});

test('tileLay 按逐间做法拆材料量：木地板不铺砖、壁布不刷漆、砖缝分填缝美缝', function () {
  const lay = common.tileLay([
    { name: '厨房', l: 3, w: 2, finishVer: demo.FINISH_VER, floorFinish: 'tile', wallFinish: 'tile', joint: 'seam' },
    { name: '卫生间', l: 2, w: 2, finishVer: demo.FINISH_VER, floorFinish: 'tile', wallFinish: 'tile' },
    { name: '客厅', l: 5, w: 4, finishVer: demo.FINISH_VER, floorFinish: 'tile', wallFinish: 'paint' },
    { name: '主卧', l: 4, w: 3, finishVer: demo.FINISH_VER, floorFinish: 'wood', wallFinish: 'wallcloth' },
    { name: '次卧', l: 4, w: 3, finishVer: demo.FINISH_VER, floorFinish: 'none', wallFinish: 'paint' }
  ]);
  assert.equal(lay.kFloor, 6);
  assert.equal(lay.kWall, 24);
  assert.equal(lay.bFloor, 4);
  assert.equal(lay.bWall, 19.2);
  assert.equal(lay.dryTile, 20);
  assert.equal(lay.dryWood, 12);
  assert.equal(lay.floorNone, 12);
  assert.equal(lay.dryPaint, 70 + 42, '客厅与次卧墙面刷漆，次卧地面不做不影响墙面');
  assert.equal(lay.dryCloth, 36);
  assert.equal(lay.seam, 30, '厨房地面+墙面');
  assert.equal(lay.grout, 43.2, '卫生间地面+墙面，客厅地面');
  assert.equal(lay.tiled, lay.kFloor + lay.kWall + lay.bFloor + lay.bWall + lay.dryTile);
});

test('tileLay 没量尺寸的房间不猜墙地砖，全贴砖时默认填缝', function () {
  const lay = common.tileLay([
    { name: '厨房', floorArea: '6' },
    { name: '客厅', l: 5, w: 4, finishVer: demo.FINISH_VER, floorFinish: 'tile', wallFinish: 'paint' }
  ]);
  assert.equal(lay.k, 0, '没有长宽就算不出周长墙面，不按面积硬猜');
  assert.equal(lay.dryTile, 20);
  assert.equal(lay.grout, 20);
  assert.equal(lay.seam, 0, '未选美缝一律按填缝');
});

test('tileLay 地面不动但墙面贴砖：墙面照样要填缝', function () {
  const lay = common.tileLay([
    { name: '卫生间', l: 2, w: '1.5', finishVer: demo.FINISH_VER, floorFinish: 'none', wallFinish: 'tile', joint: 'seam' }
  ]);
  assert.equal(lay.bFloor, 0);
  assert.equal(lay.bWall, 16.8, '2×(2+1.5)×2.4');
  assert.equal(lay.grout, 16.8, '砖缝只算真正贴了砖的面');
  assert.equal(lay.seam, 0, '美缝只在贴砖地面可选，地面不动时按填缝计');
});

test('demoPlanRooms 只下发现场记录的拆除项，空记录就是空清单', function () {
  const rooms = [
    { name: '主卧', demo: { putty: { on: true, auto: false, qty: '12' } } },
    { name: '卫生间', demo: { tileWall: { on: true, auto: false, qty: '9.5' }, tileFloor: { on: false, qty: '3' } } },
    { name: '厨房' }
  ];
  assert.deepEqual(common.demoPlanRooms(rooms), [
    { t: '卧室', demo: [{ k: 'putty', q: 12 }] },
    { t: '卫生间', demo: [{ k: 'tileWall', q: 9.5 }] }
  ], '没记录的厨房不下发；关掉的项不下发');
  // 全户没记录时下发空清单，服务端据此不做拆除（而不是套默认整间拆）
  assert.deepEqual(common.demoPlanRooms([{ name: '厨房' }, { name: '客厅' }]), []);
  assert.deepEqual(common.demoPlanRooms([]), []);
  assert.deepEqual(common.demoPlanRooms(null), []);
});

test('demoPlanRooms 房间名归到价目空间，露台算阳台', function () {
  const rooms = [
    { name: '露台', demo: { tileFloor: { on: true, auto: false, qty: '4' } } },
    { name: '玄关', demo: { ceiling: { on: true, auto: false, qty: '1' } } }
  ];
  assert.deepEqual(common.demoPlanRooms(rooms), [
    { t: '阳台', demo: [{ k: 'tileFloor', q: 4 }] },
    { t: '餐厅', demo: [{ k: 'ceiling', q: 1 }] }
  ]);
});

test('阳台墙面贴砖/乳胶漆二选一：默认贴砖，选乳胶漆后显式上报', function () {
  assert.deepEqual(demo.finishesFor('阳台').wall.map(function (x) { return x.k; }),
    ['tile', 'paint', 'none']);
  assert.equal(demo.finishState({ name: '阳台' }).wall, 'tile', '阳台默认全贴砖');
  assert.deepEqual(demo.finishOf({ name: '阳台', wallFinish: 'paint' }), { wall: 'paint' });
  assert.deepEqual(demo.finishOf({ name: '阳台', wallFinish: 'tile' }), {});
});

test('阳台改乳胶漆后墙砖面积让位，材料按乳胶漆计', function () {
  const paint = Object.assign(room('阳台', 3, 2), { finishVer: demo.FINISH_VER, floorFinish: 'tile', wallFinish: 'paint' });
  // 地面 6；墙面 2×(3+2)×2.4=24 不再算墙砖
  assert.deepEqual(common.tileTotals([paint]), { wet: 6, dry: 0, seam: 0 });
  const lay = common.tileLay([paint]);
  assert.equal(lay.balWall, 0);
  assert.equal(lay.wetPaint, 24);
  assert.equal(lay.grout, 6, '墙砖不贴，墙面不出砖缝');
});

test('局部修补只在刷漆墙面且量房勾选时上报', function () {
  assert.equal(demo.supportsRepair({ name: '客厅' }), true);
  assert.equal(demo.supportsRepair({ name: '阳台' }), false, '阳台默认贴砖没有修补面');
  assert.equal(demo.supportsRepair({ name: '阳台', wallFinish: 'paint' }), true);
  assert.equal(demo.supportsRepair({ name: '客厅', wallFinish: 'wallcloth' }), false);
  assert.equal(demo.supportsRepair({ name: '厨房' }), false);
  assert.deepEqual(demo.finishOf({ name: '客厅', wallRepair: true }), { repair: 1 });
  assert.equal(common.fromRooms([{
    name: '客厅', l: '4', w: '3', floorArea: '12', wallRepair: true
  }]).rooms[0].repair, 1);
  assert.equal(common.fromRooms([{
    name: '阳台', l: '3', w: '2', floorArea: '6', wallRepair: true
  }]).rooms[0].repair, undefined, '贴砖阳台勾了修补也不上报');
});
