// 「关于我们」的正文内容：全部来自公司信息，留空即不展示。
//
// 原先这些文字写死在页面里（自有班组不转包、合同闭口价、指定品牌、闭水48小时…），
// 所有公司共用同一套承诺，跟实际情况不符就是虚假宣传。业绩数字此前已改成选填，
// 这里把同一类的文案一并交回各家自己填。
//
// 内置默认只保留「这个小程序本身做得到」的中性描述（拍照留档、自动估算、施工顺序），
// 承诺类内容一律留空。
//
// 存储用结构化数组而不是多行文本：服务端 mp_clean_text 会清掉换行符，
// 多行字符串上云再拉回来会被压成一行。编辑时用 textarea，一行一条，见 parseLines。

var ITEM_MAX = 12;
var T_MAX = 12;
var D_MAX = 40;
var INTRO_MAX = 200;
var SERVICE_MAX = 120;
var HOURS_MAX = 30;

var DEFAULT_ADV = [
  { t: '进度可查', d: '施工节点拍照留档，业主随时查看' },
  { t: '量房报价', d: '现场实测尺寸，小程序自动估算' },
  { t: '材料测算', d: '瓷砖、乳胶漆、防水用量自动算' },
  { t: '档案留存', d: '照片与报价集中存档，随时回看' }
];

var DEFAULT_FLOW = [
  { t: '上门量房', d: '实测尺寸，现场出记录单' },
  { t: '方案报价', d: '出翻新方案与预算，小程序自动估算' },
  { t: '签订合同', d: '明确工期与验收标准' },
  { t: '拆除改造', d: '旧墙旧地面拆除，垃圾清运' },
  { t: '水电施工', d: '水电改造，拍照留档' },
  { t: '泥瓦木工', d: '防水、瓷砖铺贴、吊顶柜体' },
  { t: '油漆收尾', d: '墙面涂刷，安装开关灯具' },
  { t: '竣工验收', d: '对照验收清单逐项核验交付' }
];

function text(v, max) {
  return String(v == null ? '' : v).trim().slice(0, max);
}

function cleanItems(list) {
  var out = [];
  (Array.isArray(list) ? list : []).forEach(function (it) {
    if (!it || typeof it !== 'object') return;
    var t = text(it.t, T_MAX);
    if (!t) return;
    out.push({ t: t, d: text(it.d, D_MAX) });
  });
  return out.slice(0, ITEM_MAX);
}

// 一行一条：「标题|说明」，也认全角竖线；没写说明就只出标题
function parseLines(v) {
  var out = [];
  String(v == null ? '' : v).split(/\r?\n/).forEach(function (line) {
    var s = line.trim();
    if (!s) return;
    var half = s.indexOf('|');
    var full = s.indexOf('｜');
    var at = half;
    if (at < 0 || (full >= 0 && full < at)) at = full;
    var t = text(at >= 0 ? s.slice(0, at) : s, T_MAX);
    if (!t) return;
    out.push({ t: t, d: text(at >= 0 ? s.slice(at + 1) : '', D_MAX) });
  });
  return out.slice(0, ITEM_MAX);
}

function formatLines(list) {
  return cleanItems(list).map(function (it) {
    return it.d ? it.t + '|' + it.d : it.t;
  }).join('\n');
}

// 未配置（undefined/null/脏值）用内置默认；显式存了空数组＝这一栏不展示
function itemsOr(v, def) {
  return Array.isArray(v) ? cleanItems(v) : cleanItems(def);
}

function resolve(cfg) {
  var a = (cfg && cfg.about) || {};
  var intro = text(a.intro, INTRO_MAX);
  var service = text(a.service, SERVICE_MAX);
  var hours = text(a.hours, HOURS_MAX);
  var adv = itemsOr(a.adv, DEFAULT_ADV);
  var flow = itemsOr(a.flow, DEFAULT_FLOW);
  var quality = itemsOr(a.quality, []);
  return {
    intro: intro, hasIntro: !!intro,
    adv: adv, hasAdv: adv.length > 0,
    flow: flow, hasFlow: flow.length > 0,
    quality: quality, hasQuality: quality.length > 0,
    service: service, hasService: !!service,
    hours: hours, hasHours: !!hours
  };
}

// 首页承诺条、发圈文案里的那一行：只用公司自己填的核心优势标题。
// 模板不替任何一家许下「不转包 / 闭口价 / 免费量房」这类承诺。
function promiseTitles(cfg, max) {
  return resolve(cfg).adv.slice(0, max || 4).map(function (it) { return it.t; });
}

function promiseLine(cfg, max) {
  return promiseTitles(cfg, max).join(' · ');
}

// 公司信息页的表单初值：把当前生效内容（含内置默认）铺进 textarea，
// 师傅看到的是页面上真实在显示的文字，改完即所得
function form(cfg) {
  var v = resolve(cfg);
  return {
    intro: v.intro,
    adv: formatLines(v.adv),
    flow: formatLines(v.flow),
    quality: formatLines(v.quality),
    service: v.service,
    hours: v.hours
  };
}

// 表单 → 存储结构。空文本存成空数组/空串，与「未配置」区分开
function toStore(d) {
  return {
    intro: text(d.intro, INTRO_MAX),
    adv: parseLines(d.adv),
    flow: parseLines(d.flow),
    quality: parseLines(d.quality),
    service: text(d.service, SERVICE_MAX),
    hours: text(d.hours, HOURS_MAX)
  };
}

module.exports = {
  ITEM_MAX: ITEM_MAX,
  T_MAX: T_MAX,
  D_MAX: D_MAX,
  INTRO_MAX: INTRO_MAX,
  SERVICE_MAX: SERVICE_MAX,
  HOURS_MAX: HOURS_MAX,
  DEFAULT_ADV: DEFAULT_ADV,
  DEFAULT_FLOW: DEFAULT_FLOW,
  parseLines: parseLines,
  formatLines: formatLines,
  cleanItems: cleanItems,
  resolve: resolve,
  promiseTitles: promiseTitles,
  promiseLine: promiseLine,
  form: form,
  toStore: toStore
};