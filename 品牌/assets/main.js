// 装修品牌选购参考 —— 纯前端浏览/勾选，客观列举非排名
(function () {
  "use strict";

  // level: economy 经济 / mid 中档 / high 高端；price 为参考区间（随市场浮动）
  const SECTIONS = [
    // ============ 硬装 ============
    {
      key: "hard", name: "硬装",
      tips: [
        "水路<b>走顶不走地</b>，漏水早发现、维修方便；照明1.5²、插座2.5²、空调厨卫4²认准国标",
        "腻子2-3遍打磨后再上漆，乳胶漆标准三遍；瓷砖优先选广东产、看吸水率",
        "吊顶用国标轻钢龙骨，定制柜优先ENF/E0级、看封边与五金",
      ],
      groups: [
        { cat: "给水管（PPR）", brands: [
          { n: "日丰", used: true, level: "mid", d: "国内主流水管，水路走顶，质保10年", price: "¥15-25/米" },
          { n: "伟星", level: "mid", d: "家装PPR口碑较好，配件齐全", price: "¥15-25/米" },
          { n: "联塑", level: "economy", d: "工程与家装常见，性价比高", price: "¥10-18/米" },
          { n: "公元", level: "economy", d: "浙江老牌管道，渠道广", price: "¥10-18/米" },
        ]},
        { cat: "电线电缆", brands: [
          { n: "津成", used: true, level: "mid", d: "西北常用国标电缆，本工地采用", price: "¥2.5-11/米(按平方)" },
          { n: "远东", level: "mid", d: "全国知名线缆品牌", price: "¥3-12/米" },
          { n: "熊猫", level: "mid", d: "上海老牌电线", price: "¥3-12/米" },
          { n: "金杯", level: "economy", d: "湖南知名线缆", price: "¥2.5-10/米" },
        ]},
        { cat: "防水材料", brands: [
          { n: "雨虹", used: true, level: "mid", d: "柔性防水国内主流，本工地采用，保3年", price: "¥80-120/18kg桶" },
          { n: "德高", level: "high", d: "知名防水品牌，质量稳定", price: "¥100-160/桶" },
          { n: "科顺", level: "mid", d: "工程家装兼顾", price: "¥80-130/桶" },
          { n: "西卡", level: "high", d: "瑞士品牌，高端防水", price: "¥120-200/桶" },
        ]},
        { cat: "阻燃线管", brands: [
          { n: "日丰", used: true, level: "economy", d: "阻燃PVC线管，配套水管", price: "¥2-5/米" },
          { n: "联塑", level: "economy", d: "阻燃PVC线管，性价比高", price: "¥2-5/米" },
          { n: "中财", level: "economy", d: "浙江管道品牌", price: "¥2-5/米" },
        ]},
        { cat: "开关插座", brands: [
          { n: "公牛", used: true, level: "economy", d: "国民开关插座，本工地采用", price: "¥15-60/个" },
          { n: "西门子", level: "mid", d: "德系面板，质感稳", price: "¥30-100/个" },
          { n: "施耐德", level: "high", d: "外资高端电气", price: "¥50-150/个" },
          { n: "罗格朗", level: "mid", d: "外资面板品牌", price: "¥30-90/个" },
        ]},
        { cat: "地漏", brands: [
          { n: "潜水艇", level: "mid", d: "防臭地漏知名，水封/磁吸结构", price: "¥40-120/个" },
          { n: "九牧", level: "mid", d: "卫浴五金配套地漏", price: "¥30-90/个" },
          { n: "箭牌", level: "economy", d: "大众防臭地漏", price: "¥25-70/个" },
        ]},
        { cat: "智能门锁", brands: [
          { n: "凯迪仕", level: "mid", d: "智能锁头部，指纹/密码款多", price: "¥1200-3000" },
          { n: "德施曼", level: "mid", d: "高端智能锁知名", price: "¥1500-4000" },
          { n: "小米", level: "economy", d: "性价比智能锁，可联网", price: "¥800-1800" },
        ]},
        { cat: "找平腻子", brands: [
          { n: "奥维", used: true, level: "economy", d: "环保腻子，2-3遍打底，本工地采用", price: "¥35-60/20kg袋" },
          { n: "美巢", level: "mid", d: "知名耐水腻子", price: "¥50-90/袋" },
          { n: "百得", level: "mid", d: "汉高旗下，耐水腻子常见", price: "¥50-90/袋" },
        ]},
        { cat: "乳胶漆", brands: [
          { n: "立邦", used: true, level: "mid", d: "净味环保国内主流，本工地采用，三遍", price: "¥180-1200/桶" },
          { n: "多乐士", level: "mid", d: "环保系列口碑稳", price: "¥200-1100/桶" },
          { n: "三棵树", level: "mid", d: "国产涂料，净味系列", price: "¥180-900/桶" },
          { n: "芬琳", level: "high", d: "北欧进口，高端环保漆", price: "¥800-2500/桶" },
        ]},
        { cat: "瓷砖（广东砖）", brands: [
          { n: "东鹏", level: "mid", d: "广东老牌陶瓷，品类全", price: "¥60-150/㎡" },
          { n: "蒙娜丽莎", level: "high", d: "大板陶瓷知名品牌", price: "¥90-220/㎡" },
          { n: "马可波罗", level: "high", d: "仿古砖与品质砖知名", price: "¥90-220/㎡" },
          { n: "冠珠", level: "mid", d: "广东知名陶瓷", price: "¥60-150/㎡" },
        ]},
        { cat: "木地板", brands: [
          { n: "圣象", level: "mid", d: "国内地板头部，强化与多层复合齐全", price: "¥150-400/㎡" },
          { n: "大自然", level: "mid", d: "实木地板知名品牌", price: "¥200-600/㎡" },
          { n: "德尔", level: "economy", d: "大众复合地板，性价比高", price: "¥100-250/㎡" },
          { n: "菲林格尔", level: "mid", d: "德系风格，耐磨系列", price: "¥150-350/㎡" },
        ]},
        { cat: "美缝剂", brands: [
          { n: "雨虹", used: true, level: "economy", d: "配套防水，美缝性价比高", price: "¥30-80/支" },
          { n: "德高", level: "mid", d: "美缝剂知名，颜色齐全", price: "¥50-120/支" },
          { n: "卓高", level: "mid", d: "专业美缝品牌", price: "¥50-120/支" },
          { n: "皇氏工匠", level: "economy", d: "大众美缝品牌", price: "¥25-70/支" },
        ]},
        { cat: "水泥", brands: [
          { n: "海螺", used: true, level: "economy", d: "全国知名标号水泥，本工地采用", price: "¥25-40/袋" },
          { n: "尧柏", level: "economy", d: "西安本地常用标号水泥", price: "¥22-35/袋" },
        ]},
        { cat: "石膏板", brands: [
          { n: "泰山", used: true, level: "economy", d: "工程家装常用，配50国标龙骨，本工地采用", price: "¥25-40/张" },
          { n: "可耐福", level: "mid", d: "进口石膏板", price: "¥40-70/张" },
          { n: "龙牌", level: "mid", d: "北新建材旗下", price: "¥35-60/张" },
        ]},
        { cat: "吊顶石膏板+龙骨", brands: [
          { n: "泰山石膏板/50国标龙骨", used: true, level: "economy", d: "本工地统一采用，防潮阻燃", price: "¥80-140/㎡" },
          { n: "可耐福", level: "mid", d: "进口石膏板系统", price: "¥120-200/㎡" },
          { n: "圣戈班杰科", level: "mid", d: "知名石膏板品牌", price: "¥120-200/㎡" },
        ]},
        { cat: "定制板材", brands: [
          { n: "兔宝宝", level: "mid", d: "环保板材知名，ENF级可选", price: "¥180-400/张" },
          { n: "莫干山", level: "mid", d: "环保板材老牌", price: "¥160-360/张" },
          { n: "千年舟", level: "economy", d: "大众环保板材", price: "¥130-300/张" },
        ]},
      ],
    },
    // ============ 软装 ============
    {
      key: "soft", name: "软装",
      tips: [
        "软装按风格统一配色，窗帘、床品、地毯、灯具互相呼应，别单品堆砌",
        "先定硬装主色，再选软装点缀色，控制在3种主色以内更协调",
        "装饰画按墙面尺寸选，留白比铺满更耐看",
      ],
      groups: [
        { cat: "窗帘", brands: [
          { n: "摩力克", level: "mid", d: "国内窗帘老牌，面料工艺全", price: "¥80-300/米" },
          { n: "如鱼得水", level: "mid", d: "成品窗帘连锁，款式新", price: "¥80-260/米" },
          { n: "乐巢", level: "economy", d: "大众窗帘，性价比高", price: "¥50-180/米" },
          { n: "金蝉", level: "economy", d: "老牌窗饰，百叶卷帘常见", price: "¥50-180/米" },
        ]},
        { cat: "床品布艺", brands: [
          { n: "罗莱", level: "high", d: "高端床品，棉纺与礼盒知名", price: "¥500-3000/套" },
          { n: "富安娜", level: "mid", d: "艺术家纺，套件花色多", price: "¥300-1500/套" },
          { n: "水星", level: "mid", d: "国民床品，性价比稳", price: "¥200-1000/套" },
          { n: "南极人", level: "economy", d: "线上大众床品", price: "¥100-500/套" },
        ]},
        { cat: "地毯", brands: [
          { n: "海马", level: "mid", d: "老牌地毯，机织工艺成熟", price: "¥500-3000/块" },
          { n: "东升", level: "economy", d: "大众地毯，入门款多", price: "¥300-1500/块" },
        ]},
        { cat: "灯具", brands: [
          { n: "欧普", level: "mid", d: "照明大众品牌，款式全", price: "¥100-800/盏" },
          { n: "雷士", level: "mid", d: "商用家装照明常见", price: "¥100-800/盏" },
          { n: "飞利浦", level: "high", d: "国际照明品牌", price: "¥200-1500/盏" },
          { n: "松下", level: "high", d: "日系照明，护眼系列", price: "¥200-1500/盏" },
        ]},
        { cat: "装饰画/墙面装饰", brands: [] },
        { cat: "绿植", brands: [] },
        { cat: "装饰摆件/香薰", brands: [] },
      ],
    },
    // ============ 家具 ============
    {
      key: "furniture", name: "家具",
      tips: [
        "定制柜问清环保等级、封边工艺、保修年限，配件单独计价",
        "软体家具线下试坐试躺，看框架、海绵密度与面料耐磨度",
      ],
      groups: [
        { cat: "定制橱柜/衣柜", brands: [
          { n: "欧派", level: "high", d: "上市定制家居头部", price: "¥1.5-3万/套起" },
          { n: "索菲亚", level: "high", d: "定制衣柜知名", price: "¥1.5-3万/套起" },
          { n: "志邦", level: "mid", d: "厨柜起家的定制品牌", price: "¥1-2.5万/套" },
          { n: "尚品宅配", level: "mid", d: "全屋定制常见", price: "¥1-2.5万/套" },
        ]},
        { cat: "成品沙发/床", brands: [
          { n: "顾家", level: "high", d: "软体家居头部", price: "¥5千-2万" },
          { n: "全友", level: "mid", d: "大众成品家具", price: "¥3千-1.2万" },
          { n: "芝华仕", level: "high", d: "功能沙发知名", price: "¥8千-2.5万" },
          { n: "林氏家居", level: "economy", d: "线上大众家具", price: "¥2千-8千" },
        ]},
        { cat: "床垫", brands: [
          { n: "喜临门", level: "mid", d: "国民床垫品牌，性价比稳", price: "¥2千-8千" },
          { n: "慕思", level: "high", d: "高端睡眠品牌", price: "¥1万-3万" },
          { n: "穗宝", level: "economy", d: "老牌弹簧床垫", price: "¥1.5千-6千" },
        ]},
        { cat: "餐桌椅", brands: [
          { n: "林氏家居", level: "economy", d: "线上大众餐桌椅套装", price: "¥1.5千-5千" },
          { n: "全友", level: "mid", d: "大众成套餐桌", price: "¥2千-8千" },
          { n: "源氏木语", level: "mid", d: "实木餐桌知名", price: "¥3千-1万" },
          { n: "顾家", level: "high", d: "成套餐客家具", price: "¥5千-2万" },
        ]},
        { cat: "鞋柜/玄关柜", brands: [
          { n: "欧派", level: "high", d: "定制玄关收纳头部", price: "¥5千-2万" },
          { n: "索菲亚", level: "high", d: "定制收纳知名", price: "¥5千-2万" },
          { n: "林氏家居", level: "economy", d: "成品鞋柜性价比", price: "¥800-3千" },
        ]},
        { cat: "书桌/书架", brands: [
          { n: "林氏家居", level: "economy", d: "成品书桌椅套装", price: "¥800-3千" },
          { n: "全友", level: "mid", d: "大众学习书桌", price: "¥1500-5千" },
          { n: "源氏木语", level: "mid", d: "实木书桌书架", price: "¥2千-8千" },
          { n: "宜家", level: "economy", d: "收纳书架入门", price: "¥500-2千" },
        ]},
      ],
    },
    // ============ 家电 ============
    {
      key: "appliance", name: "家电",
      tips: [
        "空调按面积选匹数，卧室1.5匹、客厅按开间配，认一级能效",
        "家电线下比价后再下单，认准能效等级与官方售后",
      ],
      groups: [
        { cat: "空调", brands: [
          { n: "格力", level: "high", d: "国产空调头部", price: "¥2千-6千/台" },
          { n: "美的", level: "mid", d: "综合家电品牌", price: "¥2千-5千/台" },
          { n: "海尔", level: "mid", d: "综合家电，售后网点多", price: "¥2千-5千/台" },
        ]},
        { cat: "冰箱", brands: [
          { n: "海尔", level: "high", d: "国产冰箱头部", price: "¥2千-1.5万" },
          { n: "美的", level: "mid", d: "综合家电", price: "¥2千-8千" },
          { n: "容声", level: "mid", d: "老牌冰箱", price: "¥2千-7千" },
          { n: "西门子", level: "high", d: "外资高端", price: "¥5千-1.5万" },
        ]},
        { cat: "洗衣机", brands: [
          { n: "海尔", level: "high", d: "洗衣头部", price: "¥2千-1万" },
          { n: "小天鹅", level: "mid", d: "洗衣机老牌", price: "¥2千-7千" },
          { n: "美的", level: "mid", d: "综合家电", price: "¥2千-6千" },
          { n: "西门子", level: "high", d: "外资高端", price: "¥5千-1.2万" },
        ]},
        { cat: "烟灶套装", brands: [
          { n: "方太", level: "high", d: "厨电高端头部", price: "¥3千-8千/套" },
          { n: "老板", level: "high", d: "厨电知名", price: "¥3千-8千/套" },
          { n: "美的", level: "mid", d: "综合厨电", price: "¥2千-5千/套" },
          { n: "华帝", level: "mid", d: "厨电老牌", price: "¥2千-5千/套" },
        ]},
        { cat: "热水器", brands: [
          { n: "林内", level: "high", d: "燃气热水知名", price: "¥3千-6千" },
          { n: "A.O.史密斯", level: "high", d: "电热水高端", price: "¥2.5千-6千" },
          { n: "海尔", level: "mid", d: "综合热水", price: "¥1.5千-4千" },
          { n: "美的", level: "mid", d: "综合热水", price: "¥1.5千-4千" },
        ]},
        { cat: "卫浴洁具", brands: [
          { n: "九牧", level: "mid", d: "国产卫浴头部", price: "¥500-4千" },
          { n: "箭牌", level: "mid", d: "国产卫浴", price: "¥500-3千" },
          { n: "恒洁", level: "mid", d: "国产卫浴", price: "¥500-3千" },
          { n: "TOTO", level: "high", d: "外资高端洁具", price: "¥2千-8千" },
        ]},
        { cat: "电视", brands: [
          { n: "TCL", level: "mid", d: "大屏电视性价比", price: "¥2千-8千" },
          { n: "海信", level: "mid", d: "老牌电视厂商", price: "¥2千-8千" },
          { n: "小米", level: "economy", d: "线上高性价比", price: "¥1.5千-5千" },
          { n: "索尼", level: "high", d: "高端画质电视", price: "¥6千-2万" },
        ]},
        { cat: "净水器", brands: [
          { n: "小米", level: "economy", d: "线上高性价比RO机", price: "¥800-2000" },
          { n: "沁园", level: "mid", d: "专业净水老牌", price: "¥1500-4000" },
          { n: "美的", level: "mid", d: "综合净水品牌", price: "¥1500-4000" },
          { n: "A.O.史密斯", level: "high", d: "高端净水", price: "¥3000-8000" },
        ]},
        { cat: "电动晾衣架", brands: [
          { n: "好太太", level: "mid", d: "晾衣机头部品牌", price: "¥1000-3000" },
          { n: "晾霸", level: "mid", d: "专业电动晾衣", price: "¥1000-2800" },
          { n: "米家", level: "economy", d: "智能互联入门款", price: "¥600-1500" },
        ]},
        { cat: "扫地机器人", brands: [
          { n: "石头", level: "mid", d: "扫拖机器人头部", price: "¥2000-5000" },
          { n: "科沃斯", level: "mid", d: "专业清洁机器人", price: "¥2000-5000" },
          { n: "米家", level: "economy", d: "入门性价比款", price: "¥1000-2500" },
        ]},
        { cat: "新风系统", brands: [
          { n: "松下", level: "high", d: "日系新风知名", price: "¥8千-2万/套" },
          { n: "远大", level: "mid", d: "国产新风老牌", price: "¥6千-1.5万/套" },
          { n: "百朗", level: "mid", d: "壁挂/管道新风", price: "¥6千-1.5万/套" },
        ]},
        { cat: "厨房小家电", brands: [
          { n: "美的", level: "mid", d: "小家电品类全", price: "¥200-1500" },
          { n: "苏泊尔", level: "mid", d: "厨房炊电知名", price: "¥200-1500" },
          { n: "九阳", level: "economy", d: "豆浆/料理机性价比", price: "¥150-1000" },
          { n: "格兰仕", level: "economy", d: "微波炉老牌", price: "¥300-1200" },
        ]},
      ],
    },
  ];

  // 品类知识：how 怎么挑（硬指标），avoid 避坑提醒
  const KNOWLEDGE = {
    "给水管（PPR）": { how: "选S3.2/S5系列，冷水20/热水25，认准食品级内壁与正品防伪", avoid: "别用回收料杂牌管，接头必须热熔到位" },
    "电线电缆": { how: "照明1.5²、普通插座2.5²、空调厨卫4²，认准国标足平方、3C认证", avoid: "别买线径'缩水'的非标线，大功率回路单独走" },
    "防水材料": { how: "柔性防水刷两遍，地面满做、墙面1.8m上翻，做48小时闭水试验", avoid: "别只刷一遍，管根、阴阳角要加做加强层" },
    "阻燃线管": { how: "PVC阻燃管，强弱电分管、横平竖直，线盒到位", avoid: "线管内导线别塞满，留散热和日后抽线空间" },
    "找平腻子": { how: "耐水腻子刮2-3遍，每遍干透再刮下一遍，最后打磨平整", avoid: "别用普通滑石粉腻子，受潮容易起皮脱落" },
    "乳胶漆": { how: "选净味环保系列，标准刷三遍，整屋用18L大桶更划算", avoid: "别加水过多稀释，否则遮盖力和耐久下降" },
    "瓷砖（广东砖）": { how: "优先广东产，看吸水率≤0.5%、平整度与对角线误差", avoid: "别只看花色，胚体发白致密、釉面厚实更耐用" },
    "水泥": { how: "正规标号P.O42.5，贴砖建议配瓷砖胶更牢固", avoid: "别用过期或结块水泥，粘接力没保障" },
    "石膏板": { how: "厨卫选防潮板，配50国标轻钢龙骨，转角整板套割", avoid: "少用木龙骨，受潮易变形下坠" },
    "吊顶石膏板+龙骨": { how: "国标轻钢龙骨+防潮石膏板，龙骨间距均匀", avoid: "龙骨间距别过大，否则吊顶易下坠开裂" },
    "定制板材": { how: "优先ENF/E0级，看PUR/激光封边与五金品牌", avoid: "别只看报价，忽略环保等级和背板厚度" },
    "窗帘": { how: "卧室选遮光率70%以上，看面料克重与轨道顺滑度，窗宽按褶皱倍数计量", avoid: "别只看花色，厨卫宜选防水防霉面料" },
    "床品布艺": { how: "认40支以上纯棉、A类母婴级面料，看缝线与做工", avoid: "别贪低价买易掉毛、起球的面料" },
    "地毯": { how: "客厅选耐脏短绒、卧室选柔软长绒，看防滑底与可清洁性", avoid: "浅色地毯显脏，养宠物家庭慎选长绒" },
    "灯具": { how: "客厅主灯+辅助光，卧室选护眼暖光，认显色指数Ra≥80", avoid: "别只看造型，频闪和色温更影响舒适" },
    "定制橱柜/衣柜": { how: "问清环保等级、封边工艺、五金保修，配件单独计价", avoid: "警惕'免费升级'套路，合同写清配件清单" },
    "成品沙发/床": { how: "线下试坐试躺，看框架、海绵密度与面料耐磨度", avoid: "别只看外观，低价样品框架用料可能很差" },
    "床垫": { how: "看支撑（独立袋装弹簧/棕垫）、面料透气与可拆洗，线下试躺20分钟", avoid: "别只看软硬度标签，塌陷快的便宜垫慎选" },
    "空调": { how: "10-15㎡选1匹、15-23㎡选1.5匹，认一级能效", avoid: "别只看机器低价，安装和售后更关键" },
    "冰箱": { how: "按家庭人数选容量，优先风冷无霜、看能效等级", avoid: "嵌入式要提前留好两侧散热尺寸" },
    "洗衣机": { how: "滚筒护衣、容量按衣物量选，重点看电机质保", avoid: "波轮洗净比高但磨损大，按需求选" },
    "烟灶套装": { how: "按厨房大小选风量风压，选易清洁面板", avoid: "别只看爆炒吸力，运行噪音也要考虑" },
    "热水器": { how: "燃气选恒温款，电热水看容量与防电墙", avoid: "安装辅料别被加收高价，提前问清" },
    "卫浴洁具": { how: "看釉面光洁度、冲水力度与缓降盖板", avoid: "别只看折扣，配件质保要写进单据" },
    "电视": { how: "按观看距离选尺寸（2.5-3米选55-65寸），认分辨率与运动补偿", avoid: "别只追求大屏，采光强的客厅要选抗反光屏" },
    "木地板": { how: "强化看耐磨转数≥6000转，复合/实木看E0/ENF环保与锁扣工艺，铺前地面找平", avoid: "低价强化板甲醛偏高，厨卫与潮湿区别铺木地板" },
    "美缝剂": { how: "选真瓷胶或环氧彩砂，厨卫重点防霉，色号贴近砖色更耐看", avoid: "别用白水泥填缝，很快发黄发霉、脱落" },
    "开关插座": { how: "认面板阻燃PC、后座厚度与插拔手感，床头/餐边预留USB或五孔", avoid: "别买杂牌松动插座，接触不良易打火" },
    "餐桌椅": { how: "看桌面材质（实木/岩板/钢化玻璃）与桌腿稳固，预留60cm以上过人通道", avoid: "别只看款式，岩板接缝与是否易崩边要现场看" },
    "净水器": { how: "选RO反渗透或超滤，看滤芯更换成本、废水比与售后", avoid: "只看机器低价，忽略后续滤芯年费不划算" },
    "电动晾衣架": { how: "看升降承重、风干/消毒功能与电机质保，阳台预留电源", avoid: "别忽略安装尺寸与顶棚承重，层高低选超薄款" },
    "装饰画/墙面装饰": { how: "按墙面尺寸选画心大小，组合画间距留8-12cm，与主色呼应", avoid: "别整墙铺满挂画，留白比拥挤更耐看" },
    "绿植": { how: "新手选绿萝、龟背竹、虎皮兰等耐阴好养款，按光照选植物", avoid: "别盲目买名贵花，室内光照不足反而养不活" },
    "地漏": { how: "选防臭结构（水封≥5cm或磁吸/硅胶芯），厨卫与淋浴分开配，看排水速度", avoid: "别只看便宜，平底无防臭的容易返味堵水" },
    "智能门锁": { how: "认C级锁芯、指纹识别与应急钥匙，看电池续航与售后安装", avoid: "别忽略机械应急开锁方式，电子故障要有备用方案" },
    "鞋柜/玄关柜": { how: "看分层高度（放靴/常鞋）、换鞋凳与挂衣区，深度留30cm以上", avoid: "别只看外观，内部隔板是否可调、五金是否耐用更关键" },
    "扫地机器人": { how: "看导航方式、吸力与拖布自清洁能力，按户型面积选续航", avoid: "别只看促销价，滤网/滚刷耗材成本要算进长期账" },
    "新风系统": { how: "按户型选管道式或壁挂式，看热交换效率、滤网等级与噪音", avoid: "别忽略后期滤网更换成本，安装位置要便于维护" },
    "书桌/书架": { how: "看桌面尺寸与板材承重，书架层板间距可调、带防倾倒固定", avoid: "别只看颜值，板材封边和五金滑轨是否耐用更重要" },
    "厨房小家电": { how: "按常用烹饪选功能（电饭煲/微波炉/料理机），看功率、容量与售后", avoid: "别跟风买用不上的功能，滤芯/易损件更换要方便" },
    "装饰摆件/香薰": { how: "摆件按空间风格少量点缀，香薰选成分安全、留香适中的", avoid: "别堆满台面，少而精比琳琅满目更显格调" },
  };

  // 按预算搭配建议
  const BUDGET = {
    economy: {
      title: "经济型（控制总价优先，适合出租/过渡）",
      items: ["硬装：水管联塑/公元、电线金杯、防水科顺、漆三棵树、木地板德尔、开关公牛", "家具：选林氏、喜临门", "家电：选小米、TCL、净水器小米、晾衣架米家", "软装：乐巢窗帘、大众床品"],
    },
    premium: {
      title: "品质型（环保耐用优先，适合自住长期）",
      items: ["硬装：水管日丰/伟星、电线远东、防水德高、漆立邦/多乐士、木地板圣象、开关施耐德", "家具：顾家、欧派", "家电：海尔、方太、净水器A.O.史密斯", "软装：罗莱床品、飞利浦/松下灯具"],
    },
  };

  const LEVEL_TEXT = { economy: "经济", mid: "中档", high: "高端" };
  const LS_KEY = "brand-guide-pick";

  let active = "hard";
  let currentFilter = "all";
  let query = "";
  let picked = new Set();

  function bid(sec, cat, name) { return sec + "|" + cat + "|" + name; }

  // ---- 本地记忆 ----
  function savePicked() {
    try { localStorage.setItem(LS_KEY, JSON.stringify([...picked])); } catch (e) {}
  }
  function loadPicked() {
    try {
      const arr = JSON.parse(localStorage.getItem(LS_KEY));
      if (Array.isArray(arr)) picked = new Set(arr);
    } catch (e) {}
  }

  // ---- tab 渲染 ----
  function renderTabs() {
    const bar = document.getElementById("tab-bar");
    bar.innerHTML = SECTIONS.map((s) =>
      `<button type="button" class="tab-chip ${s.key === active ? "tab-on" : ""}" data-key="${s.key}">${s.name}</button>`
    ).join("");
  }

  function renderSection() {
    const s = SECTIONS.find((x) => x.key === active);
    document.getElementById("tip-card").innerHTML =
      `<div class="tip-title">${s.name} · 选购要点</div><ul class="tip-list">` +
      s.tips.map((t) => `<li>${t}</li>`).join("") + "</ul>";

    // 档位筛选 chips
    document.getElementById("filter-bar").innerHTML =
      `<button type="button" class="fchip f-on" data-f="all">全部</button>` +
      `<button type="button" class="fchip" data-f="economy">经济</button>` +
      `<button type="button" class="fchip" data-f="mid">中档</button>` +
      `<button type="button" class="fchip" data-f="high">高端</button>`;

    const list = document.getElementById("brand-list");
    let html = "";
    s.groups.forEach((g) => {
      const k = KNOWLEDGE[g.cat];
      let body = "";
      if (k) {
        body += `<div class="know-block">
          <div class="know-row"><span class="know-tag">怎么挑</span><span>${k.how}</span></div>
          <div class="know-row"><span class="know-tag warn">避坑</span><span>${k.avoid}</span></div>
        </div>`;
      }
      g.brands.forEach((b) => {
        const id = bid(s.key, g.cat, b.n);
        const sel = picked.has(id) ? "sel" : "";
        const used = b.used ? `<span class="used-badge">本工地采用</span>` : "";
        const lvCls = b.level === "high" ? "high" : (b.level === "mid" ? "mid" : "");
        body += `
          <div class="brand-card ${sel}" data-id="${id}" data-level="${b.level}">
            <div class="brand-check"></div>
            <div class="brand-info">
              <div class="brand-name-row">
                <span class="brand-name">${b.n}</span>
                ${used}
                <span class="tier ${lvCls}">${LEVEL_TEXT[b.level]}</span>
              </div>
              <div class="brand-desc">${b.d}</div>
              <div class="brand-price">参考价 ${b.price}</div>
            </div>
          </div>`;
      });
      html += `
        <div class="fold">
          <div class="fold-head" role="button" tabindex="0">
            <span class="fold-arrow">▸</span><span class="fold-cat">${g.cat}</span>
            <span class="fold-count">${g.brands.length ? g.brands.length + "个品牌" : "选购知识"}</span>
          </div>
          <div class="fold-body">${body}</div>
        </div>`;
    });
    list.innerHTML = html;
  }

  function updateBar() {
    const n = picked.size;
    document.getElementById("cta-count").textContent = `已选 ${n} 项`;
    const btn = document.getElementById("gen-btn");
    btn.disabled = n === 0;
    document.getElementById("empty-hint").style.display = n === 0 ? "block" : "none";
    renderPicked();
  }

  function renderPicked() {
    const box = document.getElementById("picked-box");
    if (picked.size === 0) { box.innerHTML = ""; return; }
    const rows = [];
    SECTIONS.forEach((s) => s.groups.forEach((g) => g.brands.forEach((b) => {
      const id = bid(s.key, g.cat, b.n);
      if (picked.has(id)) rows.push({ sec: s.name, cat: g.cat, n: b.n, price: b.price });
    })));
    let html = `<div class="detail-title">我的已选（${picked.size} 项）</div>`;
    rows.forEach((r) => {
      html += `<div class="picked-row"><span class="picked-cat">${r.cat}</span><span class="picked-name">${r.n}</span><span class="picked-price">${r.price}</span></div>`;
    });
    box.innerHTML = html;
  }

  // ---- 事件 ----
  document.getElementById("tab-bar").addEventListener("click", (e) => {
    const chip = e.target.closest(".tab-chip");
    if (!chip) return;
    active = chip.dataset.key;
    currentFilter = "all";
    query = "";
    const si = document.getElementById("search-input");
    if (si) si.value = "";
    renderTabs();
    renderSection();
    window.scrollTo({ top: 0, behavior: "smooth" });
  });

  document.getElementById("brand-list").addEventListener("click", (e) => {
    const card = e.target.closest(".brand-card");
    if (!card) return;
    const id = card.dataset.id;
    if (picked.has(id)) { picked.delete(id); card.classList.remove("sel"); }
    else { picked.add(id); card.classList.add("sel"); }
    savePicked();
    updateBar();
  });

  // 品类折叠展开
  document.getElementById("brand-list").addEventListener("click", (e) => {
    const head = e.target.closest(".fold-head");
    if (!head) return;
    head.classList.toggle("open");
  });

  // 统一过滤：档位 + 关键词搜索，联动折叠显隐/展开/计数
  function applyFilter() {
    document.querySelectorAll("#brand-list .brand-card").forEach((card) => {
      const lvOk = currentFilter === "all" || card.dataset.level === currentFilter;
      const txt = (card.dataset.id + " " + card.innerText).toLowerCase();
      const qOk = !query || txt.includes(query.toLowerCase());
      card.style.display = (lvOk && qOk) ? "" : "none";
    });
    document.querySelectorAll("#brand-list .fold").forEach((fold) => {
      const head = fold.querySelector(".fold-head");
      const countEl = fold.querySelector(".fold-count");
      const visible = [...fold.querySelectorAll(".brand-card")].filter((c) => c.style.display !== "none");
      if (currentFilter === "all" && !query) {
        fold.style.display = "";
        head.classList.remove("open");
        const total = fold.querySelectorAll(".brand-card").length;
        countEl.textContent = total ? total + "个品牌" : "选购知识";
      } else {
        fold.style.display = visible.length ? "" : "none";
        head.classList.toggle("open", visible.length > 0);
        countEl.textContent = visible.length + "个";
      }
    });
  }

  document.getElementById("filter-bar").addEventListener("click", (e) => {
    const chip = e.target.closest(".fchip");
    if (!chip) return;
    document.querySelectorAll(".fchip").forEach((c) => c.classList.remove("f-on"));
    chip.classList.add("f-on");
    currentFilter = chip.dataset.f;
    applyFilter();
  });

  document.getElementById("search-input").addEventListener("input", (e) => {
    query = e.target.value.trim();
    applyFilter();
  });

  document.getElementById("clear-btn").addEventListener("click", () => {
    picked.clear();
    savePicked();
    document.querySelectorAll(".brand-card.sel").forEach((c) => c.classList.remove("sel"));
    updateBar();
  });

  // 点“已选N项”平滑滚动到已选汇总，方便随时回看
  document.getElementById("cta-count").addEventListener("click", () => {
    const box = document.getElementById("picked-box");
    if (box && picked.size > 0) box.scrollIntoView({ behavior: "smooth", block: "start" });
  });

  // ---- 生成清单图片 ----
  function rr(ctx, x, y, w, h, r) {
    ctx.beginPath();
    if (ctx.roundRect) { ctx.roundRect(x, y, w, h, r); return; }
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }

  function generateImage() {
    const grouped = SECTIONS.map((s) => {
      const items = [];
      s.groups.forEach((g) => g.brands.forEach((b) => {
        const id = bid(s.key, g.cat, b.n);
        if (picked.has(id)) items.push({ cat: g.cat, n: b.n, used: !!b.used, price: b.price });
      }));
      return { name: s.name, tips: s.tips, items };
    }).filter((g) => g.items.length);

    const W = 750, pad = 28;
    let H = 250;
    grouped.forEach((g) => { H += 46; g.items.forEach(() => { H += 74; }); g.tips.forEach(() => { H += 32; }); });
    H += 210;

    const cv = document.createElement("canvas");
    cv.width = W * 2; cv.height = H * 2;
    const ctx = cv.getContext("2d");
    ctx.scale(2, 2);
    ctx.textBaseline = "middle";

    ctx.fillStyle = "#f7f3ee"; ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = "#e8552f"; ctx.fillRect(0, 0, W, 150);
    ctx.fillStyle = "#fff"; ctx.textAlign = "center";
    ctx.font = "bold 38px PingFang SC, Microsoft YaHei, sans-serif";
    ctx.fillText("我的装修品牌选购清单", W / 2, 62);
    ctx.font = "20px PingFang SC, Microsoft YaHei, sans-serif";
    ctx.fillText("客观列举 · 非排名 · 按预算与现场选购", W / 2, 108);

    let y = 200;
    grouped.forEach((g) => {
      ctx.textAlign = "left";
      ctx.fillStyle = "#b06a3a"; ctx.font = "bold 22px PingFang SC, Microsoft YaHei, sans-serif";
      ctx.fillText(g.name, pad, y + 12);
      y += 46;
      g.items.forEach((it) => {
        ctx.fillStyle = "#fff"; rr(ctx, pad, y, W - pad * 2, 62, 10); ctx.fill();
        ctx.textAlign = "left";
        ctx.fillStyle = "#2b2b2b"; ctx.font = "bold 20px PingFang SC, Microsoft YaHei, sans-serif";
        ctx.fillText(it.cat + " · " + it.n, pad + 18, y + 24);
        if (it.used) {
          ctx.fillStyle = "#b0431f"; ctx.font = "15px PingFang SC, Microsoft YaHei, sans-serif";
          ctx.fillText("本工地采用", pad + 18, y + 46);
        }
        ctx.textAlign = "right";
        ctx.fillStyle = "#d97a3a"; ctx.font = "16px PingFang SC, Microsoft YaHei, sans-serif";
        ctx.fillText(it.price, W - pad - 18, y + 24);
        y += 74;
      });
      g.tips.forEach((t) => {
        ctx.textAlign = "left";
        ctx.fillStyle = "#8a8078"; ctx.font = "15px PingFang SC, Microsoft YaHei, sans-serif";
        ctx.fillText("· " + t.replace(/<[^>]+>/g, ""), pad + 6, y + 8);
        y += 32;
      });
    });

    y += 16;
    ctx.textAlign = "center";
    ctx.fillStyle = "#9a9088"; ctx.font = "17px PingFang SC, Microsoft YaHei, sans-serif";
    ctx.fillText("价格为参考区间，随市场浮动，以门店实际为准", W / 2, y);

    const url = cv.toDataURL("image/png");
    document.getElementById("img-preview").src = url;
    document.getElementById("img-download").href = url;
    document.getElementById("img-modal").classList.remove("hidden");
  }

  document.getElementById("gen-btn").addEventListener("click", generateImage);
  document.getElementById("img-close").addEventListener("click", () => document.getElementById("img-modal").classList.add("hidden"));
  document.getElementById("img-cancel").addEventListener("click", () => document.getElementById("img-modal").classList.add("hidden"));

  // 预算搭配卡（仅渲染一次）
  (function renderBudget() {
    const box = document.getElementById("budget-card");
    const econ = BUDGET.economy.items.map((t) => `<li>${t}</li>`).join("");
    const prem = BUDGET.premium.items.map((t) => `<li>${t}</li>`).join("");
    box.innerHTML = `
      <div class="detail-title">按预算怎么选</div>
      <div class="budget-col">
        <div class="budget-h econ">${BUDGET.economy.title}</div>
        <ul class="trust-list">${econ}</ul>
      </div>
      <div class="budget-col">
        <div class="budget-h prem">${BUDGET.premium.title}</div>
        <ul class="trust-list">${prem}</ul>
      </div>`;
  })();

  loadPicked();
  renderTabs();
  renderSection();
  updateBar();
})();
