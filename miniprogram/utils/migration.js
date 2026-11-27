// 数据迁移工具：导出/导入项目数据，支持跨设备迁移和备份恢复
// 导出格式：JSON，包含全部项目数据、公司资料与水印、公司级配置（不含照片文件，照片走云同步）

// 导出版本号：用于未来格式升级时做兼容处理
// 2 起增加 settings（界面设置/报价单模板/报价口径等），1 的旧备份仍可导入
var EXPORT_VERSION = 2;

// 公司级配置：云端同步下发六类，备份必须带上同样的范围，否则没开云同步的公司
// 换手机后报价单模板、报价口径、界面设置全部回到默认。profile 已由 company 字段承载。
var SETTING_LABELS = {
  ui: '界面设置',
  tpl: '报价单模板',
  local_plan: '默认报价方案',
  water_start: '水电起步价',
  mat_price: '主材设备单价'
};

function settingKeys() {
  return require('./company-settings.js').KEYS.filter(function (it) {
    return it.key !== 'profile' && !!SETTING_LABELS[it.key];
  });
}

function isFilled(v) {
  return !!v && typeof v === 'object' && !Array.isArray(v) && Object.keys(v).length > 0;
}

/**
 * 导出全部项目数据为 JSON
 * @returns {Object} 导出数据对象
 */
function exportProjects() {
  var projects = wx.getStorageSync('project-list') || [];
  // 真实配置键：company-config 存公司资料与水印，brand-config 是旧版独立水印
  var company = wx.getStorageSync('company-config') || {};
  var brand = wx.getStorageSync('brand-config') || null;

  // 原样搬运存储值，不走各模块的 set()：那会把缺省字段补成默认，
  // 公司主动清空的条款就在恢复时复活了
  var settings = {};
  settingKeys().forEach(function (it) {
    var v = wx.getStorageSync(it.store);
    if (isFilled(v)) settings[it.key] = v;
  });

  return {
    version: EXPORT_VERSION,
    exportedAt: new Date().toISOString(),
    company: company,
    brand: brand,
    settings: settings,
    projects: projects.map(function(p) {
      // 深拷贝，避免修改原数据
      var copy = JSON.parse(JSON.stringify(p));
      // 照片 URL 保留（云端已上传的），本地路径也保留（离线可用）
      return copy;
    })
  };
}

/**
 * 将导出数据转为 JSON 字符串
 * @param {Object} data - exportProjects() 的返回值
 * @returns {String} JSON 字符串
 */
function toJSON(data) {
  return JSON.stringify(data, null, 2);
}

/**
 * 从 JSON 字符串解析导入数据
 * @param {String} json - JSON 字符串
 * @returns {Object} 解析后的数据
 */
function fromJSON(json) {
  var data = JSON.parse(json);
  if (!data || typeof data !== 'object') {
    throw new Error('无效的导入数据');
  }
  if (!data.version) {
    throw new Error('缺少版本号');
  }
  if (data.version > EXPORT_VERSION) {
    throw new Error('导入数据版本过高，请升级小程序后再试');
  }
  return data;
}

/**
 * 导入项目数据（合并模式）
 * @param {Object} data - fromJSON() 的返回值
 * @param {Object} options - 导入选项
 * @param {Boolean} options.overwrite - 是否覆盖本地同名项目（默认 false，合并）
 * @returns {Object} 导入结果统计
 */
function importProjects(data, options) {
  options = options || {};
  var overwrite = options.overwrite === true;
  
  if (!data.projects || !Array.isArray(data.projects)) {
    throw new Error('导入数据缺少项目列表');
  }
  
  var local = wx.getStorageSync('project-list') || [];
  var localMap = {};
  local.forEach(function(p) {
    if (p && p.pid) localMap[p.pid] = p;
  });
  
  var added = 0;
  var updated = 0;
  var skipped = 0;
  var invalid = [];

  data.projects.forEach(function(imported) {
    if (!imported || !imported.pid) {
      skipped++;
      return;
    }

    // 形态不合格的一律不入库：一条 rooms 写成对象的备份能把整个客户档案页带崩，
    // 崩掉之后用户既看不见真实客户，也删不掉这条脏记录。
    var why = require('./project-shape.js').inspect(imported);
    if (why) {
      invalid.push((imported.name || '未命名') + '（' + imported.pid + '）：' + why);
      return;
    }

    var existing = localMap[imported.pid];
    if (!existing) {
      // 新项目，直接添加
      local.push(imported);
      localMap[imported.pid] = imported;
      added++;
    } else if (overwrite) {
      // 覆盖模式：用导入的替换本地的
      var idx = local.findIndex(function(p) { return p.pid === imported.pid; });
      if (idx >= 0) {
        local[idx] = imported;
        localMap[imported.pid] = imported;
        updated++;
      }
    } else {
      // 合并模式：按分区时间戳取新版
      var merged = require('./api.js').mergeProjects(existing, imported, false);
      var pos = local.findIndex(function(p) { return p.pid === imported.pid; });
      if (pos >= 0) {
        local[pos] = merged;
        localMap[imported.pid] = merged;
        updated++;
      }
    }
  });
  
  wx.setStorageSync('project-list', local);

  // 公司资料可能已由云端下发：合并模式只在本机未配置时补入，覆盖模式才整体替换
  var restored = [];
  function configured(c) {
    return !!(c && typeof c === 'object' &&
      (c.brand || c.company || (c.watermark && c.watermark.set)));
  }
  var importedCompany = data.company && typeof data.company === 'object' ? data.company : null;
  if (configured(importedCompany)) {
    if (overwrite || !configured(wx.getStorageSync('company-config'))) {
      wx.setStorageSync('company-config', importedCompany);
      restored.push('公司资料');
    }
  }
  if (data.brand && typeof data.brand === 'object' && (data.brand.name || data.brand.phone != null)) {
    var localBrand = wx.getStorageSync('brand-config');
    if (overwrite || !localBrand) {
      wx.setStorageSync('brand-config', data.brand);
      restored.push('水印设置');
    }
  }

  // 旧备份没有 settings 块，整段跳过；合并模式同样只在本机该项未配置时补入
  var importedSettings = isFilled(data.settings) ? data.settings : null;
  if (importedSettings) {
    settingKeys().forEach(function (it) {
      var v = importedSettings[it.key];
      if (!isFilled(v)) return;
      if (!overwrite && isFilled(wx.getStorageSync(it.store))) return;
      wx.setStorageSync(it.store, v);
      restored.push(SETTING_LABELS[it.key]);
    });
  }

  return {
    added: added,
    updated: updated,
    skipped: skipped,
    invalid: invalid.length,
    invalidText: invalid.join('；'),
    total: data.projects.length,
    settings: restored.join('、')
  };
}

/**
 * 导出数据到文件（通过 wx.getFileSystemManager）
 * @param {String} filePath - 目标文件路径
 * @returns {Promise}
 */
function exportToFile(filePath) {
  return new Promise(function(resolve, reject) {
    try {
      var data = exportProjects();
      var json = toJSON(data);
      var fs = wx.getFileSystemManager();
      fs.writeFile({
        filePath: filePath,
        data: json,
        encoding: 'utf8',
        success: function() {
          resolve({ ok: true, path: filePath, size: json.length });
        },
        fail: function(err) {
          reject(err);
        }
      });
    } catch (e) {
      reject(e);
    }
  });
}

/**
 * 从文件导入数据
 * @param {String} filePath - 源文件路径
 * @param {Object} options - 导入选项
 * @returns {Promise}
 */
function importFromFile(filePath, options) {
  return new Promise(function(resolve, reject) {
    var fs = wx.getFileSystemManager();
    fs.readFile({
      filePath: filePath,
      encoding: 'utf8',
      success: function(res) {
        try {
          var data = fromJSON(res.data);
          var result = importProjects(data, options);
          resolve(result);
        } catch (e) {
          reject(e);
        }
      },
      fail: function(err) {
        reject(err);
      }
    });
  });
}

/**
 * 生成导出文件名
 * @returns {String} 文件名，如：装修数据_20261029_143052.json
 */
function generateExportFilename() {
  var now = new Date();
  var date = now.getFullYear() +
    String(now.getMonth() + 1).padStart(2, '0') +
    String(now.getDate()).padStart(2, '0');
  var time = String(now.getHours()).padStart(2, '0') +
    String(now.getMinutes()).padStart(2, '0') +
    String(now.getSeconds()).padStart(2, '0');
  return '装修数据_' + date + '_' + time + '.json';
}

module.exports = {
  EXPORT_VERSION: EXPORT_VERSION,
  exportProjects: exportProjects,
  importProjects: importProjects,
  toJSON: toJSON,
  fromJSON: fromJSON,
  exportToFile: exportToFile,
  importFromFile: importFromFile,
  generateExportFilename: generateExportFilename
};
