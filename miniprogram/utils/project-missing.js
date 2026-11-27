// 带 pid 进来、那个项目却已经不在本机列表里（被删了、换设备还没同步、链接过期）时的统一兜底。
// 报价 / 材料 / 量房 / 工地四页共用：找不到项目就只渲染提示，不打开业务表单。
// 不这么做的话用户对着空壳页敲字，脏 pid 还会跟着往下一步走——
// 覆盖掉全局单槽的量房草稿、给根本不存在的项目申请 90 天分享令牌。
var TEXT = '项目不存在或已删除；如在其他设备创建，请先登录并同步。';

// 返回 true = 已进入兜底态，调用方必须立刻 return，别再跑本页初始化。
// freshLabel 非空时兜底页多一个「按新客户重新…」入口：报价/材料/量房能当独立工具用，工地页没有这种形态。
function check(page, opt, freshLabel) {
  var pid = (opt && opt.pid) || '';
  if (!pid) return false;
  if (getApp().getProject(pid)) return false;
  page.setData({ pid: '', notFound: true, nfPid: pid, nfText: TEXT, nfFresh: freshLabel || '' });
  return true;
}

// 「按新客户重新填」：丢掉脏 pid，按本页的独立/新建形态重新走一遍入口。
function freshStart(page) {
  page.setData({ notFound: false });
  if (typeof page.onLoad === 'function') page.onLoad({});
}

// 分享链接直接落地时没有上一页可回，退回首页而不是让按钮失灵。
function back() {
  wx.navigateBack({ fail: function () { wx.reLaunch({ url: '/pages/index/index' }); } });
}

module.exports = { TEXT: TEXT, check: check, freshStart: freshStart, back: back };
