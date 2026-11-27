// 走查 M12：云端系数卡片里有 5 个分区各自「保存」，底部又挂一个「保存到云端」。
// 师傅按底部按钮以为整页都上云了，实际只提交计算系数——按钮文案必须自己说清保存什么。
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const wxml = fs.readFileSync(path.join(__dirname, '../miniprogram/pages/pricing/pricing.wxml'), 'utf8');

// 可见文案：普通写法去掉 {{}}；三元取末支（'保存中...' : '真文案'）
function shown(raw) {
  const t = String(raw).trim();
  if (t.indexOf('?') < 0) return t.replace(/[{}]/g, '').trim();
  const parts = t.split('?')[1].split(':');
  const q = /'([^']*)'/.exec(parts[parts.length - 1]);
  return q ? q[1].trim() : parts[parts.length - 1].replace(/[{}]/g, '').trim();
}

// 按 handler 找一个可点 view 的可见文案，例如 tapLabel('save') 命中 bindtap="save"
function tapLabel(handler) {
  const re = new RegExp('<view class="[^"]*"[^>]*bindtap="' + handler + '"[^>]*>([^<]*)</view>');
  const m = re.exec(wxml);
  return m ? shown(m[1]) : null;
}

function labelsInside(block, cls) {
  const re = new RegExp('<view class="' + cls + '"[^>]*>([^<]*)</view>', 'g');
  const out = [];
  let m;
  while ((m = re.exec(block))) out.push(shown(m[1]));
  return out;
}

function allSaveLabels() {
  const re = /<view class="btn-primary save"[^>]*>([^<]*)<\/view>/g;
  const out = [];
  let m;
  while ((m = re.exec(wxml))) out.push(shown(m[1]));
  return out;
}

test('卡片内的云端保存按钮点名保存对象，不留「保存到云端」这种整页口气', function () {
  const label = tapLabel('save');
  assert.ok(label, '没找到 bindtap="save" 的云端保存按钮');
  assert.match(label, /系数/, '云端系数卡片的保存按钮要写明保存的是计算系数：' + label);
});

test('底部保存条的按钮与说明都限定在计算系数，且说明各分区单价另有入口', function () {
  const bar = /<view class="save-bar"[\s\S]*?\n<\/view>\n/.exec(wxml);
  assert.ok(bar, '没找到底部保存条整块');
  const btn = labelsInside(bar[0], 'sb-btn')[0];
  assert.ok(btn, '保存条里没有可点按钮');
  assert.match(btn, /系数/, '底部按钮要点名系数，否则会被理解成整页保存：' + btn);
  assert.notEqual(btn, '保存到云端', '按钮不能是裸的「保存到云端」');
  assert.match(bar[0], /系数/, '保存条要有一行说明这个按钮只提交计算系数');
  assert.match(bar[0], /分区|卡片|单价/, '保存条说明要指出各分区单价在卡片内各自保存');
});

test('分区保存按钮自带对象名，不出现裸的「保存」', function () {
  const labels = allSaveLabels();
  // 原先有 6 个：第 8 张卡里还挂着一个「保存系数到云端」，和底部按钮抢同一件事。
  // 那张卡并进计算系数后只剩 5 个，系数统一走底部那一个入口。
  // 顺序跟页面走：壁布归到主材名下，它的保存按钮也就排到主材之后。
  assert.deepEqual(labels, [
    '保存默认方案', '保存局部翻新单价', '保存主材与设备单价', '保存壁布单价', '保存水电起步价'
  ], '分区保存按钮和预期不一致：' + labels.join(' / '));
  labels.forEach(function (t) {
    assert.ok(t.length > 3, '按钮文案只有「' + t + '」，要写明保存的是哪一项');
  });
});
