// 四套界面主题：奶油原木 / 暖色极简 / 中古风 / 深色黄铜。
// 主题只改小程序界面，不改导出图片、Excel 与报价单的主色 —— 那些是交付物，
// 客户看到的品牌色不能被使用者手机上的主题影响。
//
// 下发方式：页面顶部 <page-meta page-style="{{themeStyle}}" />，把 token 以内联
// CSS 变量写在 page 根节点上。page 是所有节点的祖先，量房/报价/材料页的吸底栏
// 虽然在 .page 外，也能继承到同一套变量。
var STORE_KEY = 'ui-theme';
// 跟随系统时浅色用哪一套：用户切换浅色主题时记下来，避免夜间过后又被重置回奶油
var LIGHT_KEY = 'ui-theme-light';
var THEME_IDS = ['cream', 'warm', 'mid', 'dark'];
var LIGHT_IDS = ['cream', 'warm', 'mid'];

var SERIF = '"Songti SC", "STSong", "Noto Serif SC", serif';

var THEMES = {
  cream: {
    id: 'cream',
    name: '奶油原木',
    en: 'Cream & Oak',
    desc: '米白底与原木棕，弱化工程报价的冷感',
    swatch: ['#A9744F', '#F4E8D9', '#F6F1E9'],
    chrome: {
      navBg: '#F6F1E9', navFront: '#000000', tabBg: '#FFFCF7',
      tabBorder: 'rgba(110, 80, 50, 0.10)', tabIcon: '#9C8D7E', tabOn: '#A9744F'
    },
    vars: {
      '--bg-primary': '#F6F1E9',
      '--bg-card': '#FFFCF7',
      '--bg-input': '#EDE6DA',
      '--bg-hover': '#FBF7F0',
      '--bg-section': '#F1EADE',
      '--text-primary': '#2C2620',
      '--text-body': '#6B5F54',
      '--text-secondary': '#6F6457',
      '--text-tertiary': '#6F6963',
      '--border-color': '#E6DCCE',
      '--shadow-color': 'rgba(110, 80, 50, 0.06)',
      '--shadow-bar': 'rgba(90, 60, 35, 0.10)',
      '--accent-color': '#A9744F',
      '--accent-bright': '#BD875C',
      '--accent-dark': '#8A5A3B',
      '--accent-light': '#F4E8D9',
      '--accent-text': '#8A5A3B',
      '--accent-border': '#DDC6AE',
      '--accent-cloud': 'rgba(169, 116, 79, 0.85)',
      '--accent-shadow-weak': 'rgba(169, 116, 79, 0.18)',
      '--accent-shadow': 'rgba(169, 116, 79, 0.28)',
      '--accent-shadow-strong': 'rgba(169, 116, 79, 0.38)',
      '--on-accent': '#FFFDF8',
      '--on-accent-soft': 'rgba(255, 253, 248, 0.86)',
      '--danger-color': '#B4453A',
      '--success-color': '#3D7955',
      '--success-bg': '#EAF3ED',
      '--warn-text': '#986417',
      '--warn-strong': '#C9852A',
      '--warn-bg': '#FBF3E2',
      '--warn-border': '#EAD8B4',
      '--info-text': '#2F6FA8',
      '--info-bg': '#EAF1F7',
      '--icon-tile': '#F2E8D9',
      /* 压在深色底上的前景：照片叠层文字、撤销条、开关圆点、存储进度条。
         这几处以前直接写 #fff / #ff8a7a / #f0a500，换主题时没人回头改。 */
      '--on-scrim': '#FFFFFF',
      '--on-scrim-accent': '#FF8A7A',
      '--slider-thumb': '#FFFFFF',
      '--warn-fill-a': '#F0A500',
      '--warn-fill-b': '#E07B00',
      /* 水印预览：导出成品的样子，四套主题保持一致 */
      '--wm-stage': '#1B1D21',
      '--wm-stage-2': '#111316',
      '--wm-stage-3': '#0B0D10',
      '--wm-on-stage': '#FFFFFF',
      '--wm-chip': 'rgba(255, 255, 255, 0.9)',
      '--wm-on-chip': '#1F2328',
      '--wm-mark': '#C0392B',
      '--wm-on-mark': '#FFFFFF',
      '--font-display': SERIF,
      '--radius-card': '28rpx',
      '--radius-btn': '20rpx'
    }
  },

  warm: {
    id: 'warm',
    name: '暖色极简',
    en: 'Warm Graphite',
    desc: '暖白底与石墨强调，最接近公司日常的报价气质',
    swatch: ['#232A33', '#ECEEF0', '#F5F1EA'],
    chrome: {
      navBg: '#F5F1EA', navFront: '#000000', tabBg: '#FFFDF9',
      tabBorder: 'rgba(30, 34, 40, 0.08)', tabIcon: '#9AA2AC', tabOn: '#232A33'
    },
    vars: {
      '--bg-primary': '#F5F1EA',
      '--bg-card': '#FFFDF9',
      '--bg-input': '#EDE8DF',
      '--bg-hover': '#FAF7F2',
      '--bg-section': '#EFEAE1',
      '--text-primary': '#1E2228',
      '--text-body': '#5A626C',
      '--text-secondary': '#606871',
      '--text-tertiary': '#656A72',
      '--border-color': '#E2DED6',
      '--shadow-color': 'rgba(30, 34, 40, 0.05)',
      '--shadow-bar': 'rgba(30, 34, 40, 0.08)',
      '--accent-color': '#232A33',
      '--accent-bright': '#39424E',
      '--accent-dark': '#10151B',
      '--accent-light': '#ECEEF0',
      '--accent-text': '#232A33',
      '--accent-border': '#D2D7DD',
      '--accent-cloud': 'rgba(35, 42, 51, 0.85)',
      '--accent-shadow-weak': 'rgba(35, 42, 51, 0.16)',
      '--accent-shadow': 'rgba(35, 42, 51, 0.24)',
      '--accent-shadow-strong': 'rgba(35, 42, 51, 0.34)',
      '--on-accent': '#FFFFFF',
      '--on-accent-soft': 'rgba(255, 255, 255, 0.86)',
      '--danger-color': '#B4453A',
      '--success-color': '#2E7C59',
      '--success-bg': '#EAF4EF',
      '--warn-text': '#96631C',
      '--warn-strong': '#B47B2A',
      '--warn-bg': '#FBF4E8',
      '--warn-border': '#EADCC2',
      '--info-text': '#2563EB',
      '--info-bg': '#EFF4FB',
      '--icon-tile': '#EFEAE2',
      '--on-scrim': '#FFFFFF',
      '--on-scrim-accent': '#FF8A7A',
      '--slider-thumb': '#FFFFFF',
      '--warn-fill-a': '#F0A500',
      '--warn-fill-b': '#E07B00',
      /* 水印预览：导出成品的样子，四套主题保持一致 */
      '--wm-stage': '#1B1D21',
      '--wm-stage-2': '#111316',
      '--wm-stage-3': '#0B0D10',
      '--wm-on-stage': '#FFFFFF',
      '--wm-chip': 'rgba(255, 255, 255, 0.9)',
      '--wm-on-chip': '#1F2328',
      '--wm-mark': '#C0392B',
      '--wm-on-mark': '#FFFFFF',
      '--font-display': 'inherit',
      '--radius-card': '20rpx',
      '--radius-btn': '14rpx'
    }
  },

  mid: {
    id: 'mid',
    name: '中古风',
    en: 'Mid-century Walnut',
    desc: '牛皮纸底、胡桃与焦糖，适合设计型公司谈方案',
    swatch: ['#6F4128', '#95552E', '#F2E9DA'],
    chrome: {
      navBg: '#F2E9DA', navFront: '#000000', tabBg: '#FBF4E6',
      tabBorder: 'rgba(70, 45, 25, 0.10)', tabIcon: '#9C8A76', tabOn: '#6F4128'
    },
    vars: {
      '--bg-primary': '#F2E9DA',
      '--bg-card': '#FBF4E6',
      '--bg-input': '#EADDC9',
      '--bg-hover': '#F8EFDF',
      '--bg-section': '#ECDFC9',
      '--text-primary': '#2E241B',
      '--text-body': '#5F5145',
      '--text-secondary': '#6D5F51',
      '--text-tertiary': '#69635D',
      '--border-color': '#DCC9AE',
      '--shadow-color': 'rgba(90, 60, 35, 0.07)',
      '--shadow-bar': 'rgba(70, 45, 25, 0.10)',
      '--accent-color': '#6F4128',
      '--accent-bright': '#95552E',
      '--accent-dark': '#552F1B',
      '--accent-light': '#F0DDC4',
      '--accent-text': '#6F4128',
      '--accent-border': '#CFAC85',
      '--accent-cloud': 'rgba(111, 65, 40, 0.85)',
      '--accent-shadow-weak': 'rgba(111, 65, 40, 0.20)',
      '--accent-shadow': 'rgba(111, 65, 40, 0.30)',
      '--accent-shadow-strong': 'rgba(111, 65, 40, 0.40)',
      '--on-accent': '#FFF8EC',
      '--on-accent-soft': 'rgba(255, 248, 236, 0.86)',
      '--danger-color': '#A23E2E',
      '--success-color': '#4D7748',
      '--success-bg': '#EDF2E8',
      '--warn-text': '#99611C',
      '--warn-strong': '#C08430',
      '--warn-bg': '#FBF0DC',
      '--warn-border': '#E8D3AE',
      '--info-text': '#3D6B8A',
      '--info-bg': '#EAF1F5',
      '--icon-tile': '#EFE0C9',
      '--on-scrim': '#FFF8EC',
      '--on-scrim-accent': '#FF8A7A',
      '--slider-thumb': '#FFF8EC',
      '--warn-fill-a': '#F0A500',
      '--warn-fill-b': '#E07B00',
      /* 水印预览：导出成品的样子，四套主题保持一致 */
      '--wm-stage': '#1B1D21',
      '--wm-stage-2': '#111316',
      '--wm-stage-3': '#0B0D10',
      '--wm-on-stage': '#FFFFFF',
      '--wm-chip': 'rgba(255, 255, 255, 0.9)',
      '--wm-on-chip': '#1F2328',
      '--wm-mark': '#C0392B',
      '--wm-on-mark': '#FFFFFF',
      '--font-display': SERIF,
      '--radius-card': '24rpx',
      '--radius-btn': '16rpx'
    }
  },

  dark: {
    id: 'dark',
    name: '深色黄铜',
    en: 'Charcoal & Brass',
    desc: '炭黑底与黄铜强调，夜间与强光环境更省眼',
    swatch: ['#C9A227', '#3A3320', '#16171A'],
    chrome: {
      navBg: '#16171A', navFront: '#ffffff', tabBg: '#202225',
      tabBorder: 'rgba(255, 255, 255, 0.08)', tabIcon: '#9AA0A6', tabOn: '#C9A227'
    },
    vars: {
      '--bg-primary': '#16171A',
      '--bg-card': '#202225',
      '--bg-input': '#2A2D31',
      '--bg-hover': '#26292D',
      '--bg-section': '#1C1E21',
      '--text-primary': '#F1F2F3',
      '--text-body': '#B6BBC0',
      '--text-secondary': '#9AA0A6',
      '--text-tertiary': '#8F9499',
      '--border-color': '#34383D',
      '--shadow-color': 'rgba(0, 0, 0, 0.40)',
      '--shadow-bar': 'rgba(0, 0, 0, 0.50)',
      '--accent-color': '#C9A227',
      '--accent-bright': '#D8B63F',
      '--accent-dark': '#A5831C',
      '--accent-light': '#3A3320',
      '--accent-text': '#C9A227',
      '--accent-border': '#5D4E28',
      '--accent-cloud': 'rgba(201, 162, 39, 0.85)',
      '--accent-shadow-weak': 'rgba(0, 0, 0, 0.35)',
      '--accent-shadow': 'rgba(0, 0, 0, 0.45)',
      '--accent-shadow-strong': 'rgba(0, 0, 0, 0.55)',
      '--on-accent': '#17181A',
      '--on-accent-soft': 'rgba(23, 24, 26, 0.78)',
      '--danger-color': '#E1695F',
      '--success-color': '#5FAE7C',
      '--success-bg': '#1E2B22',
      '--warn-text': '#E0AC5A',
      '--warn-strong': '#E8B45E',
      '--warn-bg': '#2E2618',
      '--warn-border': '#4A3B22',
      '--info-text': '#6FA8E8',
      '--info-bg': '#1B2633',
      // 页面工具图标是固定的灰线 PNG，深色下必须留浅色底板，否则看不清
      '--icon-tile': '#F0EBE0',
      '--on-scrim': '#FFFFFF',
      '--on-scrim-accent': '#FF9C8E',
      '--slider-thumb': '#F1F2F3',
      '--warn-fill-a': '#E8B45E',
      '--warn-fill-b': '#C9852A',
      /* 水印预览：导出成品的样子，四套主题保持一致 */
      '--wm-stage': '#1B1D21',
      '--wm-stage-2': '#111316',
      '--wm-stage-3': '#0B0D10',
      '--wm-on-stage': '#FFFFFF',
      '--wm-chip': 'rgba(255, 255, 255, 0.9)',
      '--wm-on-chip': '#1F2328',
      '--wm-mark': '#C0392B',
      '--wm-on-mark': '#FFFFFF',
      '--font-display': 'inherit',
      '--radius-card': '16rpx',
      '--radius-btn': '12rpx'
    }
  }
};

var listeners = [];
var themeChangeBound = false;

function systemDark() {
  try {
    var info = wx.getAppBaseInfo ? wx.getAppBaseInfo() : wx.getSystemInfoSync();
    return info.theme === 'dark';
  } catch (e) {
    return false;
  }
}

function preference() {
  try {
    var v = wx.getStorageSync(STORE_KEY);
    if (v === 'auto' || THEMES[v]) return v;
  } catch (e) {}
  return 'auto';
}

function lightPreference() {
  try {
    var v = wx.getStorageSync(LIGHT_KEY);
    if (LIGHT_IDS.indexOf(v) >= 0) return v;
  } catch (e) {}
  return 'cream';
}

function effective() {
  var p = preference();
  if (p === 'auto') return systemDark() ? 'dark' : lightPreference();
  return THEMES[p] ? p : 'cream';
}

function tokens(id) {
  return THEMES[id] || THEMES.cream;
}

function current() {
  return tokens(effective());
}

function style(id) {
  var t = tokens(id || effective());
  var parts = [];
  Object.keys(t.vars).forEach(function (k) {
    parts.push(k + ':' + t.vars[k]);
  });
  parts.push('background-color:' + t.vars['--bg-primary']);
  parts.push('color:' + t.vars['--text-primary']);
  return parts.join(';') + ';';
}

function applyChrome(id) {
  var t = tokens(id || effective());
  // 不能按主题缓存跳过：setNavigationBarColor 只作用于当前页，
  // App.onLaunch 时还没有页面，缓存命中后每页都会漏设，导航栏停在 theme.json 的颜色上
  try {
    wx.setNavigationBarColor({
      frontColor: t.chrome.navFront,
      backgroundColor: t.chrome.navBg,
      animation: { duration: 0, timingFunc: 'linear' }
    });
  } catch (e) {}
  try {
    wx.setBackgroundColor({
      backgroundColor: t.vars['--bg-primary'],
      backgroundColorTop: t.vars['--bg-primary'],
      backgroundColorBottom: t.vars['--bg-primary']
    });
  } catch (e) {}
}

function notify() {
  // 显式选浅色时系统切深色不应覆盖；只有跟随系统才重算
  var id = effective();
  listeners.slice().forEach(function (fn) {
    try { fn(id); } catch (e) {}
  });
}

function subscribe(fn) {
  if (typeof fn !== 'function') return function () { /* 无监听可摘 */ };
  listeners.push(fn);
  return function () {
    var i = listeners.indexOf(fn);
    if (i >= 0) listeners.splice(i, 1);
  };
}

function init() {
  if (themeChangeBound) return;
  themeChangeBound = true;
  if (wx.onThemeChange) {
    wx.onThemeChange(function () {
      if (preference() === 'auto') notify();
    });
  }
}

function setPreference(pref) {
  var next = (pref === 'auto' || THEMES[pref]) ? pref : 'auto';
  try {
    wx.setStorageSync(STORE_KEY, next);
    // 选浅色主题时记住它；选深色只影响当前，不改跟随系统时的浅色
    if (LIGHT_IDS.indexOf(next) >= 0) wx.setStorageSync(LIGHT_KEY, next);
  } catch (e) {}
  applyChrome();
  notify();
  return next;
}

function tabIcons(id) {
  var t = tokens(id || effective());
  return {
    home: '/assets/tab-home-' + t.id + '.png',
    homeActive: '/assets/tab-home-' + t.id + '-active.png',
    mine: '/assets/tab-mine-' + t.id + '.png',
    mineActive: '/assets/tab-mine-' + t.id + '-active.png'
  };
}

module.exports = {
  THEME_IDS: THEME_IDS,
  THEMES: THEMES,
  getPreference: preference,
  getEffective: effective,
  current: current,
  tokens: tokens,
  style: style,
  applyChrome: applyChrome,
  init: init,
  subscribe: subscribe,
  setPreference: setPreference,
  tabIcons: tabIcons,
  systemDark: systemDark
};
