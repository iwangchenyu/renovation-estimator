// 业主会话下，4 个「不在师傅专属清单里、能进去」的页面到底渲染了谁的数据。
// 判定标准：本机 project-list 里有一个师傅的真实客户，如果业主视图把它显示出来，就是越界。
const automator = require('miniprogram-automator');
const fs = require('fs');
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
    return dump;
  });

  const ctx = await mini.evaluate(() => {
    const l = wx.getStorageSync('project-list') || [];
    const shared = wx.getStorageSync('shared-projects') || [];
    // 会话故意指向一个「本机没有的」客户：这样页面上只要冒出真实客户的名字，就是越界
    getApp().beginOwnerSession({ pid: 'P-OTHER-CLIENT', token: 'tk-drill', via: 'share' });
    return {
      realNames: l.map((p) => p.name + '/' + p.phone),
      sharedNames: shared.map((p) => p.name),
      cur: getApp().getCurrentProjectId(),
      sessionPid: getApp().globalData.owner.pid
    };
  });
  say('本机师傅客户：' + JSON.stringify(ctx.realNames));
  say('shared-projects：' + JSON.stringify(ctx.sharedNames));
  say('业主会话 pid=' + ctx.sessionPid + '，getCurrentProjectId()=' + JSON.stringify(ctx.cur));

  const pages = [
    { url: '/pages/project/project', keys: ['p', 'name', 'phone', 'addr'] },
    { url: '/pages/album/album', keys: ['groups', 'counts'] },
    { url: '/pages/sites/sites', keys: ['list', 'sites', 'items'] },
    { url: '/pages/construction/construction', keys: ['p', 'nodes', 'photos'] },
    { url: '/pages/mine/mine', keys: ['role', 'isOwner', 'name'] },
    { url: '/pages/index/index', keys: ['name', 'phone', 'addr'] }
  ];
  for (const pg of pages) {
    try { await mini.reLaunch(pg.url); } catch (e) { say('[跳转失败] ' + pg.url + ' ' + String(e.message || e).slice(0, 80)); continue; }
    await new Promise((r) => setTimeout(r, 1800));
    const page = await mini.currentPage();
    const d = await page.data();
    const probe = {};
    pg.keys.forEach((k) => { if (d && d[k] !== undefined) probe[k] = d[k]; });
    const str = JSON.stringify(probe);
    const leak = ctx.realNames.some((n) => n.indexOf('/') > 0 && str.indexOf(n.split('/')[0]) >= 0 && str.indexOf(n.split('/')[1]) >= 0);
    const nameLeak = ctx.realNames.some((n) => str.indexOf(n.split('/')[0]) >= 0);
    say((nameLeak ? '[疑似越界] ' : '[干净] ') + pg.url + ' 停在 ' + page.path + ' → ' + str.slice(0, 300) +
      (nameLeak ? '   ← 里面出现了师傅的客户名' : ''));
    if (leak) say('    且同时出现姓名与电话');
  }

  await mini.evaluate((dump) => {
    wx.clearStorageSync();
    Object.keys(dump).forEach((k) => { try { wx.setStorageSync(k, dump[k]); } catch (e) {} });
    const app = getApp();
    app.endOwnerSession();
    if (app.__origSyncToCloud) app.syncToCloud = app.__origSyncToCloud;
    return app.isOwnerMode();
  }, snap).then((still) => say('恢复：业主会话已清除，isOwnerMode=' + still));
  await mini.reLaunch('/pages/index/index');
  await mini.disconnect();
})().catch((e) => { say('脚本失败：' + ((e && e.stack) || e)); process.exitCode = 1; });
