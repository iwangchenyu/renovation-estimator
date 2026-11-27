// 全站 UX 演练（只读）：逐路由进去，量页面高度屏数与文字总量，再逐个 tap 页面里挂了 bindtap 的控件，
// 看它到底是「有反应」还是「按下去什么也没发生」。静态审计只能证明 handler 存在，证明不了按了有效。
// 保险销（两道，缺一不可）：
// ① 请求闸门＝主力——掐掉 syncToCloud / startAutoSync，并把 wx.request 里所有「非只读 action」直接拦掉，
//    拦到的 action 记进 wx.__blockedReq 供事后核对。名字过滤会漏（createInvite 这种驼峰名曾被放过，
//    2026-11-18 演练因此真把公司邀请码撤销重发了一次），所以安全边界必须落在请求层，不能只靠正则。
// ② 名字黑名单＝补充——只用来躲开那些不走网络、点一下就不可逆的本地动作（清空/删除/导入覆盖/退出登录）。
// showModal 一律自动取消，结束恢复存储快照。
const automator = require('miniprogram-automator');
const fs = require('fs');
const path = require('path');
const DIR = 'D:/Desktop/小程序/outputs/patrol/';
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

const APP = JSON.parse(fs.readFileSync('D:/Desktop/小程序/miniprogram/app.json', 'utf8'));
const ALL = APP.pages.map((p) => '/' + p)
  .concat((APP.subpackages || APP.subPackages || []).flatMap((s) => s.pages.map((p) => '/' + s.root + '/' + p)));

// 只读 action 白名单：不在里面的 wx.request 一律拦下并记账
const READ_ACTIONS = ['get_company_settings', 'get_company_team', 'get_invite_info', 'get_quote_config',
  'get_share', 'list_feedback', 'list_item_prices', 'list_room_items', 'pull', 'read_feedback', 'get_pricing'];

// 有后果的入口一律跳过：写库、删数据、上传、导出、分享、登录绑定、开关同步、撤销、导入覆盖
// 不加 \b：驼峰命名（createInvite / doImport / cleanStorage）中间没有词边界，加了下限就形同虚设
const DANGER = /(save|submit|del|remove|clear|清空|export|xlsx|upload|share|pay|recharge|unbind|logout|login|bind|sync|push|pull|migrat|import|导入|restore|reset|undo|recover|close|quit|kill|startAuto|creat|invite|撤销|new[A-Z]|apply|send|gen)/i;

// 从 wxml 里挑出挂了 bindtap/catchtap 的节点：返回 [{handler, selector}]
function tapsOf(wxmlFile) {
  const src = fs.readFileSync(wxmlFile, 'utf8');
  const out = [];
  const re = /<([a-z-]+)((?:[^>"']|"[^"]*"|'[^']*')*?)\s(bind|catch)tap="([^"{}]+)"/g;
  let m;
  while ((m = re.exec(src))) {
    const attrs = m[2];
    const handler = m[4].trim();
    const cls = /class="([^"{}]+)"/.exec(attrs);
    const id = /id="([^"{}]+)"/.exec(attrs);
    if (!cls && !id) continue;
    const selector = id ? '#' + id[1] : '.' + cls[1].trim().split(/\s+/)[0];
    out.push({ tag: m[1], handler, selector });
  }
  return out;
}

const rows = [];
const problems = [];

(async () => {
  const mini = await automator.connect({ wsEndpoint: 'ws://127.0.0.1:9420' });
  console.log('已连接模拟器（UX 演练）');

  const snap = await mini.evaluate(() => {
    const keys = wx.getStorageInfoSync().keys || [];
    const dump = {};
    keys.forEach((k) => { dump[k] = wx.getStorageSync(k); });
    return { keys, dump };
  });

  const logs = [];
  mini.on('exception', (e) => logs.push('[exception] ' + String((e && (e.message || e.errMsg)) || JSON.stringify(e)).slice(0, 200)));
  mini.on('console', (m) => {
    if (!m || (m.type !== 'error' && m.type !== 'warning')) return;
    let t = '';
    try { t = (m.args || []).map((a) => String(a && (a.value !== undefined ? a.value : a.text || JSON.stringify(a)))).join(' '); } catch (e) { t = '(取不到)'; }
    logs.push('[' + m.type + '] ' + t.slice(0, 200));
  });

  await mini.evaluate((READ) => {
    const app = getApp();
    app._autoSyncStarted = true;
    if (app._syncTimer) { clearTimeout(app._syncTimer); app._syncTimer = null; }
    app.__origSync = app.syncToCloud;
    app.syncToCloud = function () { wx.__blocked = (wx.__blocked || 0) + 1; };
    wx.__origModal = wx.showModal;
    wx.showModal = function (o) {
      wx.__modals = wx.__modals || [];
      wx.__modals.push((o && o.title) || '');
      if (o && o.success) o.success({ confirm: false, cancel: true });
    };
    wx.__origToast = wx.showToast;
    wx.showToast = function (o) { wx.__toasts = wx.__toasts || []; wx.__toasts.push(String((o && o.title) || '')); if (o && o.success) o.success({}); };
    ['chooseMedia', 'chooseMessageFile', 'makePhoneCall', 'setClipboardData', 'saveImageToPhotosAlbum', 'previewImage', 'showActionSheet'].forEach((n) => {
      if (!wx[n]) return;
      wx['__orig_' + n] = wx[n];
      wx[n] = function (o) {
        wx.__native = wx.__native || [];
        wx.__native.push(n + ':' + String((o && (o.title || (o.itemList && o.itemList.join('|')))) || ''));
        if (o && o.fail) o.fail({ errMsg: 'automated: skipped' });
      };
    });
    // 请求闸门：非只读 action 一律不出本机（名字黑名单只是补充，真正的边界在这里）
    wx.__blockedReq = [];
    const origReq = wx.request;
    wx.__origReq = origReq;
    wx.request = function (o) {
      let act = '';
      try { act = (o && typeof o.data === 'string') ? (JSON.parse(o.data).action || '') : ((o && o.data && o.data.action) || ''); } catch (e) {}
      if (act && READ.indexOf(act) < 0) {
        wx.__blockedReq.push(act);
        if (o && o.fail) o.fail({ errMsg: 'blocked-by-write-gate' });
        return { abort() {} };
      }
      return origReq.apply(wx, arguments);
    };
    return true;
  }, READ_ACTIONS);

  for (const route of ALL) {
    const file = 'D:/Desktop/小程序/miniprogram/' + route.slice(1) + '.wxml';
    if (!fs.existsSync(file)) { problems.push(route + ' wxml 文件不存在：' + file); continue; }
    const before = logs.length;
    const r = { route, screens: null, chars: 0, taps: 0, dead: [], jumped: [], errored: [], shot: '' };
    try {
      await mini.reLaunch(route);
      await wait(1400);
      let page = await mini.currentPage();
      const size = await mini.evaluate(() => new Promise((res) => {
        wx.createSelectorQuery().select('.page').boundingClientRect((rect) => {
          const win = wx.getWindowInfo ? wx.getWindowInfo() : wx.getSystemInfoSync();
          res({ h: rect && rect.height, vh: win.windowHeight });
        }).exec();
      }));
      if (size && size.h) {
        r.screens = +(size.h / (size.vh || 753)).toFixed(1);
        if (r.screens > 6) problems.push(route + ' 页面高 ' + Math.round(size.h) + 'px ≈ ' + r.screens + ' 屏，首屏到内容要滚很久');
      }
      const body = await (await page.$('view')).text().catch(() => '');
      r.chars = (body || '').replace(/\s/g, '').length;
      if (r.chars > 9000) problems.push(route + ' 单页可见文字 ' + r.chars + ' 字');

      const cand = [];
      const seen = {};
      tapsOf(file).forEach((t) => {
        if (DANGER.test(t.handler)) return;
        const key = t.selector + '#' + t.handler;
        if (seen[key]) return;
        seen[key] = 1;
        cand.push(t);
      });
      for (const t of cand.slice(0, 14)) {
        let el = null;
        try { el = await page.$(t.selector); } catch (e) { continue; }
        if (!el) continue;
        r.taps++;
        const dataBefore = JSON.stringify(await page.data().catch(() => ({})) || {}).slice(0, 40000);
        const l0 = logs.length;
        try { await el.tap(); } catch (e) { r.errored.push(t.selector + '(' + t.handler + ') tap 抛错:' + e.message.slice(0, 80)); continue; }
        await wait(600);
        const after = logs.slice(l0);
        const crashed = after.filter((l) => l.indexOf('[exception]') === 0 || l.indexOf('[error]') === 0);
        if (crashed.length) r.errored.push(t.selector + '(' + t.handler + ') ' + crashed[0].slice(0, 120));
        let cur;
        try { page = await mini.currentPage(); cur = page.path; } catch (e) { continue; }
        if (cur !== route.slice(1)) { r.jumped.push(t.selector + '→' + cur); await mini.reLaunch(route); await wait(900); page = await mini.currentPage(); continue; }
        const dataAfter = JSON.stringify(await page.data().catch(() => ({})) || {}).slice(0, 40000);
        const state = await mini.evaluate(() => ({ toasts: (wx.__toasts || []).length, modals: (wx.__modals || []).length }));
        if (dataAfter === dataBefore && !state.toasts && !state.modals && !crashed.length) {
          r.dead.push(t.selector + '(' + t.handler + ')');
        }
        await mini.evaluate(() => { wx.__toasts = []; wx.__modals = []; });
      }
      r.dead.forEach((d) => problems.push(route + ' 点了没反应：' + d + '（数据没变、没跳转、没提示、没报错）'));
      r.errored.forEach((d) => problems.push(route + ' tap 后报错：' + d));
    } catch (e) {
      r.crash = String((e && e.message) || e).slice(0, 200);
      problems.push(route + ' 演练中断：' + r.crash);
    }
    rows.push(r);
    console.log(route + '  高 ' + (r.screens === null ? '?' : r.screens + ' 屏') + '  文字 ' + r.chars +
      '  试点 ' + r.taps + '  没反应 ' + r.dead.length + '  报错 ' + r.errored.length + '  跳转 ' + r.jumped.length);
  }

  const tail = await mini.evaluate((dump) => {
    wx.clearStorageSync();
    Object.keys(dump).forEach((k) => { try { wx.setStorageSync(k, dump[k]); } catch (e) {} });
    const app = getApp();
    if (app.__origSync) { app.syncToCloud = app.__origSync; delete app.__origSync; }
    if (wx.__origModal) { wx.showModal = wx.__origModal; delete wx.__origModal; }
    if (wx.__origToast) { wx.showToast = wx.__origToast; delete wx.__origToast; }
    if (wx.__origReq) { wx.request = wx.__origReq; delete wx.__origReq; }
    ['chooseMedia', 'chooseMessageFile', 'makePhoneCall', 'setClipboardData', 'saveImageToPhotosAlbum', 'previewImage', 'showActionSheet'].forEach((n) => {
      if (wx['__orig_' + n]) { wx[n] = wx['__orig_' + n]; delete wx['__orig_' + n]; }
    });
    const theme = wx.getStorageSync('ui-theme');
    return { keys: (wx.getStorageInfoSync().keys || []).length, blocked: wx.__blocked || 0, theme,
      modals: (wx.__modals || []).length, blockedReq: (wx.__blockedReq || []).join(','),
      native: (wx.__native || []).length };
  }, snap.dump);

  fs.writeFileSync(DIR + 'ux-sweep.json', JSON.stringify({ rows, problems, tail }, null, 2), 'utf8');
  console.log('\n================ 疑似问题 ' + problems.length + ' 条 ================');
  problems.forEach((p) => console.log('· ' + p));
  console.log('\n恢复：存储键 ' + tail.keys + '（原 ' + snap.keys.length + '），被掐掉的上推 ' + tail.blocked + ' 次，主题=' + JSON.stringify(tail.theme) +
    '，闸门拦下的写请求 ' + (tail.blockedReq ? tail.blockedReq : '0 次') + '，被拦的原生调用 ' + tail.native + ' 次');
  await mini.disconnect();
})().catch((e) => { console.log('脚本失败：' + ((e && e.stack) || e)); process.exitCode = 1; });
