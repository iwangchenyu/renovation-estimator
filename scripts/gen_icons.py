#!/usr/bin/env python3
"""生成小程序统一图标集。

统一规则：24×24 网格、1.8 线宽、圆头圆角；主色 #C0392B，辅色 #4A5568，
菜单/快捷区用中性灰 #6E7887，白/绿仅用于状态图标。
输出到 miniprogram/assets/，页面里不再用 emoji、字符字形或 CSS 拼图形当图标。
"""
import math
import os

from PIL import Image, ImageDraw

OUT = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "miniprogram", "assets")
S = 8
NEUTRAL = (110, 120, 135, 255)
ACCENT = (192, 57, 43, 255)
SLATE = (63, 74, 90, 255)
WHITE = (255, 255, 255, 255)
GREEN = (46, 158, 91, 255)
AMBER = (191, 122, 31, 255)
LW = 1.8


class Pen:
    def __init__(self, size):
        self.size = size
        self.scale = size * S / 24.0
        self.img = Image.new("RGBA", (size * S, size * S), (0, 0, 0, 0))
        self.d = ImageDraw.Draw(self.img)

    def p(self, x, y):
        return (x * self.scale, y * self.scale)

    def w(self, units=LW):
        return max(1, int(round(units * self.scale)))

    def line(self, pts, color, width=LW, closed=False):
        pts = [self.p(*q) for q in pts]
        if closed:
            pts = pts + [pts[0]]
        for a, b in zip(pts, pts[1:]):
            self.d.line([a, b], fill=color, width=self.w(width))
        r = self.w(width) / 2.0
        for a in pts:
            self.d.ellipse([a[0] - r, a[1] - r, a[0] + r, a[1] + r], fill=color)

    def circle(self, cx, cy, r, color, width=LW, fill=None):
        box = [self.p(cx - r, cy - r), self.p(cx + r, cy + r)]
        self.d.ellipse(box, outline=color, width=self.w(width), fill=fill)

    def dot(self, cx, cy, r, color):
        box = [self.p(cx - r, cy - r), self.p(cx + r, cy + r)]
        self.d.ellipse(box, fill=color)

    def rrect(self, x1, y1, x2, y2, r, color, width=LW, fill=None):
        self.d.rounded_rectangle(
            [self.p(x1, y1), self.p(x2, y2)],
            radius=r * self.scale, outline=color, width=self.w(width), fill=fill
        )

    def rect_fill(self, x1, y1, x2, y2, color):
        self.d.rectangle([self.p(x1, y1), self.p(x2, y2)], fill=color)

    def polygon(self, pts, color):
        self.d.polygon([self.p(*q) for q in pts], fill=color)

    def arc(self, cx, cy, r, a1, a2, color, width=LW):
        box = [self.p(cx - r, cy - r), self.p(cx + r, cy + r)]
        self.d.arc(box, a1, a2, fill=color, width=self.w(width))
        for ang in (a1, a2):
            x = cx + r * math.cos(math.radians(ang))
            y = cy + r * math.sin(math.radians(ang))
            self.dot(x, y, LW / 2.0, color)

    def save(self, name):
        img = self.img.resize((self.size, self.size), Image.LANCZOS)
        img.save(os.path.join(OUT, name))


def star(p, cx, cy, outer, inner, color, rotate=-90):
    pts = []
    for i in range(10):
        r = outer if i % 2 == 0 else inner
        a = math.radians(rotate + i * 36)
        pts.append(p.p(cx + r * math.cos(a), cy + r * math.sin(a)))
    p.d.polygon(pts, fill=color)


def house(p, color, roof=3.0, wall=5.4, bottom=19.0, width=LW):
    p.line([(roof, 10.5), (12, roof), (21, 10.5)], color, width)
    p.line([(wall, 9.2), (wall, bottom), (24 - wall, bottom), (24 - wall, 9.2)], color, width)


def camera(p, color, width=LW):
    p.rrect(3, 7.5, 21, 19.5, 2.2, color, width)
    p.line([(8.5, 7.5), (9.8, 5.4), (14.2, 5.4), (15.5, 7.5)], color, width)
    p.circle(12, 13.4, 3.3, color, width)


def hardhat(p, color, width=LW):
    p.line([(5, 14.8), (5, 13.2), (5.4, 11.4), (7.2, 9.4), (9.4, 8.2),
            (12, 7.8), (14.6, 8.2), (16.8, 9.4), (18.6, 11.4), (19, 13.2), (19, 14.8)], color, width)
    p.line([(3, 14.8), (21, 14.8)], color, width)
    p.line([(12, 7.8), (12, 11.2)], color, width)
    p.line([(7.5, 12.6), (7.5, 14.8)], color, width)
    p.line([(16.5, 12.6), (16.5, 14.8)], color, width)


def folder(p, color, width=LW):
    p.line([(3, 6.2), (9, 6.2), (10.4, 8.2), (21, 8.2), (21, 19.2), (3, 19.2)], color, width, closed=True)


def person(p, color, width=LW, x=12, y=8.2, r=3.5, sy=20.2):
    p.circle(x, y, r, color, width)
    p.line([(x - 5.6, sy), (x - 5.6, sy - 1.6)], color, width)
    p.line([(x + 5.6, sy), (x + 5.6, sy - 1.6)], color, width)
    p.arc(x, sy - 1.6, 5.6, 180, 360, color, width)


def info(p, color, width=LW):
    p.circle(12, 12, 8.6, color, width)
    p.dot(12, 8.2, 1.05, color)
    p.line([(12, 11.2), (12, 16.6)], color, width)


def clock(p, color, width=LW):
    p.circle(12, 12, 8.4, color, width)
    p.line([(12, 7.2), (12, 12), (15.6, 14.2)], color, width)


def droplet(p, color, width=LW):
    p.line([(12, 3.2), (14.4, 6.2), (17.2, 9.8), (18.2, 13.2), (17.4, 16.4),
            (15.2, 19.2), (12, 20.8), (8.8, 19.2), (6.6, 16.4), (5.8, 13.2),
            (6.8, 9.8), (9.6, 6.2)], color, width, closed=True)


def stamp(p, color, width=LW):
    p.rrect(4, 18.4, 20, 21.0, 0.8, color, width)
    p.line([(7.2, 18.4), (9.2, 12.2), (14.8, 12.2), (16.8, 18.4)], color, width, closed=True)
    p.line([(10.4, 12.2), (10.4, 9.6)], color, width)
    p.line([(13.6, 12.2), (13.6, 9.6)], color, width)
    p.rrect(9.2, 6.4, 14.8, 9.6, 1.2, color, width)


def tag(p, color, width=LW, hole=ACCENT):
    p.line([(3.2, 10.8), (10.8, 3.2), (20.6, 3.2), (20.6, 13.0), (13.0, 20.6)], color, width, closed=True)
    p.dot(17.2, 6.6, 1.4, hole)


def calculator(p, color, width=LW, screen=ACCENT):
    p.rrect(5, 2.8, 19, 21.2, 2.0, color, width)
    p.rect_fill(8, 5.8, 16, 9.8, screen)
    for x, y in ((9.4, 13.2), (14.6, 13.2), (9.4, 17.2), (14.6, 17.2)):
        p.dot(x, y, 0.95, color)


def check(p, color, width=LW):
    p.line([(5.2, 12.4), (9.8, 17.2), (18.8, 6.8)], color, width)


def headset(p, color, width=LW):
    p.arc(12, 11, 7.4, 180, 360, color, width)
    p.rrect(4.2, 10.6, 7.2, 17.2, 1.2, color, width)
    p.rrect(16.8, 10.6, 19.8, 17.2, 1.2, color, width)
    p.line([(7.2, 16.8), (9.6, 19.2), (12.2, 19.2)], color, width)


def build():
    # --- tabBar：81×81，线性；选中用品牌红 ---
    for name, color in (("tab-home.png", NEUTRAL), ("tab-home-active.png", ACCENT)):
        p = Pen(81)
        house(p, color, 3.2, 5.6, 20.2, 1.8)
        p.line([(9.6, 20.2), (9.6, 14.4), (14.4, 14.4), (14.4, 20.2)], color, 1.8)
        p.save(name)
    for name, color in (("tab-mine.png", NEUTRAL), ("tab-mine-active.png", ACCENT)):
        p = Pen(81)
        person(p, color, 1.8)
        p.save(name)

    # --- 首页五个工具：双色（辅色主体 + 品牌红点缀） ---
    p = Pen(120)
    house(p, SLATE, 3.0, 5.4, 16.6, 1.9)
    p.line([(6, 21.4), (18, 21.4)], ACCENT, 1.7)
    p.line([(6, 19.2), (6, 22.6)], ACCENT, 1.5)
    p.line([(18, 19.2), (18, 22.6)], ACCENT, 1.5)
    p.line([(9.4, 16.6), (9.4, 12.4), (14.6, 12.4), (14.6, 16.6)], SLATE, 1.9)
    p.save("tool-measure.png")

    p = Pen(120)
    calculator(p, SLATE, 1.9, ACCENT)
    p.line([(10.4, 6.6), (12, 8.0), (13.6, 6.6)], WHITE, 1.1)
    p.line([(12, 8.0), (12, 9.2)], WHITE, 1.1)
    p.line([(10.6, 8.5), (13.4, 8.5)], WHITE, 1.0)
    p.save("tool-quote.png")

    p = Pen(120)
    for row, y in enumerate((6.2, 11.0, 15.8)):
        xs = (4.3, 9.9, 15.5) if row % 2 == 0 else (6.2, 11.8, 17.4)
        for col, x in enumerate(xs):
            color = ACCENT if (row, col) == (0, 1) else SLATE
            p.rrect(x, y, x + 4.2, y + 3.4, 0.7, color, 1.6)
    p.save("tool-material.png")

    p = Pen(120)
    house(p, SLATE, 3.0, 5.4, 17.0, 1.9)
    p.line([(9.6, 17.0), (9.6, 12.8), (14.4, 12.8), (14.4, 17.0)], SLATE, 1.9)
    p.dot(17.4, 17.6, 4.2, ACCENT)
    p.line([(15.2, 17.6), (16.8, 19.2), (19.8, 15.8)], WHITE, 1.3)
    p.save("tool-sites.png")

    p = Pen(120)
    tag(p, SLATE, 1.9, ACCENT)
    star(p, 12.4, 11.4, 4.4, 1.9, ACCENT)
    p.save("tool-brand.png")

    # --- 菜单/快捷区通用图标：中性灰，72×72 ---
    p = Pen(72); info(p, NEUTRAL); p.save("ic-about.png")
    p = Pen(72)
    p.rrect(3, 5, 21, 19, 2.2, NEUTRAL)
    p.line([(5.6, 16.2), (9.8, 11.6), (12.8, 14.2), (15.4, 11.2), (18.4, 16.2)], NEUTRAL)
    p.dot(16.4, 8.4, 1.4, NEUTRAL)
    p.save("ic-album.png")
    p = Pen(72); camera(p, NEUTRAL); p.save("ic-camera.png")
    p = Pen(72)
    p.line([(4, 14.8), (4, 19.2), (20, 19.2), (20, 14.8)], NEUTRAL)
    p.line([(12, 4.2), (12, 14.2)], NEUTRAL)
    p.line([(8.2, 10.4), (12, 14.2), (15.8, 10.4)], NEUTRAL)
    p.save("ic-export.png")
    p = Pen(72); clock(p, NEUTRAL); p.save("ic-history.png")
    p = Pen(72)
    p.rrect(9, 3, 15, 13, 3, NEUTRAL)
    p.arc(12, 11, 5.4, 20, 160, NEUTRAL)
    p.line([(12, 16.4), (12, 20.2)], NEUTRAL)
    p.line([(8.8, 20.2), (15.2, 20.2)], NEUTRAL)
    p.save("ic-mic.png")
    p = Pen(72); headset(p, NEUTRAL); p.save("ic-phone.png")
    p = Pen(72)
    p.line([(12, 3.2), (19.6, 6.0), (19.6, 11.0), (18.6, 14.2), (16.2, 17.2),
            (12, 20.8), (7.8, 17.2), (5.4, 14.2), (4.4, 11.0), (4.4, 6.0)], NEUTRAL, 1.8, closed=True)
    p.circle(12, 10.4, 1.8, NEUTRAL, 1.5)
    p.line([(12, 12.2), (12, 15.4)], NEUTRAL, 1.5)
    p.save("ic-privacy.png")
    p = Pen(72)
    p.rrect(4, 4, 20, 20, 2, NEUTRAL)
    p.line([(8, 4), (8, 9), (16, 9), (16, 4)], NEUTRAL)
    p.rrect(8, 13.6, 16, 18.6, 1, NEUTRAL)
    p.save("ic-save.png")
    p = Pen(72)
    p.rrect(5, 3, 19, 21, 2, NEUTRAL)
    p.line([(8.4, 8), (15.6, 8)], NEUTRAL)
    p.line([(8.4, 12), (15.6, 12)], NEUTRAL)
    p.line([(8.4, 16), (13, 16)], NEUTRAL)
    p.save("ic-text.png")
    p = Pen(72); stamp(p, NEUTRAL); p.save("ic-watermark.png")

    p = Pen(72); hardhat(p, NEUTRAL); p.save("ic-site.png")
    p = Pen(72); folder(p, NEUTRAL); p.save("ic-project.png")
    p = Pen(72)
    p.arc(12, 12, 7.4, 205, 335, NEUTRAL)
    p.line([(18.0, 8.6), (19.4, 12.2), (16.2, 12.6)], NEUTRAL)
    p.arc(12, 12, 7.4, 25, 155, NEUTRAL)
    p.line([(6.0, 15.4), (4.6, 11.8), (7.8, 11.4)], NEUTRAL)
    p.save("ic-sync.png")
    p = Pen(72)
    p.rrect(5, 3, 19, 21, 2, NEUTRAL)
    p.line([(9, 16.2), (9, 7.6)], NEUTRAL)
    p.line([(7.2, 9.6), (9, 7.6), (10.8, 9.6)], NEUTRAL)
    p.line([(15, 7.8), (15, 16.4)], NEUTRAL)
    p.line([(13.2, 14.4), (15, 16.4), (16.8, 14.4)], NEUTRAL)
    p.save("ic-migrate.png")
    p = Pen(72); calculator(p, NEUTRAL); p.save("ic-price.png")
    p = Pen(72)
    for x, y in ((4, 4), (13.4, 4), (4, 13.4), (13.4, 13.4)):
        p.rrect(x, y, x + 6.6, y + 6.6, 1.4, NEUTRAL)
    p.save("ic-ui.png")
    p = Pen(72); tag(p, NEUTRAL, hole=NEUTRAL); p.save("ic-brand.png")
    p = Pen(72)
    p.line([(3.2, 12), (20.2, 12)], NEUTRAL)
    p.line([(16.2, 8), (20.2, 12), (16.2, 16)], NEUTRAL)
    p.save("ic-flow.png")
    p = Pen(72); check(p, GREEN, 2.0); p.save("ic-check.png")

    # 卡片标题/优势宫格用的小图标：与菜单图标同一套线条
    p = Pen(72)
    p.rrect(3, 7.6, 21, 16.4, 1.6, NEUTRAL, 1.8)
    for x, h in ((6.8, 2.6), (10.0, 4.4), (13.2, 2.6), (16.4, 4.4)):
        p.line([(x, 8.4), (x, 8.4 + h)], NEUTRAL, 1.4)
    p.save("ic-measure.png")
    p = Pen(72)
    p.rrect(3.4, 6.6, 20.6, 19.4, 1.6, NEUTRAL, 1.8)
    p.line([(4.2, 13.0), (19.8, 13.0)], NEUTRAL, 1.6)
    p.line([(9.6, 7.4), (9.6, 12.4)], NEUTRAL, 1.6)
    p.line([(14.4, 13.6), (14.4, 18.6)], NEUTRAL, 1.6)
    p.save("ic-material.png")
    p = Pen(72)
    person(p, NEUTRAL, 1.6, 8.8, 8.8, 2.8, 19.2)
    person(p, NEUTRAL, 1.6, 15.2, 8.8, 2.8, 19.2)
    p.save("ic-team.png")
    p = Pen(72)
    p.rrect(5, 3.4, 19, 20.6, 2, NEUTRAL)
    p.rrect(9, 2.2, 15, 5.0, 1, NEUTRAL)
    p.line([(8.4, 11.2), (11.2, 14), (15.8, 8.6)], NEUTRAL, 1.7)
    p.save("ic-quality.png")
    p = Pen(72)
    p.line([(12, 3.2), (19.6, 6.0), (19.6, 11.0), (18.6, 14.2), (16.2, 17.2),
            (12, 20.8), (7.8, 17.2), (5.4, 14.2), (4.4, 11.0), (4.4, 6.0)], NEUTRAL, 1.8, closed=True)
    p.line([(9.2, 11.8), (11.4, 14), (15.2, 9.8)], NEUTRAL, 1.8)
    p.save("ic-warranty.png")
    p = Pen(72)
    p.rrect(3.4, 4.6, 13.4, 10.6, 1.4, NEUTRAL)
    p.line([(13.4, 6.6), (19.0, 6.6), (19.0, 12.2), (12.0, 12.2), (12.0, 15.0)], NEUTRAL)
    p.rrect(9.6, 15.0, 14.4, 20.6, 1.2, NEUTRAL)
    p.save("ic-paint.png")
    p = Pen(72)
    p.polygon([(13.8, 3.2), (6.6, 13.2), (11.0, 13.2), (9.6, 20.8), (17.4, 10.4), (12.8, 10.4)], NEUTRAL)
    p.save("ic-elec.png")

    # 白色状态图标（深色底/彩色圆底上用）
    p = Pen(72); check(p, WHITE, 2.0); p.save("ic-check-white.png")
    p = Pen(72)
    p.circle(12, 12, 8.6, WHITE, 1.8)
    p.line([(12, 7), (12, 13)], WHITE, 1.9)
    p.dot(12, 16.4, 1.15, WHITE)
    p.save("ic-alert-white.png")
    p = Pen(72)
    p.circle(12, 12, 8.6, AMBER, 1.8)
    p.line([(12, 7), (12, 13)], AMBER, 1.9)
    p.dot(12, 16.4, 1.15, AMBER)
    p.save("ic-warn.png")
    p = Pen(72); camera(p, WHITE, 1.8); p.save("ic-camera-white.png")
    p = Pen(72); headset(p, WHITE, 1.8); p.save("ic-phone-white.png")

    # --- 首页服务承诺：品牌红 72×72 ---
    p = Pen(72)
    person(p, ACCENT, 1.6, 8.8, 8.8, 2.8, 19.2)
    person(p, ACCENT, 1.6, 15.2, 8.8, 2.8, 19.2)
    p.save("pi-hand.png")
    p = Pen(72); star(p, 12, 12.6, 8.2, 3.5, ACCENT); p.save("pi-star.png")
    p = Pen(72); camera(p, ACCENT); p.save("pi-cam.png")
    p = Pen(72)
    p.rrect(3.4, 10.2, 20.6, 20.4, 1.6, ACCENT)
    p.line([(3.4, 13.2), (20.6, 13.2)], ACCENT)
    p.line([(12, 10.2), (12, 20.4)], ACCENT)
    p.arc(12, 7.8, 2.8, 30, 330, ACCENT)
    p.line([(9.8, 5.6), (12, 5.2), (14.2, 5.6)], ACCENT)
    p.save("pi-free.png")


if __name__ == "__main__":
    os.makedirs(OUT, exist_ok=True)
    build()
    print("icons written to", OUT)
