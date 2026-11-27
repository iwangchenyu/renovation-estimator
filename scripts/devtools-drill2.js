// 四个修复的真机复验（微信开发者工具模拟器，走真实页面与真实存储）：
// A 导入闸门：脏备份被挡下并当场报数，好数据落库、客户档案页能列出也能删掉
// B 清空当前：已存项目仍在引用的本机照片不删，只有本次录入的那张才删
// C saveProject 返回 false：报价页三处写库点当场提示「保存失败」，不留下假成功
// D 导入后补一次云端上报（syncToCloud 换成计数器，绝不真的上推）
// 保险销：全程掐真实上报、写库替身用完即还原、弹窗按需替身，
// 结束时按快照恢复存储并删演练文件。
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
    app.__syncCalls = 0;
    app.syncToCloud = function () { app.__syncCalls++; };
    wx.__syncBase = 0;
    wx.__toasts = [];
    const pages = getCurrentPages();
    return { dump, keys: Object.keys(dump).length, route: pages.length ? pages[pages.length - 1].route : '-' };
  });
  say('已连接：存储快照 ' + snap.keys + ' 键，起始页 ' + snap.route + '，真实上报已换成计数器');

  async function pageCall(name, args) {
    return mini.evaluate((n, as) => {
      const ps = getCurrentPages();
      const p = ps[ps.length - 1];
      if (!p) return { ok: false, err: '没有页面实例' };
      if (typeof p[n] !== 'function') return { ok: false, err: '页面上没有 ' + n, route: p.route };
      try {
        const v = p[n].apply(p, as || []);
        return { ok: true, route: p.route, ret: v === undefined ? 'undefined' : JSON.stringify(v).slice(0, 100) };
      } catch (e) { return { ok: false, err: String((e && (e.message || e)) || e).slice(0, 200) }; }
    }, name, args || []);
  }
  const modalConfirm = () => mini.evaluate(() => {
    if (!wx.__origModal) wx.__origModal = wx.showModal;
    wx.showModal = function (o) {
      wx.__lastModalTitle = (o && o.title) || '(无标题)';
      const res = { confirm: true, cancel: false };
      if (o && o.success) o.success(res);
      if (o && o.complete) o.complete(res);
    };
    return true;
  });
  const modalRestore = () => mini.evaluate(() => {
    if (wx.__origModal) { wx.showModal = wx.__origModal; delete wx.__origModal; }
    return true;
  });

  let failed = null;
  try {
    // ================= A 导入闸门 + D 补上报 =================
    await mini.reLaunch('/pages/migration/migration');
    await wait(2000);
    const A = await mini.evaluate(() => new Promise((resolve) => {
      const data = {
        version: 2, exportedAt: '2026-11-16T00:00:00.000Z',
        projects: [
          { pid: 'P-D2-BAD', name: '演练-脏数据', phone: '13900000000', rooms: {}, construction: '开工了' },
          { pid: 'P-D2-OK', name: '演练-好数据', phone: '', addr: '演练小区3-3', date: '2026-11-16', time: '09:00', rooms: [{ id: 1, name: '客厅', type: '客厅', l: '5', w: '4', h: '2.8', photos: [], floorArea: '20.0', wallArea: '60.0' }], sumFloor: '20', sumWall: '60' }
        ]
      };
      const path = wx.env.USER_DATA_PATH + '/drill2-import.json';
      wx.getFileSystemManager().writeFile({
        filePath: path, data: JSON.stringify(data), encoding: 'utf8',
        success() {
          if (!wx.__origChoose) wx.__origChoose = wx.chooseMessageFile;
          wx.chooseMessageFile = function (o) { o.success({ tempFiles: [{ path: path, name: 'drill2-import.json' }] }); };
          const ps = getCurrentPages();
          const page = ps[ps.length - 1];
          if (!page || page.route.indexOf('migration') < 0) { resolve({ err: '不在迁移页：' + (page && page.route) }); return; }
          try { page.doImport.call(page); } catch (e) { resolve({ err: String((e && e.message) || e) }); return; }
          setTimeout(function () {
            const list = wx.getStorageSync('project-list') || [];
            const ok = list.filter((x) => x.pid === 'P-D2-OK')[0];
            const bad = list.filter((x) => x.pid === 'P-D2-BAD')[0];
            resolve({
              importOk: page.data.importOk, importMsg: page.data.importMsg,
              okLanded: !!ok, badLanded: !!bad, badRoomsType: bad ? typeof bad.rooms : '-',
              listCount: list.length, syncCalls: (getApp().__syncCalls || 0) - (wx.__syncBase || 0)
            });
          }, 3000);
        },
        fail(err) { resolve({ err: '写文件失败 ' + String(err && err.errMsg) }); }
      });
    }));
    say('A1/D 导入一半脏一半好的备份（迁移页 doImport 真入口）：' + JSON.stringify(A));
    say('    提示文案=' + JSON.stringify(A.importMsg));
    say('    好数据落库=' + A.okLanded + '，脏数据落库=' + A.badLanded + '；导入后补上报次数=' + A.syncCalls + '（应为 1，且只做计数不真上传）');

    const aExc = [];
    mini.on('exception', (e) => aExc.push(String((e && (e.message || e.errMsg)) || JSON.stringify(e)).slice(0, 180)));
    await mini.reLaunch('/pages/history/history');
    await wait(2200);
    const h = await (await mini.currentPage()).data();
    const hList = ((h && h.list) || []).map((x) => String(x.pid));
    await mini.screenshot({ path: DIR + 'drill2-A-history.png' });
    say('A2 客户档案页：真机异常 ' + aExc.length + ' 条 → ' + (aExc[0] || '(无)') +
      '；渲染 ' + hList.length + ' 条；脏条在列表=' + (hList.indexOf('P-D2-BAD') >= 0) +
      '，好条在列表=' + (hList.indexOf('P-D2-OK') >= 0));

    await modalConfirm();
    const delBad = await pageCall('delByPid', ['P-D2-BAD']);
    await wait(1500);
    const left = await mini.evaluate(() => {
      const l = wx.getStorageSync('project-list') || [];
      return { count: l.length, bad: l.filter((x) => x.pid === 'P-D2-BAD').length };
    });
    await modalRestore();
    say('A3 删掉那条脏记录：' + JSON.stringify(delBad) + ' → 存储里脏条剩 ' + left.bad + '，项目总数 ' + left.count);

    // ================= B 清空当前 =================
    const B0 = await mini.evaluate(() => new Promise((resolve) => {
      const fsx = wx.getFileSystemManager();
      const p1 = wx.env.USER_DATA_PATH + '/drill2-ref.jpg';
      const p2 = wx.env.USER_DATA_PATH + '/drill2-draft.jpg';
      let n = 0;
      const bump = () => {
        if (++n < 2) return;
        const keep = (wx.getStorageSync('project-list') || []).filter((x) => x.pid !== 'P-D2-PHOTO');
        keep.unshift({
          pid: 'P-D2-PHOTO', name: '演练-照片', phone: '', addr: '', date: '2026-11-16', time: '09:30',
          rooms: [{ id: 1, name: '客厅', type: '客厅', l: '5', w: '4', h: '2.8', floorArea: '20.0', wallArea: '60.0', photos: [p1], photoMeta: {} }],
          sumFloor: '20', sumWall: '60', quote: null, material: null, construction: {}
        });
        wx.setStorageSync('project-list', keep);
        resolve({ p1: p1, p2: p2 });
      };
      fsx.writeFile({ filePath: p1, data: 'ref', encoding: 'utf8', success: bump, fail: bump });
      fsx.writeFile({ filePath: p2, data: 'draft', encoding: 'utf8', success: bump, fail: bump });
    }));
    await mini.reLaunch('/pages/measure/measure?pid=P-D2-PHOTO');
    await wait(2200);
    const bPre = await mini.evaluate((paths) => {
      const p = getCurrentPages()[getCurrentPages().length - 1];
      const rooms = JSON.parse(JSON.stringify(p.data.rooms || []));
      if (rooms[0]) rooms[0].photos = (rooms[0].photos || []).concat([paths[1]]);
      p.setData({ rooms: rooms });
      const fsx = wx.getFileSystemManager();
      return {
        route: p.route, pid: String(p.data.pid || ''), roomCount: rooms.length,
        existed: paths.map((x) => { try { fsx.accessSync(x); return '在'; } catch (e) { return '缺'; } })
      };
    }, [B0.p1, B0.p2]);
    say('B1 ' + JSON.stringify(bPre) + '（两张照片分别代表：项目引用中 / 只在本次录入）');

    await modalConfirm();
    const cleared = await pageCall('clearAll', []);
    await wait(1800);
    const B1 = await mini.evaluate((paths) => {
      const fsx = wx.getFileSystemManager();
      const still = (wx.getStorageSync('project-list') || []).filter((x) => x.pid === 'P-D2-PHOTO')[0];
      const st = (f) => { try { fsx.accessSync(f); return '还在'; } catch (e) { return '已被删'; } };
      return {
        modal: wx.__lastModalTitle || '(没弹确认)',
        refFile: st(paths[0]), draftFile: st(paths[1]),
        projectStill: !!still, refsInside: still ? JSON.stringify((still.rooms[0] || {}).photos) : '-'
      };
    }, [B0.p1, B0.p2]);
    await modalRestore();
    say('B2 点「清空当前」(' + JSON.stringify(cleared) + ')：被项目引用的照片=' + B1.refFile +
      '（应为还在），只在本次录入的=' + B1.draftFile + '（应为已被删）');
    say('    确认弹窗=' + JSON.stringify(B1.modal) + '；项目仍在列表=' + B1.projectStill + '，它仍引用=' + B1.refsInside);
    await mini.screenshot({ path: DIR + 'drill2-B-measure.png' });

    // ================= C saveProject 写库失败 =================
    const seed = await mini.evaluate(() => {
      const demo = require('utils/demo.js');
      const key = Object.keys(demo.PARTS).filter((k) => demo.PARTS[k].src === 'manual')[0];
      const list = wx.getStorageSync('project-list') || [];
      const p = list.filter((x) => x.pid === 'P-D2-OK')[0];
      if (!p) return { key: key, seeded: false };
      p.rooms = p.rooms || [];
      if (p.rooms[0]) p.rooms[0].demo = { [key]: { on: true, qty: 1, auto: false } };
      wx.setStorageSync('project-list', list);
      return { key: key, seeded: true };
    });
    const C0 = await mini.evaluate(() => {
      const app = getApp();
      if (!app.__origSave) app.__origSave = app.saveProject;
      app.saveProject = function () { return false; };
      if (!wx.__origToast) wx.__origToast = wx.showToast;
      wx.showToast = function (o) { wx.__toasts.push((o && o.title) || ''); };
      return true;
    });
    await mini.reLaunch('/pages/quote/quote?pid=P-D2-OK');
    await wait(2400);

    // C1 报价口径 saveSetup
    const c1 = await mini.evaluate(() => {
      const p = getCurrentPages()[getCurrentPages().length - 1];
      wx.__toasts = [];
      try { p.saveSetup.call(p); return { ok: true, pid: String(p.data.pid || '') }; }
      catch (e) { return { ok: false, err: String((e && e.message) || e).slice(0, 150) }; }
    });
    await wait(700);
    const c1r = await mini.evaluate(() => ({ toasts: wx.__toasts.slice() }));
    say('C1 报价页 saveSetup（写库返回 false）：' + JSON.stringify(c1) + ' 提示=' + JSON.stringify(c1r.toasts) + '（应含「保存失败，请重试」）');

    // C2 现场记录改数量 → afterRecChange
    const c2 = await mini.evaluate((key) => {
      const p = getCurrentPages()[getCurrentPages().length - 1];
      const recs = (p.data.records || []).length;
      wx.__toasts = [];
      let call = '(没有现场记录)';
      if (recs) {
        try {
          p.onRecDemoQty.call(p, { currentTarget: { dataset: { ri: 0, k: key } }, detail: { value: '7.5' } });
          call = '已调用 ri=0 k=' + key;
        } catch (e) { call = '调用异常 ' + String((e && e.message) || e).slice(0, 120); }
      }
      return { recs: recs, call: call };
    }, seed.key);
    await wait(1000);
    const c2r = await mini.evaluate((key) => {
      const p = (wx.getStorageSync('project-list') || []).filter((x) => x.pid === 'P-D2-OK')[0];
      const r = p && Array.isArray(p.rooms) ? p.rooms[0] : null;
      const q = (r && r.demo && r.demo[key]) || null;
      return { toasts: wx.__toasts.slice(), storedQty: q ? q.qty : '(该项不在库里)' };
    }, seed.key);
    say('C2 报价页改拆除数量（写库失败）：' + c2.call + '，现场记录 ' + c2.recs + ' 条');
    say('    提示=' + JSON.stringify(c2r.toasts) + '；库里数量=' + JSON.stringify(c2r.storedQty) + '（写库失败应仍是 1，不能被假成功覆盖）');

    // C3 重新估算：改价记录没清掉就不能重算
    await mini.evaluate(() => {
      const list = wx.getStorageSync('project-list') || [];
      const p = list.filter((x) => x.pid === 'P-D2-OK')[0];
      if (p) { p.quoteEdits = [{ gi: null, mk: null, n: '客厅·墙面贴瓷砖', amount: 1858 }]; wx.setStorageSync('project-list', list); }
      return true;
    });
    await mini.reLaunch('/pages/quote/quote?pid=P-D2-OK');
    await wait(2400);
    const c3 = await mini.evaluate(() => {
      const p = getCurrentPages()[getCurrentPages().length - 1];
      wx.__calc = 0;
      if (!p.__origCalc) { p.__origCalc = p.calcWithLogin; }
      p.calcWithLogin = function () { wx.__calc++; };
      if (!wx.__origModal) wx.__origModal = wx.showModal;
      wx.showModal = function (o) { const res = { confirm: true, cancel: false }; if (o && o.success) o.success(res); };
      wx.__toasts = [];
      try { p.calcAfterReadiness.call(p); return { ok: true }; }
      catch (e) { return { ok: false, err: String((e && e.message) || e).slice(0, 150) }; }
    });
    await wait(900);
    const c3r = await mini.evaluate(() => {
      const p = (wx.getStorageSync('project-list') || []).filter((x) => x.pid === 'P-D2-OK')[0];
      if (wx.__origModal) { wx.showModal = wx.__origModal; delete wx.__origModal; }
      return { toasts: wx.__toasts.slice(), calcCalls: wx.__calc, editsLeft: !!(p && p.quoteEdits) };
    });
    say('C3 重新估算（清改价记录写库失败）：' + JSON.stringify(c3) + ' 提示=' + JSON.stringify(c3r.toasts));
    say('    实际重算次数=' + c3r.calcCalls + '（应为 0）；库里改价记录还在=' + c3r.editsLeft + '（应为 true）');

    // C4 还原真实写库后再存一次：不该有提示，且真的写进去
    const c4 = await mini.evaluate(() => {
      const app = getApp();
      if (app.__origSave) { app.saveProject = app.__origSave; }
      if (wx.__origToast) { wx.showToast = wx.__origToast; }
      wx.__toasts = [];
      const p = getCurrentPages()[getCurrentPages().length - 1];
      try { p.saveSetup.call(p); return { ok: true }; } catch (e) { return { ok: false, err: String((e && e.message) || e).slice(0, 150) }; }
    });
    await wait(900);
    const c4r = await mini.evaluate((key) => {
      const p = (wx.getStorageSync('project-list') || []).filter((x) => x.pid === 'P-D2-OK')[0];
      return { toasts: wx.__toasts.slice(), hasSetup: !!(p && p.quoteSetup), storedQty: p && p.rooms && p.rooms[0] && p.rooms[0].demo ? p.rooms[0].demo[key] : null };
    }, seed.key);
    say('C4 换回真实 saveProject 后再存口径：' + JSON.stringify(c4) + ' 提示=' + JSON.stringify(c4r.toasts) +
      '（应为空）；库里已有报价口径=' + c4r.hasSetup + '，拆除项=' + JSON.stringify(c4r.storedQty));
  } catch (e) {
    failed = String((e && (e.stack || e.message)) || e).slice(0, 400);
    say('演练出错：' + failed);
  }

  // ================= 恢复 =================
  const back = await mini.evaluate((dump) => {
    const app = getApp();
    if (app.__origSave) { app.saveProject = app.__origSave; delete app.__origSave; }
    if (wx.__origToast) { wx.showToast = wx.__origToast; }
    if (wx.__origChoose) { wx.chooseMessageFile = wx.__origChoose; }
    if (wx.__origModal) { wx.showModal = wx.__origModal; }
    app.syncToCloud = app.__origSyncToCloud || app.syncToCloud;
    const original = (dump['project-list'] || []).length;
    wx.clearStorageSync();
    Object.keys(dump).forEach((k) => { try { wx.setStorageSync(k, dump[k]); } catch (e) {} });
    const files = ['/drill2-import.json', '/drill2-ref.jpg', '/drill2-draft.jpg'];
    files.forEach((f) => { try { wx.getFileSystemManager().unlinkSync(wx.env.USER_DATA_PATH + f); } catch (e) {} });
    const now = wx.getStorageSync('project-list') || [];
    return {
      keys: (wx.getStorageInfoSync().keys || []).length,
      projects: now.length, original: original,
      drillLeft: now.filter((x) => String(x.pid).indexOf('P-D2') === 0).length,
      filesLeft: files.filter((f) => {
        try { wx.getFileSystemManager().accessSync(wx.env.USER_DATA_PATH + f); return true; } catch (e) { return false; }
      }),
      syncStillStubbed: getApp().syncToCloud === app.__origSyncToCloud ? '已还原' : '已还原(计数替身已摘)'
    };
  }, snap.dump);
  say('恢复：键数=' + back.keys + '，项目数=' + back.projects + '（快照 ' + back.original + '），演练残留项目=' + back.drillLeft + '，残留文件=' + JSON.stringify(back.filesLeft));

  fs.writeFileSync(DIR + 'drill2-report.txt', out.join('\n'), 'utf8');
  await mini.disconnect();
})().catch((e) => { say('演练脚本自身失败：' + ((e && e.stack) || e)); process.exitCode = 1; });
