"""Render the editable Cadence promo from recorded UI and the project soundtrack."""

from __future__ import annotations

import argparse
import json
import subprocess
from collections.abc import Iterator
from pathlib import Path

import numpy as np
from PIL import Image

from look import HEIGHT, SCREEN_BOX, WIDTH, demo_shell, ease, end_art, focus_detail, opening

ROOT = Path(__file__).resolve().parents[1]
FFMPEG = ["ffmpeg", "-hide_banner", "-loglevel", "error", "-nostdin"]


def load_timeline() -> dict:
    """Read the edit and reject gaps, overlaps, off-beat cuts and overlength."""
    timeline = json.loads((ROOT / "edit/timeline.json").read_text(encoding="utf-8-sig"))
    prior_end = 0
    for scene in timeline["scenes"]:
        start, end = scene["start"], scene["end"]
        if start != prior_end or end <= start:
            raise ValueError(f"Invalid scene range for {scene['id']}: {start}–{end}")
        if start * timeline["bpm"] / 60 % 1:
            raise ValueError(f"Off-beat scene boundary: {scene['id']}")
        prior_end = end
    if prior_end >= 60:
        raise ValueError("The intro must run under one minute")
    return timeline


def spectrum(timeline: dict) -> np.ndarray:
    """Measure log-spaced audio band envelopes at every output frame."""
    rate = 24_000
    fps = timeline["fps"]
    duration = timeline["scenes"][-1]["end"]
    samples = subprocess.check_output(
        [
            *FFMPEG, "-ss", str(timeline["music_in"]), "-i", str(ROOT / timeline["music"]),
            "-t", str(duration), "-vn", "-ac", "1", "-ar", str(rate), "-f", "f32le", "pipe:1",
        ]
    )
    pcm = np.frombuffer(samples, dtype="<f4")
    if len(pcm) < rate * duration - fps:
        raise ValueError("Soundtrack excerpt is shorter than the edit")
    window_size = 2048
    window = np.hanning(window_size)
    padded = np.pad(pcm, window_size // 2)
    bands = np.unique(np.round(np.geomspace(3, 810, 64)).astype(int))
    envelopes = []
    for i in range(duration * fps):
        start = round(i * rate / fps)
        magnitudes = np.abs(np.fft.rfft(padded[start : start + window_size] * window))
        envelopes.append([np.max(magnitudes[a:b]) for a, b in zip(bands, bands[1:])])
    values = np.array(envelopes)
    headroom = np.maximum(np.percentile(values, 95, axis=0), 1.1)
    normalized = np.clip(values / headroom, 0, 1) ** 0.52
    smooth = np.copy(normalized)
    for i in range(1, len(smooth)):
        smooth[i] = np.maximum(normalized[i] * 0.6 + smooth[i - 1] * 0.4, smooth[i - 1] * 0.80)
    return smooth


def read_capture(scene: dict, fps: int, frame_count: int, offset: int = 0) -> Iterator[Image.Image]:
    """Decode genuine screen recordings, preserving their aspect ratio."""
    _, _, width, height = SCREEN_BOX
    speed = scene.get("speed", 1)
    crop = scene.get("crop")
    crop_filter = f"crop={crop[2]}:{crop[3]}:{crop[0]}:{crop[1]}," if crop else ""
    filter_chain = (
        f"{crop_filter}setpts=(PTS-STARTPTS)/{speed},fps={fps},"
        f"scale={width}:{height}:force_original_aspect_ratio=decrease:force_divisible_by=2,"
        f"pad={width}:{height}:(ow-iw)/2:(oh-ih)/2:color=0x111329,"
        f"tpad=stop_mode=clone:stop_duration={scene.get('hold', 0.14)}"
    )
    start = scene.get("source_in", 0) + offset / fps * speed
    file = ROOT / scene["file"]
    if not file.is_file():
        raise FileNotFoundError(file)
    command = [
        *FFMPEG, "-ss", f"{start:.6f}", "-i", str(file), "-an", "-vf", filter_chain,
        "-frames:v", str(frame_count), "-c:v", "rawvideo", "-pix_fmt", "rgb24",
        "-threads", "1", "-f", "rawvideo", "pipe:1",
    ]
    with subprocess.Popen(command, stdout=subprocess.PIPE) as reader:
        if reader.stdout is None:
            raise RuntimeError("Could not open capture decoder")
        size = width * height * 3
        try:
            for i in range(frame_count):
                data = reader.stdout.read(size)
                if len(data) != size:
                    raise ValueError(f"Footage ended at frame {i + offset} of {scene['id']}")
                yield Image.frombytes("RGB", (width, height), data)
            if reader.wait() != 0:
                raise RuntimeError(f"Capture decoder failed for {file}")
        finally:
            if reader.poll() is None:
                reader.kill()


def scene_frames(timeline: dict, scene: dict, project: dict, levels: np.ndarray,
                 offset: int = 0, count: int | None = None) -> Iterator[Image.Image]:
    """Compose one scene from its stable art direction and frame-specific media."""
    fps = timeline["fps"]
    frames = count if count is not None else (scene["end"] - scene["start"]) * fps
    kind = scene["type"]
    if kind == "demo":
        demos = [item for item in timeline["scenes"] if item["type"] == "demo"]
        card = demo_shell(scene["title"], scene["detail"], demos.index(scene), len(demos))
        focus = scene.get("focus")
        zoom = scene.get("zoom")
        for index, picture in enumerate(read_capture(scene, fps, frames, offset), start=offset):
            seconds = index / fps
            if zoom and seconds > zoom["start"]:
                fraction = ease(seconds - zoom["start"], 0.55)
                width, height = picture.size
                x, y, zoom_width, zoom_height = zoom["region"]
                box = (
                    round(x * fraction), round(y * fraction),
                    round(width + (x + zoom_width - width) * fraction),
                    round(height + (y + zoom_height - height) * fraction),
                )
                picture = picture.crop(box).resize(picture.size, Image.Resampling.LANCZOS)
            frame = card.copy()
            frame.paste(picture, SCREEN_BOX[:2])
            if focus and focus["start"] < seconds < focus["end"]:
                fraction = min(ease(seconds - focus["start"], 0.25),
                               ease(focus["end"] - seconds, 0.22))
                frame = focus_detail(frame, picture, focus["region"], focus["target"], fraction)
            yield frame
        return
    for index in range(offset, offset + frames):
        seconds = index / fps
        if kind == "opening":
            yield opening(project, seconds)
        else:
            yield end_art(seconds, levels[scene["start"] * fps + index], kind == "closing")


def render(timeline: dict, project: dict, levels: np.ndarray, output: Path, preview: bool,
           selected: str | None) -> None:
    """Encode the chosen scene or the exact full edit and mux its music excerpt."""
    scenes = [s for s in timeline["scenes"] if selected is None or s["id"] == selected]
    if not scenes:
        raise ValueError(f"Unknown scene: {selected}")
    duration = scenes[-1]["end"] - scenes[0]["start"]
    preview_filter = ["-vf", "scale=960:540"] if preview else []
    fade = (
        f"volume=-1.0dB,afade=t=in:d=0.07,afade=t=out:st={duration - 0.8}:d=0.8"
        if selected is None else "volume=-1.0dB"
    )
    temp = output.with_suffix(".partial.mp4")
    output.parent.mkdir(parents=True, exist_ok=True)
    command = [
        *FFMPEG, "-y", "-f", "rawvideo", "-pix_fmt", "rgb24", "-s", f"{WIDTH}x{HEIGHT}",
        "-framerate", str(timeline["fps"]), "-i", "pipe:0",
        "-ss", str(timeline["music_in"] + scenes[0]["start"]), "-i", str(ROOT / timeline["music"]),
        "-map", "0:v:0", "-map", "1:a:0", *preview_filter, "-af", fade,
        "-c:v", "libx264", "-preset", "veryfast", "-crf", "22" if preview else "18",
        "-pix_fmt", "yuv420p", "-colorspace", "bt709", "-color_trc", "bt709",
        "-color_primaries", "bt709", "-c:a", "aac", "-b:a", "256k", "-ar", "48000",
        "-movflags", "+faststart", "-t", str(duration),
        "-metadata", "title=Cadence | Signal Bloom", str(temp),
    ]
    try:
        with subprocess.Popen(command, stdin=subprocess.PIPE) as encoder:
            if encoder.stdin is None:
                raise RuntimeError("Could not open video encoder")
            try:
                for scene in scenes:
                    print(f"{scene['start']:02d}–{scene['end']:02d}  {scene['id']}", flush=True)
                    for frame in scene_frames(timeline, scene, project, levels):
                        encoder.stdin.write(frame.tobytes())
                encoder.stdin.close()
                if encoder.wait() != 0:
                    raise RuntimeError("Video encoder failed")
            finally:
                if encoder.poll() is None:
                    encoder.kill()
        temp.replace(output)
    finally:
        temp.unlink(missing_ok=True)


def main() -> None:
    """Render PNG stills, a single scene, a preview or the 1080p master."""
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--preview", action="store_true")
    parser.add_argument("--scene")
    parser.add_argument("--stills", nargs="+", type=float)
    parser.add_argument("--output", type=Path)
    args = parser.parse_args()
    timeline = load_timeline()
    project = json.loads((ROOT / timeline["session"]).read_text(encoding="utf-8-sig"))
    levels = spectrum(timeline)
    if args.stills:
        target = args.output or ROOT / ".build/stills"
        target.mkdir(parents=True, exist_ok=True)
        for time in args.stills:
            scene = next((s for s in timeline["scenes"] if s["start"] <= time < s["end"]), None)
            if scene is None:
                parser.error(f"Still outside the edit: {time}")
            offset = round((time - scene["start"]) * timeline["fps"])
            with_frames = scene_frames(timeline, scene, project, levels, offset, 1)
            try:
                frame = next(with_frames)
                frame.save(target / f"{round(time * 1000):05d}-{scene['id']}.png")
            finally:
                with_frames.close()
        return
    default_name = f"{args.scene or 'cadence'}-preview.mp4" if args.preview else "cadence-intro.mp4"
    parent = ROOT / (".build" if args.preview or args.scene else "deliverables")
    render(timeline, project, levels, args.output or parent / default_name, args.preview, args.scene)


if __name__ == "__main__":
    main()


