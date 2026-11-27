// 云同步开关与登录令牌分离：关闭同步只停数据上传，不影响公司配置所需的登录态。
const test = require('node:test');
const assert = require('node:assert/strict');

const store = {};
global.wx = {
  getStorageSync: function (k) { return store[k] === undefined ? '' : store[k]; },
  setStorageSync: function (k, v) { store[k] = v; },
  removeStorageSync: function (k) { delete store[k]; },
  request: function () { throw new Error('不应发起网络请求'); }
};

const api = require('../miniprogram/utils/api.js');

function signIn() {
  wx.setStorageSync('sync-token', 'T'.repeat(148));
  wx.setStorageSync('sync-expire', Math.floor(Date.now() / 1000) + 3600);
  wx.removeStorageSync('sync-enabled');
  wx.removeStorageSync('sync-uid');
  wx.removeStorageSync('sync-account-switched');
  wx.removeStorageSync('sync-uid-checked');
}

// 模拟服务端登录响应；uid 省略时按老服务端处理
function loginReturns(uid) {
  wx.login = function (o) { o.success({ code: 'code-test' }); };
  wx.request = function (o) {
    o.success({
      statusCode: 200,
      data: {
        ok: 1,
        token: 'N'.repeat(148),
        expires: Math.floor(Date.now() / 1000) + 3600,
        uid: uid
      }
    });
  };
}

test('已登录但未同意时不上传，也不拉取', async function () {
  signIn();
  assert.equal(api.isBound(), true);
  assert.equal(api.isSyncOn(), false);
  const push = await api.pushAll();
  assert.equal(push.ok, false);
  assert.equal(push.error, 'sync-off');
  const pull = await api.pullMerge();
  assert.equal(pull.ok, false);
  assert.equal(pull.error, 'sync-off');
});

test('首次询问后开启同步，删除项目走云端', async function () {
  signIn();
  api.setSyncConsent('on');
  assert.equal(api.isSyncOn(), true);
  api.setSyncConsent('off');
  const del = await api.deleteProject('p-test');
  assert.equal(del.ok, true);
  assert.equal(del.skipped, true);
});

test('关闭同步保留登录令牌，重新开启无需再登录', async function () {
  signIn();
  api.setSyncConsent('on');
  api.disableSync();
  assert.equal(api.syncConsent(), 'off');
  assert.equal(api.isBound(), true, '登录态应保留');
  assert.equal(api.getToken().length, 148);
  assert.equal(api.isSyncOn(), false);
});

test('有有效令牌时开启同步不会再请求登录', async function () {
  signIn();
  const ok = await api.enableSync();
  assert.equal(ok, true);
  assert.equal(api.syncConsent(), 'on');
  assert.equal(api.isSyncOn(), true);
});

test('检测到换了微信：暂停同步并标记，等待用户确认', async function () {
  signIn();
  api.setSyncConsent('on');
  wx.setStorageSync('sync-uid', 'aaaaaaaaaaaaaaaa');
  loginReturns('bbbbbbbbbbbbbbbb');
  await api.ensureToken(true);
  assert.equal(api.accountSwitched(), true);
  assert.equal(api.syncConsent(), 'off');
  assert.equal(api.isSyncOn(), false);
});

test('同一微信重新登录不触发暂停', async function () {
  signIn();
  api.setSyncConsent('on');
  wx.setStorageSync('sync-uid', 'cccccccccccccccc');
  loginReturns('cccccccccccccccc');
  await api.ensureToken(true);
  assert.equal(api.accountSwitched(), false);
  assert.equal(api.syncConsent(), 'on');
});

test('服务端不返回 uid 时保持原有行为', async function () {
  signIn();
  api.setSyncConsent('on');
  wx.setStorageSync('sync-uid', 'dddddddddddddddd');
  loginReturns(undefined);
  await api.ensureToken(true);
  assert.equal(api.accountSwitched(), false);
  assert.equal(api.syncConsent(), 'on');
});

test('确认开启后解除换微信标记', async function () {
  signIn();
  wx.setStorageSync('sync-account-switched', 1);
  api.setSyncConsent('off');
  const ok = await api.enableSync();
  assert.equal(ok, true);
  assert.equal(api.accountSwitched(), false);
  assert.equal(api.isSyncOn(), true);
});

test('登录成功后记录身份确认时间，隔天才再次强制确认', async function () {
  signIn();
  assert.equal(api.ownerCheckDue(), true, '从未确认时应强制登录');
  loginReturns('eeeeeeeeeeeeeeee');
  await api.ensureToken(true);
  assert.equal(api.ownerCheckDue(), false);
  wx.setStorageSync('sync-uid-checked', Date.now() - 25 * 3600 * 1000);
  assert.equal(api.ownerCheckDue(), true);
});

/* ---------------- 增量推送与 24 小时全量自愈 ---------------- */
// __full 原来写成 Number(state.__full) || now，首次之后永不更新：
// 过了 24 小时每次保存都全量重推，项目一多弱网必然排队超时。

// 记录每次 push 实际发出去的 pid，并回一个成功响应
function capturePush(blocked) {
  const sent = [];
  wx.request = function (o) {
    const list = (o.data && o.data.projects) || [];
    sent.push(list.map(function (p) { return p.pid; }));
    o.success({
      statusCode: 200,
      data: { ok: 1, synced: list.length, blocked: blocked || [] }
    });
  };
  return sent;
}

function resetPush() {
  signIn();
  api.setSyncConsent('on');
  wx.removeStorageSync('push-state');
  wx.removeStorageSync('deleted-projects');
  const old = new Date(Date.now() - 60000).toISOString();
  wx.setStorageSync('project-list', [
    { pid: 'p1', name: '甲', updatedAt: old },
    { pid: 'p2', name: '乙', updatedAt: old }
  ]);
}

test('全量推送成功后刷新计时，之后只推改动，满 24 小时再全量', async function () {
  resetPush();
  const sent = capturePush();

  await api.pushAll();
  assert.deepEqual(sent[0], ['p1', 'p2'], '首次没有计时，应全量');
  const fullAt = Number(store['push-state'].__full);
  assert.ok(fullAt > 0, '全量推送后要记下计时');

  store['project-list'][0].updatedAt = new Date(Date.now() + 60000).toISOString();
  await api.pushAll();
  assert.deepEqual(sent[1], ['p1'], '计时未过期时只推改动过的项目');
  assert.equal(Number(store['push-state'].__full), fullAt, '增量推送不该重置全量计时');

  store['push-state'].__full = Date.now() - 25 * 3600 * 1000;
  await api.pushAll();
  assert.deepEqual(sent[2], ['p1', 'p2'], '超过 24 小时应重新全量');
  assert.ok(Number(store['push-state'].__full) > Date.now() - 5000,
    '全量推完必须重新计时，否则下一次保存又全量');
});

test('没有改动时不发 push 请求', async function () {
  resetPush();
  const sent = capturePush();
  await api.pushAll();
  await api.pushAll();
  assert.equal(sent.length, 1, '第二次没有改动，不该再发请求');
});

test('被内容安全拦下的项目不下已推送标记，下次仍重试', async function () {
  resetPush();
  const sent = capturePush(['p2']);
  await api.pushAll();
  assert.deepEqual(sent[0], ['p1', 'p2']);
  assert.ok(Number(store['push-state'].p1) > 0, '推成功的要记时间');
  assert.equal(store['push-state'].p2, undefined, '被拦下的不能记成已推送');

  const retry = capturePush();
  await api.pushAll();
  assert.deepEqual(retry[0], ['p2'], '被拦下的项目下次要重试');
});

test('pushedAt 报出项目最后一次成功上云的时间', async function () {
  resetPush();
  assert.equal(api.pushedAt('p1'), 0, '从没推过的项目是 0');
  assert.equal(api.pushedAt(''), 0);
  capturePush();
  await api.pushAll();
  const at = Number(store['push-state'].p1);
  assert.ok(at > 0);
  assert.equal(api.pushedAt('p1'), at);
  assert.equal(api.pushedAt('p9'), 0, '别的项目不受影响');
});

/* ---------------- 照片补传失败必须如实报出来 ---------------- */
// uploadOnce 以前对所有失败都 resolve('')：项目照样记成已推送、界面弹「同步完成」，
// 但云端缺着这几张图，业主和其他设备打开是白图。

let photoSeq = 0;

// 存储桩返回同一对象引用会让"回写云端 URL"看着通过其实没测到，这里强制深拷贝隔离
function isolateProjectList() {
  const baseGet = wx.getStorageSync;
  const baseSet = wx.setStorageSync;
  wx.getStorageSync = function (k) {
    const v = baseGet(k);
    return k === 'project-list' ? JSON.parse(JSON.stringify(v)) : v;
  };
  wx.setStorageSync = function (k, v) {
    baseSet(k, k === 'project-list' ? JSON.parse(JSON.stringify(v)) : v);
  };
  return function () {
    wx.getStorageSync = baseGet;
    wx.setStorageSync = baseSet;
  };
}

function photoSetup(count) {
  const restore = isolateProjectList();
  signIn();
  api.setSyncConsent('on');
  wx.removeStorageSync('push-state');
  wx.removeStorageSync('deleted-projects');
  const photos = [];
  for (let i = 0; i < count; i++) photos.push('wxfile://local/img-' + (photoSeq++) + '.jpg');
  wx.setStorageSync('project-list', [{
    pid: 'p1',
    name: '甲',
    updatedAt: new Date(Date.now() - 60000).toISOString(),
    rooms: [{ name: '客厅', type: '客厅', photos: photos, photoMeta: {} }],
    construction: {},
    constructionMeta: {}
  }]);
  return { photos: photos, restore: restore };
}

// status 决定这批照片这次传不传得上去，同时记下真正发出去的 payload
function stubUpload(status) {
  const sent = [];
  let payload = null;
  wx.uploadFile = function (o) {
    sent.push(o.filePath);
    if (status === 200) {
      o.success({ statusCode: 200, data: JSON.stringify({ ok: 1, url: 'https://cdn/up-' + sent.length + '.jpg' }) });
    } else {
      o.success({ statusCode: status, data: JSON.stringify({ ok: 0, msg: 'file exceeds 5MB' }) });
    }
  };
  wx.request = function (o) {
    payload = o.data;
    const list = o.data.projects || [];
    o.success({ statusCode: 200, data: { ok: 1, synced: list.length, blocked: [] } });
  };
  return { sent: sent, payload: function () { return payload; } };
}

test('照片被服务端拒了：pushAll 报出缺几张，本机路径留着下次重试', async function () {
  const s = photoSetup(2);
  const up = stubUpload(413);
  try {
    const res = await api.pushAll();
    assert.equal(res.ok, true, '项目数据本身确实推上去了');
    assert.equal(res.photoFailed, 2, '两张都没上去要如实计数');
    assert.equal(up.sent.length, 2);
    const list = wx.getStorageSync('project-list');
    assert.deepEqual(list[0].rooms[0].photos, s.photos, '本机路径必须留着，否则照片永久丢失');
  } finally {
    s.restore();
  }
});

test('本机路径绝不混进上云的 payload', async function () {
  const s = photoSetup(2);
  const up = stubUpload(413);
  try {
    await api.pushAll();
    assert.equal(JSON.stringify(up.payload()).indexOf('wxfile'), -1,
      'wxfile 路径传上去别的设备读不到');
  } finally {
    s.restore();
  }
});

test('照片全传成功：photoFailed 为 0，本机记录换成云端地址', async function () {
  const s = photoSetup(2);
  const up = stubUpload(200);
  try {
    const res = await api.pushAll();
    assert.equal(res.photoFailed, 0);
    assert.equal(up.sent.length, 2);
    const list = wx.getStorageSync('project-list');
    assert.ok(list[0].rooms[0].photos.every((p) => p.indexOf('https://') === 0),
      '成功后要回写成云端 URL，不能还留着本机路径反复重传');
  } finally {
    s.restore();
  }
});

test('一张成功一张失败只计失败的那张', async function () {
  const s = photoSetup(2);
  let n = 0;
  wx.uploadFile = function (o) {
    n++;
    if (n === 1) {
      o.success({ statusCode: 200, data: JSON.stringify({ ok: 1, url: 'https://cdn/ok.jpg' }) });
    } else {
      o.success({ statusCode: 413, data: JSON.stringify({ ok: 0, msg: 'too large' }) });
    }
  };
  wx.request = function (o) {
    const list = o.data.projects || [];
    o.success({ statusCode: 200, data: { ok: 1, synced: list.length, blocked: [] } });
  };
  try {
    const res = await api.pushAll();
    assert.equal(res.photoFailed, 1, '不能把半残报成全部到位');
    const list = wx.getStorageSync('project-list');
    const kept = list[0].rooms[0].photos;
    assert.equal(kept.filter((p) => p.indexOf('https://') === 0).length, 1);
    assert.equal(kept.filter((p) => p.indexOf('wxfile') === 0).length, 1);
  } finally {
    s.restore();
  }
});

// ===== 令牌过期不等于「用户关了同步」 =====
// 修复前同步门禁用 isSyncOn，它把「令牌还新鲜」当条件之一：令牌 30 天到期、或小程序长时间
// 开着不动，之后整个会话再也不推不拉，而且页面上一句提示都没有。
// post 本来就会在 401 时静默续期并重发同一批，门禁只需看用户同不同意。

function expiredSetup() {
  resetPush();
  wx.setStorageSync('sync-expire', Math.floor(Date.now() / 1000) - 1);
}

function reloginAs(uid) {
  wx.login = function (o) { o.success({ code: 'code-expired' }); };
  return function (o) {
    if (o.data.action !== 'login') return false;
    o.success({
      statusCode: 200,
      data: {
        ok: 1,
        token: 'N'.repeat(148),
        expires: Math.floor(Date.now() / 1000) + 3600,
        uid: uid
      }
    });
    return true;
  };
}

test('令牌过期后照样同步：先撞 401，再静默续期把同一批补发', async function () {
  expiredSetup();
  const actions = [];
  let pushes = 0;
  const relogin = reloginAs('');
  wx.request = function (o) {
    if (relogin(o)) { actions.push('login'); return; }
    actions.push(o.data.action);
    pushes++;
    if (pushes === 1) {
      o.success({ statusCode: 401, data: { ok: 0, msg: 'token expired' } });
      return;
    }
    o.success({ statusCode: 200, data: { ok: 1, synced: 2, blocked: [] } });
  };

  assert.equal(api.isBound(), false, '前置：过期令牌按 isBound 判为未登录');
  assert.equal(api.isSyncOn(), false, '前置：这正是修复前彻底停同步的原因');
  assert.equal(api.syncWanted(), true, '用户同意过就该继续同步');

  const res = await api.pushAll();
  assert.equal(res.ok, true, '令牌过期不该让同步失败');
  assert.equal(res.synced, 2);
  assert.deepEqual(actions, ['push', 'login', 'push'], '撞 401 后要自动续期并补发同一批');
  assert.ok(api.pushedAt('p1') > 0, '补发成功要记已推送，否则下次保存又全量重推');
});

test('令牌过期后拉取也一样照跑', async function () {
  expiredSetup();
  let pulls = 0;
  const relogin = reloginAs('');
  wx.request = function (o) {
    if (relogin(o)) return;
    pulls++;
    if (pulls === 1) {
      o.success({ statusCode: 401, data: { ok: 0 } });
      return;
    }
    o.success({
      statusCode: 200,
      data: { ok: 1, projects: [{ pid: 'p9', name: '另一台设备上的项目' }] }
    });
  };
  const res = await api.pullMerge();
  assert.equal(res.ok, true);
  assert.equal(res.added, 1, '续期后要真的把云端项目合回本机');
  assert.equal(pulls, 2);
});

test('挡数据的是同意不是令牌：关着同步一个请求都不发', async function () {
  expiredSetup();
  api.setSyncConsent('off');
  let calls = 0;
  wx.login = function () { calls++; };
  wx.request = function () { calls++; };
  wx.uploadFile = function () { calls++; };
  try {
    const push = await api.pushAll();
    assert.equal(push.error, 'sync-off');
    const pull = await api.pullMerge();
    assert.equal(pull.error, 'sync-off');
    const del = await api.deleteProject('p1');
    assert.equal(del.ok, true, '没同意时删除只记墓碑，等开启后再补删');
    assert.equal(del.skipped, true);
    assert.equal(calls, 0, '用户没同意就不该联网，也不该悄悄替他登录');
  } finally {
    wx.removeStorageSync('deleted-projects');
    delete wx.uploadFile;
  }
});

test('重登发现换了微信：在飞的 push 不补发，本机项目不会推给新账号', async function () {
  expiredSetup();
  wx.setStorageSync('sync-uid', 'aaaaaaaaaaaaaaaa');
  const actions = [];
  const relogin = reloginAs('bbbbbbbbbbbbbbbb');
  wx.request = function (o) {
    if (relogin(o)) { actions.push('login'); return; }
    actions.push(o.data.action);
    o.success({ statusCode: 401, data: { ok: 0, msg: 'token expired' } });
  };
  const err = await api.pushAll().then(function () { return null; }, function (e) { return e; });
  assert.equal(api.accountSwitched(), true, '登录时发现这台手机换了微信');
  assert.equal(api.syncConsent(), 'off', '同步要自动暂停');
  assert.deepEqual(actions, ['push', 'login'], '绝不能把上一位的项目补发给当前账号');
  assert.equal(err.code, 'account-switched');
  assert.match(err.message, /云同步已暂停/);

  const again = await api.pushAll();
  assert.equal(again.error, 'sync-off', '之后每次同步都挡在同意这一步，不再联网');
});

// ===== 分片上推：整包撞 413 会永久卡死 =====
// 服务端请求体 12MB、单次 500 项、事务内累计编码 10MB。整包一推攒多了必然越线，
// 而每次重推发的还是同一个整包：已推送标记打不上、全量计时回不去增量，等于永久堵死。

function bigSetup(count, kb) {
  resetPush();
  const old = new Date(Date.now() - 60000).toISOString();
  const pad = 'x'.repeat(kb * 1024);
  const list = [];
  for (let i = 1; i <= count; i++) {
    list.push({ pid: 'p' + i, name: '项目' + i, updatedAt: old, note: pad });
  }
  wx.setStorageSync('project-list', list);
}

// 只认 push 动作，别的动作直接报错，免得测试里悄悄混进登录请求却没发现
function chunkResponder(onPush) {
  const sent = [];
  wx.request = function (o) {
    if (o.data.action !== 'push') {
      o.success({ statusCode: 400, data: { ok: 0, msg: 'unexpected ' + o.data.action } });
      return;
    }
    const ids = (o.data.projects || []).map(function (p) { return p.pid; });
    sent.push(ids);
    onPush(o, ids);
  };
  return sent;
}

function okPush(o, ids) {
  o.success({ statusCode: 200, data: { ok: 1, synced: ids.length, blocked: [] } });
}

function tooLargePush(o) {
  o.success({ statusCode: 413, data: { ok: 0, msg: 'projects too large' } });
}

test('项目攒多了整包会超体积：按字节切成多片逐片推', async function () {
  bigSetup(4, 700);
  const sent = chunkResponder(okPush);
  const res = await api.pushAll();
  assert.equal(res.ok, true);
  assert.equal(res.synced, 4);
  assert.ok(sent.length >= 2, '应该切成两片以上，实际 ' + sent.length + ' 片');
  assert.deepEqual([].concat(...sent), ['p1', 'p2', 'p3', 'p4'], '分片不能漏项目');
  ['p1', 'p2', 'p3', 'p4'].forEach(function (pid) {
    assert.ok(api.pushedAt(pid) > 0, pid + ' 要按片各自记上已推送');
  });
});

test('一片撞回 413：拆成单发，超标的报出来，其余照常上云', async function () {
  bigSetup(4, 700);
  const sent = chunkResponder(function (o, ids) {
    if (ids.indexOf('p2') >= 0) { tooLargePush(o); return; }
    okPush(o, ids);
  });
  const res = await api.pushAll();
  assert.equal(res.ok, true, '只有一个项目没上去，不该把整次同步报成失败');
  assert.deepEqual(res.tooLarge, ['p2'], '要如实报出是哪个项目超标');
  assert.deepEqual(sent, [['p1', 'p2'], ['p1'], ['p2'], ['p3', 'p4']], '撞线那片要拆单发，别丢同片其他项目');
  assert.equal(res.synced, 3);
  ['p1', 'p3', 'p4'].forEach(function (pid) { assert.ok(api.pushedAt(pid) > 0, pid + ' 该记已推送'); });
  assert.equal(api.pushedAt('p2'), 0, '没推上去的不能记已推送');

  const next = chunkResponder(okPush);
  await api.pushAll();
  assert.deepEqual(next[0], ['p2'], '其余项目推成功了就得回到增量，只补那个超标的');
});

test('分片中途断网：成功那片的标记留着，剩下的不再发，整次报失败', async function () {
  bigSetup(4, 700);
  let n = 0;
  const sent = chunkResponder(function (o, ids) {
    n++;
    if (n === 1) { okPush(o, ids); return; }
    o.fail({ errMsg: 'request:fail timeout' });
  });
  const err = await api.pushAll().then(function () { return null; }, function (e) { return e; });
  assert.equal(err.code, 'network');
  assert.equal(sent.length, 2, '断网后不该把剩下的片继续发');
  assert.ok(api.pushedAt('p1') > 0, '第一片确实推成功了，要记住');
  assert.equal(api.pushedAt('p3'), 0, '没发出去的片不能记已推送');

  const next = chunkResponder(okPush);
  await api.pushAll();
  assert.deepEqual(next[0], ['p3', 'p4'], '断在半路的下一片下次要补上，不能被当成已经同步');
});

test('令牌被清了：先补一次登录再传照片，不该虚报缺图', async function () {
  const s = photoSetup(1);
  wx.removeStorageSync('sync-token');
  wx.removeStorageSync('sync-expire');
  const usedTokens = [];
  wx.login = function (o) { o.success({ code: 'code-renew' }); };
  wx.uploadFile = function (o) {
    usedTokens.push(o.formData.token);
    if (o.formData.token !== 'N'.repeat(148)) {
      o.success({ statusCode: 401, data: '{}' });
      return;
    }
    o.success({ statusCode: 200, data: JSON.stringify({ ok: 1, url: 'https://cdn/renewed.jpg' }) });
  };
  wx.request = function (o) {
    if (o.data.action === 'login') {
      o.success({
        statusCode: 200,
        data: { ok: 1, token: 'N'.repeat(148), expires: Math.floor(Date.now() / 1000) + 3600 }
      });
      return;
    }
    const list = o.data.projects || [];
    o.success({ statusCode: 200, data: { ok: 1, synced: list.length, blocked: [] } });
  };
  try {
    const res = await api.pushAll();
    assert.equal(res.photoFailed, 0, '能补上登录就不该报"照片缺 N 张"');
    assert.deepEqual(usedTokens, ['N'.repeat(148)], '补登录后再用新令牌传这张');
    const list = wx.getStorageSync('project-list');
    assert.equal(list[0].rooms[0].photos[0], 'https://cdn/renewed.jpg');
  } finally {
    s.restore();
    delete wx.uploadFile;
  }
});
