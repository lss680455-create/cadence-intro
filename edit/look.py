"""Draw Cadence intro graphics at the 1920 × 1080 master canvas size."""

from __future__ import annotations

import os
from functools import lru_cache
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFont

WIDTH, HEIGHT = 1920, 1080
INK = "#f1f2fb"
MUTED = "#a9abc9"
ACCENT = "#ceff87"
GRID = "#292b48"
FONT_ROOT = Path(os.environ.get("WINDIR", "C:/Windows")) / "Fonts"


@lru_cache(maxsize=36)
def font(size: int, bold: bool = False) -> ImageFont.FreeTypeFont:
    """Load a CJK-capable font from the documented candidates."""
    key = "CADENCE_FONT_BOLD" if bold else "CADENCE_FONT_REGULAR"
    weight = "Bold" if bold else "Medium"
    paths = (
        os.environ.get(key),
        FONT_ROOT / f"Noto Sans SC {weight} (TrueType).otf",
        FONT_ROOT / f"SourceHanSansCN-{weight}.otf",
        "/usr/share/fonts/opentype/noto/NotoSansCJK-Bold.ttc"
        if bold
        else "/usr/share/fonts/opentype/noto/NotoSansCJK-Regular.ttc",
        "/System/Library/Fonts/PingFang.ttc",
    )
    for path in paths:
        if path and Path(path).is_file():
            return ImageFont.truetype(str(path), size=size)
    raise FileNotFoundError(f"Install Noto Sans CJK SC or set {key}")


def label(draw: ImageDraw.ImageDraw, xy: tuple[int, int], text: str, size: int,
          color: str = INK, bold: bool = False, anchor: str = "lt") -> None:
    """Draw baseline-consistent Latin and Chinese typography."""
    draw.text(xy, text, font=font(size, bold), fill=color, anchor=anchor)


def ease(seconds: float, duration: float) -> float:
    """Apply a short, monotonic ease for labels entering the frame."""
    fraction = min(1.0, max(0.0, seconds / duration))
    return 1 - (1 - fraction) ** 3


@lru_cache(maxsize=3)
def background(theme: str) -> Image.Image:
    """Cache the gradient and fixed camera texture for one act."""
    x, y = np.meshgrid(np.linspace(0, 1, WIDTH), np.linspace(0, 1, HEIGHT))
    purple = np.exp(-(((x - 0.78) / 0.52) ** 2 + ((y - 0.35) / 0.58) ** 2) * 2)
    blue = np.exp(-(((x - 0.95) / 0.52) ** 2 + ((y - 0.95) / 0.54) ** 2) * 2)
    grain = np.random.default_rng(308).uniform(-0.9, 0.9, x.shape)
    tint = 0.55 if theme == "demo" else 1.0
    field = np.stack(
        (
            10 + tint * (21 * purple + 3 * blue) + grain,
            11 + tint * (13 * purple + 8 * blue) + grain,
            23 + tint * (36 * purple + 24 * blue) + grain,
        ),
        axis=2,
    )
    return Image.fromarray(field.astype(np.uint8), "RGB")


def corner_rule(draw: ImageDraw.ImageDraw, y: int, right: str) -> None:
    """Position a studio rule and a secondary label inside the safe area."""
    draw.line((120, y, 1800, y), fill=GRID, width=2)
    label(draw, (1800, y + 22), right, 22, MUTED, anchor="rt")


def arrangement_panel(frame: Image.Image, project: dict, seconds: float) -> None:
    """Plot the actual project clips by track, start bar and length."""
    draw = ImageDraw.Draw(frame)
    x0, y0, x1, y1 = (1005, 254, 1800, 818)
    draw.rounded_rectangle((x0, y0, x1, y1), radius=25, fill="#111329", outline="#393d63", width=2)
    for x, color in zip((1037, 1056, 1075), ("#bd8bb4", "#a7a0d1", ACCENT)):
        draw.ellipse((x, 286, x + 7, 293), fill=color)
    label(draw, (1110, 279), "Signal Bloom", 25, INK, True)
    label(draw, (1766, 282), "ARRANGEMENT", 19, MUTED, anchor="rt")
    draw.line((1034, 327, 1772, 327), fill=GRID, width=2)
    chart_left, chart_right, first_row = 1220, 1768, 384
    width_per_bar = (chart_right - chart_left) / project["meta"]["totalBars"]
    for bar in range(0, 61, 8):
        x = round(chart_left + bar * width_per_bar)
        draw.line((x, 362, x, 780), fill=GRID, width=1)
        label(draw, (x + 3, 343), f"{bar + 1:02}", 15, MUTED)
    tracks = {track["id"]: (i, track) for i, track in enumerate(project["tracks"])}
    track_labels = ("Kick", "Clap & Rim", "Shaker & Hats", "Sub Bass", "Juno Pulse",
                    "Prismatic Pad", "Glass Arp", "Neon Lead", "Electric Piano")
    for i, track in tracks.values():
        y = first_row + i * 43
        draw.rounded_rectangle((1035, y + 4, 1043, y + 30), radius=3, fill=track["color"])
        label(draw, (1056, y + 8), track_labels[i], 18, MUTED)
        draw.line((1040, y + 37, chart_right, y + 37), fill="#242741", width=1)
    for clip in project["clips"]:
        i, track = tracks[clip["trackId"]]
        x = round(chart_left + clip["startBar"] * width_per_bar)
        right = min(chart_right, round(x + clip["lengthBars"] * width_per_bar - 2))
        y = first_row + i * 43
        if right <= x:
            continue
        draw.rounded_rectangle((x, y + 5, right, y + 32), radius=4, fill=track["color"])
        if right - x > 18:
            draw.line((x + 7, y + 24, right - 6, y + 24), fill="#171932", width=2)
    play_x = round(chart_left + (14 + seconds / 2) * width_per_bar)
    draw.line((play_x, 365, play_x, 785), fill="#effbff", width=3)
    draw.polygon(((play_x - 6, 363), (play_x + 6, 363), (play_x, 372)), fill="#effbff")


def opening(project: dict, seconds: float) -> Image.Image:
    """Set up the editable-MIDI promise over the project's real clip map."""
    frame = background("title").copy()
    arrangement_panel(frame, project, seconds)
    draw = ImageDraw.Draw(frame)
    drift = round((1 - ease(seconds, 0.66)) * 46)
    corner_rule(draw, 924, "SIGNAL BLOOM   /   120 BPM")
    label(draw, (120, 113), "AI MIDI WORKSTATION", 25, ACCENT, True)
    label(draw, (112, 249 + drift), "Cadence", 182, INK, True)
    draw.rounded_rectangle((124, 484, 223, 491), radius=3, fill=ACCENT)
    label(draw, (120, 553 + drift), "让 AI 直接改你的编曲", 58, INK, True)
    label(draw, (124, 647 + drift), "音轨、音符和段落，生成后照样能编辑。", 29, MUTED)
    return frame


SCREEN_BOX = (136, 30, 1648, 928)


def demo_shell(title: str, detail: str, index: int, total: int) -> Image.Image:
    """Keep captions outside the UI and mark progress through the demo."""
    frame = background("demo").copy()
    draw = ImageDraw.Draw(frame)
    x, y, w, h = SCREEN_BOX
    draw.rounded_rectangle((x - 4, y - 4, x + w + 3, y + h + 3),
                           radius=9, fill="#2f334d", outline="#4a4f72", width=2)
    draw.rounded_rectangle((137, 994, 145, 1043), radius=4, fill=ACCENT)
    label(draw, (170, 983), title, 32, INK, True)
    label(draw, (171, 1027), detail, 21, MUTED)
    for i in range(total):
        left = 1578 + i * 43
        draw.rounded_rectangle((left, 1010, left + 34, 1014),
                               radius=2, fill=ACCENT if i == index else "#454968")
    return frame


def end_art(seconds: float, level: np.ndarray, closing: bool) -> Image.Image:
    """Animate a spectrum driven by this exact point in the final soundtrack."""
    frame = background("end").copy()
    draw = ImageDraw.Draw(frame)
    corner_rule(draw, 924, "120 BPM   /   F♯ MINOR   /   9 TRACKS")
    label(draw, (120, 114), "成品试听" if not closing else "工程交付", 28, ACCENT, True)
    drift = round((1 - ease(seconds, 0.52)) * 27)
    label(draw, (113, 260 + drift), "Signal Bloom", 124, INK, True)
    if closing:
        label(draw, (121, 444 + drift), "完整工程 · 多轨 MIDI · 成品音频", 38, INK, True)
        label(draw, (122, 516 + drift), "Cadence 项目与视频制作文件已归档", 26, MUTED)
    else:
        label(draw, (121, 444 + drift), "来自刚才演示的 Cadence 工程", 38, INK, True)
        label(draw, (122, 516 + drift), "SIGNAL BLOOM  /  ORIGINAL SOUNDTRACK", 24, MUTED)
    x0, x1, center = 125, 1795, 741
    for shift in (-101, -50, 0, 50, 101):
        draw.line((x0, center + shift, x1, center + shift), fill=GRID, width=1)
    for i, value in enumerate(level):
        x = x0 + round(i * (x1 - x0 - 14) / (len(level) - 1))
        height = max(3, round(103 * value))
        color = ACCENT if i < 16 else "#b5a9ff" if i < 38 else "#8b91d9"
        draw.rounded_rectangle((x, center - height, x + 12, center + height),
                               radius=4, fill=color)
    return frame

def focus_detail(frame: Image.Image, picture: Image.Image, region: list[int],
                 target: list[int], fraction: float) -> Image.Image:
    """Use a large crop of the original UI to make small controls readable."""
    x, y, width, height = region
    left, top, target_width = target
    delta = round((1 - fraction) * 26)
    top += delta
    enlarged_height = round(height * target_width / width)
    layer = Image.new("RGBA", (WIDTH, HEIGHT), (0, 0, 0, 0))
    draw = ImageDraw.Draw(layer)
    draw.rectangle((136, 30, 1783, 957), fill=(6, 7, 20, round(95 * fraction)))
    source_x, source_y = SCREEN_BOX[0] + x, SCREEN_BOX[1] + y
    border = (source_x - 2, source_y - 2, source_x + width + 1, source_y + height + 1)
    accent = (206, 255, 135, round(215 * fraction))
    draw.rounded_rectangle(border, radius=8, outline=accent, width=2)
    draw.line(
        ((left + target_width - 19, top + enlarged_height - 10),
         (source_x - 11, source_y + height // 2), (source_x - 2, source_y + height // 2)),
        fill=accent, width=2,
    )
    draw.rounded_rectangle(
        (left - 11, top - 9, left + target_width + 12, top + enlarged_height + 13),
        radius=16, fill=(8, 9, 23, round(245 * fraction)), outline=accent, width=2,
    )
    crop = picture.crop((x, y, x + width, y + height)).resize(
        (target_width, enlarged_height), Image.Resampling.LANCZOS
    )
    crop.putalpha(round(255 * fraction))
    layer.paste(crop, (left, top))
    return Image.alpha_composite(frame.convert("RGBA"), layer).convert("RGB")
