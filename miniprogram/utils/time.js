// 兼容 ISO(带 T/Z)、"YYYY-MM-DD HH:mm:ss" 与毫秒时间戳。
function parseTime(v) {
  if (!v) return 0;
  if (typeof v === 'number') return isFinite(v) ? v : 0;
  var s = String(v).trim();
  if (!s) return 0;

  var t = Date.parse(s);
  if (!isNaN(t)) return t;

  // iOS 对 "2026-10-27 12:00:00" 的解析不一致，拆成数值构造
  var m = s.match(/^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})(?::(\d{2}))?/);
  if (m) {
    t = new Date(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +(m[6] || 0)).getTime();
    if (!isNaN(t)) return t;
  }

  t = new Date(s.replace(/-/g, '/')).getTime();
  return isNaN(t) ? 0 : t;
}

// 格式化为本地时间 "MM-DD HH:mm"。
// 千万别对 ISO 字符串直接 slice —— toISOString() 产出的是 UTC，
// 切片会拿到 UTC 时间，显示比本地早 8 小时。
function formatDateTime(v, withYear) {
  var t = parseTime(v);
  if (!t) return '';
  var d = new Date(t);
  var p = function (n) { return String(n).padStart(2, '0'); };
  var out = p(d.getMonth() + 1) + '-' + p(d.getDate()) + ' ' + p(d.getHours()) + ':' + p(d.getMinutes());
  return withYear ? (d.getFullYear() + '-' + out) : out;
}

module.exports = { parseTime: parseTime, formatDateTime: formatDateTime };
