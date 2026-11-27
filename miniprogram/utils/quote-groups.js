// 报价明细的展示分组：行内只存旧四类 g（拆除/施工/主材/其他），
// 展示组按名称现算——远程行是「房间·项目名」，本地估算行是空间名，
// 历史报价只存了 g 值和名称，同样按这套规则重新归组。
var LIST = [
  { key: 'remove', label: '拆除', dot: '' },
  { key: 'wall', label: '墙面顶面项目', dot: 'red' },
  { key: 'kitchen', label: '厨房', dot: 'red' },
  { key: 'bath', label: '卫生间', dot: 'red' },
  { key: 'balcony', label: '阳台', dot: 'red' },
  { key: 'floor', label: '客厅卧室地面', dot: 'red' },
  { key: 'water', label: '水电项目', dot: 'red' },
  { key: 'main', label: '主材', dot: 'gold' },
  { key: 'other', label: '其他费用', dot: 'gray' }
];

function kindOf(r) {
  var g = r.g;
  if (g === '主材' || g === 'main') return 'main';
  if (g === '拆除' || g === 'remove') return 'remove';
  if (g === '其他' || g === 'other') return 'other';
  return 'work';
}

function keyOf(r) {
  var n = String(r.n || '');
  var kind = kindOf(r);
  if (kind === 'main') return 'main';
  if (kind === 'remove') return 'remove';
  // 水电不分房间，整组单列
  if (n.indexOf('水电') >= 0) return 'water';
  var room = n.split('·')[0] || n;
  if (room.indexOf('厨房') >= 0) return 'kitchen';
  if (room.indexOf('卫生间') >= 0 || room.indexOf('卫浴') >= 0) return 'bath';
  if (room.indexOf('阳台') >= 0 || room.indexOf('露台') >= 0) return 'balcony';
  if (/墙|顶|腻子|乳胶漆|基层|铲除|批刮/.test(n)) return 'wall';
  if (/客厅|卧室|主卧|次卧|书房|儿童房|玄关|餐厅|地面|地砖|地板|找平|铺砖|美缝/.test(n)) return 'floor';
  return 'other';
}

// 返回固定键对象 + list（带标签/圆点/折叠态），WXML 直接遍历 list。
// openMap 传上一轮的折叠态：改价重算不能把用户折起来的分组全弹开。
function groupRows(rows, mainTitle, openMap) {
  var map = {};
  LIST.forEach(function (d) { map[d.key] = []; });
  (rows || []).forEach(function (r) { map[keyOf(r)].push(r); });
  map.list = LIST.map(function (d) {
    return {
      key: d.key,
      label: d.key === 'main' ? (mainTitle || d.label) : d.label,
      dot: d.dot,
      rows: map[d.key],
      open: !(openMap && openMap[d.key] === false)
    };
  });
  return map;
}

module.exports = { LIST: LIST, keyOf: keyOf, groupRows: groupRows };
