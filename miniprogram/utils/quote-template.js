// 报价单导出模板：标题/正文字号/商务条款/合同备注/厨卫阳分列/保修年限。
// 本机先落盘；开通云同步后由 company-settings 按公司下发（管理员配置）。
var KEY = 'quote-template';

// 商务条款的默认文案。这些原先写死在 quote-sheet 里，等于把一家的工期、
// 付款比例、减项罚则和税率印到所有用模板的公司报价单上，所以搬到这里让公司自己改。
var TERM_DEFAULTS = {
  duration: '约45~60天，以合同签订日计',
  payment: '签合同50% → 水电完工30% → 尾款20%',
  change: '增减项按实际工程量结算；甲方减项不超过合同总价10%',
  tax: '不含税，开发票加 11.6%'
};

var RIGHTS_TAIL = '所有。敬请您不要接受任何口头承诺，乙方概不负责，特此声明。';

// {公司} 在导出时替换成公司品牌名，没填品牌就替换成「乙方」。
var NOTE_DEFAULTS = [
  '本报价材料为：日丰水管，津成电缆，日丰线管，奥维环保腻子粉，泰山石膏板，立邦乳胶漆，雨虹柔性防水，海螺水泥。',
  '本工程造价中不包含五金，物业管理费，物业押金，施工水电费等，此报价不含物业所收取的任何费用，乙方承担因施工中违反物业规定而被扣款的相关费用。消防工程手续由甲方负责办理，费用自理。',
  '此预算半包不包含洁具及配件，锁具，灯具，开关，门，门碰，拉手，插座，壁纸，地板，石材，地漏，阀门，晾衣架。',
  '本合同签订日期是有效施工工期，开工日期为签单后三天，其中不包含节假日以及各种因素乙方无法施工的时间。',
  '施工中，甲方减项款额不得超过合同总价10%，否则甲方需承担减项款额30%作为乙方的补偿款金额。',
  '管道系统，地暖分水器，暖气片，水表，及水表管道，配电箱上端严禁改动移位，如客户违反规定，我公司不承担任何保修及经济赔偿及法律责任。',
  '在实际测量中可能出现以下装修项目，暂时未在报价中体现，地面成品保护8元/㎡，铲除水泥素灰14元/㎡，铲除腻子10元/㎡，轻质墙/保温墙贴布防裂26元/㎡，加门垛150元/m，瓷砖通铺对缝10元/㎡，墙面垂平工艺误差3mm以内70元/㎡。',
  '此预算如存在增减项，均视为变更项目，为此产生的偏差按实际工程量计算，施工过程中如果按照甲方需求产生纠纷应由甲方承担。',
  '甲方需按合同约定付款，如未按时付款，工期相应顺延，并承担相应的违约责任，甲方在付完尾款后，乙方交付使用。保修范围与年限以合同约定为准。',
  '本合同签订日期是有效施工工期，其中不包含节假日以及各种因素乙方无法施工的时间。',
  '本报价不含税金，如需开发票，请补齐工程造价11.6%。',
  '本报价单最终解释权归{公司}' + RIGHTS_TAIL
];

var NOTE_MAX = 12;
var NOTE_LEN = 300;

var DEFAULTS = {
  title: '',        // 空=按品牌自动生成「XX装修报价表」
  fontSize: 'md',   // sm / md / lg
  terms: true,      // 商务条款 + 合同备注
  wetSplit: true,   // 厨房/卫生间/阳台各自成章节；关=合并成一章
  warranty: '',     // 空=报价单不出现保修年限，模板不替任何一家许下质保承诺
  duration: TERM_DEFAULTS.duration,
  payment: TERM_DEFAULTS.payment,
  change: TERM_DEFAULTS.change,
  tax: TERM_DEFAULTS.tax,
  notes: NOTE_DEFAULTS
};

var FONT_SIZE = { sm: 10, md: 12, lg: 14 };

function str(v, max) {
  return typeof v === 'string' ? v.slice(0, max) : '';
}

// 字段缺失才回落默认值；显式留空是「这一行不要出现」，不能被默认值顶回来
function termOf(cfg, key, max) {
  return typeof cfg[key] === 'string' ? cfg[key].slice(0, max) : TERM_DEFAULTS[key];
}

function notesOfCfg(cfg) {
  if (!Array.isArray(cfg.notes)) return NOTE_DEFAULTS.slice();
  return cfg.notes.slice(0, NOTE_MAX).map(function (t) {
    return String(t == null ? '' : t).slice(0, NOTE_LEN);
  });
}

function normalize(cfg) {
  cfg = cfg && typeof cfg === 'object' ? cfg : {};
  return {
    title: str(cfg.title, 30),
    fontSize: FONT_SIZE[cfg.fontSize] ? cfg.fontSize : 'md',
    terms: cfg.terms !== false,
    wetSplit: cfg.wetSplit !== false,
    warranty: str(cfg.warranty, 60),
    duration: termOf(cfg, 'duration', 60),
    payment: termOf(cfg, 'payment', 80),
    change: termOf(cfg, 'change', 120),
    tax: termOf(cfg, 'tax', 60),
    notes: notesOfCfg(cfg)
  };
}

function get() {
  try {
    return normalize(wx.getStorageSync(KEY));
  } catch (e) {
    return normalize(null);
  }
}

function set(cfg) {
  var next = normalize(cfg);
  try { wx.setStorageSync(KEY, next); } catch (e) {}
  return next;
}

// 正文字号（pt）：标题/表头/备注按它推导，保持层级
function bodyPt(fontSize) {
  return FONT_SIZE[fontSize] || FONT_SIZE.md;
}

// 表头标题：模板留空时按公司名生成，和 Excel 明细版保持同一口径
function title(brand, cfg) {
  var c = cfg || get();
  var t = String(c.title || '').trim();
  if (t) return t;
  var b = String(brand || '').trim();
  if (!b) return '装修报价表';
  return b.indexOf('装修') >= 0 ? b + '报价表' : b + '装修报价表';
}

// 保修年限：公司自己填了才出现在报价单上，留空就整行不显示。
// 原先写死「装饰5年 · 瓦工3年 · 水电5年」，那是替所有用模板的公司许下质保承诺。
function warranty(cfg) {
  var c = cfg || get();
  return String(c.warranty || '').trim();
}

// 费用说明里的税金口径，留空则该行不显示。
// 传进来的可能是没归一化的原始配置，这里补一次，免得 {} 被当成「公司写了空」。
function tax(cfg) {
  var c = cfg ? normalize(cfg) : get();
  return String(c.tax || '').trim();
}

// 税率从税金口径文案里取，取不到就不印系数：
// 公司写「含税」时不该被硬塞一个别家的 11.6%。
function taxRate(cfg) {
  var m = /(\d+(?:\.\d+)?)\s*%/.exec(tax(cfg));
  return m ? Math.round(Number(m[1]) * 10) / 1000 : null;
}

// 商务条款行：留空的条款整行不出现。durationOverride 是单个项目自己填的工期。
function termRows(cfg, durationOverride) {
  var c = normalize(cfg);
  var dur = String(durationOverride || '').trim() || String(c.duration || '').trim();
  var out = [];
  if (dur) out.push(['工期', dur]);
  if (String(c.payment || '').trim()) out.push(['付款方式', String(c.payment).trim()]);
  if (String(c.warranty || '').trim()) out.push(['保修', String(c.warranty).trim()]);
  if (String(c.change || '').trim()) out.push(['变更与增项', String(c.change).trim()]);
  return out;
}

// 合同备注：替换 {公司} 占位符，清空的条目直接不印，序号由调用方重新排
function noteRows(cfg, brand) {
  var c = normalize(cfg);
  var b = String(brand || '').trim() || '乙方';
  return c.notes.map(function (t) {
    return String(t).replace(/\{公司\}/g, b).trim();
  }).filter(function (t) { return !!t; });
}

module.exports = {
  DEFAULTS: DEFAULTS,
  TERM_DEFAULTS: TERM_DEFAULTS,
  NOTE_DEFAULTS: NOTE_DEFAULTS,
  NOTE_MAX: NOTE_MAX,
  NOTE_LEN: NOTE_LEN,
  FONT_SIZE: FONT_SIZE,
  get: get,
  set: set,
  normalize: normalize,
  bodyPt: bodyPt,
  title: title,
  warranty: warranty,
  tax: tax,
  taxRate: taxRate,
  termRows: termRows,
  noteRows: noteRows
};