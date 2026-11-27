// 「默认报价方案」里每个项目的让位标记。
//
// 勾选只是把项目挂进默认方案，真正计多少还要看服务端的让位规则
// （server/api.php 的 default_keep 循环）：拆除按现场记录、墙面做法二选一、
// 选了美缝就不再收填缝剂。师傅看不到这些规则，就会以为勾了必然全额计入。
//
// 这里只负责展示标记，规则本身在服务端；两边口径要一起改。

var DEMO_RE = /拆除|铲除|^拆/;

// 主材由全包系数统一计提，压根不进方案编辑器（服务端 mp_main_material 同名清单）
var MAIN_MATERIAL = ['主材瓷砖', '门', '地面铺木地板', '贴木踢脚线', '地面木地板拆除'];

// 墙面/地面做法链路：量房选了另一种做法或「不动」时按面积扣减
var ALT_ITEMS = [
  '墙面贴瓷砖', '墙面找平/拉毛', '倒角海棠角', '墙面刷防水',
  '批腻子刷乳胶漆', '局部修补刷乳胶漆', '墙面刷胶', '墙面拉毛',
  '地面贴瓷砖'
];

var SEAM_ITEM = '瓷砖填缝剂填缝';

function name(v) {
  return String(v == null ? '' : v);
}

function isDemo(v) {
  return DEMO_RE.test(name(v));
}

function isMainMaterial(v) {
  return MAIN_MATERIAL.indexOf(name(v)) >= 0;
}

// 一个项目可能同时命中多条（如「瓷砖填缝剂填缝」既随做法让位也随美缝让位）
function tags(v) {
  var n = name(v);
  var out = [];
  if (isDemo(n)) out.push('拆除让位');
  if (ALT_ITEMS.indexOf(n) >= 0) out.push('做法让位');
  if (n === SEAM_ITEM) out.push('美缝让位');
  return out;
}

module.exports = {
  MAIN_MATERIAL: MAIN_MATERIAL,
  ALT_ITEMS: ALT_ITEMS,
  SEAM_ITEM: SEAM_ITEM,
  isDemo: isDemo,
  isMainMaterial: isMainMaterial,
  tags: tags
};