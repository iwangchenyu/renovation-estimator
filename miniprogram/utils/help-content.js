// 帮助中心的内容：按「要做什么」组织，不按功能模块罗列。
//
// 每条答案都对过代码，别写成功能许愿：分享要先开云同步、拆除没记录按不拆计、
// 微信不允许小程序往系统相册建文件夹……这些是师傅真正会卡住的地方。
//
// go.tab 标记 tabBar 页：navigateTo 打不开首页/我的，必须 switchTab。

var SECTIONS = [
  {
    id: 'start', name: '开始上手', items: [
      {
        id: 'start-flow', q: '第一次用，按什么顺序做？',
        a: [
          '先在「我的 · 公司信息」填品牌名和客服电话，报价单页脚、照片水印、分享卡片都会用它。',
          '首页点「现场量房」建项目，逐间填尺寸、拍照、记问题。',
          '量完进「装修报价」，面积和拆除记录自动带进去；要采购清单再进「材料测算」。',
          '开工后用「工地进度」按节点拍照，需要给业主看就在项目页点「分享给业主查看」。'
        ],
        go: { label: '去量房', url: '/pages/measure/measure' }
      },
      {
        id: 'start-role', q: '装修公司、设计师、业主三种身份有什么区别？',
        a: [
          '在「我的 · 我的身份」里切换。装修公司和设计师能建项目、改报价口径；业主身份只能看师傅分享过来的工地。',
          '从分享卡片点进来会自动进入业主视图，不用手动切换，也改不了价格。'
        ],
        go: { label: '去我的', url: '/pages/mine/mine', tab: true }
      },
      {
        id: 'start-data', q: '数据存在哪里？换手机怎么找回？',
        a: [
          '默认只存在这台手机上，不上传。',
          '在「我的 · 云端同步」开启后，项目、照片、报价会存到服务器，同一个微信账号在新设备上登录就能拉回来。',
          '关闭云同步就停止上传和拉取，本机数据保留。也可以用「数据迁移」导出备份文件。'
        ],
        go: { label: '云端同步', url: '/pages/sync/sync' }
      }
    ]
  },
  {
    id: 'owner', name: '业主看这里', items: [
      {
        id: 'owner-view', q: '我是业主，能看到什么？',
        a: [
          '师傅分享过来的那一户工地：量房记录、报价方案、施工节点照片，都是只读。',
          '看不到师傅的其他客户，也改不了价格。',
          '照片可以长按存到自己手机，或在「项目相册」里按小区整组保存。'
        ],
        go: { label: '我的工地', url: '/pages/sites/sites' }
      },
      {
        id: 'owner-reply', q: '看完报价怎么回复师傅？',
        a: [
          '在项目页「我的反馈」里点「确认这个报价」或「我有疑问」，疑问可以写留言。',
          '提交后师傅那边会收到提示，回复内容只给这位师傅看。'
        ]
      },
      {
        id: 'owner-contact', q: '怎么联系师傅？',
        a: [
          '首页右下角的「联系师傅」按钮直接拨打师傅设置的客服电话。',
          '项目页「服务方」卡片里也能看到品牌与电话。'
        ],
        go: { label: '回首页', url: '/pages/index/index', tab: true }
      }
    ]
  },
  {
    id: 'photo', name: '量房与照片', items: [
      {
        id: 'photo-watermark', q: '照片上的水印是怎么来的？能改吗？',
        a: [
          '拍照或从相册选图时，水印直接写进图片本身，之后发给业主、传到云端、存到手机都带着。',
          '在「水印设置」里改公司名、电话、服务区域。小区名称默认关闭，打开后也只写楼盘名，不写门牌栋号。'
        ],
        go: { label: '水印设置', url: '/pages/watermark/watermark' }
      },
      {
        id: 'photo-save', q: '怎么把照片存到手机？',
        a: [
          '拍完后的提示条、照片长按菜单、项目相册里都有「存到手机」。',
          '照片不会自动进手机相册，必须手动点存。第一次会弹相册授权，拒绝了可以按页面提示去设置里重新打开。'
        ],
        go: { label: '项目相册', url: '/pages/album/album' }
      },
      {
        id: 'photo-album', q: '照片能按小区整理吗？',
        a: [
          '「项目相册」按小区把所有工地的照片汇总在一起，可以只看量房或只看施工，也能搜小区名。',
          '每组下面有「存到手机」和「按小区命名发送」。微信不允许小程序往系统相册里建文件夹，所以要按小区分文件夹管理就用命名发送：文件名带小区和日期，收到后自己归类。'
        ],
        go: { label: '项目相册', url: '/pages/album/album' }
      },
      {
        id: 'photo-offline', q: '照片显示不出来、提示离线怎么办？',
        a: [
          '云端照片要联网才能加载，离线时会自动改用本机缓存的那一份。',
          '本机缓存被清理过、又没网时这一张会显示为空白，联网后自动恢复。'
        ]
      },
      {
        id: 'photo-delete', q: '删掉的照片还能找回吗？',
        a: [
          '长按照片选删除，照片从项目里移除，本机缓存一并清掉；开着云同步时，下次同步后云端也不再有这一张。',
          '已经存到手机相册的那一份不受影响。'
        ]
      }
    ]
  },
  {
    id: 'quote', name: '报价与材料', items: [
      {
        id: 'quote-keep', q: '「默认报价方案」里的勾选是什么意思？',
        a: [
          '勾选＝这一项进入「整体装修」的默认报价；不勾＝不自动计入。数量按量房面积、周长自动算，单价按价目表。',
          '主材（瓷砖、门、木地板、木踢脚线）不在列表里：全包由主材系数统一计提，再勾一次就重复收钱。',
          '带「拆除让位 / 做法让位 / 美缝让位」标记的项，勾着也不一定全额计入：新房不计拆除，记了拆除清单按现场算，墙面贴砖与刷漆二选一，选了美缝不再收填缝剂。',
          '改动只影响之后的新报价，已归档报价不变。'
        ],
        go: { label: '报价口径', url: '/pages/pricing/pricing' }
      },
      {
        id: 'quote-half-full', q: '半包和全包差在哪？',
        a: [
          '半包＝人工＋辅料，按默认方案项逐条算，再乘旧房上浮、管理费、档次系数。',
          '全包＝半包×全包系数，主材按系数统一计提并单列明细，不对主材二次加价。'
        ],
        go: { label: '装修报价', url: '/pages/quote/quote' }
      },
      {
        id: 'quote-area', q: '报价的面积是从哪来的？',
        a: [
          '量房填了逐间尺寸就自动带入：厨房、卫生间、阳台按实测，客厅、卧室、餐厅按占比分摊客卧面积。',
          '也可以点「改为手动录入」按面积估算，但那样就不再用逐间面积，页面会明确提示。'
        ]
      },
      {
        id: 'quote-demo', q: '拆除是怎么算的？会不会重复收？',
        a: [
          '拆除按量房逐间记录带出；没记录的空间按不拆计，不会自动套整间全拆。',
          '在报价页勾了拆除清单，就只算勾的那些。价目表里没有的项目进「待确认」，不凭空定价。'
        ]
      },
      {
        id: 'quote-edit', q: '报价能改吗？业主看到的会跟着变吗？',
        a: [
          '数量、做法、拆除清单都能在报价页调整，手改过的项会标「手改」，可一键恢复。',
          '默认报价方案的改动只影响之后的新报价；已经存进项目的报价要重新算一次才更新。',
          '业主看的是云端同步后的那份项目数据，改完等同步完成，必要时重新分享一次。'
        ]
      },
      {
        id: 'material-basis', q: '材料测算的数量准吗？',
        a: [
          '按量房的面积和周长算，不是按建筑面积估。瓷砖理论用量已含 5%~8% 施工损耗，实际采购建议再备 5% 余量。',
          '结果是采购参考，下单前按现场复尺。'
        ],
        go: { label: '材料测算', url: '/pages/material/material' }
      }
    ]
  },
  {
    id: 'site', name: '工地与业主', items: [
      {
        id: 'site-share', q: '怎么把工地分享给业主？',
        a: [
          '先在「我的 · 云端同步」开启同步——业主在另一台手机上看，需要项目已经在云端。',
          '然后在项目页点「分享给业主查看」，再点右上角「…」发送。业主点开只看这一户的量房、报价和施工照片。',
          '不想让对方继续看就撤销分享，链接立即失效。对方手机上存过的离线副本，会在下次打开「我的工地」或相册时联网清掉，下拉刷新可立即清。'
        ],
        go: { label: '装修项目', url: '/pages/history/history' }
      },
      {
        id: 'site-feedback', q: '业主的反馈在哪看？',
        a: [
          '有未读反馈时首页顶部会出现提示条，点它直达对应项目。',
          '项目页里也能看到这一户的反馈内容。'
        ],
        go: { label: '回首页', url: '/pages/index/index', tab: true }
      },
      {
        id: 'site-node', q: '施工节点怎么拍？',
        a: [
          '进「工地进度」选工地，按节点拍照，照片自动带水印和时间。',
          '每个节点可以整组存到手机，也可以在项目相册里按小区汇总。'
        ],
        go: { label: '工地进度', url: '/pages/sites/sites' }
      }
    ]
  },
  {
    id: 'company', name: '公司信息与展示', items: [
      {
        id: 'company-about', q: '「关于我们」里的文字能改吗？',
        a: [
          '能。在「公司信息 · 关于我们内容」里填公司简介、核心优势、施工流程、质量保障、服务范围、营业时间。',
          '一行一条，格式是「标题|说明」。留空即不展示那一栏。',
          '涉及承诺的内容（自有班组、闭口价等）请按实际情况填，模板不替你承诺。',
          '报价单上的保修年限不在这里，在「报价单模板」里单独填。'
        ],
        go: { label: '公司信息', url: '/pages/company/company' }
      },
      {
        id: 'company-warranty', q: '报价单上的保修年限在哪填？',
        a: [
          '在「报价单模板 · 商务条款 · 保修年限」里填，装饰、瓦工、水电各保多久按你实际能兑现的写。',
          '留空时报价页的费用说明和导出的 Excel 都不出现保修这一行，合同备注只写「保修范围与年限以合同约定为准」。',
          '开通云同步后模板由管理员统一维护，同事同步生效。'
        ],
        go: { label: '报价单模板', url: '/pages/quote-tpl/quote-tpl' }
      },
      {
        id: 'company-terms', q: '工期、付款比例、税金和合同备注能改成我公司的吗？',
        a: [
          '能。都在「报价单模板」里：商务条款填工期、付款方式、保修、变更与增项、税金口径；下面 12 条合同备注逐条可改。',
          '模板自带的默认文案只是一家公司的口径，材料品牌、减项罚则、增项单价、税率都要按你自己的实际约定改，别直接拿去用。',
          '任何一行留空，报价单上就不出现那一行；备注清空某条就不印那条，序号自动重排。',
          '备注里写「{公司}」的地方，导出时会替换成你的品牌名，没填品牌则替换成「乙方」。',
          '税金口径改完记得把备注第 11 格（「本报价不含税金…」）一起改，两处说的是同一件事。'
        ],
        go: { label: '报价单模板', url: '/pages/quote-tpl/quote-tpl' }
      },
      {
        id: 'company-brands', q: '品牌参考里的「本工地采用」是怎么来的？',
        a: [
          '按「公司信息 · 常用品牌」里填的名字打标，用顿号或逗号分隔。',
          '留空就一个标都不打——品牌库本身是客观列举，不代表你一定用这几家。'
        ],
        go: { label: '公司信息', url: '/pages/company/company' }
      },
      {
        id: 'company-home', q: '首页那行标语和四个图标位能改吗？',
        a: [
          '标语就是公司信息里的 Slogan，不填就显示默认的中性介绍。',
          '四个图标位取「核心优势」的前四条标题；把核心优势清空，这一行就不显示。'
        ],
        go: { label: '公司信息', url: '/pages/company/company' }
      },
      {
        id: 'company-brand', q: '报价单和水印上的公司名怎么改？',
        a: [
          '公司名、电话、城市在「公司信息」里改，报价单页脚、水印、分享卡片会一起跟着变。',
          '水印的开关和样式在「水印设置」里单独调。'
        ],
        go: { label: '公司信息', url: '/pages/company/company' }
      }
    ]
  },
  {
    id: 'faq', name: '出问题怎么办', items: [
      {
        id: 'faq-save', q: '保存失败、一直转圈怎么办？',
        a: [
          '先确认网络。云同步关闭时读不到线上报价方案，报价口径页会显示「未开启」。',
          '读取失败有「重新读取」按钮；改动没保存就离开页面会弹确认，别直接杀掉小程序。'
        ],
        go: { label: '报价口径', url: '/pages/pricing/pricing' }
      },
      {
        id: 'faq-storage', q: '提示存储快满了怎么办？',
        a: [
          '「我的 · 存储占用」里能看到缓存和照片文件各占多少。',
          '点「清理」只删除从未被任何项目引用的照片文件，不动还在用的照片。接近 200MB 上限时建议先开云同步。'
        ],
        go: { label: '去我的', url: '/pages/mine/mine', tab: true }
      },
      {
        id: 'faq-account', q: '换了微信号，数据还在吗？',
        a: [
          '云同步按微信账号识别，换号后要用原来的微信号登录才能拉回。',
          '本机数据跟着手机走，不跟微信号走；换手机前用「数据迁移」导出备份，项目和公司配置（报价单模板、报价口径、界面设置）会一起带走。'
        ],
        go: { label: '数据迁移', url: '/pages/migration/migration' }
      },
      {
        id: 'faq-feedback', q: '发现问题或有建议，怎么反馈？',
        a: [
          '在本页底部「意见反馈」里写清楚，点复制后发给客服，或直接拨打客服电话。',
          '反馈内容不会自动上传。复制出来的版本、机型信息方便客服定位问题。'
        ]
      }
    ]
  }
];

var FEEDBACK_KINDS = ['遇到问题', '功能建议', '报价口径', '其他'];
var FEEDBACK_MAX = 500;

// 业主视图里不该出现的条目：改公司资料、改报价、分享工地都是师傅的事，
// 点进去只会被角色守卫拦住，不如一开始就不给。
var MASTER_ONLY = {
  'start-flow': 1, 'start-data': 1,
  'photo-watermark': 1, 'photo-delete': 1,
  'quote-keep': 1, 'quote-edit': 1, 'quote-half-full': 1, 'material-basis': 1,
  'site-share': 1, 'site-feedback': 1, 'site-node': 1,
  'company-about': 1, 'company-home': 1, 'company-brand': 1,
  'company-warranty': 1, 'company-brands': 1, 'company-terms': 1,
  'faq-save': 1, 'faq-storage': 1, 'faq-account': 1
};

function text(v) {
  return String(v == null ? '' : v).trim();
}

// 关键词命中标题、答案正文或分组名；空关键词返回全部
function search(keyword, isOwner) {
  var q = text(keyword).toLowerCase();
  var out = [];
  SECTIONS.forEach(function (sec) {
    var items = sec.items.filter(function (it) {
      if (isOwner && MASTER_ONLY[it.id]) return false;
      if (!q) return true;
      return (it.q + ' ' + it.a.join(' ') + ' ' + sec.name).toLowerCase().indexOf(q) >= 0;
    });
    if (items.length) out.push({ id: sec.id, name: sec.name, items: items });
  });
  return out;
}

function find(id) {
  var key = text(id);
  if (!key) return null;
  for (var i = 0; i < SECTIONS.length; i++) {
    for (var j = 0; j < SECTIONS[i].items.length; j++) {
      if (SECTIONS[i].items[j].id === key) return SECTIONS[i].items[j];
    }
  }
  return null;
}

// 反馈正文：内容 + 诊断信息。诊断只含版本与机型，不带客户资料。
function feedbackText(d) {
  var info = d || {};
  var lines = ['【' + (text(info.kind) || FEEDBACK_KINDS[0]) + '】', text(info.body)];
  var diag = [text(info.version), text(info.device), text(info.role), text(info.at)].filter(function (s) { return !!s; });
  if (diag.length) {
    lines.push('', '—— 以下信息便于定位问题 ——', diag.join(' · '));
  }
  return lines.join('\n');
}

module.exports = {
  SECTIONS: SECTIONS,
  MASTER_ONLY: MASTER_ONLY,
  FEEDBACK_KINDS: FEEDBACK_KINDS,
  FEEDBACK_MAX: FEEDBACK_MAX,
  search: search,
  find: find,
  feedbackText: feedbackText
};