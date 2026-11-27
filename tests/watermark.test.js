// 水印配置与绘制内核：样式映射、文案行、预留高度、照片烧录与文档页脚。
const test = require('node:test');
const assert = require('node:assert/strict');

const watermark = require('../miniprogram/utils/watermark.js');

function mockCtx() {
  const calls = [];
  return {
    calls,
    size: 20,
    font: '',
    setGlobalAlpha(a) { calls.push(['alpha', a]); },
    setFillStyle(c) { calls.push(['fill', c]); },
    fillRect(x, y, w, h) { calls.push(['rect', x, y, w, h]); },
    setTextAlign(a) { calls.push(['align', a]); },
    setFontSize(s) { this.size = s; calls.push(['size', s]); },
    setShadow(x, y, b, c) { calls.push(['shadow', x, y, b, c]); },
    fillText(t, x, y) { calls.push(['text', String(t), x, y]); },
    measureText(t) { return { width: String(t).length * this.size }; },
    beginPath() { calls.push(['begin']); },
    closePath() { calls.push(['close']); },
    fill() { calls.push(['fillPath', calls.filter((c) => c[0] === 'fill').slice(-1)[0][1]]); },
    moveTo(x, y) { calls.push(['move', x, y]); },
    lineTo(x, y) { calls.push(['line', x, y]); },
    arc(x, y, r, a, b) { calls.push(['arc', x, y, r, a, b]); },
    save() { calls.push(['save']); },
    restore() { calls.push(['restore']); },
    translate(x, y) { calls.push(['translate', x, y]); },
    rotate(a) { calls.push(['rotate', a]); }
  };
}

function textCalls(ctx) {
  return ctx.calls.filter((c) => c[0] === 'text').map((c) => c[1]);
}

function fillStyles(ctx) {
  return ctx.calls.filter((c) => c[0] === 'fill').map((c) => c[1]);
}

test('默认值：工程记录、显示时间/区域/联系方式、照片加水印', function () {
  const wm = watermark.normalize({ name: '  王师傅装修  ', phone: ' 029-88886666 ' });
  assert.equal(wm.name, '王师傅装修');
  assert.equal(wm.phone, '029-88886666');
  assert.equal(wm.wechat, '');
  assert.equal(wm.addr, '');
  assert.equal(wm.showTime, true);
  assert.equal(wm.showDate, true);
  assert.equal(wm.showPlace, true);
  assert.equal(wm.showContact, true);
  assert.equal(wm.photoMark, true);
  assert.equal(wm.style, 'record');
  assert.equal(wm.opacity, 'normal');
});

test('旧样式映射到新模板，非法值回落到工程记录', function () {
  assert.equal(watermark.normalize({ style: 'bar' }).style, 'record');
  assert.equal(watermark.normalize({ style: 'corner' }).style, 'card');
  assert.equal(watermark.normalize({ style: 'tile' }).style, 'tile');
  assert.equal(watermark.normalize({ style: 'full' }).style, 'record');
  assert.equal(watermark.normalize({ opacity: 'max' }).opacity, 'normal');
});

test('旧配置只有 showDate 时继续生效', function () {
  assert.equal(watermark.normalize({ showDate: false, style: 'bar' }).showTime, false);
});

test('文案行按开关裁剪，联系方式可整体关闭', function () {
  const wm = {
    name: '王师傅装修', phone: '029-88886666', wechat: 'wx888',
    addr: '西安 · 雁塔区', showTime: true, showPlace: true, showContact: true
  };
  assert.equal(watermark.contactText(wm), '029-88886666 · 微信 wx888');
  assert.equal(watermark.primaryText(wm), '王师傅装修 · 029-88886666 · 微信 wx888');
  assert.equal(watermark.secondaryText(wm, '2026-11-07'), '西安 · 雁塔区 · 2026/11/07');
  assert.equal(watermark.contactText({ ...wm, showContact: false }), '');
  assert.equal(watermark.secondaryText({ ...wm, showPlace: false }, '2026-11-07'), '2026/11/07');
  assert.equal(watermark.secondaryText({ ...wm, showTime: false }, '2026-11-07'), '西安 · 雁塔区');
});

test('文档页脚按内容预留高度，无品牌内容时不占位', function () {
  const base = { name: '王师傅装修', phone: '029-88886666' };
  assert.equal(watermark.reserve({ ...base, showPlace: true, addr: '西安' }, '2026-11-07'), 104);
  assert.equal(watermark.reserve({ ...base, showPlace: false, showTime: false }, '2026-11-07'), 76);
  assert.equal(watermark.reserve({ name: '', showContact: false }, '2026-11-07'), 0);
  assert.equal(watermark.hasContent({ name: '' }), false);
  assert.equal(watermark.hasContent({ name: '王师傅' }), true);
});

test('时间文案统一为 年/月/日 时:分', function () {
  const d = new Date(2026, 10, 9, 8, 5);
  assert.equal(watermark.timeText(d.getTime()), '2026/11/09 08:05');
});

test('文档页脚改为浅色品牌行，不再使用整块红条', function () {
  const ctx = mockCtx();
  const wm = {
    name: '王师傅装修', phone: '029-88886666', wechat: 'wx888',
    addr: '西安', showTime: true, showPlace: true, showContact: true, style: 'record'
  };
  watermark.drawDoc(ctx, wm, 750, 1200, '2026-11-07');
  const footer = ctx.calls.find((c) => c[0] === 'rect' && c[1] === 0 && c[2] === 1096);
  assert.ok(footer, '页脚应贴在画布底部');
  assert.equal(footer[3], 750);
  assert.equal(footer[4], 104);
  const texts = textCalls(ctx);
  assert.ok(texts.includes('王师傅装修'));
  assert.ok(texts.includes('029-88886666 · 微信 wx888'));
  assert.ok(texts.includes('西安 · 2026/11/07'));
  assert.ok(fillStyles(ctx).includes('#fbfaf9'));
  const accent = ctx.calls.find((c) => c[0] === 'rect' && c[2] === 1096 && c[4] === 3);
  assert.ok(accent, '只保留 3px 品牌细线，不再整块铺红');
  assert.equal(ctx.calls.filter((c) => c[0] === 'rect' && c[4] === 104).length, 1, '页脚只铺一层浅底');
});

test('照片信息卡：时刻做主视觉，品牌竖条与场景胶囊分层', function () {
  const ctx = mockCtx();
  const wm = {
    name: '王师傅装修', phone: '029-88886666', wechat: 'wx888',
    addr: '西安 · 雁塔区', showTime: true, showPlace: true, showContact: true, style: 'record'
  };
  watermark.drawPhoto(ctx, wm, 1080, 1440, { time: '2026/11/09 14:32', label: '客厅' });
  assert.ok(fillStyles(ctx).includes('rgba(17,20,24,0.64)'));
  const texts = textCalls(ctx);
  assert.ok(texts.includes('王师傅装修'));
  assert.ok(texts.includes('14:32'), '时刻单独放大');
  assert.ok(texts.includes('2026/11/09'), '日期退成小字');
  assert.ok(texts.includes('西安 · 雁塔区'));
  assert.ok(texts.includes('029-88886666 · 微信 wx888'));
  assert.ok(texts.includes('客厅'));
  const nameText = ctx.calls.find((c) => c[0] === 'text' && c[1] === '王师傅装修');
  assert.ok(nameText[3] > 1000, '信息卡应位于照片下半部');
  const arcs = ctx.calls.filter((c) => c[0] === 'arc');
  const cardRight = Math.max.apply(null, arcs.map((c) => c[1] + c[3]));
  assert.ok(cardRight < 1080 * 0.8, '卡片应按最长文字收口，不铺满整图');
  assert.ok(fillStyles(ctx).includes(watermark.BRAND), '左侧品牌竖条只出现一次强调色');
  assert.ok(ctx.calls.some((c) => c[0] === 'size' && c[1] > 60), '时刻字号应明显大于其他行');
  assert.ok(ctx.calls.some((c) => c[0] === 'shadow' && c[4] !== 'rgba(0,0,0,0)'), '正文应有轻阴影');
});

test('照片内容开关：关闭时间/区域/联系方式后不再绘制对应行', function () {
  const ctx = mockCtx();
  watermark.drawPhoto(ctx, {
    name: '王师傅装修', phone: '13800000000', addr: '西安',
    showTime: false, showPlace: false, showContact: false, style: 'record'
  }, 1080, 1440, { time: '2026/11/09 14:32', label: '客厅' });
  const texts = textCalls(ctx);
  assert.ok(!texts.includes('2026/11/09 14:32'));
  assert.ok(!texts.includes('西安'));
  assert.ok(!texts.includes('13800000000'));
  assert.ok(texts.includes('王师傅装修'));
});

test('照片角落标签：右下角单行胶囊', function () {
  const ctx = mockCtx();
  watermark.drawPhoto(ctx, {
    name: '王师傅装修', phone: '13800000000', style: 'tag'
  }, 1080, 1440, { time: '2026/11/09 14:32' });
  assert.ok(fillStyles(ctx).includes('rgba(17,20,24,0.62)'));
  const pill = ctx.calls.find((c) => c[0] === 'text' && c[1].indexOf('王师傅装修 · 13800000000') === 0);
  assert.ok(pill);
  assert.ok(pill[2] > 500, '标签应靠右');
  assert.ok(pill[3] > 1200, '标签应靠下');
});

test('照片平铺：重复品牌名并保留角落联系方式', function () {
  const ctx = mockCtx();
  watermark.drawPhoto(ctx, {
    name: '王师傅装修', phone: '13800000000', style: 'tile', opacity: 'strong'
  }, 1080, 1440, { time: '2026/11/09 14:32' });
  const names = textCalls(ctx).filter((t) => t === '王师傅装修');
  assert.ok(names.length > 5, '应重复绘制品牌名');
  assert.ok(ctx.calls.some((c) => c[0] === 'alpha' && c[1] === watermark.OPACITY.strong), '应使用明显浓度');
  assert.ok(textCalls(ctx).some((t) => t.indexOf('王师傅装修 · 13800000000') === 0), '平铺时仍保留联系方式');
});

test('品牌名片：品牌名更大，联系方式紧跟品牌', function () {
  const ctx = mockCtx();
  watermark.drawPhoto(ctx, {
    name: '王师傅装修', phone: '13800000000', style: 'card'
  }, 1080, 1440, { time: '2026/11/09 14:32' });
  const name = ctx.calls.find((c) => c[0] === 'text' && c[1] === '王师傅装修');
  const contact = ctx.calls.find((c) => c[0] === 'text' && c[1] === '13800000000');
  assert.ok(name && contact);
  assert.ok(contact[3] - name[3] < 80, '联系方式应紧跟在品牌名下方');
});

/* ---------------- 地址 → 小区名 ---------------- */

test('完整地址剥掉省市区与门牌栋号，只留楼盘名', function () {
  assert.equal(
    watermark.projectText('湖北省武汉市洪山区万科城市之光3栋2单元1801'),
    '万科城市之光'
  );
  assert.equal(watermark.projectText('武汉市保利时代2栋'), '保利时代');
  assert.equal(watermark.projectText('西安市雁塔区中海城南一号'), '中海城南一号');
  assert.equal(watermark.projectText('洪山区万科城市之光3栋'), '万科城市之光');
  assert.equal(watermark.projectText('万科城市之光 3-2-1801'), '万科城市之光');
});

test('楼盘名自带「市」「区」字时不能被切成残名或空串', function () {
  // 「万科城市」四字以上不是行政市名，硬裁会剩下「之光」
  assert.equal(watermark.projectText('万科城市之光'), '万科城市之光');
  assert.equal(watermark.projectText('万科城市之光二期'), '万科城市之光二期');
  assert.equal(watermark.projectText('中海城市广场'), '中海城市广场');
  assert.equal(watermark.projectText('万科城市之光3栋2单元1801'), '万科城市之光');
  // 「阳光小区3栋」裁掉「阳光小区」再裁门牌就什么都不剩了
  assert.equal(watermark.projectText('阳光小区3栋'), '阳光小区');
  assert.equal(watermark.projectText('阳光小区'), '阳光小区');
  assert.equal(watermark.projectText('城市花园'), '城市花园');
});

test('三字行政市名仍要裁掉，空值与超长值不抛异常', function () {
  assert.equal(watermark.projectText('晋城市泽州县万科城市之光'), '万科城市之光');
  assert.equal(watermark.projectText(''), '');
  assert.equal(watermark.projectText(null), '');
  assert.equal(watermark.projectText(undefined), '');
  assert.equal(watermark.projectText('   '), '');
  assert.ok(watermark.projectText('万科'.repeat(60)).length <= 20);
});

test('小区名默认不写进照片，师傅显式打开才带且已脱敏', function () {
  const info = { time: '2026/11/09 14:32', label: '客厅', project: '湖北省武汉市洪山区万科城市之光3栋2单元1801' };
  const base = { name: '王师傅装修', phone: '13800000000' };

  assert.equal(watermark.normalize(base).showProject, false);
  const off = mockCtx();
  watermark.drawPhoto(off, base, 1080, 1440, info);
  assert.ok(!textCalls(off).some((t) => t.indexOf('万科') >= 0), '默认不该把客户住址烧进照片');
  assert.ok(!textCalls(off).some((t) => t.indexOf('1801') >= 0));

  const on = mockCtx();
  watermark.drawPhoto(on, Object.assign({}, base, { showProject: true }), 1080, 1440, info);
  assert.ok(textCalls(on).includes('万科城市之光'), '打开后应写脱敏小区名');
  assert.ok(!textCalls(on).some((t) => t.indexOf('1801') >= 0), '门牌栋号不能跟着照片走');
  assert.ok(!textCalls(on).some((t) => t.indexOf('洪山区') >= 0));
});
