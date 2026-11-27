// 复验「读侧自愈」：库里已经躺着一脏一好两条记录（绕过导入闸门，模拟老版本写脏的历史库），
// 客户档案页必须不白屏、两条都列出、脏的那条能删掉。结束后按快照恢复。
const automator = require('miniprogram-automator');
const fs = require('fs');
const DIR = 'D:/Desktop/小程序/outputs/patrol/';
const out = [];
const say = (s) => { out.push(s); console.log(s); };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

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
    return { dump, keys: Object.keys(dump).length };
  });
  say('已连接，快照 ' + snap.keys + ' 键，上报已掐掉');

  try {
    const seed = await mini.evaluate(() => new Promise((resolve) => {
      const photo = wx.env.USER_DATA_PATH + '/drill3-photo.jpg';
      wx.getFileSystemManager().writeFile({
        filePath: photo, data: 'p', encoding: 'utf8',
        complete() {
          const list = (wx.getStorageSync('project-list') || []).filter((x) => String(x.pid).indexOf('P-D3') !== 0);
          list.unshift({ pid: 'P-D3-BAD', name: '演练-脏房间', phone: '13900000001', addr: '演练小区A-1', date: '2026-11-16', rooms: {}, construction: '开工了' });
          list.unshift({ pid: 'P-D3-BAD2', name: '演练-脏施工', phone: '', addr: '', date: '2026-11-16', rooms: [{ id: 1, name: '客厅', photos: '一张.jpg' }], construction: { wall: '不是数组' } });
          // 脏在最外层（rooms 是字符串）但照片仍要能删干净
          list.unshift({ pid: 'P-D3-PHOTO', name: '演练-脏带照片', phone: '', addr: '', date: '2026-11-16', rooms: [{ id: 1, name: '厨房', photos: [photo], photoMeta: {} }], construction: '已完工' });
          wx.setStorageSync('project-list', list);
          resolve({ count: list.length, photo: photo });
        }
      });
    }));
    say('S1 库里种入三条脏记录（rooms 是对象 / photos 是字符串 / 带本机照片），项目总数=' + seed.count);

    const exc = [];
    mini.on('exception', (e) => exc.push(String((e && (e.message || e.errMsg)) || JSON.stringify(e)).slice(0, 200)));
    await mini.reLaunch('/pages/history/history');
    await wait(2400);
    const h = await (await mini.currentPage()).data();
    const shown = ((h && h.list) || []).map((x) => String(x.pid));
    await mini.screenshot({ path: DIR + 'drill3-history.png' });
    const shape = await mini.evaluate(() => {
      const arr = (v) => Object.prototype.toString.call(v);
      const l = wx.getStorageSync('project-list') || [];
      const rawA = l.filter((x) => x.pid === 'P-D3-BAD')[0];
      const rawB = l.filter((x) => x.pid === 'P-D3-BAD2')[0];
      // 走 app 的读侧：getProject / migrateProjects 都要把脏字段归位
      const fixA = getApp().getProject('P-D3-BAD');
      const fixB = getApp().getProject('P-D3-BAD2');
      return {
        rawRooms: rawA ? arr(rawA.rooms) : '-',
        fixedRooms: fixA ? arr(fixA.rooms) : '-',
        rawPhotos: rawB && rawB.rooms && rawB.rooms[0] ? arr(rawB.rooms[0].photos) : '-',
        fixedPhotos: fixB && fixB.rooms && fixB.rooms[0] ? arr(fixB.rooms[0].photos) : '-',
        fixedConsWall: fixB && fixB.construction ? (fixB.construction.wall === undefined ? '键已删' : arr(fixB.construction.wall)) : '-'
      };
    });
    say('S2 客户档案页：真机异常 ' + exc.length + ' 条 → ' + (exc[0] || '(无)'));
    say('    渲染 ' + shown.length + ' 条；两条脏记录都在=' + (shown.indexOf('P-D3-BAD') >= 0 && shown.indexOf('P-D3-BAD2') >= 0));
    say('    原始库 rooms=' + shape.rawRooms + '、photos=' + shape.rawPhotos + ' → 经 app.getProject 读回=' +
      shape.fixedRooms + '、' + shape.fixedPhotos + '，construction.wall=' + shape.fixedConsWall);

    await mini.evaluate(() => {
      if (!wx.__origModal) wx.__origModal = wx.showModal;
      wx.showModal = function (o) { const r = { confirm: true, cancel: false }; if (o && o.success) o.success(r); };
    });
    const shownAfterDel = {};
    for (const pid of ['P-D3-BAD', 'P-D3-BAD2', 'P-D3-PHOTO']) {
      const r = await mini.evaluate((p2) => {
        const pages = getCurrentPages();
        const page = pages[pages.length - 1];
        try { page.delByPid.call(page, p2); return { ok: true }; }
        catch (e) { return { ok: false, err: String((e && e.message) || e).slice(0, 150) }; }
      }, pid);
      await wait(1000);
      const h2 = await (await mini.currentPage()).data();
      shownAfterDel[pid] = ((h2 && h2.list) || []).map((x) => String(x.pid)).indexOf(pid) < 0;
      say('S3 delByPid ' + pid + '：' + JSON.stringify(r) + ' → 列表里已隐藏=' + shownAfterDel[pid]);
    }
    // 删除真正落地是在 30 秒撤销窗口关闭时（commitPending），演练里直接触发同一函数；
    // 云端删除这一步换成替身，绝不对线上发删除请求（本机清理与照片删除走的仍是真实代码）。
    const commit = await mini.evaluate(() => {
      const api = require('utils/api.js');
      if (!api.__origDel) { api.__origDel = api.deleteProject; api.deleteProject = function () { return Promise.resolve({ ok: true }); }; }
      const page = getCurrentPages()[getCurrentPages().length - 1];
      try { page.commitPending.call(page); return { ok: true, queued: (page._pendings || []).length }; }
      catch (e) { return { ok: false, err: String((e && e.message) || e).slice(0, 200) }; }
    });
    await wait(2000);
    const fin = await mini.evaluate((ph) => {
      const fsx = wx.getFileSystemManager();
      const l = wx.getStorageSync('project-list') || [];
      let file = '已删';
      try { fsx.accessSync(ph); file = '还在'; } catch (e) {}
      return { left: l.filter((x) => String(x.pid).indexOf('P-D3') === 0).length, count: l.length, file: file };
    }, seed.photo);
    say('S4 commitPending（撤销窗口关闭）：' + JSON.stringify(commit));
    say('    存储里演练脏记录剩 ' + fin.left + ' 条（应为 0），项目总数 ' + fin.count + '，那条记录引用的本机照片=' + fin.file + '（应为已删）');
    await mini.evaluate(() => { if (wx.__origModal) { wx.showModal = wx.__origModal; delete wx.__origModal; } });
  } catch (e) {
    say('演练出错：' + String((e && (e.stack || e.message)) || e).slice(0, 300));
  }

  const back = await mini.evaluate((dump) => {
    const app = getApp();
    app.syncToCloud = app.__origSyncToCloud || app.syncToCloud;
    try {
      const api = require('utils/api.js');
      if (api.__origDel) { api.deleteProject = api.__origDel; delete api.__origDel; }
    } catch (e) {}
    const original = (dump['project-list'] || []).length;
    wx.clearStorageSync();
    Object.keys(dump).forEach((k) => { try { wx.setStorageSync(k, dump[k]); } catch (e) {} });
    const photo = wx.env.USER_DATA_PATH + '/drill3-photo.jpg';
    try { wx.getFileSystemManager().unlinkSync(photo); } catch (e) {}
    const now = wx.getStorageSync('project-list') || [];
    let photoLeft = '已清';
    try { wx.getFileSystemManager().accessSync(photo); photoLeft = '还在'; } catch (e) {}
    return { keys: (wx.getStorageInfoSync().keys || []).length, projects: now.length, original: original, left: now.filter((x) => String(x.pid).indexOf('P-D3') === 0).length, photoLeft: photoLeft };
  }, snap.dump);
  say('恢复：键数=' + back.keys + '，项目数=' + back.projects + '（快照 ' + back.original + '），演练残留项目=' + back.left + '，演练照片文件=' + back.photoLeft);
  fs.writeFileSync(DIR + 'drill3-report.txt', out.join('\n'), 'utf8');
  await mini.disconnect();
})().catch((e) => { say('脚本自身失败：' + ((e && e.stack) || e)); process.exitCode = 1; });
