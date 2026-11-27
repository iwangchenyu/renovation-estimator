// 报价区间展示的统一口径。
// 这两份函数原先在 project.js 和 construction.js 各写了一遍（一模一样），
// 改一处漏一处就会两个页面显示不同的价格区间，所以抽出来共用。

function cleanRange(s) {
  return String(s == null ? '' : s)
    .replace(/^(全包参考|半包参考|参考)\s*[约:：]?\s*/, '')
    .replace(/^¥\s*/, '')
    .trim();
}

// 兼容旧数据：早期只存了 fullRange/halfRange，没有 mode/mainRange
function buildQuoteView(q) {
  if (!q) return null;
  var summary = q.summary || '';
  var mode = q.mode;
  if (mode !== 'full' && mode !== 'half') {
    mode = (summary.indexOf('半包') >= 0 && summary.indexOf('全包') < 0) ? 'half' : 'full';
  }
  var mainRange = cleanRange(q.mainRange) ||
    cleanRange(mode === 'half' ? q.halfRange : q.fullRange) ||
    cleanRange(q.fullRange) ||
    cleanRange(q.halfRange);
  if (!mainRange) return null;
  var subRange = mode === 'full' ? cleanRange(q.halfRange) : '';
  var sourceMap = {
    remote: '服务端分项估算',
    local: '本地经验估算',
    'local-fallback': '本地估算（分项服务暂不可用）'
  };
  return {
    mainLabel: mode === 'half' ? '半包参考（人工+辅材）' : '全包参考（含主材）',
    mainRange: mainRange,
    subLabel: subRange ? '半包参考（人工+辅材）' : '',
    subRange: subRange,
    time: q.quoteAt || '',
    sourceText: sourceMap[q.source] || '',
    version: q.priceVersion || ''
  };
}

module.exports = {
  cleanRange: cleanRange,
  buildQuoteView: buildQuoteView
};
