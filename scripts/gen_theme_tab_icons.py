#!/usr/bin/env python3
"""生成四套主题的 tabBar 图标：只替换 RGB，保留原图 alpha 形状。

主题色必须与 miniprogram/utils/theme.js 的 chrome.tabIcon / chrome.tabOn 一致，
否则图标与文字颜色会对不上。图标为 81x81 RGBA，输出同名规则
tab-home-<id>.png / tab-home-<id>-active.png / tab-mine-<id>.png / tab-mine-<id>-active.png。
"""
import os
from PIL import Image

ROOT = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), 'miniprogram', 'assets')
SRC = {'home': 'tab-home.png', 'mine': 'tab-mine.png'}
# 首页服务承诺的线性图标原本写死品牌红，随主题改强调色
PROMISE = ['pi-hand', 'pi-star', 'pi-cam', 'pi-free']
THEMES = {
    'cream': {'icon': '#9C8D7E', 'on': '#A9744F'},
    'warm': {'icon': '#9AA2AC', 'on': '#232A33'},
    'mid': {'icon': '#9C8A76', 'on': '#6F4128'},
    'dark': {'icon': '#9AA0A6', 'on': '#C9A227'},
}


def hex_rgb(h):
    h = h.lstrip('#')
    return tuple(int(h[i:i + 2], 16) for i in (0, 2, 4))


def tint(src, color, out):
    im = Image.open(src).convert('RGBA')
    r, g, b = hex_rgb(color)
    # 只保留 alpha 通道的形状，RGB 全换目标色：原图标是实心描边，抗锯齿已在 alpha 里
    solid = Image.new('RGBA', im.size, (r, g, b, 255))
    solid.putalpha(im.getchannel('A'))
    solid.save(out, optimize=True)
    print('wrote', os.path.basename(out))


def main():
    for tid, colors in THEMES.items():
        for name, src in SRC.items():
            tint(os.path.join(ROOT, src), colors['icon'], os.path.join(ROOT, 'tab-%s-%s.png' % (name, tid)))
            tint(os.path.join(ROOT, src), colors['on'], os.path.join(ROOT, 'tab-%s-%s-active.png' % (name, tid)))
        for name in PROMISE:
            tint(os.path.join(ROOT, name + '.png'), colors['on'], os.path.join(ROOT, '%s-%s.png' % (name, tid)))


if __name__ == '__main__':
    main()
