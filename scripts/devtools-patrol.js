// 真模拟器全站巡检：连上开发者工具，逐个 reLaunch 到 25 个路由（关键页各带真实 pid 和不存在 pid 跑一遍），
// 收集逻辑层异常 + console 报错/警告，并检查页面数据是否渲染出来了，结束时把存储恢复原样。
// 安全销：_autoSyncStarted=true 让 startAutoSync 直接返回，绝不误推生产库；
//        showModal 换成自动取消，避免真弹窗卡住整轮巡检（选「开启」会真的上推）。
const automator = require('miniprogram-automator');
const fs = require('fs');
const APP = JSON.parse(fs.readFileSync('D:/Desktop/小程序/miniprogram/app.json', 'utf8'));

const ALL = APP.pages.map((p) => '/' + p)
  .concat((APP.subpackages || []).flatMap((s) => s.pages.map((p) => '/' + s.root + '/' + p)));
const NEEDS_PID = ['/pages/project/project', '/pages/construction/construction', '/pages/album/album'];
const SHOTS = ['/pages/index/index', '/pages/history/history', '/pages/project/project', '/pages/quote/quote',
  '/pages/measure/measure', '/pages/material/material', '/pages/mine/mine', '/pages/sites/sites', '/pages/album/album'];
const SHOT_DIR = 'D:/Desktop/小程序/outputs/patrol/';

const results = [];
const logs = [];

(async () => {
  const mini = await automator.connect({ wsEndpoint: 'ws://127.0.0.1:9420' });
  console.log('已连接模拟器');

  const snap = await mini.evaluate(() => {
    const keys = wx.getStorageInfoSync().keys || [];
    const dump = {};
    keys.forEach((k) => { dump[k] = wx.getStorageSync(k); });
    return { keys, dump };
  });
  console.log('存储快照：' + snap.keys.length + ' 个键，' + Math.round(JSON.stringify(snap.dump).length / 1024) + ' KB');

  const pin = await mini.evaluate(() => {
    const app = getApp();
    app._autoSyncStarted = true;
    if (app._syncTimer) { clearTimeout(app._syncTimer); app._syncTimer = null; }
    // 光靠 _autoSyncStarted 只挡冷启动那一次；页面保存会走 syncToCloud → 防抖后再推。
    // 巡检期间把上推入口整个掐掉，绝不往生产库写任何东西。
    app.__origSyncToCloud = app.syncToCloud;
    app.syncToCloud = function () { wx.__pushBlocked = (wx.__pushBlocked || 0) + 1; };
    if (app.globalData) app.globalData.owner = { active: false, pid: '', token: '', via: '' };
    wx.__origShowModal = wx.showModal;
    wx.showModal = function (o) {
      wx.__modalCalls = wx.__modalCalls || [];
      wx.__modalCalls.push((o && o.title) || '(无标题)');
      if (o && o.success) o.success({ confirm: false, cancel: true });
      if (o && o.complete) o.complete({ confirm: false, cancel: true });
    };
    return { pinned: app._autoSyncStarted === true, pushBlockedFn: typeof app.syncToCloud, projects: (wx.getStorageSync('project-list') || []).length, syncOn: wx.getStorageSync('sync-enabled') };
  });
  console.log('保险销：pinned=' + pin.pinned + '，上推已掐掉=' + (pin.pushBlockedFn === 'function') + '，本机真实项目数=' + pin.projects + '，同步开关=' + JSON.stringify(pin.syncOn));

  const pidReal = await mini.evaluate(() => {
    const l = wx.getStorageSync('project-list') || [];
    return l.length ? String(l[0].pid) : '';
  });
  console.log('巡检用 pid：' + (pidReal ? '真实项目 ' + pidReal : '本机没有项目，只测空态'));

  mini.on('exception', (e) => logs.push('[exception] ' + ((e && (e.message || e.errMsg)) || JSON.stringify(e)).slice(0, 300)));
  mini.on('console', (m) => {
    if (!m || (m.type !== 'error' && m.type !== 'warning')) return;
    let text = '';
    try { text = (m.args || []).map((a) => String(a && (a.value !== undefined ? a.value : a.text || JSON.stringify(a)))).join(' '); } catch (e) { text = '(取不到)'; }
    logs.push('[' + m.type + '] ' + text.slice(0, 260) + ' @ ' + (m.page || m.pageId || ''));
  });

  for (const route of ALL) {
    const pids = NEEDS_PID.indexOf(route) >= 0 ? [pidReal, 'P-NOT-EXIST'] : [''];
    for (const pid of pids) {
      if (pid === '' || pid) {
        if (pid === 'P-NOT-EXIST' && !pidReal) continue;
      }
      const url = pid ? route + '?pid=' + pid : route;
      const before = logs.length;
      const e = { url, kind: pid === pidReal && pid ? 'real' : (pid ? 'missing' : '-'), errs: [], warns: [], actual: '', keys: 0, blank: '', shot: '' };
      try {
        await mini.reLaunch(url);
        await new Promise((r) => setTimeout(r, 1500));
        const page = await mini.currentPage();
        e.actual = page && page.path;
        const d = await page.data();
        e.keys = Object.keys(d || {}).length;
        // 空壳判定：路由进去了但决定渲染的那几个字段全空
        const interesting = Object.keys(d || {}).filter((k) => /^(p|list|items|groups|rows|cards|records|projects|sites|detail|data)$/.test(k));
        interesting.forEach((k) => {
          const v = d[k];
          const empty = v === null || v === undefined || (Array.isArray(v) && !v.length) || (typeof v === 'object' && !Array.isArray(v) && !Object.keys(v).length);
          if (empty) e.blank += k + '=空 ';
        });
        if (SHOTS.indexOf(route) >= 0 && pid !== 'P-NOT-EXIST') {
          const f = SHOT_DIR + route.replace(/^\//, '').replace(/\//g, '_') + (pid ? '-' + e.kind : '') + '.png';
          try { await mini.screenshot({ path: f }); e.shot = f; } catch (err) { e.shot = '(截图失败:' + err.message + ')'; }
        }
      } catch (err) {
        e.crash = String((err && err.message) || err).slice(0, 260);
      }
      logs.slice(before).forEach((l) => { (l.indexOf('[warning]') === 0 ? e.warns : e.errs).push(l); });
      results.push(e);
    }
  }

  const restore = await mini.evaluate((dump) => {
    wx.clearStorageSync();
    Object.keys(dump).forEach((k) => { try { wx.setStorageSync(k, dump[k]); } catch (err) {} });
    const app = getApp();
    if (app.__origSyncToCloud) { app.syncToCloud = app.__origSyncToCloud; delete app.__origSyncToCloud; }
    if (wx.__origShowModal) { wx.showModal = wx.__origShowModal; delete wx.__origShowModal; }
    return {
      keys: (wx.getStorageInfoSync().keys || []).length,
      projects: (wx.getStorageSync('project-list') || []).length,
      modals: (wx.__modalCalls || []).join(' | '),
      pushBlocked: wx.__pushBlocked || 0,
      syncBack: typeof app.syncToCloud,
      syncOn: wx.getStorageSync('sync-enabled')
    };
  }, snap.dump);

  fs.writeFileSync(SHOT_DIR + 'report.json', JSON.stringify({ results, logs, restore }, null, 2), 'utf8');

  console.log('\n================ 巡检结果（' + results.length + ' 次进入）================');
  results.forEach((r) => {
    const tag = r.crash ? '[崩]' : r.errs.length ? '[错]' : r.warns.length ? '[警]' : '[OK]';
    console.log(tag + ' ' + r.url + (r.kind === 'missing' ? '   ← 不存在的 pid' : r.kind === 'real' ? '   ← 真实 pid' : '') +
      (r.actual && r.actual.indexOf(r.url.split('?')[0].slice(1)) < 0 ? '   实际停在 ' + r.actual : ''));
    if (r.crash) console.log('    跳转失败：' + r.crash);
    r.errs.slice(0, 4).forEach((x) => console.log('    ' + x));
    r.warns.slice(0, 2).forEach((x) => console.log('    ' + x));
    if (r.blank) console.log('    渲染字段为空：' + r.blank);
  });
  console.log('\n报错/崩 ' + results.filter((r) => r.crash || r.errs.length).length +
    ' 次；告警 ' + results.filter((r) => !r.crash && !r.errs.length && r.warns.length).length +
    ' 次；空壳 ' + results.filter((r) => r.blank).length + ' 次');
  console.log('恢复后：键数=' + restore.keys + '（原 ' + snap.keys.length + '），项目数=' + restore.projects + '（原 ' + pin.projects + '），同步开关=' + JSON.stringify(restore.syncOn) + '（原 ' + JSON.stringify(pin.syncOn) + '）');
  console.log('被替身接住的弹窗：' + (restore.modals || '(无)'));
  console.log('截图目录：' + SHOT_DIR);
  await mini.disconnect();
})().catch((err) => {
  console.log('巡检脚本自身失败：' + ((err && err.stack) || err));
  process.exitCode = 1;
});
