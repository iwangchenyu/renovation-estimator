// 修复复验（模拟器）：M5 我的分组+存储折叠 / M15 工地搜索排序 / M12 报价保存作用域 / M6 两套备份互链
// 只读演练：全程掐掉上报、不点任何会写云端的按钮，结束后按快照恢复存储。
const automator = require('miniprogram-automator');
const DIR = 'D:/Desktop/小程序/outputs/patrol/';
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const results = [];
function chk(name, ok, detail) {
  results.push({ name, ok, detail });
  console.log((ok ? 'PASS ' : 'FAIL ') + name + (detail ? '  → ' + detail : ''));
}

(async () => {
  const mini = await automator.connect({ wsEndpoint: 'ws://127.0.0.1:9420' });
  const exc = [];
  mini.on('exception', (e) => exc.push(String((e && (e.message || e.errMsg)) || JSON.stringify(e)).slice(0, 200)));

  const snap = await mini.evaluate(() => {
    const dump = {};
    (wx.getStorageInfoSync().keys || []).forEach((k) => { dump[k] = wx.getStorageSync(k); });
    const app = getApp();
    app._autoSyncStarted = true;
    if (app._syncTimer) { clearTimeout(app._syncTimer); app._syncTimer = null; }
    app.__origSyncToCloud = app.syncToCloud;
    app.syncToCloud = function () {};
    app.__origSaveProject = app.saveProject;
    return { keys: Object.keys(dump).length, dump };
  });
  console.log('已连接，快照 ' + snap.keys + ' 键，上报已掐掉');

  try {
    // ── 种三条演练工地（名称/地址/时间/照片数/节点数各不重复）──────────────
    await mini.evaluate(() => {
      const photo = wx.env.USER_DATA_PATH + '/fixv-photo.jpg';
      const fsm = wx.getFileSystemManager();
      try { fsm.accessSync(photo); } catch (e) { fsm.writeFileSync(photo, 'p', 'utf8'); }
      const list = (wx.getStorageSync('project-list') || []).filter((x) => String(x.pid).indexOf('P-FV') !== 0);
      const mk = (pid, name, addr, updatedAt, photos, doneNodes) => {
        const cons = {};
        Object.keys(photos).forEach((k) => { cons[k] = photos[k]; });
        const st = {};
        doneNodes.forEach((k) => { st[k] = { done: true }; });
        list.push({ pid: pid, name: name, phone: '13900000000', addr: addr, date: updatedAt, updatedAt: updatedAt, rooms: [], construction: cons, constructionState: st });
      };
      mk('P-FV-A', '演练甲小区', '演练路1号', '2026-11-15 10:00', { demolish: [photo, photo, photo], water: [photo, photo] }, ['demolish']);
      mk('P-FV-B', '演练乙家园', '演练路2号', '2026-11-16 10:00', { paint: [photo] }, ['demolish', 'water', 'tile']);
      mk('P-FV-C', '演练丙·喀喇沁', '演练路9号', '2026-11-14 10:00', {}, []);
      wx.setStorageSync('project-list', list);
      wx.setStorageSync('user-role', 'company');
    });
    const seedInfo = await mini.evaluate(() => ({
      n: (wx.getStorageSync('project-list') || []).filter((x) => String(x.pid).indexOf('P-FV') === 0).length
    }));
    chk('S0 演练工地种入 3 条', seedInfo.n === 3, '实际 ' + seedInfo.n);

    // ══ M15 工地进度：搜索 + 排序 ══════════════════════════════════════
    await mini.reLaunch('/pages/sites/sites');
    await wait(2200);
    let page = await mini.currentPage();
    await mini.screenshot({ path: DIR + 'fixv-sites.png' });
    chk('S1 工具条渲染', (await page.$$('.sort-chip')).length === 3, 'sort-chip ' + (await page.$$('.sort-chip')).length + ' 个');

    const fvOrder = async () => {
      const d = await page.data();
      return ((d && d.list) || []).filter((x) => String(x.pid).indexOf('P-FV') === 0).map((x) => x.pid.replace('P-FV-', ''));
    };
    chk('S2 默认按最近更新', (await fvOrder()).join('') === 'BAC', (await fvOrder()).join(''));

    const chips = await page.$$('.sort-chip');
    await chips[1].tap();
    await wait(700);
    chk('S3 点「照片多」后 A 排最前', (await fvOrder())[0] === 'A', (await fvOrder()).join(''));
    await (await page.$$('.sort-chip'))[2].tap();
    await wait(700);
    chk('S4 点「进度快」后 B 排最前', (await fvOrder())[0] === 'B', (await fvOrder()).join(''));
    await (await page.$$('.sort-chip'))[0].tap();
    await wait(700);

    // 搜索：走真实 onSearch 处理函数（键盘输入事件在自动化里不稳定）
    await mini.evaluate(() => {
      const p = getCurrentPages().slice(-1)[0];
      p.onSearch({ detail: { value: '喀喇沁' } });
    });
    await wait(600);
    let d = await page.data();
    chk('S5 按名称搜到 1 条', ((d.list || []).filter((x) => String(x.pid).indexOf('P-FV') === 0)).length === 1,
      JSON.stringify((d.list || []).map((x) => x.pid)));
    await mini.evaluate(() => {
      const p = getCurrentPages().slice(-1)[0];
      p.onSearch({ detail: { value: '演练路1号' } });
    });
    await wait(600);
    d = await page.data();
    chk('S6 按地址也能命中', ((d.list || []).map((x) => x.pid)).indexOf('P-FV-A') >= 0, JSON.stringify((d.list || []).map((x) => x.pid)));
    await mini.screenshot({ path: DIR + 'fixv-sites-search.png' });
    const clear = await page.$('.search-clear');
    chk('S7 有关键词时清除按钮出现', !!clear);
    if (clear) {
      await clear.tap();
      await wait(700);
      d = await page.data();
      chk('S8 点清除后关键词归零、三条都在', d.keyword === '' && (await fvOrder()).length === 3, 'keyword=' + d.keyword);
    }
    await mini.evaluate(() => {
      const p = getCurrentPages().slice(-1)[0];
      p.onSearch({ detail: { value: '不存在的小区名' } });
    });
    await wait(600);
    const empty = await page.$$('.empty-search');
    const bodyText = await (await page.$('.page')).text();
    chk('S9 搜无结果给出专属空态', bodyText.indexOf('没有匹配的工地') >= 0, '空态节点 ' + empty.length + ' 个 / 文案命中 ' + (bodyText.indexOf('没有匹配的工地') >= 0));
    await mini.evaluate(() => { getCurrentPages().slice(-1)[0].clearSearch(); });
    await wait(500);

    // ══ M5 我的：三分组 + 存储卡折叠 ════════════════════════════════════
    await mini.reLaunch('/pages/mine/mine');
    await wait(2600);
    page = await mini.currentPage();
    await mini.screenshot({ path: DIR + 'fixv-mine.png' });
    const titles = [];
    for (const el of await page.$$('.sec-title')) titles.push((await el.text()).trim());
    chk('M5-1 分组标题按 数据/配置/帮助 分段', titles.join('|') === '我的数据|公司与配置|关于与帮助', titles.join('|'));
    const items = await page.$$('.menu-item');
    chk('M5-2 分组后入口总数不变', items.length >= 6, items.length + ' 个入口');

    chk('M5-3 默认折叠：摘要行在、明细不在', (await page.$$('.sc-sum')).length === 1 && (await page.$$('.sc-detail')).length === 0);
    const sumEl = await page.$('.sc-sum-text');
    const sumText = sumEl ? (await sumEl.text()).trim() : '';
    chk('M5-4 折叠行有可读摘要', /缓存|统计中/.test(sumText), sumText);
    chk('M5-5 折叠态点不到「清理」', (await page.$$('.sc-clean')).length === 0);
    await (await page.$('.sc-sum')).tap();
    await wait(900);
    await mini.screenshot({ path: DIR + 'fixv-mine-open.png' });
    chk('M5-6 点开后两条进度条 + 清理入口', (await page.$$('.sc-detail')).length === 1 && (await page.$$('.sc-row')).length === 2 && (await page.$$('.sc-clean')).length === 1,
      'sc-row ' + (await page.$$('.sc-row')).length + ' 个');
    await (await page.$('.sc-sum')).tap();
    await wait(800);
    chk('M5-7 再点收回', (await page.$$('.sc-detail')).length === 0);

    // ══ M12 报价口径：保存按钮写清作用域 ═════════════════════════════════
    await mini.reLaunch('/pages/pricing/pricing');
    await wait(2200);
    page = await mini.currentPage();
    await mini.evaluate(() => { getCurrentPages().slice(-1)[0].setData({ isAdmin: true, coefDirty: true }); });
    await wait(800);
    await mini.screenshot({ path: DIR + 'fixv-pricing.png' });
    const sb = await page.$('.sb-btn');
    const sbText = sb ? (await sb.text()).trim() : '';
    chk('P-1 底部保存按钮点名「系数」', sbText.indexOf('系数') >= 0 && sbText !== '保存', '按钮文案=' + sbText);
    const scopeEl = await page.$('.sb-scope');
    const scopeText = scopeEl ? (await scopeEl.text()).trim() : '';
    chk('P-2 说明单价不在这次保存范围', scopeText.indexOf('单价') >= 0 && (scopeText.indexOf('分区') >= 0 || scopeText.indexOf('卡片') >= 0), scopeText);
    const cardBtns = [];
    for (const el of await page.$$('.btn-primary.save')) cardBtns.push((await el.text()).trim());
    chk('P-3 分区保存按钮各自点名内容', cardBtns.filter((t) => t.length > 3 && t !== '保存').length === cardBtns.length && cardBtns.length >= 4, cardBtns.join(' / '));
    // 不点任何保存：coefDirty 是本地脏标记，不写云端
    await mini.evaluate(() => { getCurrentPages().slice(-1)[0].setData({ coefDirty: false }); });

    // ══ M6 云端同步 ↔ 数据迁移 互链 ═════════════════════════════════════
    await mini.reLaunch('/pages/sync/sync');
    await wait(2000);
    page = await mini.currentPage();
    await mini.screenshot({ path: DIR + 'fixv-sync.png' });
    const diffA = await page.$('.diff-card');
    chk('X-1 同步页有分工说明卡', !!diffA);
    if (diffA) {
      await diffA.tap();
      await wait(1600);
      const p1 = await mini.currentPage();
      chk('X-2 点说明卡真的到了迁移页', String(p1.path).indexOf('migration') >= 0, p1.path);
    }
    await mini.reLaunch('/pages/migration/migration');
    await wait(1800);
    page = await mini.currentPage();
    await mini.screenshot({ path: DIR + 'fixv-migration.png' });
    const diffB = await page.$('.diff-card');
    chk('X-3 迁移页有对称说明卡', !!diffB);
    if (diffB) {
      await diffB.tap();
      await wait(1600);
      const p2 = await mini.currentPage();
      chk('X-4 点说明卡真的回到了同步页', String(p2.path).indexOf('sync') >= 0, p2.path);
    }
    // 导出/导入按钮一律不点：会弹系统文件框或写文件
  } finally {
    await mini.evaluate((dump) => {
      const app = getApp();
      if (app.__origSyncToCloud) app.syncToCloud = app.__origSyncToCloud;
      (wx.getStorageInfoSync().keys || []).forEach((k) => { if (!(k in dump)) { try { wx.removeStorageSync(k); } catch (e) {} } });
      Object.keys(dump).forEach((k) => { try { wx.setStorageSync(k, dump[k]); } catch (e) {} });
      if (app.__origSaveProject) app.saveProject = app.__origSaveProject;
    }, snap.dump);
    console.log('存储与上报已恢复');
  }

  const bad = results.filter((r) => !r.ok);
  console.log('异常 ' + exc.length + ' 条' + (exc.length ? '：' + exc.join(' | ') : ''));
  console.log('复验结论：' + (results.length - bad.length) + '/' + results.length + ' 通过');
  if (bad.length) console.log('未通过：' + bad.map((b) => b.name).join('、'));
  await mini.disconnect();
  if (bad.length || exc.length) process.exit(1);
})().catch((e) => { console.error('DRILL FAILED:', e && e.message ? e.message : e); process.exit(2); });
