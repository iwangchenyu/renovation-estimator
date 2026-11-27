// 品牌/水印统一读取：水印单独设置过则覆盖，否则跟随公司信息。
// 旧版本把水印存在 brand-config，这里自动迁移到 company-config.watermark。
var watermarkUtil = require('./watermark.js');

function rawCompany() {
  try {
    var c = wx.getStorageSync('company-config');
    return (c && typeof c === 'object') ? c : {};
  } catch (e) {
    return {};
  }
}

function companyDefault() {
  // getCompany() 带「装修助手」占位默认值，未配置公司也会返回品牌名；
  // 水印只认真实配置，未配置时返回空，由 hasContent 拦住不烧水印
  var c = rawCompany();
  return { name: c.brand || '', phone: c.phone || '' };
}

function getLegacy() {
  try {
    var b = wx.getStorageSync('brand-config');
    if (b && typeof b === 'object' && (b.name || b.phone != null)) return b;
  } catch (e) {}
  return null;
}

function getWatermark() {
  var cfg = rawCompany();
  if (cfg.watermark && cfg.watermark.set) return watermarkUtil.normalize(cfg.watermark);
  var legacy = getLegacy();
  if (legacy) return watermarkUtil.normalize(legacy);
  return watermarkUtil.normalize(companyDefault());
}

function saveCompany(cfg) {
  try {
    wx.setStorageSync('company-config', cfg);
    return true;
  } catch (e) {
    return false;
  }
}

function setWatermark(input, phone) {
  // 兼容旧的 (name, phone) 调用；新代码传完整配置对象
  var wm = watermarkUtil.normalize(
    input && typeof input === 'object' ? input : { name: input, phone: phone }
  );
  var cfg = rawCompany();
  cfg.watermark = {
    name: wm.name,
    phone: wm.phone,
    wechat: wm.wechat,
    addr: wm.addr,
    showTime: wm.showTime,
    showDate: wm.showDate,
    showPlace: wm.showPlace,
    showContact: wm.showContact,
    showProject: wm.showProject,
    photoMark: wm.photoMark,
    style: wm.style,
    opacity: wm.opacity,
    set: true
  };
  if (!saveCompany(cfg)) return false;
  try { wx.removeStorageSync('brand-config'); } catch (e) {}
  return true;
}

// 清除独立水印，恢复跟随公司信息
function useCompany() {
  var cfg = rawCompany();
  cfg.watermark = { set: false };
  if (!saveCompany(cfg)) return false;
  try { wx.removeStorageSync('brand-config'); } catch (e) {}
  return true;
}

// 一次性迁移旧 brand-config，避免两套配置长期并存
function migrate() {
  var legacy = getLegacy();
  if (!legacy) return;
  var cfg = rawCompany();
  if (!cfg.watermark || !cfg.watermark.set) {
    cfg.watermark = { name: legacy.name || '', phone: legacy.phone || '', set: true };
    if (!saveCompany(cfg)) return;
  }
  try { wx.removeStorageSync('brand-config'); } catch (e) {}
}

module.exports = {
  getWatermark: getWatermark,
  setWatermark: setWatermark,
  useCompany: useCompany,
  migrate: migrate
};
