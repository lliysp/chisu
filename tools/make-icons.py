"""从用户提供的水墨卷轴+锦鲤 logo 生成尺素应用图标。

- tools/brand/logo-icon.webp：无文字的图案版（2048，透明底）
- tools/brand/logo-full.webp：含「尺素」书法与朱印的完整版（2048，透明底）

输出：
- res/mipmap-*/ic_launcher.png：API<26 的圆角纸底 legacy 图标
- res/mipmap-*/ic_launcher_foreground.png：API26+ adaptive icon 前景（安全区内）
"""
from PIL import Image, ImageDraw
import os

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
RES = os.path.join(ROOT, "app", "src", "main", "res")
BRAND = os.path.join(ROOT, "tools", "brand")
ICON_SRC = os.path.join(BRAND, "logo-icon.webp")
PAPER = (245, 238, 226, 255)  # 接近阅读器的米纸色

DENSITIES = [("mdpi", 48), ("hdpi", 72), ("xhdpi", 96), ("xxhdpi", 144), ("xxxhdpi", 192)]
FOREGROUND_DENSITIES = [("mdpi", 108), ("hdpi", 162), ("xhdpi", 216), ("xxhdpi", 324), ("xxxhdpi", 432)]


def load_art():
    src = Image.open(ICON_SRC).convert("RGBA")
    alpha = src.getchannel("A")
    bbox = alpha.point(lambda a: 255 if a > 8 else 0).getbbox()
    return src.crop(bbox) if bbox else src


def rounded_mask(size, radius):
    mask = Image.new("L", (size, size), 0)
    d = ImageDraw.Draw(mask)
    d.rounded_rectangle([0, 0, size - 1, size - 1], radius=radius, fill=255)
    return mask


def fit_art(art, max_side):
    w, h = art.size
    ratio = min(max_side / w, max_side / h)
    return art.resize((max(1, round(w * ratio)), max(1, round(h * ratio))), Image.Resampling.LANCZOS)


def make_legacy(art, size):
    # 4x 超采样，再缩回目标密度；透明圆角外缘，保留原图标使用习惯。
    S = size * 4
    canvas = Image.new("RGBA", (S, S), (0, 0, 0, 0))
    paper = Image.new("RGBA", (S, S), PAPER)
    canvas.paste(paper, (0, 0), rounded_mask(S, int(S * 0.225)))
    fitted = fit_art(art, int(S * 0.80))
    canvas.alpha_composite(fitted, ((S - fitted.width) // 2, (S - fitted.height) // 2))
    return canvas.resize((size, size), Image.Resampling.LANCZOS)


def make_foreground(art, size):
    # Android adaptive icon 画布 108dp，安全区约 66dp；图案外接框控制在 61% 画布内。
    S = size * 2
    canvas = Image.new("RGBA", (S, S), (0, 0, 0, 0))
    fitted = fit_art(art, int(S * 0.61))
    canvas.alpha_composite(fitted, ((S - fitted.width) // 2, (S - fitted.height) // 2))
    return canvas.resize((size, size), Image.Resampling.LANCZOS)


def main():
    art = load_art()
    for density, size in DENSITIES:
        out = os.path.join(RES, "mipmap-" + density)
        os.makedirs(out, exist_ok=True)
        legacy = make_legacy(art, size)
        legacy_path = os.path.join(out, "ic_launcher.png")
        legacy.save(legacy_path, "PNG", optimize=True)
        print("wrote", legacy_path, size)
    for density, size in FOREGROUND_DENSITIES:
        out = os.path.join(RES, "mipmap-" + density)
        os.makedirs(out, exist_ok=True)
        fg = make_foreground(art, size)
        fg_path = os.path.join(out, "ic_launcher_foreground.png")
        fg.save(fg_path, "PNG", optimize=True)
        print("wrote", fg_path, size)
    print("brand source:", ICON_SRC)


if __name__ == "__main__":
    main()
