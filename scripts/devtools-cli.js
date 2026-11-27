// 用 CreateProcess 的 Unicode 参数直接驱动微信开发者工具 CLI，
// 避免 Git Bash / cmd 传中文路径时被代码页改坏。
const { spawn } = require('child_process');

const BAT = process.env.WX_CLI_BAT || 'C:\\Program Files (x86)\\Tencent\\微信web开发者工具\\cli.bat';
const PROJECT = 'D:\\Desktop\\小程序';

function run(args, timeoutMs) {
  return new Promise((resolve) => {
    const cmd = process.env.ComSpec || 'cmd.exe';
    const child = spawn(cmd, ['/D', '/C', BAT].concat(args), { windowsHide: true });
    let out = '';
    const to = setTimeout(() => { child.kill(); out += '\n[超时 ' + timeoutMs + 'ms，已杀掉]'; }, timeoutMs);
    child.stdout.on('data', (b) => { out += b.toString('utf8'); });
    child.stderr.on('data', (b) => { out += b.toString('utf8'); });
    child.on('close', (code) => { clearTimeout(to); resolve({ code, out }); });
    child.on('error', (e) => { clearTimeout(to); resolve({ code: -1, out: 'spawn 失败: ' + e.message }); });
  });
}

(async () => {
  const args = process.argv.slice(2);
  const t = Number(process.env.WX_CLI_TIMEOUT || 150000);
  const r = await run(args, t);
  console.log('参数：' + JSON.stringify(args));
  console.log('退出码：' + r.code);
  console.log(r.out.trim() || '(无输出)');
})();
