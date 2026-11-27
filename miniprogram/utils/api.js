// 云端同步：微信登录后按 openid 跨设备同步；未登录时全部数据仅保存在本机。
// 所有写操作使用服务端签发的令牌，client_id 不能单独作为身份。

var BASE = 'https://app.mqs.net/api.php';
var UPLOAD_URL = 'https://app.mqs.net/upload.php';
var timeUtil = require('./time.js');
var TOKEN_KEY = 'sync-token';
var EXPIRE_KEY = 'sync-expire';
// 云同步同意状态：'' 未询问 / 'on' 已开启 / 'off' 已关闭。
// 与登录令牌分开：关闭同步后仍保留登录，公司配置与云端报价继续可用。
var SYNC_KEY = 'sync-enabled';
// 用户是否在开关上做过显式选择。老版本把「登录过」当「同意过」，
// 光看 SYNC_KEY 分不清是被误开的还是真开过的，所以单独落一个标记。
var SYNC_ANSWERED_KEY = 'sync-consent-answered';
// 上次登录者标识（服务端由 openid 派生）与"换过微信"标记
var UID_KEY = 'sync-uid';
var SWITCH_KEY = 'sync-account-switched';
var CHECK_KEY = 'sync-uid-checked';
// 令牌最长 30 天，但换号要尽早发现：每天首启强制重新登录确认一次身份。
var CHECK_INTERVAL = 24 * 3600 * 1000;

function clientId() {
  var id = wx.getStorageSync('client_id');
  if (!id) {
    id = 'C' + Date.now().toString(36) + Math.floor(Math.random() * 100000);
    wx.setStorageSync('client_id', id);
  }
  return id;
}

function getToken() {
  return wx.getStorageSync(TOKEN_KEY) || '';
}

function clearToken() {
  wx.removeStorageSync(TOKEN_KEY);
  wx.removeStorageSync(EXPIRE_KEY);
}

function isBound() {
  var token = getToken();
  if (!token) return false;
  var exp = Number(wx.getStorageSync(EXPIRE_KEY) || 0);
  if (exp && exp <= Math.floor(Date.now() / 1000) + 30) return false;
  return true;
}

function syncConsent() {
  try {
    var v = wx.getStorageSync(SYNC_KEY);
    return v === 'on' || v === 'off' ? v : '';
  } catch (e) { return ''; }
}

function setSyncConsent(v) {
  try {
    wx.setStorageSync(SYNC_KEY, v === 'on' ? 'on' : 'off');
    wx.setStorageSync(SYNC_ANSWERED_KEY, 1);
  } catch (e) {}
}

// 同意状态是 'on' 却没见过这个标记，说明是被老版本的误判翻上去的，
// 需要退回「未询问」重新征求同意。
function syncConsentAnswered() {
  try { return !!wx.getStorageSync(SYNC_ANSWERED_KEY); } catch (e) { return false; }
}

function clearSyncConsent() {
  try {
    wx.removeStorageSync(SYNC_KEY);
    wx.removeStorageSync(SYNC_ANSWERED_KEY);
  } catch (e) {}
}

// 升级自愈：老版本拿 sync_type 当同意标记，而静默登录每次成功都会写它，
// 「登录过」于是被误判成「同意过」，第二次冷启动就把客户资料推上了云。
// 没落过显式标记的 'on' 一律退回「未询问」，重新征求同意。
function healLegacySyncConsent() {
  try {
    wx.removeStorageSync('sync_type');
    wx.removeStorageSync('sync_account');
  } catch (e) {}
  if (syncConsent() === 'on' && !syncConsentAnswered()) clearSyncConsent();
}

// 只有登录有效且用户同意，才上传/拉取项目数据
function isSyncOn() {
  return isBound() && syncConsent() === 'on';
}

// 用户是否要求同步——只看同意状态，不看令牌新鲜度。
// 令牌过期不等于用户关了同步：拿这个当门禁，post 的 401 自动重登才有机会跑起来，
// 否则一次长会话里令牌一过期就永远不再同步，且全程零提示。
// 换微信的保护不在这里，走的是 trackOwner 把 consent 置 off。
function syncWanted() {
  return syncConsent() === 'on';
}

function syncUid() {
  try { return wx.getStorageSync(UID_KEY) || ''; } catch (e) { return ''; }
}

// 当前微信与上次登录的不是同一个。检测到后自动暂停同步，避免把上一位的
// 项目推到当前账号；用户在云同步页确认后重新开启即可解除。
function accountSwitched() {
  try { return !!wx.getStorageSync(SWITCH_KEY); } catch (e) { return false; }
}

function clearAccountSwitched() {
  try { wx.removeStorageSync(SWITCH_KEY); } catch (e) {}
}

// 距上次身份确认超过一天（或从未确认）时应强制登录一次
function ownerCheckDue() {
  var t = Number(wx.getStorageSync(CHECK_KEY) || 0);
  return !t || Date.now() - t > CHECK_INTERVAL;
}

// 登录响应里带 uid 才做归属判断；老服务端不返回时保持原有行为。
function trackOwner(uid) {
  var next = uid ? String(uid) : '';
  if (!next) return;
  var prev = syncUid();
  if (prev && prev !== next) {
    setSyncConsent('off');
    wx.setStorageSync(SWITCH_KEY, 1);
  }
  wx.setStorageSync(UID_KEY, next);
}

function getAccount() {
  var bound = isBound();
  return {
    type: bound ? 'openid' : '',
    account: bound ? '微信用户' : ''
  };
}

function makeError(code, message) {
  return { code: code || 'error', message: message || 'request failed' };
}

var loginPromise = null;

// 微信登录换令牌；并发调用复用同一个 Promise。
function ensureToken(force) {
  var token = getToken();
  var exp = Number(wx.getStorageSync(EXPIRE_KEY) || 0);
  if (!force && token && (!exp || exp > Math.floor(Date.now() / 1000) + 60)) {
    return Promise.resolve(token);
  }
  if (loginPromise) return loginPromise;

  loginPromise = new Promise(function (resolve, reject) {
    wx.login({
      success(res) {
        if (!res.code) {
          reject(makeError('wx-login', '微信登录失败'));
          return;
        }
        wx.request({
          url: BASE,
          method: 'POST',
          data: { action: 'login', client_id: clientId(), code: res.code },
          header: { 'content-type': 'application/json' },
          timeout: 15000,
          success(r) {
            if (r.statusCode === 200 && r.data && r.data.ok && r.data.token) {
              wx.setStorageSync(TOKEN_KEY, r.data.token);
              wx.setStorageSync(EXPIRE_KEY, r.data.expires || 0);
              trackOwner(r.data.uid);
              wx.setStorageSync(CHECK_KEY, Date.now());
              resolve(r.data.token);
            } else {
              reject(makeError('login-failed', (r.data && r.data.msg) || '登录失败'));
            }
          },
          fail() { reject(makeError('network', '网络不可用')); }
        });
      },
      fail() { reject(makeError('wx-login', '微信登录失败')); }
    });
  }).then(function (t) {
    loginPromise = null;
    return t;
  }, function (e) {
    loginPromise = null;
    throw e;
  });
  return loginPromise;
}

// 登录并标记同意云同步；登录失败不改变原有同意状态。
function enableSync() {
  return ensureToken(false).then(function () {
    setSyncConsent('on');
    clearAccountSwitched();
    return true;
  }, function () { return false; });
}

// 只关闭项目数据同步，保留登录令牌（公司配置、云端报价仍可用）。
// 不清 push-state：云端数据还在，重新开启后只需推增量改动。
function disableSync() {
  setSyncConsent('off');
}

// 协议版本：服务端可据此判断客户端新旧行为，后续改数据结构时不必一刀切
var API_VERSION = 1;

// 统一 POST：自动带令牌；401 时重新登录并重试一次。
function post(body, retried) {
  return new Promise(function (resolve, reject) {
    var token = getToken();
    var payload = { v: API_VERSION };
    Object.keys(body).forEach(function (k) { payload[k] = body[k]; });

    if (body.action !== 'login') {
      if (!token) {
        ensureToken(false).then(function () {
          retryPost(body, true).then(resolve, reject);
        }, function (e) { reject(e); });
        return;
      }
      payload.token = token;
    }

    wx.request({
      url: BASE,
      method: 'POST',
      data: payload,
      header: { 'content-type': 'application/json' },
      timeout: 20000,
      success(res) {
        if (res.statusCode === 200 && res.data && res.data.ok) {
          resolve(res.data);
          return;
        }
        if (res.statusCode === 401 && body.action !== 'login' && !retried) {
          clearToken();
          ensureToken(true).then(function () {
            retryPost(body, true).then(resolve, reject);
          }, function () {
            reject(makeError('unauthorized', '登录已失效'));
          });
          return;
        }
        reject(makeError(
          'http-' + res.statusCode,
          (res.data && res.data.msg) || '服务器返回异常'
        ));
      },
      fail() { reject(makeError('network', '网络不可用')); }
    });
  });
}

// 重新登录之后，这次请求还该不该补发。
// 同步门禁改用 syncWanted 后，令牌过期时 push 会照常发出并撞上 401，重登可能落到另一个
// 微信身份上：push 会把上一位的项目推给当前账号，pull 会把当前账号的项目混进本机。
// 换微信的完整保护在 trackOwner（consent 置 off + 标记），这里只堵"请求已经在飞"的窗口。
// 其余动作读写的是配置，拦了会连累正常功能，不在此列。
function retryPost(body, retried) {
  if (accountSwitched() && (body.action === 'push' || body.action === 'pull')) {
    return Promise.reject(makeError('account-switched', '微信账号已更换，云同步已暂停'));
  }
  return post(body, retried);
}

// 只有 https:// 才是云端可访问地址；模拟器的 http://usr 等仍是本地文件。
function isHttpPath(p) {
  return typeof p === 'string' && p.indexOf('https://') === 0;
}

function isLocalPath(p) {
  return typeof p === 'string' && p !== '' && p.indexOf('https://') !== 0;
}

// 本地照片先补传；失败则保留本机路径，等下次同步再试。
function uploadPendingPhotos(projects) {
  var tasks = [];
  projects.forEach(function (p) {
    (p.rooms || []).forEach(function (r) {
      (r.photos || []).forEach(function (path, i) {
        if (isLocalPath(path)) tasks.push({ arr: r.photos, i: i, pid: p.pid, node: 'measure' });
      });
    });
    var cons = p.construction || {};
    Object.keys(cons).forEach(function (k) {
      var arr = cons[k];
      if (!Array.isArray(arr)) return;
      arr.forEach(function (path, i) {
        if (isLocalPath(path)) tasks.push({ arr: arr, i: i, pid: p.pid, node: k });
      });
    });
  });
  if (!tasks.length) {
    return Promise.resolve({ projects: wx.getStorageSync('project-list') || projects, failed: 0 });
  }

  var photoUtil = require('./photo.js');
  var replacements = [];
  var failed = 0;
  var next = 0;
  function worker() {
    if (next >= tasks.length) return Promise.resolve();
    var t = tasks[next++];
    var localPath = t.arr[t.i];
    return uploadPhoto(localPath, t.pid, t.node).then(function (url) {
      if (url) {
        t.arr[t.i] = url;
        replacements.push({ pid: t.pid, oldPath: localPath, url: url });
        // 不再 unlink 本地文件：离线时照片要能读本地副本，否则现场打开全是白图
      } else {
        // 空 URL＝这张没上去（超 5MB、扩展名不符、配额满、网络失败、超时都走这里）。
        // 本机路径原样留着下次重推，但必须让调用方知道云端此刻是缺图的。
        failed++;
      }
      return worker();
    });
  }

  return Promise.all([worker(), worker(), worker()]).then(function () {
    // 回写最新存储，避免覆盖同步期间页面刚保存的其他字段
    if (replacements.length) {
      var latest = wx.getStorageSync('project-list') || [];
      var touched = {};
      latest.forEach(function (p) {
        var hit = false;
        function swap(arr, meta) {
          if (!Array.isArray(arr)) return;
          arr.forEach(function (ph, i) {
            replacements.forEach(function (rep) {
              if (rep.pid === p.pid && ph === rep.oldPath) {
                arr[i] = rep.url;
                hit = true;
                if (meta && meta[rep.oldPath]) {
                  meta[rep.url] = meta[rep.oldPath];
                  delete meta[rep.oldPath];
                }
                if (meta) {
                  // 记住本地副本路径，离线时改读本地文件
                  photoUtil.keepLocalCopy(meta, rep.url, rep.oldPath);
                }
              }
            });
          });
        }
        (p.rooms || []).forEach(function (r) { swap(r.photos, r.photoMeta); });
        Object.keys(p.construction || {}).forEach(function (k) {
          var meta = p.constructionMeta && p.constructionMeta[k];
          swap(p.construction[k], meta);
        });
        if (hit) {
          p.updatedAt = new Date().toISOString();
          touched[p.pid] = true;
        }
      });
      if (Object.keys(touched).length) wx.setStorageSync('project-list', latest);
      return { projects: latest, failed: failed };
    }
    return { projects: wx.getStorageSync('project-list') || projects, failed: failed };
  });
}

// 只保留仍在上云数组里的元数据键，避免把本地路径带到云端
function pruneMeta(meta, allowed) {
  if (!meta || typeof meta !== 'object') return meta;
  var out = {};
  allowed.forEach(function (k) {
    if (meta[k]) out[k] = require('./photo.js').stripLocalOne(meta[k]);
  });
  return out;
}

// 云端只接收可访问的 URL，避免把 wxfile:// 本地路径同步给其他设备
function forCloud(projects) {
  return projects.map(function (p) {
    var c = JSON.parse(JSON.stringify(p));
    (c.rooms || []).forEach(function (r) {
      if (Array.isArray(r.photos)) {
        r.photos = r.photos.filter(isHttpPath);
        if (r.photoMeta) r.photoMeta = pruneMeta(r.photoMeta, r.photos);
      }
    });
    Object.keys(c.construction || {}).forEach(function (k) {
      if (Array.isArray(c.construction[k])) {
        c.construction[k] = c.construction[k].filter(isHttpPath);
        if (c.constructionMeta && c.constructionMeta[k]) {
          c.constructionMeta[k] = pruneMeta(c.constructionMeta[k], c.construction[k]);
        }
      }
    });
    return c;
  });
}

// 公开只读请求：业主查看分享链接时无需登录，不携带任何身份令牌。
function postPublic(body) {
  return new Promise(function (resolve, reject) {
    wx.request({
      url: BASE,
      method: 'POST',
      data: body,
      header: { 'content-type': 'application/json' },
      timeout: 15000,
      success(res) {
        if (res.statusCode === 200 && res.data && res.data.ok) {
          resolve(res.data);
          return;
        }
        reject(makeError(
          'share-' + res.statusCode,
          (res.data && res.data.msg) || '分享链接不可用'
        ));
      },
      fail() { reject(makeError('network', '网络不可用')); }
    });
  });
}

// 生成工地分享令牌：需要已开启云同步且项目已上云。
function createShare(pid) {
  if (!pid) return Promise.reject(makeError('pid-required', '缺少项目'));
  if (!isBound()) return Promise.reject(makeError('not-bound', '请先开启云同步'));
  return post({ action: 'share_project', pid: pid }).then(function (res) {
    if (!res.share) throw makeError('share-failed', '分享链接生成失败');
    return { share: res.share, expires: res.expires || 0 };
  });
}

function getSharedProject(share) {
  if (!share) return Promise.reject(makeError('share-required', '分享链接不完整'));
  return postPublic({ action: 'get_share', share: share }).then(function (res) {
    if (!res.project) throw makeError('share-empty', '分享内容为空');
    return res.project;
  });
}

// 撤销该项目已发出的全部分享链接；之后重新分享会生成新链接。
function revokeShare(pid) {
  if (!pid) return Promise.reject(makeError('pid-required', '缺少项目'));
  if (!isBound()) return Promise.reject(makeError('not-bound', '请先开启云同步'));
  return post({ action: 'revoke_share', pid: pid });
}

// 业主对方案表态：确认报价 / 提出疑问。
// 免登录，凭分享令牌提交（令牌里带 openid + pid，伪造不出来）。
function submitFeedback(share, kind, text) {
  if (!share) return Promise.reject(makeError('share-required', '分享链接不完整'));
  if (kind !== 'confirm' && kind !== 'question') {
    return Promise.reject(makeError('kind-invalid', '反馈类型不正确'));
  }
  return postPublic({
    action: 'submit_feedback',
    share: share,
    kind: kind,
    text: text || ''
  }).then(function (res) {
    return { ok: true, id: res.id || 0 };
  });
}

// 师傅拉取业主反馈：给 pid 查单个项目，不给则查最近 100 条
function listFeedback(pid) {
  if (!isBound()) return Promise.resolve({ list: [] });
  return post({ action: 'list_feedback', pid: pid || '' }).then(function (res) {
    return { list: Array.isArray(res.list) ? res.list : [] };
  });
}

// 师傅标记已读：按 pid 把该项目的反馈全部标为已读
function readFeedback(pid) {
  if (!pid || !isBound()) return Promise.resolve({ updated: 0 });
  return post({ action: 'read_feedback', pid: pid }).then(function (res) {
    return { updated: res.updated || 0 };
  }, function () {
    return { updated: 0 };
  });
}

// 保存项目和手动同步可能同时触发：串行执行，避免旧数据后到覆盖新数据。
var syncChain = Promise.resolve();
function enqueueSync(task) {
  var p = syncChain.then(task, task);
  // 链条自身不能断：前一条失败也要继续跑后面的同步任务
  syncChain = p.then(function () { /* 吞掉失败，避免未捕获 rejection */ }, function () { /* 同上 */ });
  return p;
}

// 上推全部项目。未开启云同步时不做任何网络请求。
function pushAll() {
  return enqueueSync(doPushAll);
}

// 增量上推：原来每次保存都把全部项目重传一遍，项目多了弱网下必然排队超时。
// 按 pid 记下「上次成功推上去的时间」，只推之后改过的；每 24 小时强制全量一次，
// 这样服务端数据被清、或换了新设备，也能在一天内自愈。
var FULL_PUSH_INTERVAL = 24 * 3600 * 1000;

function readPushState() {
  try { return wx.getStorageSync('push-state') || {}; } catch (e) { return {}; }
}

function fullPushDue() {
  return Date.now() - (Number(readPushState().__full) || 0) > FULL_PUSH_INTERVAL;
}

// 某个项目最后一次成功推上云端的时间，0 表示从没推上去过。
// 师傅预览业主视图时靠它判断「业主看到的是不是本机这一版」。
function pushedAt(pid) {
  if (!pid) return 0;
  return Number(readPushState()[pid]) || 0;
}

function pickPending(projects) {
  if (fullPushDue()) return projects.slice();
  var state = readPushState();
  return projects.filter(function (p) {
    var t = timeUtil.parseTime(p.updatedAt);
    return t > (Number(state[p.pid]) || 0);
  });
}

function markPushed(projects, full) {
  var state = readPushState();
  var now = Date.now();
  (projects || []).forEach(function (p) {
    if (p && p.pid) state[p.pid] = now;
  });
  // 只有全量推成功才重置计时。原来写 Number(state.__full) || now，
  // 首次之后永不更新，过了 24 小时就变成每次保存都全量重推。
  if (full || !state.__full) state.__full = now;
  try { wx.setStorageSync('push-state', state); } catch (e) {}
}

// 服务端有三道体积闸：请求体 12MB、单次最多 500 个项目、事务内累计编码 10MB。
// 整包一推，项目攒多了必然撞 413——而且每次重推发的还是同一个整包，已推送标记打不上、
// 全量计时也回不去增量，等于永久卡死。按字节装箱分片，哪片成功就单独记哪片。
var PUSH_BATCH_BYTES = 2 * 1024 * 1024;
var PUSH_BATCH_ITEMS = 100;

// 小程序里没有 TextEncoder/Buffer，中文在 JSON 里占三个字节，按字符数估会小三倍。
function utf8Bytes(str) {
  var n = 0;
  for (var i = 0; i < str.length; i++) {
    var c = str.charCodeAt(i);
    if (c < 0x80) n += 1;
    else if (c < 0x800) n += 2;
    else if (c >= 0xD800 && c <= 0xDBFF) { n += 4; i++; }
    else n += 3;
  }
  return n;
}

function cloudBytes(item) {
  try { return utf8Bytes(JSON.stringify(item)); } catch (e) { return PUSH_BATCH_BYTES; }
}

function packChunks(items) {
  var chunks = [];
  var cur = [];
  var bytes = 0;
  items.forEach(function (item) {
    var size = cloudBytes(item);
    if (cur.length && (bytes + size > PUSH_BATCH_BYTES || cur.length >= PUSH_BATCH_ITEMS)) {
      chunks.push(cur);
      cur = [];
      bytes = 0;
    }
    cur.push(item);
    bytes += size;
  });
  if (cur.length) chunks.push(cur);
  return chunks;
}

// 一片撞回 413 就把这片拆成单发：谁真的超标单独报出来，别让它堵死整库同步。
function pushChunk(chunk) {
  return post({ action: 'push', client_id: clientId(), projects: chunk }).then(function (res) {
    // 被内容安全拦下的项目不下"已推送"标记，下次还会重试
    var blocked = Array.isArray(res.blocked) ? res.blocked : [];
    markPushed(chunk.filter(function (p) { return blocked.indexOf(p.pid) < 0; }));
    return { synced: res.synced || 0, blocked: blocked, tooLarge: [] };
  }, function (e) {
    if (!e || e.code !== 'http-413') throw e;
    if (chunk.length > 1) {
      return chunk.reduce(function (chain, item) {
        return chain.then(function (acc) {
          return pushChunk([item]).then(function (r) {
            acc.synced += r.synced;
            acc.blocked = acc.blocked.concat(r.blocked);
            acc.tooLarge = acc.tooLarge.concat(r.tooLarge);
            return acc;
          });
        });
      }, Promise.resolve({ synced: 0, blocked: [], tooLarge: [] }));
    }
    return { synced: 0, blocked: [], tooLarge: [chunk[0].pid] };
  });
}

function pushChunks(chunks, full, i, acc) {
  i = i || 0;
  acc = acc || { synced: 0, blocked: [], tooLarge: [] };
  if (i >= chunks.length) {
    // 每一片都拿到了响应才重置全量计时；中途抛错（断网、鉴权失败）留给下次重试
    if (full) markPushed([], true);
    return Promise.resolve(acc);
  }
  return pushChunk(chunks[i]).then(function (r) {
    acc.synced += r.synced;
    acc.blocked = acc.blocked.concat(r.blocked);
    acc.tooLarge = acc.tooLarge.concat(r.tooLarge);
    return pushChunks(chunks, full, i + 1, acc);
  });
}

function doPushAll() {
  if (!syncWanted()) {
    return Promise.resolve({ ok: false, error: 'sync-off' });
  }
  var projects = wx.getStorageSync('project-list') || [];
  if (!projects.length) {
    return flushDeleted().then(function () {
      return { ok: true, synced: 0, blocked: [] };
    });
  }
  // 没有改动的项目也要补传照片（上次可能没传成功）
  return flushDeleted().then(function () {
    return uploadPendingPhotos(projects);
  }).then(function (up) {
    var photoFailed = (up && up.failed) || 0;
    var latest = wx.getStorageSync('project-list') || projects;
    var full = fullPushDue();
    var fresh = pickPending(latest);
    if (!fresh.length) return { ok: true, synced: 0, blocked: [], photoFailed: photoFailed, tooLarge: [] };
    return pushChunks(packChunks(forCloud(fresh)), full).then(function (agg) {
      return {
        ok: true,
        synced: agg.synced,
        blocked: agg.blocked,
        photoFailed: photoFailed,
        tooLarge: agg.tooLarge
      };
    });
  }, function (e) {
    return { ok: false, error: e.code, message: e.message };
  });
}

function parseServerTime(v) {
  return timeUtil.parseTime(v);
}

function mergePhotoMap(localConstruction, cloudConstruction) {
  var out = {};
  var lc = localConstruction || {};
  var cc = cloudConstruction || {};
  Object.keys(lc).forEach(function (k) {
    out[k] = Array.isArray(lc[k]) ? lc[k].slice() : [];
  });
  Object.keys(cc).forEach(function (k) {
    var arr = Array.isArray(cc[k]) ? cc[k] : [];
    if (!out[k]) { out[k] = arr.slice(); return; }
    arr.forEach(function (ph) {
      if (out[k].indexOf(ph) < 0) out[k].push(ph);
    });
  });
  return out;
}

function cloneValue(v) {
  return v == null ? v : JSON.parse(JSON.stringify(v));
}

function cloneRoom(r) {
  var o = {};
  Object.keys(r || {}).forEach(function (k) {
    o[k] = cloneValue(r[k]);
  });
  return o;
}

function mergePhotoMeta(target, other) {
  if (!other || !other.photoMeta) return;
  if (!target.photoMeta) target.photoMeta = {};
  Object.keys(other.photoMeta).forEach(function (k) {
    if (!target.photoMeta[k]) target.photoMeta[k] = cloneValue(other.photoMeta[k]);
  });
}

function roomKey(r, i) {
  return (r && r.id != null) ? 'r' + r.id : 'p' + i;
}

function roomTime(r) {
  var t = Number(r && r.updatedAt);
  return isFinite(t) && t > 0 ? t : 0;
}

function mergeTombstones(a, b) {
  var out = {};
  [a, b].forEach(function (m) {
    Object.keys(m || {}).forEach(function (raw) {
      // 墓碑按房间 id 记录，兼容旧版的纯数字键与合并后的 r+id 键
      var k = String(raw).replace(/^r/, '');
      var t = Number(m[raw]) || 0;
      if (!out[k] || t > out[k]) out[k] = t;
    });
  });
  return out;
}

function mergePhotoList(base, other) {
  var out = Array.isArray(base) ? base.slice() : [];
  (other || []).forEach(function (ph) {
    if (out.indexOf(ph) < 0) out.push(ph);
  });
  return out;
}

function preferRoom(baseRoom, otherRoom) {
  var out = cloneRoom(baseRoom);
  out.photos = mergePhotoList(baseRoom.photos, otherRoom.photos);
  out.photoMeta = {};
  mergePhotoMeta(out, baseRoom);
  mergePhotoMeta(out, otherRoom);
  out.updatedAt = Math.max(roomTime(baseRoom), roomTime(otherRoom));
  return out;
}

// 房间级合并：按 id 对齐、按房间 updatedAt 取新版本、照片取并集；
// deletedRooms 记录删除时间，删除时间不早于两侧版本时不再复活。
function mergeRooms(localRooms, cloudRooms, localDeleted, cloudDeleted, preferCloud) {
  var l = Array.isArray(localRooms) ? localRooms : [];
  var c = Array.isArray(cloudRooms) ? cloudRooms : [];
  var deleted = mergeTombstones(localDeleted, cloudDeleted);
  var hasTomb = Object.keys(deleted).length > 0;
  // 一侧还没有房间且没有删除记录时直接沿用另一侧，避免把尚未上传的本机数据清空
  if (!l.length && !hasTomb) return c;
  if (!c.length && !hasTomb) return l;
  var localMap = {};
  var cloudMap = {};
  var order = [];

  l.forEach(function (r, i) {
    var k = roomKey(r, i);
    localMap[k] = r;
    if (order.indexOf(k) < 0) order.push(k);
  });
  c.forEach(function (r, i) {
    var k = roomKey(r, i);
    cloudMap[k] = r;
    if (order.indexOf(k) < 0) order.push(k);
  });

  var out = [];
  order.forEach(function (k) {
    var lr = localMap[k];
    var cr = cloudMap[k];
    var lt = roomTime(lr);
    var ct = roomTime(cr);
    var tomb = deleted[k] || deleted[String(k).replace(/^r/, '')] || 0;
    if (tomb && tomb >= Math.max(lt, ct)) return;
    if (!lr) { out.push(cloneRoom(cr)); return; }
    if (!cr) {
      // 云端较新且本机独有：说明这个房间已在其他设备删除，不再带回
      if (preferCloud) return;
      out.push(cloneRoom(lr));
      return;
    }
    var preferCloudRoom = ct > lt || (ct === lt && preferCloud);
    out.push(preferCloudRoom ? preferRoom(cr, lr) : preferRoom(lr, cr));
  });
  return out;
}

function mergeConstructionMeta(a, b, preferCloud) {
  var out = {};
  [a, b].forEach(function (src) {
    Object.keys(src || {}).forEach(function (k) {
      out[k] = out[k] || {};
      Object.keys(src[k] || {}).forEach(function (path) {
        if (!out[k][path]) out[k][path] = cloneValue(src[k][path]);
      });
    });
  });
  var base = preferCloud ? b : a;
  Object.keys(base || {}).forEach(function (k) {
    Object.keys(base[k] || {}).forEach(function (path) {
      if (out[k]) out[k][path] = cloneValue(base[k][path]);
    });
  });
  return out;
}

// 节点完成状态按节点取最新：标记/撤销都带 at，谁新听谁的，避免一台手机的旧状态盖掉另一台
function mergeConstructionState(a, b, preferCloud) {
  var out = {};
  [a, b].forEach(function (src) {
    Object.keys(src || {}).forEach(function (k) {
      var cur = out[k];
      var next = src[k];
      if (!next || typeof next !== 'object') return;
      if (!cur) { out[k] = cloneValue(next); return; }
      var ct = Number(cur.at) || 0;
      var nt = Number(next.at) || 0;
      if (nt > ct || (nt === ct && preferCloud)) out[k] = cloneValue(next);
    });
  });
  return out;
}

// 分区时间戳：报价/材料/品牌/施工各自独立合并，避免整项目覆盖丢掉另一侧的新结果
var SECTION_KEYS = ['measure', 'quote', 'material', 'brand', 'construction'];
var MEASURE_FIELDS = [
  'name', 'phone', 'addr', 'surveyor', 'date', 'time', 'layout', 'lat', 'lng',
  'sumFloor', 'sumWall', 'totalRooms', 'incompleteRooms'
];

function sectionTime(p, key) {
  var st = (p && p.sectionTimes) || {};
  var t = Number(st[key]);
  if (isFinite(t) && t > 0) return t;
  return parseServerTime(p && p.updatedAt);
}

function mergeSectionTimes(a, b) {
  var out = {};
  [a, b].forEach(function (m) {
    Object.keys(m || {}).forEach(function (k) {
      var t = Number(m[k]) || 0;
      if (!out[k] || t > out[k]) out[k] = t;
    });
  });
  return out;
}

function mergeProjects(lp, cp, preferCloud) {
  var base = preferCloud ? cp : lp;
  var merged = cloneValue(base) || {};
  SECTION_KEYS.forEach(function (k) {
    var lt = sectionTime(lp, k);
    var ct = sectionTime(cp, k);
    if (!lt && !ct) return;
    if (ct === lt) return;
    var winner = ct > lt ? cp : lp;
    if (winner[k] !== undefined) merged[k] = cloneValue(winner[k]);
    if (k === 'measure') {
      MEASURE_FIELDS.forEach(function (f) {
        if (winner[f] !== undefined) merged[f] = winner[f];
      });
    }
  });

  merged.rooms = mergeRooms(lp.rooms, cp.rooms, lp.deletedRooms, cp.deletedRooms, preferCloud);
  merged.construction = mergePhotoMap(lp.construction, cp.construction);
  merged.constructionMeta = mergeConstructionMeta(lp.constructionMeta, cp.constructionMeta, preferCloud);
  merged.constructionState = mergeConstructionState(lp.constructionState, cp.constructionState, preferCloud);
  merged.deletedRooms = mergeTombstones(lp.deletedRooms, cp.deletedRooms);
  merged.sectionTimes = mergeSectionTimes(lp.sectionTimes, cp.sectionTimes);
  return merged;
}

// 拉取云端项目：新项目直接合并；同 pid 以服务端更新时间较新者为准，照片取并集。
function pullMerge() {
  return enqueueSync(doPullMerge);
}

function doPullMerge() {
  if (!syncWanted()) {
    return Promise.resolve({ ok: false, added: 0, updated: 0, error: 'sync-off' });
  }
  return flushDeleted().then(function () {
    // 增量拉取：把本地每个项目的 updatedAt 发给服务端，只返回有变化的
    var local = wx.getStorageSync('project-list') || [];
    var since = {};
    local.forEach(function (p) {
      if (p && p.pid && p.updatedAt) {
        since[p.pid] = p.updatedAt;
      }
    });
    return post({
      action: 'pull',
      client_id: clientId(),
      since: since
    });
  }).then(function (res) {
    if (!res || !Array.isArray(res.projects)) {
      return { ok: false, added: 0, updated: 0, error: 'bad-response' };
    }
    var deleted = getDeleted();
    var local = wx.getStorageSync('project-list') || [];
    var index = {};
    local.forEach(function (p, i) { index[p.pid] = i; });

    var added = 0;
    var updated = 0;
    res.projects.forEach(function (cp) {
      if (!cp || !cp.pid) return;
      if (deleted.indexOf(cp.pid) >= 0) return;
      var cloudTime = cp.cloudTime;
      delete cp.cloudTime;
      var idx = index[cp.pid];
      if (idx === undefined) {
        local.push(cp);
        index[cp.pid] = local.length - 1;
        added++;
        return;
      }
      var lp = local[idx];
      var localTime = parseServerTime(lp.updatedAt);
      var remoteTime = parseServerTime(cloudTime);
      var preferCloud = remoteTime > localTime;
      var merged = mergeProjects(lp, cp, preferCloud);
      var changed = JSON.stringify(merged) !== JSON.stringify(lp);
      if (changed) {
        merged.updatedAt = preferCloud && cloudTime
          ? cloudTime
          : new Date().toISOString();
        local[idx] = merged;
        updated++;
      }
    });

    if (added || updated) {
      wx.setStorageSync('project-list', local);
    }
    return { ok: true, added: added, updated: updated };
  }, function (e) {
    return { ok: false, added: 0, updated: 0, error: e.code, message: e.message };
  });
}

// 删除云端项目及照片；离线删除先记墓碑，联网同步时自动补删。
function deleteProject(pid) {
  if (!pid) return Promise.resolve({ ok: false, error: 'pid-required' });
  addDeleted(pid);
  if (!isSyncOn()) return Promise.resolve({ ok: true, skipped: true, pending: true });
  // 与上推共用队列：避免上推携带已删项目在删除之后落库，导致云端“复活”
  return enqueueSync(function () { return doDeleteProject(pid); });
}

function doDeleteProject(pid) {
  return post({ action: 'delete_project', pid: pid }).then(function (res) {
    removeDeleted(pid);
    return { ok: true, deleted: res.deleted || pid, files: res.files || 0 };
  }, function (e) {
    return { ok: false, pending: true, error: e.code, message: e.message };
  });
}

// 自助删除云端全部数据（个保法要求的便捷删除途径）。
// 只清云端，不动本机，避免用户点一下就把本地记录也弄没了。
function wipeAccount() {
  return ensureToken().then(function () {
    return post({ action: 'delete_account' });
  }).then(function (res) {
    return {
      ok: true,
      projects: res.projects || 0,
      photos: res.photos || 0,
      files: res.files || 0
    };
  }, function (e) {
    return { ok: false, error: e.code, message: e.message };
  });
}

function getDeleted() {
  var list = wx.getStorageSync('deleted-projects');
  return Array.isArray(list) ? list : [];
}

function addDeleted(pid) {
  var list = getDeleted();
  if (list.indexOf(pid) < 0) {
    list.push(pid);
    wx.setStorageSync('deleted-projects', list);
  }
}

function removeDeleted(pid) {
  var list = getDeleted().filter(function (x) { return x !== pid; });
  if (list.length) wx.setStorageSync('deleted-projects', list);
  else wx.removeStorageSync('deleted-projects');
}

// 把本地已删项目补删到云端；失败的保留墓碑，下次同步再试。
function flushDeleted() {
  if (!syncWanted()) return Promise.resolve();
  var list = getDeleted();
  if (!list.length) return Promise.resolve();
  return Promise.all(list.map(function (pid) {
    return post({ action: 'delete_project', pid: pid }).then(function () {
      removeDeleted(pid);
    }, function () { /* 单个项目删失败不影响其他项目，下次同步会重试 */ });
  }));
}

function uploadOnce(localPath, pid, node, retried) {
  return new Promise(function (resolve, reject) {
    var token = getToken();
    if (!token) {
      // 令牌被清（例如上次 401 续期时正好离线）时先静默登录一次再传。
      // 直接判失败会被 photoFailed 计成"缺图 N 张"，而同一次 push 紧接着就自动续期——虚警。
      ensureToken(false).then(function () {
        if (!getToken()) { resolve(''); return; }
        uploadOnce(localPath, pid, node, retried).then(resolve, reject);
      }, function () { resolve(''); });
      return;
    }
    wx.uploadFile({
      url: UPLOAD_URL,
      filePath: localPath,
      name: 'file',
      formData: {
        token: token,
        pid: pid,
        node: node || ''
      },
      timeout: 30000,
      success(res) {
        var data = null;
        try { data = JSON.parse(res.data); } catch (e) {}
        if (res.statusCode === 200 && data && data.ok && data.url) {
          resolve(data.url);
          return;
        }
        if (res.statusCode === 401 && !retried) {
          clearToken();
          ensureToken(true).then(function () {
            // 换了微信：本机这张照片属于上一位，不往当前账号传
            if (accountSwitched()) { resolve(''); return; }
            uploadOnce(localPath, pid, node, true).then(resolve, reject);
          }, function () { resolve(''); });
          return;
        }
        // 内容安全拦截：明确提示用户
        if (res.statusCode === 403 && data && data.msg && data.msg.indexOf('内容安全') >= 0) {
          wx.showToast({ title: '图片未通过安全检测', icon: 'none' });
        }
        resolve('');
      },
      fail() { resolve(''); }
    });
  });
}

// 同一张本地图片可能被“保存项目”和“立即上传”同时触发，复用同一个上传
var uploadCache = {};

function uploadPhoto(localPath, pid, node) {
  if (!localPath || !pid || !syncWanted()) return Promise.resolve('');
  if (uploadCache[localPath]) return uploadCache[localPath];
  var job = uploadOnce(localPath, pid, node, false).then(function (url) {
    if (!url) delete uploadCache[localPath];
    return url;
  }, function (e) {
    delete uploadCache[localPath];
    throw e;
  });
  uploadCache[localPath] = job;
  return job;
}

function normImg(src) {
  if (!src) return '';
  return src;
}

// 报价口径：普通用户只拿系数，管理员额外拿到方案项名单。
function getQuoteConfig() {
  if (!isBound()) return Promise.reject(makeError('not-bound', '请先开启云同步'));
  return post({ action: 'get_quote_config' });
}

// 调价需要服务端 admin_openids 白名单；没开通会返回 403。
function setQuoteConfig(key, value) {
  if (!isBound()) return Promise.reject(makeError('not-bound', '请先开启云同步'));
  return post({ action: 'set_quote_config', key: key, value: value });
}

// 默认方案编辑器的候选清单：按空间返回可挂载项目、单价与当前是否默认计入（仅 admin）
function getRoomItems() {
  if (!isBound()) return Promise.reject(makeError('not-bound', '请先开启云同步'));
  return post({ action: 'list_room_items' });
}

// 公司单项价：全局价 base + 本公司覆盖价 price（仅 admin）
function getItemPrices() {
  if (!isBound()) return Promise.reject(makeError('not-bound', '请先开启云同步'));
  return post({ action: 'list_item_prices' });
}

// price 传 null 表示清除覆盖、恢复全局价
function setItemPrice(itemId, price) {
  if (!isBound()) return Promise.reject(makeError('not-bound', '请先开启云同步'));
  return post({ action: 'set_item_price', item_id: itemId, price: price });
}

// ---- 公司配置与成员 ----
function getCompanySettings() {
  if (!isBound()) return Promise.reject(makeError('not-bound', '请先开启云同步'));
  return post({ action: 'get_company_settings' });
}

function saveCompanySetting(key, value) {
  if (!isBound()) return Promise.reject(makeError('not-bound', '请先开启云同步'));
  return post({ action: 'save_company_settings', key: key, value: value });
}

function getCompanyTeam() {
  if (!isBound()) return Promise.reject(makeError('not-bound', '请先开启云同步'));
  return post({ action: 'get_company_team' });
}

function createCompanyInvite(name) {
  if (!isBound()) return Promise.reject(makeError('not-bound', '请先开启云同步'));
  return post({ action: 'create_company_invite', name: name || '' });
}

function revokeCompanyInvite(code) {
  if (!isBound()) return Promise.reject(makeError('not-bound', '请先开启云同步'));
  return post({ action: 'revoke_company_invite', code: code });
}

function getInviteInfo(code) {
  return post({ action: 'get_invite_info', code: code });
}

function joinCompany(code) {
  return post({ action: 'join_company', code: code });
}

function leaveCompany() {
  if (!isBound()) return Promise.reject(makeError('not-bound', '请先开启云同步'));
  return post({ action: 'leave_company' });
}

function setMemberAdmin(uid, admin) {
  if (!isBound()) return Promise.reject(makeError('not-bound', '请先开启云同步'));
  return post({ action: 'set_member_admin', uid: uid, admin: admin ? 1 : 0 });
}

function removeMember(uid) {
  if (!isBound()) return Promise.reject(makeError('not-bound', '请先开启云同步'));
  return post({ action: 'remove_member', uid: uid });
}

function updateMyName(name) {
  if (!isBound()) return Promise.reject(makeError('not-bound', '请先开启云同步'));
  return post({ action: 'update_my_name', name: name });
}

module.exports = {
  BASE: BASE,
  clientId: clientId,
  getToken: getToken,
  ensureToken: ensureToken,
  getAccount: getAccount,
  isBound: isBound,
  syncConsent: syncConsent,
  setSyncConsent: setSyncConsent,
  syncConsentAnswered: syncConsentAnswered,
  clearSyncConsent: clearSyncConsent,
  healLegacySyncConsent: healLegacySyncConsent,
  isSyncOn: isSyncOn,
  syncWanted: syncWanted,
  syncUid: syncUid,
  accountSwitched: accountSwitched,
  clearAccountSwitched: clearAccountSwitched,
  ownerCheckDue: ownerCheckDue,
  enableSync: enableSync,
  disableSync: disableSync,
  pushAll: pushAll,
  pullMerge: pullMerge,
  pushedAt: pushedAt,
  deleteProject: deleteProject,
  wipeAccount: wipeAccount,
  uploadPhoto: uploadPhoto,
  createShare: createShare,
  revokeShare: revokeShare,
  getSharedProject: getSharedProject,
  submitFeedback: submitFeedback,
  listFeedback: listFeedback,
  readFeedback: readFeedback,
  mergeProjects: mergeProjects,
  normImg: normImg,
  getQuoteConfig: getQuoteConfig,
  setQuoteConfig: setQuoteConfig,
  getRoomItems: getRoomItems,
  getItemPrices: getItemPrices,
  setItemPrice: setItemPrice,
  getCompanySettings: getCompanySettings,
  saveCompanySetting: saveCompanySetting,
  getCompanyTeam: getCompanyTeam,
  createCompanyInvite: createCompanyInvite,
  revokeCompanyInvite: revokeCompanyInvite,
  getInviteInfo: getInviteInfo,
  joinCompany: joinCompany,
  leaveCompany: leaveCompany,
  setMemberAdmin: setMemberAdmin,
  removeMember: removeMember,
  updateMyName: updateMyName
};
