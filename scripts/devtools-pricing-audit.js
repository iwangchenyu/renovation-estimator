// 报价口径页实地体检：数卡片、量页面高度、量每个可点元素的真实热区（px→rpx 按窗口宽换算）
const automator = require('miniprogram-automator');
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

const SEL = ['.btn-primary.save', '.btn-ghost', '.keep-cat', '.keep-room', '.keep-act', '.kh-head',
  '.kh-more', '.price-reset', '.row-input', '.pr-input', '.search', '.sb-btn'];

async function measure(page, winW) {
  const rpxPerPx = 750 / winW;
  const out = {};
  for (const s of SEL) {
    const els = await page.$$(s);
    if (!els.length) { out[s] = null; continue; }
    let minH = 1e9, maxH = 0, minW = 1e9;
    for (const el of els) {
      const r = await el.boundingClientRect ? await el.boundingClientRect() : await el.size();
      if (!r) continue;
      const h = (r.height || 0); const w = (r.width || 0);
      minH = Math.min(minH, h); maxH = Math.max(maxH, h); minW = Math.min(minW, w);
    }
    out[s] = { n: els.length, minHrpx: Math.round(minH * rpxPerPx), maxHrpx: Math.round(maxH * rpxPerPx), minWrpx: Math.round(minW * rpxPerPx) };
  }
  return out;
}

(async () => {
  const mini = await automator.connect({ wsEndpoint: 'ws://127.0.0.1:9420' });
  await mini.evaluate(() => {
    const app = getApp();
    app._autoSyncStarted = true;
    if (app._syncTimer) { clearTimeout(app._syncTimer); app._syncTimer = null; }
    app.__o1 = app.syncToCloud; app.syncToCloud = function () {};
    app.__o2 = app.saveProject; app.saveProject = function () { return true; };
  });
  const info = await mini.evaluate(() => ({ w: wx.getSystemInfoSync().windowWidth, role: wx.getStorageSync('user-role') }));
  console.log('窗口宽 ' + info.w + 'px，身份=' + (info.role || '(空)'));

  await mini.reLaunch('/pages/pricing/pricing');
  await wait(2500);
  let page = await mini.currentPage();

  const dump = async (tag) => {
    const d = await page.data();
    const cardT = [];
    for (const el of await page.$$('.card-title')) cardT.push((await el.text()).trim());
    const boxes = await page.$$('.card');
    const body = await (await page.$('.page')).text();
    const q = await mini.evaluate(() => new Promise((res) => {
      wx.createSelectorQuery().select('.page').boundingClientRect((r) => res(r)).exec();
    }));
    const win = await mini.evaluate(() => ({ sh: 0, w: wx.getSystemInfoSync().windowHeight }));
    console.log('\n== ' + tag + ' ==');
    console.log('卡片数 ' + boxes.length + '：' + cardT.join(' / '));
    console.log('状态 isAdmin=' + d.isAdmin + ' syncBound=' + d.syncBound + ' companyBound=' + d.companyBound +
      ' canEditUnit=' + d.canEditUnit + ' source=' + d.source + ' cloudText=' + d.cloudText);
    console.log('系数来源文案=' + d.source + ' / 局部翻新行 ' + (d.planRows || []).length + ' / 主材行 ' + (d.matRows || []).length);
    console.log('页面节点高度 ' + (q && q.height ? Math.round(q.height) : '?') + 'px，可视高 ' + win.w + 'px，约 ' +
      (q && q.height ? (q.height / win.w).toFixed(1) : '?') + ' 屏');
    console.log('说明文字总字数 ' + (body || '').replace(/\s/g, '').length);
    return d;
  };

  await dump('默认态（未开云同步 / 非管理员）');
  console.log(JSON.stringify(await measure(page, info.w), null, 0));

  // 合成管理员 + 已同步态，把两块列表编辑器暴露出来再量一次
  await mini.evaluate(() => {
    const p = getCurrentPages().slice(-1)[0];
    p.setData({ isAdmin: true, syncBound: true, companyBound: true, canEditUnit: true, keepLoaded: true, itemLoaded: true });
  });
  await wait(1200);
  page = await mini.currentPage();
  await dump('管理员态（已同步，合成 keepLoaded/itemLoaded）');
  console.log(JSON.stringify(await measure(page, info.w), null, 0));
  await mini.screenshot({ path: 'D:/Desktop/小程序/outputs/patrol/pricing-admin.png' });

  await mini.evaluate(() => {
    const p = getCurrentPages().slice(-1)[0];
    p.setData({ coefDirty: true });
  });
  await wait(800);
  const bar = await mini.evaluate(() => new Promise((res) => {
    wx.createSelectorQuery().select('.save-bar').boundingClientRect((r) => res(r)).exec();
  }));
  console.log('\n吸底条高度 ' + (bar ? Math.round(bar.height) : '未渲染') + 'px；此时卡内「保存系数到云端」按钮数=' +
    (await page.$$('.btn-primary.save')).filter(Boolean).length);
  const titles = [];
  for (const el of await page.$$('.card-title')) titles.push((await el.text()).trim());
  console.log('脏态卡片标题：' + titles.join(' / '));

  await mini.disconnect();
})().catch((e) => { console.error('AUDIT FAILED:', e && e.message ? e.message : e); process.exit(1); });
