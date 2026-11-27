from PIL import Image
import os

assets = r'C:\Users\王尘宇\Desktop\小程序\miniprogram\assets'
names = ['tool-measure.png', 'tool-quote.png', 'tool-material.png', 'tool-brand.png']

total = 0
for f in names:
    p = os.path.join(assets, f)
    im = Image.open(p)
    sz = os.path.getsize(p)
    total += sz
    print(f, im.size, im.mode, sz // 1024, 'KB')

# 整个 miniprogram 目录大小
mp = r'C:\Users\王尘宇\Desktop\小程序\miniprogram'
total_dir = sum(os.path.getsize(os.path.join(dp, f)) for dp, _, fs in os.walk(mp) for f in fs)
print('assets 4图标合计:', total // 1024, 'KB')
print('miniprogram 全目录:', total_dir // 1024, 'KB')
