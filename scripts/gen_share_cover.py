#!/usr/bin/env python3
"""生成朋友圈/转发卡片封面（5:4，1000×800）。

不写公司名：品牌名来自公司配置，写死在图片里换一家公司就串了。
品牌名本来就在卡片标题里，图片只负责视觉。
"""

from PIL import Image, ImageDraw, ImageFont

W, H = 1000, 800
S = 2  # 超采样后再缩，边缘更干净
ACCENT = (192, 57, 43)
ACCENT_DARK = (128, 36, 27)
FONT = "/System/Library/Fonts/Hiragino Sans GB.ttc"


def font(size, weight=0):
    return ImageFont.truetype(FONT, size * S, index=weight)


def rounded_mask(size, radius):
    m = Image.new("L", size, 0)
    ImageDraw.Draw(m).rounded_rectangle([0, 0, size[0] - 1, size[1] - 1], radius=radius, fill=255)
    return m


def main():
    canvas = Image.new("RGB", (W * S, H * S), ACCENT)
    draw = ImageDraw.Draw(canvas)

    # 竖向渐变底色
    for y in range(H * S):
        t = y / (H * S - 1)
        c = tuple(int(ACCENT[i] + (ACCENT_DARK[i] - ACCENT[i]) * t) for i in range(3))
        draw.line([(0, y), (W * S, y)], fill=c)

    # 右上/左下的柔光圆
    overlay = Image.new("RGBA", canvas.size, (0, 0, 0, 0))
    od = ImageDraw.Draw(overlay)
    od.ellipse([W * S * 0.58, -H * S * 0.30, W * S * 1.22, H * S * 0.34], fill=(255, 255, 255, 22))
    od.ellipse([-W * S * 0.32, H * S * 0.62, W * S * 0.42, H * S * 1.36], fill=(0, 0, 0, 26))
    canvas = Image.alpha_composite(canvas.convert("RGBA"), overlay)
    draw = ImageDraw.Draw(canvas)

    # 白色圆角图标底座 + 品牌 logo
    tile = 236 * S
    tx, ty = (W * S - tile) // 2, int(H * S * 0.17)
    tile_img = Image.new("RGBA", (tile, tile), (255, 255, 255, 255))
    tile_img.putalpha(rounded_mask((tile, tile), 56 * S))
    logo = Image.open("miniprogram/assets/logo.png").convert("RGBA")
    lw = int(tile * 0.72)
    lh = int(lw * logo.height / logo.width)
    logo = logo.resize((lw, lh), Image.LANCZOS)
    tile_img.alpha_composite(logo, ((tile - lw) // 2, (tile - lh) // 2))
    canvas.alpha_composite(tile_img, (tx, ty))

    def center(text, y, f, fill):
        bbox = draw.textbbox((0, 0), text, font=f)
        draw.text(((W * S - (bbox[2] - bbox[0])) / 2, y), text, font=f, fill=fill)

    center("旧房翻新 · 免费量房", int(H * S * 0.47), font(64, 1), (255, 255, 255, 255))
    center("量房 · 报价 · 材料，一部手机算清楚", int(H * S * 0.60), font(38, 0), (255, 236, 232, 255))
    center("闭口报价 · 不转包 · 施工留档", int(H * S * 0.73), font(32, 0), (255, 214, 208, 255))

    out = canvas.convert("RGB").resize((W, H), Image.LANCZOS)
    out.save("miniprogram/assets/share-cover.png", optimize=True)
    print("saved", out.size)


if __name__ == "__main__":
    main()
