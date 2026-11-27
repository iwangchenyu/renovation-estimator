// 业主会话越界检查：从分享链接进来（业主视图）后，
// 跳转层和页面层两道门禁能不能挡住师傅的客户档案 / 量房 / 报价 / 同步等页面。
// 演练结束后恢复存储快照并掐掉上推。
const automator = require('miniprogram-automator');
const fs = require('fs');
const APP = JSON.parse(fs.readFileSync('D:/Desktop/小程序/miniprogram/app.json', 'utf8'));
const MASTER = APP.pages.map((p) => '/' + p).concat((APP.subpackages || []).flatMap((s) => s.pages.map((p) => '/' + s.root + '/' + p)));
const say = (s) => console.log(s);

(async () => {
  const mini = await automator.connect({ wsEndpoint: 'ws://127.0.0.1:9420' });
  const snap = await mini.evaluate(() => {
    const dump = {};
    (wx.getStorageInfoSync().keys || []).forEach((k) => { dump[k] = wx.getStorageSync(k); });
    const app = getApp();
    app._autoSyncStarted = true;
    if (app._syncTimer) { clearTimeout(app._syncTimer); app._syncTimer = null; }
    app.__origSyncToCloud = app.syncToCloud;
    app.syncToCloud = function () {};
    wx.__toasts = [];
    wx.__origToast = wx.showToast;
    wx.showToast = function (o) { wx.__toasts.push((o && o.title) || ''); if (o && o.success) o.success({}); };
    return dump;
  });

  // 置成「业主从分享链接进来」的会话
  const st = await mini.evaluate(() => {
    getApp().beginOwnerSession({ pid: 'P-OWNER-DRILL', token: 'tk-drill', via: 'share' });
    const g = getApp().globalData.owner;
    return { active: g.active, via: g.via, isOwner: getApp().isOwnerMode(), isShare: getApp().isShareOwner(), role: wx.getStorageSync('user-role') };
  });
  say('业主会话已置位：' + JSON.stringify(st));

  const leaked = [];
  for (const route of MASTER) {
    wx_reset: {
      // 每轮重新置位：被拦的页面可能已经把会话清掉
    }
    await mini.evaluate(() => {
      const app = getApp();
      app.globalData.owner = { active: true, pid: 'P-OWNER-DRILL', token: 'tk-drill', via: 'share' };
      wx.__toasts = [];
    });
    let navErr = '';
    try { await mini.reLaunch(route); } catch (e) { navErr = String((e && e.message) || e).slice(0, 80); }
    await new Promise((r) => setTimeout(r, 900));
    const got = await mini.evaluate((target) => {
      const ps = getCurrentPages();
      const cur = ps.length ? ps[ps.length - 1] : null;
      return { at: cur ? cur.route : '(无页面)', toasts: wx.__toasts || [], target: target };
    }, route);
    const allowed = got.at === route.slice(1);
    if (allowed) leaked.push(route);
    say((allowed ? '[放过去] ' : '[挡住了] ') + route + ' → 停在 ' + got.at +
      (got.toasts.length ? '，提示：' + got.toasts.join('/') : '') + (navErr ? '，跳转报错：' + navErr : ''));
  }

  say('');
  const masterOnly = await mini.evaluate(() => {
    const app = getApp();
    return { list: app.MASTER_ONLY_PAGES, isOwner: app.isOwnerMode() };
  });
  say('app.js 声明的师傅专属页：' + masterOnly.list.join(', '));
  const missing = masterOnly.list.filter((p) => MASTER.indexOf(p) < 0);
  say('声明了但路由表里找不到的：' + (missing.length ? missing.join(', ') : '(无)'));
  const notDeclared = MASTER.filter((p) => masterOnly.list.indexOf(p) < 0);
  say('没在清单里的页面（业主可进）：' + notDeclared.join(', '));

  await mini.evaluate((dump) => {
    wx.clearStorageSync();
    Object.keys(dump).forEach((k) => { try { wx.setStorageSync(k, dump[k]); } catch (e) {} });
    const app = getApp();
    app.endOwnerSession();
    if (app.__origSyncToCloud) app.syncToCloud = app.__origSyncToCloud;
    if (wx.__origToast) wx.showToast = wx.__origToast;
    return (wx.getStorageInfoSync().keys || []).length;
  }, snap).then((n) => say('恢复：键数=' + n + '，业主会话已清除'));

  await mini.reLaunch('/pages/index/index');
  await mini.disconnect();
})().catch((e) => { say('脚本自身失败：' + ((e && e.stack) || e)); process.exitCode = 1; });
