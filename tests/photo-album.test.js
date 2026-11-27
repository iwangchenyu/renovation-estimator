// 存到手机 / 按小区命名导出：平台只给 filePath，没有文件名与相册 API，
// 所以这里的重点是「别重复存」「别静默截断」「没信号也能存本地副本」。
const test = require('node:test');
const assert = require('node:assert/strict');

let saved = [];      // 实际交给相册接口的路径，顺序即保存顺序
let saveImpl = null; // 逐张决定 ok / denied / cancel / fail
let downloads = [];
let downloadOk = true;
let modalConfirm = true;
let settingGranted = true;
let toasts = [];
let loadings = [];
let written = null;
let shared = null;
let shareOk = true;

global.wx = {
  env: { USER_DATA_PATH: 'wxfile://usr' },
  downloadFile(o) {
    downloads.push(o.url);
    if (downloadOk) o.success({ statusCode: 200, tempFilePath: 'wxfile://dl-' + downloads.length });
    else o.fail({ errMsg: 'downloadFile:fail' });
  },
  saveImageToPhotosAlbum(o) {
    saved.push(o.filePath);
    const r = saveImpl ? saveImpl(o.filePath, saved.length) : 'ok';
    if (r === 'ok') o.success({});
    else if (r === 'denied') o.fail({ errMsg: 'saveImageToPhotosAlbum:fail auth deny' });
    else if (r === 'cancel') o.fail({ errMsg: 'saveImageToPhotosAlbum:fail cancel' });
    else o.fail({ errMsg: 'saveImageToPhotosAlbum:fail' });
  },
  showLoading(o) { loadings.push(o.title); },
  hideLoading() {},
  showToast(o) { toasts.push(o && o.title); },
  showModal(o) { o.success({ confirm: modalConfirm, cancel: !modalConfirm }); },
  openSetting(o) {
    o.success({ authSetting: { 'scope.writePhotosAlbum': settingGranted } });
  },
  getFileSystemManager() {
    return {
      readFile(o) { o.success({ data: new Uint8Array([1, 2, 3]).buffer }); },
      writeFile(o) { written = o; o.success({}); }
    };
  }
};

const album = require('../miniprogram/utils/photo-album.js');

function reset() {
  saved = []; saveImpl = null; downloads = []; downloadOk = true;
  modalConfirm = true; settingGranted = true;
  toasts = []; loadings = []; written = null; shared = null; shareOk = true;
  wx.shareFileMessage = function (o) {
    shared = o;
    if (shareOk) o.success({});
    else o.fail({ errMsg: 'shareFileMessage:fail cancel' });
  };
}

function item(src, over) {
  return Object.assign({ src: src, meta: {}, label: '客厅', at: 1762840320000 }, over || {});
}

function bytesHas(buf, text) {
  return Buffer.from(buf).indexOf(Buffer.from(text, 'utf8')) >= 0;
}

/* ---------------- 文件名 ---------------- */

test('文件名：空间在前、序号补零、带时间戳，同名不会互相覆盖', function () {
  reset();
  const a = album.photoFileName(item('wxfile://a.jpg'), 0);
  const b = album.photoFileName(item('wxfile://b.jpg'), 1);
  assert.match(a, /^客厅_01_\d{8}-\d{4}\.jpg$/);
  assert.match(b, /^客厅_02_\d{8}-\d{4}\.jpg$/);
  assert.notEqual(a, b);
  assert.match(album.photoFileName(item('x', { label: '主卧' }), 11), /^主卧_12_/);
});

test('文件名：空间名里的非法字符换成空格，没名字时回退「现场」', function () {
  reset();
  assert.equal(album.safeName('客厅/阳台:*?"<>|'), '客厅 阳台');
  assert.equal(album.safeName('   '), '');
  assert.equal(album.safeName('一二三四五六七八九十一二三四五六七八九十', 5), '一二三四五');
  assert.match(album.photoFileName(item('x', { label: '' }), 0), /^现场_01_/);
  assert.match(album.photoFileName(item('x', { label: '///' }), 0), /^现场_01_/);
});

/* ---------------- 本地副本优先 ---------------- */

test('云端照片优先用本地副本，不重新下载', async function () {
  reset();
  const p = await album.localPath('https://cdn/x.jpg', { local: 'wxfile://local.jpg' });
  assert.equal(p, 'wxfile://local.jpg');
  assert.deepEqual(downloads, []);
});

test('没有本地副本才下载；下载失败返回空串由调用方计失败', async function () {
  reset();
  assert.match(await album.localPath('https://cdn/x.jpg', {}), /^wxfile:\/\/dl-/);
  assert.deepEqual(downloads, ['https://cdn/x.jpg']);
  downloadOk = false;
  assert.equal(await album.localPath('https://cdn/y.jpg', null), '');
  assert.equal(await album.localPath('', {}), '');
  assert.equal(await album.localPath('wxfile://a.jpg', {}), 'wxfile://a.jpg');
});

/* ---------------- 存到手机 ---------------- */

test('整批存到手机：逐张计数，成功提示张数', async function () {
  reset();
  const res = await album.saveToAlbum([item('wxfile://a.jpg'), item('wxfile://b.jpg')]);
  assert.equal(res.ok, 2);
  assert.equal(res.fail, 0);
  assert.deepEqual(saved, ['wxfile://a.jpg', 'wxfile://b.jpg']);
  assert.deepEqual(toasts, ['已存 2 张到手机相册']);
  assert.match(loadings[0], /^存到手机 1\/2$/);
});

test('单张失败不中断整批，失败张数如实报出来', async function () {
  reset();
  saveImpl = (path) => (path === 'wxfile://b.jpg' ? 'fail' : 'ok');
  const res = await album.saveToAlbum([item('wxfile://a.jpg'), item('wxfile://b.jpg'), item('wxfile://c.jpg')]);
  assert.equal(res.ok, 2);
  assert.equal(res.fail, 1);
  assert.equal(saved.length, 3);
  assert.deepEqual(toasts, ['已存 2 张到手机相册，1 张失败']);
});

test('空列表直接跳过，不弹保存框也不占用保存锁', async function () {
  reset();
  const res = await album.saveToAlbum([]);
  assert.equal(res.skipped, true);
  assert.deepEqual(saved, []);
  assert.deepEqual(toasts, []);
  const next = await album.saveToAlbum([item('wxfile://a.jpg')]);
  assert.equal(next.ok, 1);
});

test('相册权限被拒：引导去设置，授权后只补没存过的那几张', async function () {
  reset();
  // 第 2 张触发拒绝，前 1 张已经存进去了，不能整批重来
  saveImpl = (path, n) => (n === 2 ? 'denied' : 'ok');
  const items = [item('wxfile://a.jpg'), item('wxfile://b.jpg'), item('wxfile://c.jpg')];
  const res = await album.saveToAlbum(items);
  assert.equal(res.ok, 3);
  assert.equal(res.denied, false);
  assert.deepEqual(saved, ['wxfile://a.jpg', 'wxfile://b.jpg', 'wxfile://b.jpg', 'wxfile://c.jpg']);
  assert.equal(saved.filter((p) => p === 'wxfile://a.jpg').length, 1);
  assert.deepEqual(toasts, ['已存 3 张到手机相册']);
});

test('用户不去设置：不重复保存，明确说没存进去', async function () {
  reset();
  modalConfirm = false;
  saveImpl = () => 'denied';
  const res = await album.saveToAlbum([item('wxfile://a.jpg'), item('wxfile://b.jpg')]);
  assert.equal(res.ok, 0);
  assert.equal(res.denied, true);
  assert.deepEqual(saved, ['wxfile://a.jpg']);
  assert.deepEqual(toasts, ['未获得相册权限，未保存']);
});

test('用户中途取消：后面的不再存，已存的张数照实说', async function () {
  reset();
  saveImpl = (path, n) => (n === 2 ? 'cancel' : 'ok');
  const res = await album.saveToAlbum([item('wxfile://a.jpg'), item('wxfile://b.jpg'), item('wxfile://c.jpg')]);
  assert.equal(res.ok, 1);
  assert.equal(res.cancelled, true);
  assert.deepEqual(saved, ['wxfile://a.jpg', 'wxfile://b.jpg']);
  assert.deepEqual(toasts, ['已存 1 张，其余已取消']);
});

test('上一批还没结束就再点：直接挡回来，不并发写相册', async function () {
  reset();
  const first = album.saveToAlbum([item('wxfile://a.jpg'), item('wxfile://b.jpg')]);
  const second = await album.saveToAlbum([item('wxfile://c.jpg')]);
  assert.equal(second.busy, true);
  await first;
  assert.deepEqual(saved, ['wxfile://a.jpg', 'wxfile://b.jpg']);
  // 锁已释放，下一次能正常存
  const third = await album.saveToAlbum([item('wxfile://c.jpg')]);
  assert.equal(third.ok, 1);
});

/* ---------------- 按小区命名导出 ---------------- */

test('压缩包名用脱敏后的小区名，包内文件名带空间与序号', async function () {
  reset();
  const res = await album.exportNamed([
    item('wxfile://a.jpg', { label: '客厅' }),
    item('wxfile://b.jpg', { label: '主卧' })
  ], '湖北省武汉市洪山区万科城市之光3栋2单元1801');
  assert.equal(res.ok, true);
  assert.equal(res.count, 2);
  assert.match(res.name, /^万科城市之光_\d{8}\.zip$/);
  assert.ok(!/栋|单元|1801/.test(res.name), '压缩包名不该带门牌栋号');
  assert.equal(shared.fileName, res.name);
  assert.equal(written.filePath, 'wxfile://usr/' + res.name);
  assert.ok(bytesHas(written.data, '客厅_01_'));
  assert.ok(bytesHas(written.data, '主卧_02_'));
  assert.deepEqual(toasts, ['已发送 2 张']);
});

test('超过上限让用户分批，不静默截断', async function () {
  reset();
  const many = [];
  for (let i = 0; i <= album.ZIP_LIMIT; i++) many.push(item('wxfile://' + i + '.jpg'));
  const res = await album.exportNamed(many, '万科城市之光');
  assert.equal(res.ok, false);
  assert.match(res.msg, /最多打包 12 张/);
  assert.equal(written, null);
  assert.equal(shared, null);
  assert.deepEqual(toasts, [res.msg]);
});

test('老版本微信没有发文件接口：改引导用「存到手机」', async function () {
  reset();
  delete wx.shareFileMessage;
  const res = await album.exportNamed([item('wxfile://a.jpg')], '万科城市之光');
  assert.equal(res.ok, false);
  assert.match(res.msg, /存到手机/);
  assert.equal(written, null);
});

test('发送被取消不算失败崩溃，压缩包留在本机', async function () {
  reset();
  shareOk = false;
  const res = await album.exportNamed([item('wxfile://a.jpg')], '万科城市之光');
  assert.equal(res.ok, false);
  assert.equal(res.msg, '已取消发送');
  assert.match(res.path, /^wxfile:\/\/usr\/万科城市之光_\d{8}\.zip$/);
  // 锁已释放，还能再导一次
  shareOk = true;
  const again = await album.exportNamed([item('wxfile://a.jpg')], '万科城市之光');
  assert.equal(again.ok, true);
});

test('没有照片可导时直接说清楚，不生成空压缩包', async function () {
  reset();
  const res = await album.exportNamed([], '万科城市之光');
  assert.equal(res.ok, false);
  assert.equal(res.msg, '没有可导出的照片');
  assert.equal(written, null);
});