var shareUtil = require('../utils/share.js');
var theme = require('../utils/theme.js');

// 自定义 tabBar：组件在页面外渲染，读不到 page-meta 上的主题变量，
// 所以由 theme.js 直接给出底色与图标路径，颜色写在 inline style 上。
function listFor(id) {
  var icons = theme.tabIcons(id);
  return [
    { pagePath: '/pages/index/index', text: '首页', icon: icons.home, iconActive: icons.homeActive },
    { pagePath: '/pages/mine/mine', text: '我的', icon: icons.mine, iconActive: icons.mineActive }
  ];
}

function chromeFor(id) {
  return theme.tokens(id).chrome;
}

function barStyle(c) {
  return 'background:' + c.tabBg + ';border-top-color:' + c.tabBorder + ';';
}

Component({
  data: {
    selected: 0,
    hidden: false,
    tabBg: '',
    tabBorder: '',
    tabIcon: '',
    tabOn: '',
    list: []
  },

  attached() {
    // 朋友圈单页模式里没有原生 tabBar，switchTab 也不可用，画出来只会是死按钮
    this.setData({ hidden: shareUtil.isTimelinePreview() });
    this._offTheme = theme.subscribe(this.refresh.bind(this));
    this.refresh(theme.getEffective());
  },

  detached() {
    if (this._offTheme) {
      this._offTheme();
      this._offTheme = null;
    }
  },

  pageLifetimes: {
    show() {
      // 从主题选择页返回时组件未必收到通知（页面级 tabBar 实例可能被复用）
      this.refresh(theme.getEffective());
    }
  },

  methods: {
    refresh(id) {
      var c = chromeFor(id);
      this.setData({
        list: listFor(id),
        tabBg: c.tabBg,
        tabBorder: c.tabBorder,
        tabIcon: c.tabIcon,
        tabOn: c.tabOn,
        barStyle: barStyle(c)
      });
    },

    onTap(e) {
      var idx = e.currentTarget.dataset.index;
      if (idx === this.data.selected) return;
      wx.switchTab({ url: this.data.list[idx].pagePath });
    }
  }
});
