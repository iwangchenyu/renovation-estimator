from PIL import Image
import os

assets = r'C:\Users\王尘宇\Desktop\小程序\miniprogram\assets'
names = ['tool-measure.png', 'tool-quote.png', 'tool-material.png', 'tool-brand.png']

total_before = 0
total_after = 0
for f in names:
    p = os.path.join(assets, f)
    before = os.path.getsize(p)
    total_before += before
    im = Image.open(p)
    # 缩到 256x256（显示仅需 42px 左右）
    im2 = im.convert('RGBA').resize((256, 256), Image.LANCZOS)
    im2.save(p, 'PNG', optimize=True)
    after = os.path.getsize(p)
    total_after += after
    print(f, im.size, '->', im2.size, f'{before//1024}KB -> {after//1024}KB')

print(f'合计: {total_before//1024}KB -> {total_after//1024}KB, 节省 {(total_before-total_after)//1024}KB')
