// 上次同步没完成时留下的状态：自动同步、手动同步、「我的」那格都读同一个键。
// 原来自动同步失败是彻底静默的——用户以为「开了就有备份」，实际本机数据一次都没上去过。
var KEY = 'sync-problem';

function mark(message) {
  try {
    wx.setStorageSync(KEY, {
      t: Date.now(),
      m: String(message || '同步失败').slice(0, 200)
    });
  } catch (e) {}
}

function clear() {
  try { wx.removeStorageSync(KEY); } catch (e) {}
}

// 只认结构完整的记录：老版本或写坏了的值一律当作没有
function get() {
  try {
    var v = wx.getStorageSync(KEY);
    if (v && typeof v === 'object' && v.t && v.m) return v;
  } catch (e) {}
  return null;
}

module.exports = { mark: mark, clear: clear, get: get };
