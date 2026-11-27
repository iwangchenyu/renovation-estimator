// 「清空当前」删照片的口径：只删没人再引用的文件。
// 真实模拟器实测：清空后照片文件被 unlink，而项目记录还在列表里、rooms 仍指向那两个地址，
// 点开就是永久破图，且没有任何办法找回。
const test = require('node:test');
const assert = require('node:assert/strict');

let store = {};
let unlinked = [];
let toasts = [];

global.wx = {
  getStorageSync: (k) => (store[k] === undefined ? '' : store[k]),
  setStorageSync: (k, v) => { store[k] = v; },
  removeStorageSync: (k) => { delete store[k]; },
  vibrateShort() {},
  showToast: (o) => { toasts.push(o && o.title); },
  showModal: (o) => { if (o.success) o.success({ confirm: true }); },
  hideLoading() {}, showActionSheet() {}, pageScrollTo() {}, navigateTo() {},
  getFileSystemManager: () => ({
    unlink: (o) => { unlinked.push(o.filePath); if (o.success) o.success({}); }
  })
};

global.getApp = () => ({
  guardOwnerPage: () => false,
  getCompany: () => ({ brand: '', phone: '' }),
  newPid: () => 'p-new',
  setCurrentProject(pid) { store['__currentProject'] = pid; },
  migrateProjects: () => store['project-list'] || [],
  getProject: (pid) => (store['project-list'] || []).filter((p) => p.pid === pid)[0] || null,
  saveProject: (p) => { store['project-list'] = [p]; return true; }
});

global.Page = (obj) => { global.__measure = obj; };
require('../miniprogram/pages/measure/measure.js');
const measure = global.__measure;

function setPath(obj, key, val) {
  const m = /^([^[]+)\[(\d+)\](.*)$/.exec(key);
  if (m) { obj[m[1]][Number(m[2])][m[3].slice(1)] = val; return; }
  obj[key] = val;
}

function ctx(data) {
  return {
    data: Object.assign(JSON.parse(JSON.stringify(measure.data)), { rooms: [], localMap: {} }, data),
    _dirty: false,
    setData(patch) { Object.keys(patch).forEach((k) => setPath(this.data, k, patch[k])); },
    markDirty() {},
    setSaveState() {},
    refreshBrand() {}, syncLocText() {}, syncLocalMap() {}, watchPhotoSource() {},
    recalc: measure.recalc,
    clearDraftFor: measure.clearDraftFor
  };
}

function reset(projects, draft) {
  store = { 'project-list': projects };
  if (draft) store['measure-draft'] = draft;
  unlinked.length = 0;
  toasts.length = 0;
}

test('清空当前：照片还被已保存项目引用时，一张文件都不删', function () {
  reset([{ pid: 'p1', rooms: [{ name: '客厅', photos: ['wxfile://usr/1.jpg', 'wxfile://usr/2.jpg'] }] }]);
  const c = ctx({
    pid: 'p1',
    rooms: [{ name: '客厅', l: '4', w: '3', h: '2.75', photos: ['wxfile://usr/1.jpg', 'wxfile://usr/2.jpg'], photoMeta: {} }]
  });
  measure.clearAll.call(c);
  assert.deepEqual(unlinked, [], '项目记录没删，照片文件就不能删');
  assert.equal(c.data.pid, '', '页面仍要正常重置');
  assert.equal(c.data.rooms.length, 1);
});

test('清空当前：只有没被任何记录引用的照片才删，草稿独有的不留孤儿', function () {
  reset([{ pid: 'pX', rooms: [{ name: '主卧', photos: ['wxfile://usr/shared.jpg'] }] }]);
  const c = ctx({
    pid: '',
    rooms: [{
      name: '客厅', l: '4', w: '3', h: '2.75',
      photos: ['wxfile://usr/shared.jpg', 'wxfile://usr/only.jpg'],
      photoMeta: { 'wxfile://usr/only.jpg': { local: 'wxfile://usr/only.jpg' } }
    }]
  });
  measure.clearAll.call(c);
  assert.deepEqual(unlinked, ['wxfile://usr/only.jpg'], '共享的那张被别人引用，必须留下');
});

test('清空当前：本页就是项目里唯一引用时也不删（记录还在列表里）', function () {
  reset([{ pid: 'p1', rooms: [{ name: '客厅', photos: ['https://cdn/x.jpg'] }] }],
    { pid: 'p1', rooms: [{ name: '客厅', photos: ['https://cdn/x.jpg'], photoMeta: { 'https://cdn/x.jpg': { local: 'wxfile://usr/x.jpg' } } }] });
  const c = ctx({
    pid: 'p1',
    rooms: [{
      name: '客厅', l: '4', w: '3', h: '2.75',
      photos: ['https://cdn/x.jpg'],
      photoMeta: { 'https://cdn/x.jpg': { local: 'wxfile://usr/x.jpg' } }
    }]
  });
  measure.clearAll.call(c);
  assert.deepEqual(unlinked, [], '云端图的本地副本也归项目引用，删掉就离线看不到了');
});

test('用户主动删照片仍当场删文件：清空页的保护不能蔓延到删除', function () {
  reset([{ pid: 'p1', rooms: [{ name: '客厅', photos: ['wxfile://usr/1.jpg'] }] }]);
  const c = ctx({
    pid: 'p1',
    rooms: [{ name: '客厅', l: '4', w: '3', h: '2.75', photos: ['wxfile://usr/1.jpg'], photoMeta: {} }]
  });
  measure.delPhoto.call(c, { currentTarget: { dataset: { idx: 0, pi: 0 } } });
  assert.deepEqual(unlinked, ['wxfile://usr/1.jpg']);
});
