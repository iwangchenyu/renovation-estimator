// 数值鲁棒性 fuzz：把脏输入（空串、负数、'abc'、1e999、null 房间、非数组）
// 灌进报价/材料/水路的纯计算函数，看有没有 NaN、Infinity 或未捕获异常。
// 这些数字最终会进报价单和导出表格，一个 NaN 就是客户看到的乱账。
// 签名按各模块实际导出写，探针自己用错参数不算代码缺陷，故逐函数单独捕获。
const path = require('path');
const U = (n) => require(path.join(__dirname, '..', 'miniprogram', 'utils', n));

const demo = U('demo.js');
const common = U('common.js');
const price = U('price-sheet.js');
const main = U('main-sheet.js');
const wp = U('water-price.js');
const mat = U('mat-price.js');
const time = U('time.js');

const JUNK_DIMS = ['', ' ', 'abc', '-', '.', '1.', '1e999', '0', '-3.5', '4,,0', '４', null, undefined, {}, [], '12.3456789'];
const JUNK_NUMS = [0, -1, 1e308 * 10, NaN, Infinity, -Infinity, 'x', null, undefined, '', 0.0000001, '1e999'];

const bad = [];
let probes = 0;

function chk(where, v) {
  probes++;
  if (typeof v === 'number' && !isFinite(v)) bad.push(where + ' → ' + v);
}
function walk(where, o, depth) {
  probes++;
  if (depth > 5 || o == null) return;
  if (typeof o === 'number') { chk(where, o); return; }
  if (typeof o === 'string') { if (/NaN|Infinity/.test(o)) bad.push(where + ' 文本里出现 ' + o.slice(0, 40)); return; }
  if (Array.isArray(o)) { o.forEach((x, i) => walk(where + '[' + i + ']', x, depth + 1)); return; }
  if (typeof o === 'object') Object.keys(o).forEach((k) => walk(where + '.' + k, o[k], depth + 1));
}
function call(where, fn) {
  probes++;
  try { walk(where, fn(), 0); }
  catch (e) { bad.push(where + ' 抛异常: ' + e.message); }
}

function junkRoom(i, d) {
  return {
    id: i, name: ['客厅', '厨房', '卫生间', '阳台', '主卧', '', null][i % 6],
    type: i % 3 === 0 ? '卫生间' : '客厅',
    l: d, w: d, h: d, floorArea: d, wallArea: d,
    photos: [], photoMeta: {}, issues: [],
    demoOn: i % 2 ? 1 : undefined,
    doorSupply: 'a', winSupply: null, supVer: undefined,
    floor: 'wood', wall: 'cloth', joint: 'seam', repair: 1,
    demo: { floor: d, wall: d, ceiling: d, water: d, electric: d }
  };
}

// —— common ——
JUNK_DIMS.forEach((d) => {
  const rooms = [junkRoom(1, d), junkRoom(2, d), junkRoom(3, d), null, undefined, {}, 'string', 5];
  call('fromRooms(' + d + ')', () => common.fromRooms(rooms, d));
  call('tileTotals(' + d + ')', () => common.tileTotals(rooms));
  call('tileLay(' + d + ')', () => common.tileLay(rooms));
  call('hasArea(' + d + ')', () => (common.hasArea({ k: 1, label: 'x', qty: d, price: d, amount: d }) ? 1 : 0));
  call('demoPlanRooms(' + d + ')', () => common.demoPlanRooms(rooms));
  call('num(' + d + ')', () => common.num(d, 0, 9999));
});
// num 的 min/max 本身也可能是脏的
JUNK_NUMS.forEach((n) => {
  call('num(1,' + n + ',' + n + ')', () => common.num(1, n, n));
});

// —— demo（签名逐个对齐真实导出）——
JUNK_DIMS.forEach((d) => {
  const room = junkRoom(2, d);
  const rooms = [room, junkRoom(1, d), junkRoom(3, d)];
  call('demo.repRows(' + d + ')', () => demo.repRows(room, d));
  call('demo.repChips(' + d + ')', () => demo.repChips(room, d));
  call('demo.syncSummary(' + d + ')', () => demo.syncSummary(room, d));
  call('demo.repsFor(' + d + ')', () => demo.repsFor(d));
  call('demo.deviceRows(' + d + ')', () => demo.deviceRows(room));
  call('demo.deviceItems(' + d + ')', () => demo.deviceItems(room));
  call('demo.winArea(' + d + ')', () => demo.winArea(room));
  call('demo.autoQty(' + d + ')', () => demo.autoQty('floor', room));
  call('demo.suggestQty(' + d + ')', () => demo.suggestQty('floor', { floor: d, wall: d }, true));
  call('demo.finishOf(' + d + ')', () => demo.finishOf(room));
  call('demo.jointOf(' + d + ')', () => demo.jointOf(room));
  call('demo.selected(' + d + ')', () => demo.selected(room));
  call('demo.totals(' + d + ')', () => demo.totals(rooms));
  call('demo.partsFor(' + d + ')', () => demo.partsFor(d));
  call('demo.projectDemo(' + d + ')', () => demo.projectDemo(rooms));
  call('demo.demoMissing(' + d + ')', () => demo.demoMissing(rooms));
  call('demo.kitchenDoorQty(' + d + ')', () => demo.kitchenDoorQty(rooms));
  call('demo.dimsOf(' + d + ')', () => demo.dimsOf(room));
  call('demo.typeOf(' + d + ')', () => demo.typeOf(room));
  call('demo.finishState(' + d + ')', () => demo.finishState(room));
  call('demo.repChipView(' + d + ')', () => demo.repChipView(demo.repRows(room, d)));
});
// 非数组入参（云端/迁移数据可能给对象而不是数组）
[{}, 'x', 5, null, undefined].forEach((bad) => {
  const b = String(bad);
  call('common.fromRooms(' + b + ')', () => common.fromRooms(bad, 1));
  call('demo.totals(' + b + ')', () => demo.totals(bad));
  call('demo.projectDemo(' + b + ')', () => demo.projectDemo(bad));
  call('demo.kitchenDoorQty(' + b + ')', () => demo.kitchenDoorQty(bad));
});

// —— 报价表导出（金额字符串会直接进 xlsx）——
JUNK_NUMS.forEach((n) => {
  const inp = {
    brand: n, date: n, priceVersion: n,
    rooms: [{ name: n, cats: [{ items: [{ name: n, qty: n, unit: n, price: n, subtotal: n, supply: n }] }] }],
    sumFloor: n, sumWall: n, area: n, grade: n, bathCount: n,
    mainItems: [{ name: n, subtotal: n, supply: n }],
    supplied: [{ name: n, subtotal: n }], pending: [{ name: n }],
    total: n, half: n, full: n, mgmt: n, note: n
  };
  call('price-sheet.build(' + n + ')', () => price.build(inp));
  call('main-sheet.build(' + n + ')', () => main.build(inp));
  call('price-sheet.build(整个入参脏)', () => price.build(n));
  call('main-sheet.build(整个入参脏)', () => main.build(n));
  call('water-price.quote(' + n + ')', () => wp.quote([{ k: 'water', qty: n, price: n }], { points: n, price: n }));
  call('water-price.sanitize(' + n + ')', () => wp.setStart({ points: n, price: n }) && wp.getStart());
});

// —— parseAmount：报价区间字符串是 history 排序的输入 ——
U('price.js');
const pu = U('price.js');
[null, undefined, '', 'abc', '1-2', '1万-2万', '8万', '8.5万-', '-', '1e999-2e999', '１２３', 0, {},
  '3.5万~4.2万', '¥35,000-¥42,000', '35000~42000'].forEach((t) => {
  call('parseAmount(' + String(t) + ')', () => {
    const r = pu.parseAmount(t);
    chk('parseAmount(' + String(t) + ').l', r && r.l);
    chk('parseAmount(' + String(t) + ').h', r && r.h);
    return r;
  });
});

// —— 时间：脏时间戳不能显示成 NaN-NaN ——
[null, undefined, '', 'abc', 0, -1, NaN, Infinity, '2026-13-45 99:99', {}, [], '1e999', '2026-11-16T25:99:99Z'].forEach((v) => {
  call('time.formatDateTime(' + String(v) + ')', () => {
    const s = time.formatDateTime(v);
    if (/NaN|Invalid/.test(s)) bad.push('formatDateTime(' + String(v) + ') → ' + s);
    return s;
  });
  call('time.parseTime(' + String(v) + ')', () => time.parseTime(v));
});

wp.reset();
mat.reset();

const uniq = Array.from(new Set(bad));
console.log('探针共检查 ' + probes + ' 个取值点。');
if (!uniq.length) console.log('数值 fuzz 通过：没有出现 NaN / Infinity / 未捕获异常');
else {
  console.log('数值 fuzz 发现 ' + uniq.length + ' 项：');
  uniq.slice(0, 80).forEach((x, i) => console.log('  ' + (i + 1) + '. ' + x));
}
