var migration = require('../../utils/migration.js');

Page({
  data: {
    projectCount: 0,
    overwrite: false,
    exportMsg: '',
    exportOk: false,
    importMsg: '',
    importOk: false,
    importResult: null
  },

  onLoad() {
    if (getApp().guardOwnerPage()) return;
    this.refreshCount();
  },

  onShow() {
    this.refreshCount();
  },

  refreshCount() {
    var projects = wx.getStorageSync('project-list') || [];
    this.setData({ projectCount: projects.length });
  },

  onOverwriteChange(e) {
    this.setData({ overwrite: e.detail.value });
  },

  // 自动备份不在这页：想省心就先去云端同步，别在迁移页反复导文件
  goSync() {
    wx.vibrateShort({ type: 'light' });
    wx.navigateTo({ url: '/pages/sync/sync' });
  },

  doExport() {
    if (this.data.projectCount === 0) {
      wx.showToast({ title: '没有可导出的项目', icon: 'none' });
      return;
    }
    wx.showLoading({ title: '导出中...', mask: true });
    this._doExportToFile();
  },

  _doExportToFile() {
    var that = this;
    var filename = migration.generateExportFilename();
    var filePath = wx.env.USER_DATA_PATH + '/' + filename;

    migration.exportToFile(filePath).then(function(result) {
      wx.hideLoading();
      that.setData({
        exportOk: true,
        exportMsg: '导出成功：' + filename + '（' + Math.round(result.size / 1024) + ' KB）'
      });

      // 文件留在本机等于没备份：优先直接发到微信聊天，发不了再打开文件页手动转发
      var openFile = function () {
        wx.openDocument({ filePath: filePath, showMenu: true, fail: function () { /* 打不开时下面还有分享文件兜底 */ } });
      };
      if (typeof wx.shareFileMessage === 'function') {
        wx.shareFileMessage({
          filePath: filePath,
          fileName: filename,
          success: function () { wx.showToast({ title: '备份已发送', icon: 'success' }); },
          fail: openFile
        });
      } else {
        openFile();
      }
    }).catch(function(err) {
      wx.hideLoading();
      that.setData({
        exportOk: false,
        exportMsg: '导出失败：' + (err.errMsg || '未知错误')
      });
      wx.showToast({ title: '导出失败', icon: 'none' });
    });
  },

  doImport() {
    var that = this;
    
    wx.chooseMessageFile({
      count: 1,
      type: 'file',
      extension: ['.json'],
      success: function(res) {
        if (!res.tempFiles || !res.tempFiles.length) {
          return;
        }
        
        var file = res.tempFiles[0];
        wx.showLoading({ title: '导入中...', mask: true });
        
        migration.importFromFile(file.path, {
          overwrite: that.data.overwrite
        }).then(function(result) {
          wx.hideLoading();
          // 被闸门挡下的条数必须当场说出来：只报「导入成功」，
          // 用户会以为备份全回来了，实际档案页仍是空的
          var imported = (result.added || 0) + (result.updated || 0);
          var bad = result.invalid || 0;
          var msg = '导入成功';
          if (bad) {
            var who = String(result.invalidText || '').split('；').slice(0, 3).join('；');
            msg = '已导入 ' + imported + ' 个项目，' + bad + ' 条数据异常未导入' + (who ? '：' + who : '');
          }
          that.setData({
            importOk: true,
            importMsg: msg,
            importResult: result
          });
          that.refreshCount();

          // 导入是直接写存储的，没走「保存项目」那条路，云端看不见这批单：补一次上报
          if (imported) getApp().syncToCloud();
          
          wx.showToast({
            title: bad ? bad + ' 条数据异常未导入' : '导入完成',
            icon: bad ? 'none' : 'success'
          });
        }).catch(function(err) {
          wx.hideLoading();
          that.setData({
            importOk: false,
            importMsg: '导入失败：' + (err.message || err.errMsg || '文件格式错误'),
            importResult: null
          });
          wx.showToast({ title: '导入失败', icon: 'none' });
        });
      }
    });
  },

  onShareAppMessage() {
    return require('../../utils/share.js').appCard('数据迁移 · 导出/导入项目备份');
  }
});
