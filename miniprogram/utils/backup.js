var timeUtil = require('./time.js');
var api = require('./api.js');

var APP_TAG = 'wangshifu-zxzs';
var BACKUP_VERSION = 1;

function build(projects) {
  var list = Array.isArray(projects) ? projects : [];
  return {
    app: APP_TAG,
    version: BACKUP_VERSION,
    exportedAt: new Date().toISOString(),
    count: list.length,
    projects: list
  };
}

function validate(obj) {
  if (!obj || obj.app !== APP_TAG) {
    return { ok: false, msg: '不是本小程序导出的备份文件' };
  }
  if (!Array.isArray(obj.projects)) {
    return { ok: false, msg: '备份内容不完整' };
  }
  var projects = [];
  var skipped = 0;
  obj.projects.forEach(function (p) {
    if (!p || typeof p !== 'object' || !p.pid ||
        !/^[A-Za-z0-9_-]{1,64}$/.test(String(p.pid))) {
      skipped++;
      return;
    }
    if (!Array.isArray(p.rooms)) p.rooms = [];
    projects.push(p);
  });
  if (!projects.length) return { ok: false, msg: '备份里没有可恢复的项目' };
  return { ok: true, projects: projects, skipped: skipped, version: obj.version || 0 };
}

// 按 pid 合并：本机没有则新增，已删除项目不复活，否则做字段级合并。
// 原先是「整项目覆盖」（local[i] = p），会把本机有而备份没有的照片、施工记录直接抹掉，
// 与云同步的合并策略不一致 —— 同样一份数据两种合并结果。这里统一走 api.mergeProjects。
function merge(local, incoming) {
  var index = {};
  local.forEach(function (p, i) { index[p.pid] = i; });
  var deleted = [];
  try { deleted = wx.getStorageSync('deleted-projects') || []; } catch (e) {}
  var added = 0, updated = 0, skipped = 0;

  incoming.forEach(function (p) {
    if (deleted.indexOf(p.pid) >= 0) { skipped++; return; }
    var i = index[p.pid];
    if (i === undefined) {
      local.push(p);
      index[p.pid] = local.length - 1;
      added++;
      return;
    }
    var lt = timeUtil.parseTime(local[i].updatedAt);
    var it = timeUtil.parseTime(p.updatedAt);
    if (it <= lt) { skipped++; return; }
    // 备份更新：按分区时间戳取新，照片取并集，不再整项目替换
    var merged = api.mergeProjects(local[i], p, true);
    merged.pid = local[i].pid;
    merged.updatedAt = p.updatedAt;
    local[i] = merged;
    updated++;
  });

  if (added || updated) wx.setStorageSync('project-list', local);
  return { added: added, updated: updated, skipped: skipped };
}

function stampName(prefix) {
  var d = new Date();
  function p2(n) { return n < 10 ? '0' + n : String(n); }
  return prefix + '-' + d.getFullYear() + p2(d.getMonth() + 1) + p2(d.getDate()) +
    '-' + p2(d.getHours()) + p2(d.getMinutes()) + '.json';
}

// 写入本地后调起“发送给朋友”，由用户选择发给自己或同事
function exportProjects(projects, prefix, cb) {
  var done = typeof cb === 'function' ? cb : function () { /* 调用方没传回调，结果不回收 */ };
  var fileName = stampName(prefix || '装修项目备份');
  var filePath = (wx.env.USER_DATA_PATH || '') + '/' + fileName;
  try {
    wx.getFileSystemManager().writeFile({
      filePath: filePath,
      data: JSON.stringify(build(projects)),
      encoding: 'utf8',
      success() {
        if (typeof wx.shareFileMessage !== 'function') {
          done({ ok: false, msg: '当前微信版本不支持发送文件' });
          return;
        }
        wx.shareFileMessage({
          filePath: filePath,
          fileName: fileName,
          success() { done({ ok: true, path: filePath, name: fileName }); },
          fail() { done({ ok: false, msg: '已取消发送或发送失败' }); }
        });
      },
      fail() { done({ ok: false, msg: '写入备份文件失败' }); }
    });
  } catch (e) {
    done({ ok: false, msg: '导出失败' });
  }
}

function importFromChat(cb) {
  var done = typeof cb === 'function' ? cb : function () { /* 调用方没传回调，结果不回收 */ };
  wx.chooseMessageFile({
    count: 1,
    type: 'file',
    extension: ['json'],
    success(res) {
      var f = res.tempFiles && res.tempFiles[0];
      if (!f || !f.path) { done({ ok: false, msg: '未选择文件' }); return; }
      wx.getFileSystemManager().readFile({
        filePath: f.path,
        encoding: 'utf8',
        success(r) {
          var obj = null;
          try { obj = JSON.parse(r.data); } catch (e) {}
          if (!obj) { done({ ok: false, msg: '文件不是有效的 JSON' }); return; }
          done({ ok: true, data: obj, name: f.name || '' });
        },
        fail() { done({ ok: false, msg: '读取文件失败' }); }
      });
    },
    fail() { done({ ok: false, msg: '未选择文件' }); }
  });
}

module.exports = {
  build: build,
  validate: validate,
  merge: merge,
  exportProjects: exportProjects,
  importFromChat: importFromChat
};
