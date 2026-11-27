// 公司级配置上云：公司资料、界面入口、报价单模板、局部翻新价目、
// 水电起步价、主材设备单价六类随公司下发；主题仍是个人偏好，不在此列。
// 拉取时云端覆盖本机；本机有未上传改动（pending）时以本机为准，联网后补传。
var api = require('./api.js');
var quoteTemplate = require('./quote-template.js');
var matPrice = require('./mat-price.js');
var waterPrice = require('./water-price.js');

var META_KEY = 'company-settings-meta';
var PENDING_KEY = 'company-settings-pending';
// 启动时后台拉一次即可；设置页需要最新值时会强制拉取
var TTL = 5 * 60 * 1000;

var PROFILE_FIELDS = ['brand', 'company', 'phone', 'city', 'slogan', 'brands', 'stats', 'watermark', 'about'];

var KEYS = [
  { key: 'profile', store: 'company-config' },
  { key: 'ui', store: 'ui-config-override' },
  { key: 'tpl', store: 'quote-template' },
  { key: 'local_plan', store: 'local-plan-override' },
  { key: 'water_start', store: 'water-start' },
  { key: 'mat_price', store: 'mat-price-override' }
];

function read(key) {
  try { return wx.getStorageSync(key); } catch (e) { return null; }
}

function write(key, v) {
  try { wx.setStorageSync(key, v); return true; } catch (e) { return false; }
}

function drop(key) {
  try { wx.removeStorageSync(key); } catch (e) {}
}

function isObject(v) {
  return !!v && typeof v === 'object' && !Array.isArray(v);
}

function hasKeys(v) {
  return isObject(v) && Object.keys(v).length > 0;
}

function storeOf(key) {
  for (var i = 0; i < KEYS.length; i++) {
    if (KEYS[i].key === key) return KEYS[i].store;
  }
  return '';
}

// ---- 读取本机配置（上传用） ----

function collectProfile() {
  var c = read('company-config');
  if (!isObject(c)) return null;
  var out = {};
  PROFILE_FIELDS.forEach(function (k) {
    if (c[k] !== undefined && c[k] !== null) out[k] = c[k];
  });
  return Object.keys(out).length ? out : null;
}

function collectKey(key) {
  switch (key) {
    case 'profile':
      return collectProfile();
    case 'tpl':
      return hasKeys(read('quote-template')) ? read('quote-template') : null;
    case 'mat_price':
      return hasKeys(read('mat-price-override')) ? read('mat-price-override') : null;
    default:
      return hasKeys(read(storeOf(key))) ? read(storeOf(key)) : null;
  }
}

// ---- 写入本机配置（下发用） ----

function applyProfile(v) {
  if (!isObject(v)) return;
  var cur = read('company-config');
  if (!isObject(cur)) cur = {};
  PROFILE_FIELDS.forEach(function (k) {
    if (v[k] === undefined || v[k] === null) delete cur[k];
    else cur[k] = v[k];
  });
  write('company-config', cur);
}

function applyKey(key, value) {
  switch (key) {
    case 'profile':
      applyProfile(value);
      return;
    case 'tpl':
      if (isObject(value)) quoteTemplate.set(value);
      return;
    case 'water_start':
      if (isObject(value)) waterPrice.setStart(value);
      return;
    case 'mat_price':
      if (isObject(value)) matPrice.setAll(value);
      return;
    default:
      // ui 与 local_plan 的结构由各自模块在读取时校验，这里整块替换即可
      if (isObject(value)) write(storeOf(key), value);
  }
}

// ---- 元信息与待上传队列 ----

function readMeta() {
  var m = read(META_KEY);
  return isObject(m) ? m : {};
}

function writeMeta(patch) {
  var m = readMeta();
  Object.keys(patch || {}).forEach(function (k) { m[k] = patch[k]; });
  write(META_KEY, m);
  return m;
}

function pendingMap() {
  var p = read(PENDING_KEY);
  if (!isObject(p)) return {};
  var out = {};
  // 2 = 恢复默认后待清空云端值，1 = 普通改动待上传
  KEYS.forEach(function (it) { if (p[it.key]) out[it.key] = p[it.key] === 2 ? 2 : 1; });
  return out;
}

function writePending(map) {
  write(PENDING_KEY, map || {});
}

function setPending(key, clear) {
  var p = pendingMap();
  p[key] = clear ? 2 : 1;
  writePending(p);
}

function clearPending(key) {
  var p = pendingMap();
  delete p[key];
  writePending(p);
}

// ---- 与云端交互 ----

var pulling = null;

function saveKey(key, value, clear) {
  setPending(key, clear);
  return api.saveCompanySetting(key, value).then(function (res) {
    clearPending(key);
    return !!(res && res.ok);
  }, function (e) {
    if (e && e.code === 'http-403') {
      // 权限被收回：本机改动不再具备上传资格；云端有值才覆盖本机，没值则本机这份一直留着
      clearPending(key);
      writeMeta({ admin: 0 });
      return false;
    }
    return false;
  });
}

// clear=true：本机恢复默认后云端也要清空；本机仍有内容时照常上传内容
function uploadKey(key, clear) {
  var value = collectKey(key);
  if (!value) {
    if (!clear) {
      clearPending(key);
      return Promise.resolve(false);
    }
    value = {};
  }
  return saveKey(key, value, clear);
}

// 登录后拉取公司配置；云端为空的项由管理员把本机现有配置补传上去。
// 换公司时先清掉本机的公司级配置，避免把上一家公司的资料带进新公司。
function pull(force) {
  if (pulling) return pulling;
  if (!api.isBound()) return Promise.resolve(null);
  var cached = readMeta();
  if (!force && cached.at && Date.now() - cached.at < TTL) return Promise.resolve(cached);

  pulling = api.getCompanySettings().then(function (res) {
    if (!res || !res.ok) return null;
    var company = String(res.company || '');
    var prev = String(cached.company || '');
    if (prev && company && prev !== company) {
      KEYS.forEach(function (it) { drop(it.store); });
      writePending({});
    }
    var settings = isObject(res.settings) ? res.settings : {};
    var admin = Number(res.is_admin) === 1;
    var pending = pendingMap();
    if (!admin && Object.keys(pending).length) {
      pending = {};
      writePending(pending);
    }
    KEYS.forEach(function (it) {
      // 逐项再看一次 pending：拉取期间用户刚保存的改动不能被旧云端值覆盖
      if (pendingMap()[it.key]) return;
      if (settings[it.key] !== undefined && settings[it.key] !== null) {
        applyKey(it.key, settings[it.key]);
      }
    });
    writeMeta({
      company: company,
      admin: admin ? 1 : 0,
      name: String(res.name || ''),
      uid: String(res.member_uid || ''),
      team: Number(res.team) || 0,
      at: Date.now()
    });
    if (!admin) return readMeta();

    var tasks = [];
    KEYS.forEach(function (it) {
      if (pendingMap()[it.key]) {
        tasks.push(function () { return uploadKey(it.key, pendingMap()[it.key] === 2); });
        return;
      }
      if (settings[it.key] !== undefined && settings[it.key] !== null) return;
      if (collectKey(it.key)) tasks.push(function () { return uploadKey(it.key); });
    });
    if (!tasks.length) return readMeta();
    var up = 0;
    return tasks.reduce(function (p, t) {
      return p.then(function () { return t().then(function (ok) { if (ok) up++; }); });
    }, Promise.resolve()).then(function () {
      // 补传是 pull() 里替用户做的，本机值就此变成全公司值——
      // 传了几项、什么时候传的必须留痕，配置页才说得出「刚刚上传过」。
      if (up) writeMeta({ up_n: up, up_at: Date.now() });
      return readMeta();
    });
  }).then(function (r) {
    pulling = null;
    return r;
  }, function (e) {
    pulling = null;
    throw e;
  });
  return pulling;
}

// 本机保存后调用：能直传就直传，离线或身份未确认时先记 pending。
// clear=true 表示本机已恢复默认，云端对应项也要清空。
function pushKey(key, clear) {
  if (!storeOf(key)) return Promise.resolve({ ok: false, reason: 'unknown' });
  if (!api.isBound()) {
    setPending(key, clear);
    return Promise.resolve({ ok: true, queued: true });
  }
  var m = readMeta();
  if (!m.at) {
    setPending(key, clear);
    pull(true).catch(function () { /* 后台补拉，失败留待下次 */ });
    return Promise.resolve({ ok: true, queued: true });
  }
  if (!m.admin) return Promise.resolve({ ok: false, reason: 'forbidden' });
  return uploadKey(key, clear).then(function (ok) {
    return ok ? { ok: true } : { ok: false, reason: 'network' };
  });
}

// 保存按钮调用这个而不是 pushKey：本机写入已成功，但云端可能没上去
// （断网、管理员权限被收回）。pushKey 失败是 resolve 不是 reject，
// 只挂 .catch 会把「全公司没同步」整个吞掉，用户以为改一处全公司都变了。
function pushKeyReport(key, clear) {
  var fail = function (reason) {
    wx.showToast({
      title: reason === 'forbidden' ? '仅本机生效，云端需管理员改' : '已存本机，云端未同步',
      icon: 'none',
      duration: 2500
    });
    return { ok: false, reason: reason };
  };
  return pushKey(key, clear).then(function (r) {
    if (r && r.ok) return r;
    return fail((r && r.reason) || 'network');
  }, function () {
    return fail('network');
  });
}

function flushPending() {
  if (!api.isBound()) return Promise.resolve(0);
  var keys = Object.keys(pendingMap());
  if (!keys.length) return Promise.resolve(0);
  if (!readMeta().admin) {
    // 管理员权限被收回：队列里的改动没资格再上传。悄悄丢掉会让用户以为已经同步到全公司，
    // 这里说清楚；本机那份只有云端下发了值才会被覆盖，云端没值就一直留在本机。
    writePending({});
    wx.showToast({
      title: '配置权限已收回，' + keys.length + ' 项本机改动未上传',
      icon: 'none',
      duration: 3000
    });
    return Promise.resolve(0);
  }
  var done = 0;
  return keys.reduce(function (p, k) {
    return p.then(function () {
      return uploadKey(k, pendingMap()[k] === 2).then(function (ok) { if (ok) done++; });
    });
  }, Promise.resolve()).then(function () { return done; });
}

// 云同步页「立即同步」与加入公司后使用：先拉公司配置，再补传本机改动
function syncAll() {
  return pull(true).then(function () { return flushPending(); });
}

function isAdmin() {
  return readMeta().admin === 1;
}

function hasPending(key) {
  return !!pendingMap()[key];
}

// 配置页页头用：本机还有几项改动没上到云端
function pendingCount() {
  return Object.keys(pendingMap()).length;
}

// pull() 期间自动补传的留痕：{ n: 项数, at: 时间 }，没补传过则是 { n: 0, at: 0 }
function lastUpload() {
  var m = readMeta();
  return { n: Number(m.up_n) || 0, at: Number(m.up_at) || 0 };
}

function lastSync() {
  return Number(readMeta().at) || 0;
}

function teamCount() {
  return Number(readMeta().team) || 0;
}

// 加入/退出公司后主动清空，随后 pull(true) 会按新公司重新下发
function resetLocal() {
  KEYS.forEach(function (it) { drop(it.store); });
  writePending({});
  drop(META_KEY);
}

module.exports = {
  KEYS: KEYS,
  PROFILE_FIELDS: PROFILE_FIELDS,
  pull: pull,
  syncAll: syncAll,
  pushKey: pushKey,
  pushKeyReport: pushKeyReport,
  flushPending: flushPending,
  isAdmin: isAdmin,
  hasPending: hasPending,
  pendingCount: pendingCount,
  lastUpload: lastUpload,
  lastSync: lastSync,
  teamCount: teamCount,
  resetLocal: resetLocal
};
