// 客服电话：兼容手机、座机、400/800，允许用户输入空格或横线。
function normalizePhone(v) {
  return String(v == null ? '' : v).replace(/[\s\-()（）]/g, '');
}

function isValidPhone(v) {
  var s = normalizePhone(v);
  if (!/^\d{7,12}$/.test(s)) return false;
  // 拒绝 0000000、11111111 这类占位号码
  if (/^(\d)\1+$/.test(s)) return false;
  return true;
}

module.exports = {
  normalizePhone: normalizePhone,
  isValidPhone: isValidPhone
};
