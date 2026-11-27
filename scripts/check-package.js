// 包体积门禁：微信主包与单个分包各不超过 2MB。
// CI 原来只拦「单文件超过 2MB」，主包总量超了照样绿灯。
// 这里量的是源码体积（已按 packOptions.ignore 排除），是上传体积的上界：
// 上传时还会压缩脚本与样式，所以源码过关不等于一定过关，但源码超标一定过不了。
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const LIMIT = 2 * 1024 * 1024;
const WARN_RATIO = 0.8;

function readJSON(p) {
  return JSON.parse(fs.readFileSync(p, 'utf8'));
}

const project = readJSON(path.join(ROOT, 'project.config.json'));
const mpRoot = path.join(ROOT, project.miniprogramRoot || 'miniprogram');
const app = readJSON(path.join(mpRoot, 'app.json'));

const ignore = (project.packOptions || {}).ignore || [];
const ignoreFiles = ignore.filter((i) => i.type === 'file').map((i) => i.value);
const ignoreRes = ignore.filter((i) => i.type === 'regexp').map((i) => new RegExp(i.value));

function isIgnored(rel) {
  if (ignoreFiles.indexOf(rel) >= 0) return true;
  return ignoreRes.some((re) => re.test(rel));
}

// 分包 root 统一成正斜杠、去掉尾斜杠，便于前缀比对
const subRoots = (app.subpackages || app.subPackages || [])
  .map((s) => String(s.root || '').replace(/\\/g, '/').replace(/\/+$/, ''))
  .filter(Boolean);

function walk(dir, rel, out) {
  fs.readdirSync(dir, { withFileTypes: true }).forEach((ent) => {
    const childRel = rel ? rel + '/' + ent.name : ent.name;
    const abs = path.join(dir, ent.name);
    if (ent.isDirectory()) walk(abs, childRel, out);
    else if (ent.isFile() && !isIgnored(childRel)) {
      out.push({ rel: childRel, size: fs.statSync(abs).size });
    }
  });
  return out;
}

const files = walk(mpRoot, '', []);
const MAIN = '主包';
const buckets = {};
buckets[MAIN] = [];
subRoots.forEach((r) => { buckets[r] = []; });

files.forEach((f) => {
  const hit = subRoots.find((r) => f.rel === r || f.rel.indexOf(r + '/') === 0);
  buckets[hit || MAIN].push(f);
});

const kb = (n) => (n / 1024).toFixed(1) + ' KB';
let failed = false;
let warned = false;

console.log('包体积（源码口径，上限 ' + kb(LIMIT) + '）');
Object.keys(buckets).forEach((name) => {
  const list = buckets[name];
  const total = list.reduce((s, f) => s + f.size, 0);
  const ratio = total / LIMIT;
  let mark = 'OK';
  if (total > LIMIT) { mark = '超标'; failed = true; }
  else if (ratio >= WARN_RATIO) { mark = '接近上限'; warned = true; }
  console.log(
    '  ' + name.padEnd(12) + kb(total).padStart(10) +
    '  ' + (ratio * 100).toFixed(1) + '%  ' + list.length + ' 个文件  ' + mark
  );
});

// 超标时直接给出最大的几个文件，省得再手工翻目录
if (failed) {
  console.log('\n主包最大的 10 个文件：');
  buckets[MAIN].slice().sort((a, b) => b.size - a.size).slice(0, 10)
    .forEach((f) => console.log('  ' + kb(f.size).padStart(10) + '  ' + f.rel));
  console.log('\n低频页面（pricing / quote-tpl / ui-settings / migration / help / about 等）');
  console.log('可以迁进分包；tabBar 页面与被主包同步引用的模块必须留在主包。');
}

const grand = files.reduce((s, f) => s + f.size, 0);
console.log('\n合计 ' + kb(grand) + '，' + files.length + ' 个文件');

if (failed) {
  console.error('\n包体积超标，上传会被微信直接拒绝。');
  process.exit(1);
}
if (warned) console.log('注意：已有包接近 2MB 上限，新增页面前先考虑分包。');