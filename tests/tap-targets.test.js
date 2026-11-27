// 走查 M13：工地现场单手、戴手套操作，点不中就等于这个功能没有。
// 这里钉的是「有后果的控件」——删除、离开当前视图、以及走查点名的选项行；
// 60~87rpx 的密集筛选胶囊是另一套密度取舍，不在这个门禁里（见 scripts/tap-audit.js 全量报告）。
const test = require('node:test');
const assert = require('node:assert/strict');

const { MIN_TAP, heightFor, root } = require('../scripts/tap-audit.js');

const TAP_TARGETS = [
  ['pages/mine/mine.wxss', '.role-item', '身份切换：点不中就换不了角色'],
  ['pages/mine/mine.wxss', '.sc-clean', '缓存清理：误点与点不中都代价大'],
  ['pages/mine/mine.wxss', '.sc-sum', '存储摘要：折叠后这是唯一能点开明细的地方'],
  ['pages/album/album.wxss', '.kind', '相册节点筛选'],
  ['pages/watermark/watermark.wxss', '.chip', '水印样式选择'],
  ['pages/ui-settings/ui-settings.wxss', '.opt', '排序步进按钮'],
  // .photo-del 不在此列：视觉 36rpx 圆点 + ::after 外扩到 64rpx，
  // 已经是照片网格 30rpx 间距允许的上限，再扩就会把相邻照片的点击抢走（见 measure.wxss 注释）
  ['pages/quote/quote.wxss', '.mat-rm', '移除材料行'],
  ['app.wxss', '.pc-chip', '拍后确认条的样式胶囊'],
  ['app.wxss', '.pc-link', '拍后确认条的跳转'],
  ['app.wxss', '.pc-close', '拍后确认条的关闭'],
  ['pages/quote/quote.wxss', '.saved-project', '已存项目入口'],
  ['pages/material/material.wxss', '.saved-project', '已存项目入口'],
  ['pages/watermark/watermark.wxss', '.preview-change', '换一张预览图'],
  ['pages/watermark/watermark.wxss', '.fs-close', '全屏查看的唯一出口'],
  ['pages/quote/quote.wxss', '.handoff-link', '交底跳转入口'],
  // 报价口径页走查（2026-11-17）：卡片折成目录后，折叠头就是唯一展开入口；
  // 批量勾选与恢复全局价点错都要重做一次，热区不能再缩到 44~71rpx。
  ['pages/pricing/pricing.wxss', '.card-head', '卡片折叠头：折叠后这是唯一的展开入口'],
  ['pages/pricing/pricing.wxss', '.kh-head', '勾选口径说明的展开入口'],
  ['pages/pricing/pricing.wxss', '.kh-more', '帮助中心跳转，说明里唯一的出口'],
  ['pages/pricing/pricing.wxss', '.keep-room', '空间切换：点不中就看不到别的空间的勾选'],
  ['pages/pricing/pricing.wxss', '.keep-cat', '分类筛选：实测 46rpx，连密集筛选带的下沿都不到'],
  ['pages/pricing/pricing.wxss', '.keep-act', '全选/清空/导出：批量改勾选与写文件'],
  ['pages/pricing/pricing.wxss', '.price-reset', '恢复全局价：不可逆改价'],
  ['pages/pricing/pricing.wxss', '.sb-btn', '吸底条保存：折页后系数唯一的保存入口'],
  ['pages/pricing/pricing.wxss', '.sn-a', '读取失败后的重试入口：点不开就只能退出重进'],
  ['pages/company/company.wxss', '.ct-a', '公司配置未上传的重试入口：点不开就只能等下次进页面'],
  ['pages/pricing/pricing.wxss', '.sb-item', '吸底条上的跳卡入口：点不中就只能自己翻 24 屏'],
  // 走查 #9：14 个不可逆动作（删除/清空/解绑/重置）热区不足
  ['pages/quote-tpl/quote-tpl.wxss', '.t-reset', '重置模板：点不中就回不去默认'],
  ['pages/team/team.wxss', '.link', '成员操作：删除/邀请等不可逆动作'],
  ['pages/ui-settings/ui-settings.wxss', '.card-reset', '重置卡片设置：误点代价大'],
  ['pages/sync/sync.wxss', '.unbind-btn', '解绑账号：不可逆'],
  ['pages/sync/sync.wxss', '.note-delete', '删除笔记：不可逆'],
  ['pages/quote/quote.wxss', '.wh-demo-reset', '重置演示：点不中就回不去默认'],
  ['pages/quote/quote.wxss', '.mat-reset', '重置材料：点不中就回不去默认'],
  ['pages/quote/quote.wxss', '.dg-head', '对话框弹窗：关闭入口'],
  ['pages/measure/measure.wxss', '.room-del', '删除房间：不可逆'],
  ['pages/album/album.wxss', '.search-clear', '清空搜索：误点代价大'],
  ['pages/help/help.wxss', '.search-clear', '清空搜索：误点代价大'],
  ['pages/history/history.wxss', '.search-clear', '清空搜索：误点代价大']
];

test('有后果的控件热区不得低于 ' + MIN_TAP + 'rpx（44pt）', function () {
  const dir = root();
  const thin = [];
  TAP_TARGETS.forEach(function (t) {
    const h = heightFor(dir, t[0], t[1]);
    if (h == null) { thin.push(t[0] + ' ' + t[1] + '：估不出高度，规则可能被改名或删掉了（' + t[2] + '）'); return; }
    if (h < MIN_TAP) thin.push(t[0] + ' ' + t[1] + ' ≈' + h + 'rpx（' + t[2] + '）');
  });
  assert.deepEqual(thin, [], '热区不足：\n  ' + thin.join('\n  '));
});
