// 真模拟器定向演练（逐个把可疑路径走一遍并取证）：
// A. 导入形状坏掉的备份 → 客户档案列表页是否白屏（异常 + 渲染条数 + 截图）
// B. 量房页「清空当前」是否删掉已存项目仍在引用的本机照片
// C. 回归：历史列表删除→撤销；报价页厨房门平开/推拉能否存住
// 调页面方法走逻辑层 getCurrentPages()，automator 0.13 的 page.callMethod 在本项目不生效。
// 保险销：掐掉 syncToCloud + _autoSyncStarted，弹窗按需要替身；结束时按快照恢复存储并删演练文件。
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
    wx.__origShowModal = wx.showModal;
    return dump;
  });
  say('已连接，存储快照 ' + Object.keys(snap).length + ' 键，上推已掐掉');

  async function pageCall(name, args) {
    return mini.evaluate((n, as) => {
      const ps = getCurrentPages();
      const p = ps[ps.length - 1];
      if (!p) return { ok: false, err: '没有页面实例' };
      if (typeof p[n] !== 'function') return { ok: false, err: '页面上没有 ' + n + ' 方法', route: p.route };
      try { p[n].apply(p, as || []); return { ok: true, route: p.route }; }
      catch (e) { return { ok: false, err: String((e && (e.message || e)) || e).slice(0, 200), route: p.route }; }
    }, name, args || []);
  }

  // ================= A. 坏数据导入 =================
  const A = await mini.evaluate(() => new Promise((resolve) => {
    const bad = {
      version: 1, exportedAt: '2026-11-16',
      projects: [{
        pid: 'P-DRILL-BAD', name: '演练-坏数据', phone: '13900000000', addr: '演练小区1-1',
        date: '2026-11-16', time: '09:00', rooms: {}, sumFloor: '88', sumWall: '200'
      }]
    };
    const path = wx.env.USER_DATA_PATH + '/drill-bad.json';
    wx.getFileSystemManager().writeFile({
      filePath: path, data: JSON.stringify(bad), encoding: 'utf8',
      success() {
        require('utils/migration.js').importFromFile(path, { overwrite: false }).then((r) => {
          const list = wx.getStorageSync('project-list') || [];
          const hit = list.filter((p) => p.pid === 'P-DRILL-BAD')[0];
          resolve({ importOk: true, result: r, landed: !!hit, roomsType: hit ? typeof hit.rooms : '-', listCount: list.length });
        }, (e) => resolve({ importOk: false, err: String((e && e.message) || e) }));
      },
      fail(err) { resolve({ importOk: false, err: '写文件失败 ' + String(err && err.errMsg) }); }
    });
  }));
  say('A1 导入坏备份（rooms 是对象）：' + JSON.stringify(A));

  const aExc = [];
  mini.on('exception', (e) => aExc.push(String((e && (e.message || e.errMsg)) || JSON.stringify(e)).slice(0, 200)));
  await mini.reLaunch('/pages/history/history');
  await wait(2000);
  const histData = await (await mini.currentPage()).data();
  await mini.screenshot({ path: DIR + 'drill-A-history.png' });
  say('A2 打开客户档案：真机异常 ' + aExc.length + ' 条 → ' + (aExc[0] || '(无)'));
  say('    列表渲染条数=' + JSON.stringify(((histData && histData.list) || []).length) + '（存储里此刻有 ' + A.listCount + ' 个项目）');

  // 清掉坏项目，别影响后面的演练
  await mini.evaluate(() => {
    const l = (wx.getStorageSync('project-list') || []).filter((p) => String(p.pid) !== 'P-DRILL-BAD');
    wx.setStorageSync('project-list', l);
    return l.length;
  });

  // ================= B. 清空当前删照片 =================
  const B0 = await mini.evaluate(() => new Promise((resolve) => {
    const fsx = wx.getFileSystemManager();
    const p1 = wx.env.USER_DATA_PATH + '/drill-photo-1.jpg';
    const p2 = wx.env.USER_DATA_PATH + '/drill-photo-2.jpg';
    let done = 0;
    const bump = () => {
      if (++done < 2) return;
      const list = wx.getStorageSync('project-list') || [];
      list.unshift({
        pid: 'P-DRILL-PHOTO', name: '演练-照片', phone: '', addr: '', date: '2026-11-16', time: '09:10',
        rooms: [{ id: 1, name: '客厅', l: '5', w: '4', h: '2.8', floorArea: '20', wallArea: '50', photos: [p1, p2] }],
        sumFloor: '20', sumWall: '50', quote: null, material: null, construction: {}
      });
      wx.setStorageSync('project-list', list);
      resolve({ p1, p2, existed: [p1, p2].map((p) => { try { fsx.accessSync(p); return 1; } catch (e) { return 0; } }) });
    };
    fsx.writeFile({ filePath: p1, data: 'xx', encoding: 'utf8', success: bump, fail: bump });
    fsx.writeFile({ filePath: p2, data: 'yy', encoding: 'utf8', success: bump, fail: bump });
  }));
  say('B1 造已存项目，rooms 引用 2 个本机照片，清空前存在=' + JSON.stringify(B0.existed));

  await mini.reLaunch('/pages/measure/measure?pid=P-DRILL-PHOTO');
  await wait(2000);
  const mBefore = await (await mini.currentPage()).data();
  say('B2 进量房页：房间数=' + JSON.stringify(((mBefore && mBefore.rooms) || []).length) + '，pid=' + JSON.stringify(mBefore && mBefore.pid));

  await mini.evaluate(() => {
    wx.showModal = function (o) {
      wx.__modalTitle = (o && o.title) || '(无标题)';
      if (o && o.success) o.success({ confirm: true, cancel: false });
      if (o && o.complete) o.complete({ confirm: true, cancel: false });
    };
  });
  const cleared = await pageCall('clearAll', []);
  say('B3 调 clearAll：' + JSON.stringify(cleared));
  await wait(1500);
  const B1 = await mini.evaluate((paths) => {
    const fsx = wx.getFileSystemManager();
    const list = wx.getStorageSync('project-list') || [];
    const still = list.filter((p) => p.pid === 'P-DRILL-PHOTO')[0];
    return {
      modalTitle: wx.__modalTitle || '(没弹确认)',
      filesNow: paths.map((p) => { try { fsx.accessSync(p); return '还在'; } catch (e) { return '已被删'; } }),
      projectStillInList: !!still,
      refsInside: still ? JSON.stringify((still.rooms[0] || {}).photos) : '(项目已不在列表)'
    };
  }, [B0.p1, B0.p2]);
  say('    确认弹窗标题=' + JSON.stringify(B1.modalTitle));
  say('    照片文件=' + JSON.stringify(B1.filesNow) + '；项目仍在列表=' + B1.projectStillInList + '；它仍引用=' + B1.refsInside);

  // ================= C1. 删除 → 撤销 =================
  const C1 = await mini.evaluate(() => {
    const p = wx.env.USER_DATA_PATH + '/drill-undo-photo.jpg';
    try { wx.getFileSystemManager().writeFileSync(p, 'zz', 'utf8'); } catch (e) {}
    const list = wx.getStorageSync('project-list') || [];
    list.unshift({
      pid: 'P-DRILL-UNDO', name: '演练-撤销', phone: '13911', addr: '演练小区2-2',
      date: '2026-11-16', time: '09:20', sumFloor: '10', sumWall: '30',
      rooms: [{ id: 1, name: '客厅', l: '3', w: '3', floorArea: '9', wallArea: '30', photos: [p] }],
      quote: null, material: null, construction: {}
    });
    wx.setStorageSync('project-list', list);
    return { photo: p, count: list.length };
  });
  await mini.reLaunch('/pages/history/history');
  await wait(2000);
  const hData0 = await (await mini.currentPage()).data();
  const n0 = ((hData0 && hData0.list) || []).length;
  await mini.evaluate(() => {
    wx.showModal = function (o) {
      wx.__delModal = (o && o.title) || '';
      if (o && o.success) o.success({ confirm: true, cancel: false });
    };
  });
  const dRes = await pageCall('delByPid', ['P-DRILL-UNDO']);
  await wait(1200);
  const hData1 = await (await mini.currentPage()).data();
  const uRes = await pageCall('undoDelete', []);
  await wait(800);
  const hData2 = await (await mini.currentPage()).data();
  const afterUndo = await mini.evaluate(() => (wx.getStorageSync('project-list') || []).filter((p) => String(p.pid) === 'P-DRILL-UNDO').length);
  say('C1 删除→撤销：删除前列表 ' + n0 + ' 条；delByPid=' + JSON.stringify(dRes) +
    '；删除后列表=' + JSON.stringify(((hData1 && hData1.list) || []).length) + '，撤销条=' + JSON.stringify(hData1 && hData1.undoVisible) +
    '；undoDelete=' + JSON.stringify(uRes) + '；撤销后列表=' + JSON.stringify(((hData2 && hData2.list) || []).length) + '，存储里该项目=' + afterUndo);

  // ================= C2. 厨房门平开能否存住 =================
  const C2 = await mini.evaluate(() => {
    const l = wx.getStorageSync('project-list') || [];
    const p = l.filter((x) => Array.isArray(x.rooms) && x.rooms.length)[0];
    return p ? { pid: String(p.pid), stored: p.quoteSetup && p.quoteSetup.mat && p.quoteSetup.mat.kitchenDoor } : null;
  });
  say('C2 厨房门回归用项目：' + JSON.stringify(C2));
  if (C2) {
    await mini.reLaunch('/pages/quote/quote?pid=' + C2.pid);
    await wait(2200);
    const d0 = await (await mini.currentPage()).data();
    const start = d0 && d0.mat && d0.mat.kitchenDoor;
    const target = start === 'swing' ? 'slide' : 'swing';
    const sRes = await pageCall('setKitchenDoor', [{ currentTarget: { dataset: { m: target } } }]);
    await wait(1600);
    const d1 = await (await mini.currentPage()).data();
    const saved = await mini.evaluate((pid) => {
      const p = (wx.getStorageSync('project-list') || []).filter((x) => String(x.pid) === pid)[0];
      const st = wx.getStorageSync('quote-state');
      return {
        inProject: p && p.quoteSetup && p.quoteSetup.mat && p.quoteSetup.mat.kitchenDoor,
        inDraft: st && st.mat && st.mat.kitchenDoor, draftPid: st ? String(st.pid || '') : ''
      };
    }, C2.pid);
    await mini.reLaunch('/pages/quote/quote?pid=' + C2.pid);
    await wait(2200);
    const d2 = await (await mini.currentPage()).data();
    const back = d2 && d2.mat && d2.mat.kitchenDoor;
    say('    起始=' + JSON.stringify(start) + ' → 切到 ' + target + '：' + JSON.stringify(sRes) +
      '；页面值=' + JSON.stringify(d1 && d1.mat && d1.mat.kitchenDoor) +
      '；存储 项目=' + JSON.stringify(saved.inProject) + ' 草稿=' + JSON.stringify(saved.inDraft) + '（草稿 pid=' + JSON.stringify(saved.draftPid) + '，本次项目 pid=' + C2.pid + '）');
    say('    重进报价页读回=' + JSON.stringify(back) + (back === target ? '  ✓ 存住了' : '  ✗ 没存住'));
  }

  // ================= 恢复 =================
  const back = await mini.evaluate((dump) => {
    wx.clearStorageSync();
    Object.keys(dump).forEach((k) => { try { wx.setStorageSync(k, dump[k]); } catch (e) {} });
    const app = getApp();
    if (app.__origSyncToCloud) { app.syncToCloud = app.__origSyncToCloud; }
    if (wx.__origShowModal) { wx.showModal = wx.__origShowModal; }
    const l = wx.getStorageSync('project-list') || [];
    const drillLeft = l.filter((p) => String(p.pid).indexOf('P-DRILL') === 0).length;
    ['/drill-bad.json', '/drill-photo-1.jpg', '/drill-photo-2.jpg', '/drill-undo-photo.jpg'].forEach((f) => {
      try { wx.getFileSystemManager().unlinkSync(wx.env.USER_DATA_PATH + f); } catch (e) {}
    });
    return { keys: (wx.getStorageInfoSync().keys || []).length, projects: l.length, drillLeft };
  }, snap);
  say('恢复：键数=' + back.keys + '，项目数=' + back.projects + '（原 ' + ((snap['project-list'] || []).length) + '），演练残留=' + back.drillLeft);

  fs.writeFileSync(DIR + 'drill-report.txt', out.join('\n'), 'utf8');
  await mini.disconnect();
})().catch((e) => { say('演练脚本自身失败：' + ((e && e.stack) || e)); process.exitCode = 1; });
