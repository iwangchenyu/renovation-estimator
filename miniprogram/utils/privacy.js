// 隐私授权统一交给微信原生弹窗：不要注册 onNeedPrivacyAuthorization 后自行 resolve，
// 否则会因为缺少 <button open-type="agreePrivacyAuthorization"> 而导致授权无效。

function openContract() {
  if (wx.openPrivacyContract) {
    wx.openPrivacyContract({
      fail: function () {
        wx.showToast({ title: '暂时无法打开，请稍后重试', icon: 'none' });
      }
    });
    return;
  }
  wx.showToast({ title: '当前微信版本过低，请升级', icon: 'none' });
}

function check() {
  return new Promise(function (resolve) {
    if (!wx.getPrivacySetting) {
      resolve({ needAuthorization: false, supported: false });
      return;
    }
    wx.getPrivacySetting({
      success: function (res) {
        resolve({
          needAuthorization: !!res.needAuthorization,
          privacyContractName: res.privacyContractName || '《小程序隐私保护指引》',
          supported: true
        });
      },
      fail: function () {
        resolve({ needAuthorization: false, supported: false });
      }
    });
  });
}

module.exports = { openContract: openContract, check: check };
