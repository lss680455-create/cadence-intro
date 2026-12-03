"""Cadence AI-Native MIDI DAW — Native Python Audio Render Engine.

Renders Cadence projects, track stems, previews, and instrument auditions using:
- FluidSynth 2.6.1 for SF2 / SF3 SoundFonts
- Surge XT 1.3.4 VST3 via Pedalboard 0.9.26 (with fast-load & JUCE VC2! .fxp patching)
- Pedalboard + NumPy DSP for per-track FX chains, sidechain ducking, Return A/B, and Master Bus
- FFmpeg 9.0.2 for WAV / FLAC / MP3 encoding and optional EBU R128 loudness normalization

All temporary files passed to FluidSynth are kept strictly inside D:\\AIformusic\\.cadence-tmp
(pure ASCII) and custom non-ASCII SoundFont paths are converted via Win32 GetShortPathNameW
or an ASCII cache copy so Windows ANSI APIs never fail on CJK paths.
"""

from __future__ import annotations

import ctypes
import hashlib
import json
import math
import os
import re
import shutil
import struct
import subprocess
import sys
import uuid
import wave
from pathlib import Path
from typing import Any

RUNTIME_PYLIB = Path(r"D:\AIformusic\.runtime\pylib")
if RUNTIME_PYLIB.is_dir() and str(RUNTIME_PYLIB) not in sys.path:
    sys.path.insert(0, str(RUNTIME_PYLIB))

import numpy as np  # noqa: E402
import pedalboard  # noqa: E402

CADENCE_TMP = Path(r"D:\AIformusic\.cadence-tmp")
CONFIG_CANDIDATES = (
    Path(r"D:\AIformusic\local-config.studio.json"),
    Path(r"D:\AIformusic\local-config.json"),
)

# Built-in Phase 1 instrument IDs -> local SoundFont mapping (with MS Basic.sf3 fallback).
BUILTIN_SF_MAP: dict[str, dict[str, Any]] = {
    "inst_rhodes_mk1": {"sf_key": "default", "bank": 0, "program": 4},
    "inst_felt_piano": {"sf_key": "piano_osiris", "bank": 0, "program": 0, "fallback_bank": 0, "fallback_program": 0},
    "inst_grand_piano": {"sf_key": "piano_osiris", "bank": 0, "program": 0, "fallback_bank": 0, "fallback_program": 0},
    "inst_wurlitzer_200": {"sf_key": "default", "bank": 0, "program": 5},
    "inst_analog_sub": {"sf_key": "default", "bank": 0, "program": 38},
    "inst_juno_bass": {"sf_key": "default", "bank": 0, "program": 39},
    "inst_finger_bass": {"sf_key": "bass_finger", "bank": 0, "program": 0, "fallback_bank": 0, "fallback_program": 33},
    "inst_boom_bap_kit": {"sf_key": "rusty", "bank": 0, "program": 0, "fallback_bank": 128, "fallback_program": 0},
    "inst_session_kit": {"sf_key": "rusty", "bank": 0, "program": 0, "fallback_bank": 128, "fallback_program": 0},
    "inst_808_kit": {"sf_key": "rusty", "bank": 0, "program": 0, "fallback_bank": 128, "fallback_program": 25},
    "inst_sine_pluck": {"sf_key": "default", "bank": 0, "program": 80},
    "inst_velvet_pad": {"sf_key": "default", "bank": 0, "program": 89},
    "inst_mono_lead": {"sf_key": "default", "bank": 0, "program": 81},
    "inst_nylon_guitar": {"sf_key": "iowa_guitar", "bank": 0, "program": 24, "fallback_bank": 0, "fallback_program": 24},
    "inst_chamber_strings": {"sf_key": "vsco_strings", "bank": 0, "program": 40, "fallback_bank": 0, "fallback_program": 48},
    "inst_vinyl_fx": {"sf_key": "default", "bank": 0, "program": 95},
}

# JUCE 6-bit codec alphabet used in VST3 <IComponent> state blobs.
_JUCE_TABLE = ".ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+"
_JUCE_VALUE = {ch: idx for idx, ch in enumerate(_JUCE_TABLE)}
_SYNCED_DELAY_RE = re.compile(r"fx(\d+)_p[01]$")
_SYNCED_RATE_RE = re.compile(r"[ab]_lfo\d+_rate$")

_SF_PRESET_CACHE: dict[str, list[tuple[str, int, int]]] = {}
_SURGE_INSTANCE_CACHE: dict[str, dict[str, Any]] = {}


def ensure_tmp_dirs() -> None:
    """Create the ASCII scratch directory hierarchy under D:\\AIformusic\\.cadence-tmp."""
    for sub in ("", "jobs", "render", "audition-cache", "preview", "sf-cache"):
        (CADENCE_TMP / sub if sub else CADENCE_TMP).mkdir(parents=True, exist_ok=True)


def load_local_config(config_path: str | None = None) -> dict[str, Any]:
    """Load runtime config from explicit path, CADENCE_RUNTIME_CONFIG, or default studio/local candidates."""
    candidates: list[Path] = []
    if config_path:
        candidates.append(Path(config_path))
    env_path = os.environ.get("CADENCE_RUNTIME_CONFIG")
    if env_path:
        candidates.append(Path(env_path))
    candidates.extend(CONFIG_CANDIDATES)

    for candidate in candidates:
        if candidate.is_file():
            return json.loads(candidate.read_text(encoding="utf-8"))
    checked = ", ".join(str(c) for c in candidates)
    raise FileNotFoundError(f"No runtime config file found. Checked: {checked}")


def _is_ascii(text: str) -> bool:
    return all(ord(c) < 128 for c in text)


def win_short_path(path_str: str) -> str:
    """Return an ASCII-safe path for Windows ANSI tools (e.g. fluidsynth.exe).

    Tries Win32 GetShortPathNameW first; if 8.3 short names are disabled or the
    result still contains non-ASCII characters, copies the file into the ASCII
    sf-cache directory under .cadence-tmp.
    """
    if _is_ascii(path_str):
        return path_str

    if os.name == "nt":
        try:
            kernel32 = ctypes.windll.kernel32
            buf_len = kernel32.GetShortPathNameW(path_str, None, 0)
            if buf_len > 0:
                buf = ctypes.create_unicode_buffer(buf_len)
                res_len = kernel32.GetShortPathNameW(path_str, buf, buf_len)
                if res_len > 0 and _is_ascii(buf.value):
                    return buf.value
        except Exception:
            pass

    src = Path(path_str)
    if src.is_file():
        ensure_tmp_dirs()
        stat = src.stat()
        key = hashlib.sha1(f"{src}|{stat.st_size}|{stat.st_mtime_ns}".encode("utf-8")).hexdigest()[:16]
        ext = src.suffix if _is_ascii(src.suffix) else ".sf2"
        cached = CADENCE_TMP / "sf-cache" / f"{key}{ext}"
        if not cached.is_file():
            tmp_cached = cached.with_name(f".{cached.stem}.{uuid.uuid4().hex[:8]}.tmp")
            try:
                shutil.copy2(src, tmp_cached)
                os.replace(tmp_cached, cached)
            except BaseException:
                tmp_cached.unlink(missing_ok=True)
                raise
        return str(cached)
    return path_str


def get_quarter_beats_per_bar(time_signature: list[int] | tuple[int, int] | None) -> float:
    """Compute quarter-note beats per bar, supporting compound meters (6/8 -> 3.0, 7/8 -> 3.5)."""
    if not time_signature or len(time_signature) < 2:
        return 4.0
    num = int(time_signature[0])
    den = max(1, int(time_signature[1]))
    return max(0.5, float(num) * (4.0 / float(den)))


def get_sec_per_beat(bpm: float) -> float:
    """Seconds per quarter beat."""
    return 60.0 / max(20.0, float(bpm))


def _encode_vlq(value: int) -> bytes:
    v = max(0, int(value))
    parts = [v & 0x7F]
    v >>= 7
    while v:
        parts.append((v & 0x7F) | 0x80)
        v >>= 7
    return bytes(reversed(parts))


def _collect_track_events(
    meta: dict[str, Any],
    track: dict[str, Any],
    clips: list[dict[str, Any]],
    range_mode: str = "full",
    loop_range: list[int] | tuple[int, int] | None = None,
) -> tuple[list[tuple[int, float, float, int]], list[tuple[int, float, int]], float, float]:
    """Expand clips (loops, transposes, loop-range crop) for one track.

    Returns (notes, cc_events, start_beat, duration_beats) where:
    - notes: list of (pitch, rel_start_beat, duration_beats, velocity)
    - cc_events: list of (cc_num, rel_beat, value)
    """
    beats_per_bar = get_quarter_beats_per_bar(meta.get("timeSignature"))
    total_bars = max(1, int(meta.get("totalBars") or 4))

    if range_mode == "loop" and loop_range and len(loop_range) >= 2:
        loop_start_bar = max(1, int(loop_range[0]))
        loop_end_bar = max(loop_start_bar, int(loop_range[1]))
        start_beat = (loop_start_bar - 1) * beats_per_bar
        end_beat = loop_end_bar * beats_per_bar
    else:
        start_beat = 0.0
        end_beat = total_bars * beats_per_bar

    duration_beats = max(beats_per_bar, end_beat - start_beat)
    track_id = track.get("id")

    expanded_notes: list[tuple[int, float, float, int]] = []
    expanded_ccs: list[tuple[int, float, int]] = []

    for clip in clips:
        if clip.get("trackId") != track_id or clip.get("muted", False):
            continue

        clip_start_bar = max(1.0, float(clip.get("startBar") or 1.0))
        clip_len_bars = max(0.0, float(clip.get("lengthBars") or 1.0))
        clip_start_beat = (clip_start_bar - 1) * beats_per_bar
        clip_total_beats = clip_len_bars * beats_per_bar
        if clip_total_beats <= 0.0:
            continue

        raw_loop_bars = clip.get("loopLengthBars")
        if raw_loop_bars is not None and 0.0 < float(raw_loop_bars) < clip_len_bars:
            loop_beats = float(raw_loop_bars) * beats_per_bar
        else:
            loop_beats = clip_total_beats

        transpose = int(clip.get("transposeSemitones") or 0)
        reps = 1 if loop_beats >= clip_total_beats - 1e-6 else int(math.ceil(clip_total_beats / max(1e-6, loop_beats)))

        for rep in range(reps):
            rep_offset = rep * loop_beats
            seg_end_abs = clip_start_beat + min(clip_total_beats, rep_offset + loop_beats)

            for note in clip.get("notes", []):
                if note.get("muted"):
                    continue
                local_start = float(note.get("startBeat", 0.0))
                if local_start < -1e-6 or local_start >= loop_beats - 1e-6:
                    continue
                local_start = max(0.0, local_start)
                abs_start = clip_start_beat + rep_offset + local_start
                if abs_start >= seg_end_abs - 1e-6:
                    continue
                dur = max(0.02, float(note.get("durationBeats", 0.25)))
                abs_end = min(abs_start + dur, seg_end_abs)

                rel_start = abs_start - start_beat
                rel_end = abs_end - start_beat
                if rel_end <= 1e-5 or rel_start >= duration_beats - 1e-5:
                    continue
                rel_start = max(0.0, rel_start)
                rel_end = min(duration_beats, rel_end)
                if rel_end - rel_start < 1e-4:
                    continue

                pitch = max(0, min(127, int(note.get("pitch", 60)) + transpose))
                vel = max(1, min(127, int(note.get("velocity", 80))))
                expanded_notes.append((pitch, rel_start, rel_end - rel_start, vel))

            for cc in clip.get("ccEvents", []):
                local_beat = float(cc.get("beat", 0.0))
                if local_beat < -1e-6 or local_beat >= loop_beats - 1e-6:
                    continue
                local_beat = max(0.0, local_beat)
                abs_beat = clip_start_beat + rep_offset + local_beat
                if abs_beat >= seg_end_abs - 1e-6:
                    continue
                rel_beat = abs_beat - start_beat
                if rel_beat < -1e-5 or rel_beat > duration_beats + 1e-5:
                    continue
                rel_beat = max(0.0, min(duration_beats, rel_beat))
                cc_num = int(cc.get("cc", 1))
                val = max(0, min(127, int(cc.get("value", 0))))
                expanded_ccs.append((cc_num, rel_beat, val))

    return expanded_notes, expanded_ccs, start_beat, duration_beats


def _build_cc_midi_bytes(ch: int, cc_num: int, val: int) -> bytes | None:
    val = max(0, min(127, int(val)))
    if cc_num == -1:
        pb14 = 8192 if val == 64 else max(0, min(16383, round((val / 127.0) * 16383.0)))
        lsb = pb14 & 0x7F
        msb = (pb14 >> 7) & 0x7F
        return bytes([0xE0 | ch, lsb, msb])
    if 0 <= cc_num <= 127:
        return bytes([0xB0 | ch, cc_num & 0x7F, val])
    return None


def write_track_midi(
    midi_path: Path,
    meta: dict[str, Any],
    track: dict[str, Any],
    clips: list[dict[str, Any]],
    range_mode: str = "full",
    loop_range: list[int] | tuple[int, int] | None = None,
    bank: int | None = None,
    program: int | None = None,
) -> tuple[float, float, int]:
    """Write a deterministic SMF Type 1 MIDI file for one track.

    Returns (start_beat, duration_beats, note_count).
    """
    ppq = max(96, int(meta.get("ppq") or 480))
    bpm = max(20.0, float(meta.get("bpm") or 120.0))
    time_sig = meta.get("timeSignature") or [4, 4]
    num = max(1, int(time_sig[0]))
    den = max(1, int(time_sig[1]))
    den_pow = max(0, den.bit_length() - 1)
    clocks_per_click = 36 if (den == 8 and num % 3 == 0) else 24

    notes, cc_events, start_beat, duration_beats = _collect_track_events(
        meta, track, clips, range_mode=range_mode, loop_range=loop_range
    )

    is_drum_bank = (bank is not None and int(bank) == 128) or (track.get("type") == "drums" and bank is None)
    ch = 9 if is_drum_bank else 0

    # Track 0: Conductor (Tempo + Time Signature)
    us_per_quarter = max(1, round(60_000_000.0 / bpm))
    trk0 = bytearray()
    trk0 += b"\x00\xFF\x51\x03" + us_per_quarter.to_bytes(3, "big")
    trk0 += b"\x00\xFF\x58\x04" + bytes([num & 0xFF, den_pow & 0xFF, clocks_per_click, 8])
    trk0 += b"\x00\xFF\x2F\x00"

    # Track 1: Channel Events
    # Sort tuple: (tick, rank, tiebreaker, raw_bytes)
    # rank: 0=bank/program, 1=note-off, 2=cc/pitchbend, 3=note-on
    events: list[tuple[int, int, int, bytes]] = []
    seq = 0

    if bank is not None and 0 <= int(bank) <= 127:
        events.append((0, 0, seq, bytes([0xB0 | ch, 0, int(bank)])))
        seq += 1
        events.append((0, 0, seq, bytes([0xB0 | ch, 32, 0])))
        seq += 1
    if program is not None:
        events.append((0, 0, seq, bytes([0xC0 | ch, int(program) & 0x7F])))
        seq += 1

    for pitch, rel_start, dur, vel in notes:
        t_on = max(0, round(rel_start * ppq))
        t_off = max(t_on + 1, round((rel_start + dur) * ppq))
        events.append((t_on, 3, seq, bytes([0x90 | ch, pitch, vel])))
        seq += 1
        events.append((t_off, 1, seq, bytes([0x80 | ch, pitch, 0])))
        seq += 1

    for cc_num, rel_beat, val in cc_events:
        msg = _build_cc_midi_bytes(ch, cc_num, val)
        if msg is not None:
            t_cc = max(0, round(rel_beat * ppq))
            events.append((t_cc, 2, seq, msg))
            seq += 1

    events.sort(key=lambda item: (item[0], item[1], item[2]))

    trk1 = bytearray()
    last_tick = 0
    for tick, _rank, _seq, raw_msg in events:
        delta = max(0, tick - last_tick)
        trk1 += _encode_vlq(delta) + raw_msg
        last_tick = tick

    end_tick = max(last_tick, round(duration_beats * ppq))
    trk1 += _encode_vlq(end_tick - last_tick) + b"\xFF\x2F\x00"

    header = b"MThd" + struct.pack(">IHHH", 6, 1, 2, ppq)
    chunk0 = b"MTrk" + struct.pack(">I", len(trk0)) + bytes(trk0)
    chunk1 = b"MTrk" + struct.pack(">I", len(trk1)) + bytes(trk1)
    midi_path.parent.mkdir(parents=True, exist_ok=True)
    midi_path.write_bytes(header + chunk0 + chunk1)
    return start_beat, duration_beats, len(notes)


def read_sf_presets(sf_path: Path) -> list[tuple[str, int, int]]:
    """Parse (preset_name, bank, program) records from a SoundFont's pdta/phdr chunk."""
    key = str(sf_path)
    if key in _SF_PRESET_CACHE:
        return _SF_PRESET_CACHE[key]

    presets: list[tuple[str, int, int]] = []
    try:
        data = sf_path.read_bytes()
        if data[:4] != b"RIFF" or data[8:12] != b"sfbk":
            _SF_PRESET_CACHE[key] = presets
            return presets
        pos = 12
        end_file = len(data)
        while pos + 8 <= end_file:
            cid, sz = struct.unpack("<4sI", data[pos : pos + 8])
            if cid == b"LIST" and pos + 12 <= end_file and data[pos + 8 : pos + 12] == b"pdta":
                p2 = pos + 12
                list_end = min(end_file, pos + 8 + sz)
                while p2 + 8 <= list_end:
                    scid, ssz = struct.unpack("<4sI", data[p2 : p2 + 8])
                    if scid == b"phdr" and ssz >= 38:
                        rec_end = min(list_end, p2 + 8 + ssz) - 38
                        cursor = p2 + 8
                        while cursor <= rec_end - 38:
                            rec = data[cursor : cursor + 38]
                            name = rec[:20].split(b"\x00", 1)[0].decode("latin1", "replace")
                            prog, bank = struct.unpack("<HH", rec[20:24])
                            presets.append((name, int(bank), int(prog)))
                            cursor += 38
                        break
                    p2 += 8 + ssz + (ssz & 1)
                break
            pos += 8 + sz + (sz & 1)
    except Exception:
        presets = []

    _SF_PRESET_CACHE[key] = presets
    return presets


def read_wav_stereo(wav_path: Path) -> tuple[np.ndarray, int]:
    """Read a RIFF WAV (IEEE float32 or PCM 16/24/32) into (2, N) float32 array."""
    raw = wav_path.read_bytes()
    if raw[:4] != b"RIFF" or raw[8:12] != b"WAVE":
        raise ValueError(f"Not a valid WAV file: {wav_path}")

    pos = 12
    fmt_tag = None
    channels = 2
    sample_rate = 44100
    bits_per_sample = 32
    data_bytes = b""

    while pos + 8 <= len(raw):
        cid, sz = struct.unpack("<4sI", raw[pos : pos + 8])
        body = raw[pos + 8 : pos + 8 + sz]
        if cid == b"fmt " and len(body) >= 16:
            fmt_tag, channels, sample_rate, _byte_rate, _block_align, bits_per_sample = struct.unpack(
                "<HHIIHH", body[:16]
            )
            if fmt_tag == 0xFFFE and len(body) >= 40:
                sub_tag = struct.unpack("<H", body[24:26])[0]
                fmt_tag = sub_tag
        elif cid == b"data":
            data_bytes = body
            break
        pos += 8 + sz + (sz & 1)

    if not data_bytes or fmt_tag is None:
        return np.zeros((2, 0), dtype=np.float32), sample_rate

    if fmt_tag == 3 and bits_per_sample == 32:
        arr = np.frombuffer(data_bytes, dtype="<f4").astype(np.float32)
    elif fmt_tag == 1 and bits_per_sample == 16:
        arr = (np.frombuffer(data_bytes, dtype="<i2").astype(np.float32)) / 32768.0
    elif fmt_tag == 1 and bits_per_sample == 32:
        arr = (np.frombuffer(data_bytes, dtype="<i4").astype(np.float32)) / 2147483648.0
    elif fmt_tag == 1 and bits_per_sample == 24:
        b_u8 = np.frombuffer(data_bytes, dtype=np.uint8).reshape(-1, 3)
        signed = (
            b_u8[:, 0].astype(np.int32)
            | (b_u8[:, 1].astype(np.int32) << 8)
            | (b_u8[:, 2].astype(np.int32) << 16)
        )
        signed = np.where(signed & 0x800000, signed - 0x1000000, signed)
        arr = signed.astype(np.float32) / 8388608.0
    else:
        raise ValueError(f"Unsupported WAV format tag={fmt_tag}, bits={bits_per_sample}")

    frames = len(arr) // max(1, channels)
    arr = arr[: frames * channels].reshape(frames, channels)
    if channels == 1:
        stereo = np.stack([arr[:, 0], arr[:, 0]], axis=0)
    else:
        stereo = arr[:, :2].T.copy()
    return np.nan_to_num(stereo, nan=0.0, posinf=0.0, neginf=0.0).astype(np.float32), sample_rate


def write_float_wav(wav_path: Path, audio: np.ndarray, sample_rate: int) -> None:
    """Write a (2, N) float32 array as a 32-bit IEEE float RIFF WAV."""
    interleaved = np.ascontiguousarray(audio.T, dtype="<f4")
    raw = interleaved.tobytes()
    channels = interleaved.shape[1]
    fmt = struct.pack("<HHIIHH", 3, channels, sample_rate, sample_rate * channels * 4, channels * 4, 32)
    wav_path.parent.mkdir(parents=True, exist_ok=True)
    with wav_path.open("wb") as f:
        f.write(
            b"RIFF"
            + struct.pack("<I", 36 + len(raw))
            + b"WAVEfmt "
            + struct.pack("<I", 16)
            + fmt
            + b"data"
            + struct.pack("<I", len(raw))
            + raw
        )


def write_pcm16_wav(wav_path: Path, audio: np.ndarray, sample_rate: int) -> None:
    """Write a (2, N) float32 array directly as a 16-bit PCM WAV (used for fast cache/preview)."""
    clipped = np.clip(audio.T, -1.0, 1.0)
    pcm = (clipped * 32767.0).astype("<i2")
    wav_path.parent.mkdir(parents=True, exist_ok=True)
    tmp_path = wav_path.with_name(f".{wav_path.stem}.{uuid.uuid4().hex[:8]}.tmp")
    try:
        with wave.open(str(tmp_path), "wb") as wf:
            wf.setnchannels(2)
            wf.setsampwidth(2)
            wf.setframerate(sample_rate)
            wf.writeframes(pcm.tobytes())
        os.replace(tmp_path, wav_path)
    except BaseException:
        tmp_path.unlink(missing_ok=True)
        raise


def _atomic_publish_file(src: Path, dest: Path) -> None:
    """Atomically publish `src` to `dest` via sibling temp + os.replace (even across filesystems)."""
    dest.parent.mkdir(parents=True, exist_ok=True)
    try:
        os.replace(src, dest)
        return
    except OSError:
        pass
    tmp_dest = dest.with_name(f".{dest.stem}.{uuid.uuid4().hex[:8]}.tmp")
    try:
        shutil.copy2(src, tmp_dest)
        os.replace(tmp_dest, dest)
    except BaseException:
        tmp_dest.unlink(missing_ok=True)
        raise
    finally:
        src.unlink(missing_ok=True)


def fit_audio_length(audio: np.ndarray, target_samples: int) -> np.ndarray:
    """Pad with zeros or trim (2, N) stereo audio to exact target_samples."""
    if target_samples <= 0:
        return np.zeros((2, 1), dtype=np.float32)
    cur = audio.shape[1]
    if cur == target_samples:
        return audio
    if cur > target_samples:
        return audio[:, :target_samples].copy()
    pad = np.zeros((2, target_samples - cur), dtype=np.float32)
    return np.concatenate([audio, pad], axis=1)


def render_fluidsynth(
    cfg: dict[str, Any],
    sf_path: Path,
    midi_path: Path,
    wav_out: Path,
    sample_rate: int,
) -> np.ndarray:
    """Invoke FluidSynth 2.6.1 offline and parse the resulting 32-bit float WAV."""
    fs_exe = str(cfg["fluidsynth"]["path"])
    sf_arg = win_short_path(str(sf_path))
    mid_arg = win_short_path(str(midi_path))
    wav_arg = win_short_path(str(wav_out))

    cmd = [
        fs_exe,
        "-n",
        "-i",
        "-C",
        "0",
        "-R",
        "0",
        "-g",
        "0.6",
        "-r",
        str(sample_rate),
        "-T",
        "wav",
        "-O",
        "float",
        "-o",
        "synth.cpu-cores=1",
        "-o",
        "synth.polyphony=256",
        "-o",
        "synth.midi-bank-select=mma",
        "-o",
        "player.timing-source=sample",
        "-F",
        wav_arg,
        sf_arg,
        mid_arg,
    ]
    kwargs: dict[str, Any] = {"capture_output": True, "text": True, "encoding": "utf-8", "errors": "replace"}
    if os.name == "nt":
        kwargs["creationflags"] = subprocess.CREATE_NO_WINDOW
    proc = subprocess.run(cmd, **kwargs)
    if proc.returncode != 0 or not wav_out.is_file():
        raise RuntimeError(f"FluidSynth failed (rc={proc.returncode}): {proc.stderr.strip()}")
    audio, _ = read_wav_stereo(wav_out)
    return audio


# --- JUCE VC2! 6-bit Codec & Surge XT .fxp Patching ---

def _juce_decode(text: str) -> bytes:
    size_str, data = text.split(".", 1)
    out = bytearray(int(size_str))
    pos = 0
    for c in data:
        if c not in _JUCE_VALUE:
            continue
        v = _JUCE_VALUE[c]
        for b in range(6):
            if (v >> b) & 1 and (pos + b) // 8 < len(out):
                out[(pos + b) // 8] |= 1 << ((pos + b) % 8)
        pos += 6
    return bytes(out)


def _juce_encode(blob: bytes) -> str:
    bits = len(blob) * 8
    chars: list[str] = []
    for pos in range(0, bits, 6):
        v = 0
        for b in range(6):
            p = pos + b
            if p < bits and (blob[p // 8] >> (p % 8)) & 1:
                v |= 1 << b
        chars.append(_JUCE_TABLE[v])
    return f"{len(blob)}." + "".join(chars)


def _surge_patch_size(blob: bytes) -> int:
    if blob[:4] != b"sub3":
        raise ValueError("Not a Surge sub3 patch chunk")
    return 32 + struct.unpack("<I", blob[4:8])[0] + sum(struct.unpack("<6I", blob[8:32]))


def with_patch(raw_state: bytes, fxp_bytes: bytes) -> bytes:
    """Replace the Surge patch chunk inside JUCE VST3 raw_state with the .fxp patch."""
    if raw_state[:4] != b"VC2!" or fxp_bytes[:4] != b"CcnK" or fxp_bytes[8:12] != b"FPCh":
        raise ValueError("Unexpected Surge VST3 state or .fxp patch file")
    size = struct.unpack("<I", raw_state[4:8])[0]
    xml = raw_state[8 : 8 + size].decode("utf-8")
    m = re.search(r"<IComponent>(.*?)</IComponent>", xml, re.S)
    if not m:
        raise ValueError("Missing <IComponent> in Surge VC2! state")
    blob = _juce_decode(m.group(1).strip())
    chunk_size = struct.unpack(">I", fxp_bytes[56:60])[0]
    chunk = fxp_bytes[60 : 60 + chunk_size]
    _surge_patch_size(chunk)
    new_xml = (xml[: m.start(1)] + _juce_encode(chunk + blob[_surge_patch_size(blob) :]) + xml[m.end(1) :]).encode(
        "utf-8"
    )
    return b"VC2!" + struct.pack("<I", len(new_xml)) + new_xml + raw_state[8 + size :]


def at_tempo(fxp_bytes: bytes, bpm: float) -> bytes:
    """Convert tempo-synced Surge Delay times and LFO rates in .fxp to free-running at `bpm`."""
    size = struct.unpack(">I", fxp_bytes[56:60])[0]
    chunk = fxp_bytes[60 : 60 + size]
    if fxp_bytes[:4] != b"CcnK" or chunk[:4] != b"sub3":
        raise ValueError("Not a valid Surge .fxp patch")
    xml_size = struct.unpack("<I", chunk[4:8])[0]
    xml = chunk[32 : 32 + xml_size].decode("latin-1")
    fx_types = {m.group(1): float(m.group(2)) for m in re.finditer(r'<fx(\d+)_type [^>]*?value="([-+\d.eE]+)"', xml)}
    safe_bpm = max(20.0, float(bpm))

    def _free(m: re.Match[str]) -> str:
        name, attrs = m.group(1), m.group(2)
        if 'temposync="1"' not in attrs:
            return m.group(0)
        delay_m = _SYNCED_DELAY_RE.match(name)
        if delay_m and fx_types.get(delay_m.group(1)) == 1:
            shift = math.log2(120.0 / safe_bpm)
        elif _SYNCED_RATE_RE.match(name):
            shift = math.log2(safe_bpm / 120.0)
        else:
            return m.group(0)
        val_m = re.search(r'value="([-+\d.eE]+)"', attrs)
        if not val_m:
            return m.group(0)
        value = float(val_m.group(1))
        attrs = re.sub(r'value="[-+\d.eE]+"', f'value="{value + shift:.6f}"', attrs, count=1).replace(
            'temposync="1"', 'temposync="0"'
        )
        return f"<{name} {attrs}/>"

    new_xml = re.sub(r"<(\w+) ([^>]*?)/>", _free, xml).encode("latin-1")
    new_chunk = chunk[:4] + struct.pack("<I", len(new_xml)) + chunk[8:32] + new_xml + chunk[32 + xml_size :]
    return fxp_bytes[:56] + struct.pack(">I", len(new_chunk)) + new_chunk + fxp_bytes[60 + size :]


def _get_cached_surge(surge_vst3_path: str) -> dict[str, Any]:
    """Load Surge XT VST3 once per process using Pedalboard's fast-load optimization."""
    if surge_vst3_path in _SURGE_INSTANCE_CACHE:
        return _SURGE_INSTANCE_CACHE[surge_vst3_path]

    name_of = None
    try:
        from pedalboard import _pedalboard as pb_internal

        if not getattr(pb_internal, "_cadence_fast_load_patched", False):
            orig_describe = pb_internal._PythonExternalPluginMixin.__set_initial_parameter_values__
            pb_internal._PythonExternalPluginMixin.__set_initial_parameter_values__ = (
                lambda self, values: orig_describe(self, values) if values else None
            )
            pb_internal._cadence_fast_load_patched = True
        name_of = pb_internal.to_python_parameter_name
    except AttributeError:
        name_of = None

    synth = pedalboard.load_plugin(surge_vst3_path)
    try:
        named = {name_of(p): p for p in synth._parameters} if name_of else None
    except AttributeError:
        named = None

    state_prop = next((k.__dict__["raw_state"] for k in type(synth).__mro__ if "raw_state" in k.__dict__), None)
    base_state = state_prop.__get__(synth) if state_prop is not None else synth.raw_state

    entry = {
        "synth": synth,
        "named": named,
        "state_prop": state_prop,
        "base_state": base_state,
    }
    _SURGE_INSTANCE_CACHE[surge_vst3_path] = entry
    return entry


def render_surge_track(
    cfg: dict[str, Any],
    fxp_path: Path,
    meta: dict[str, Any],
    track: dict[str, Any],
    clips: list[dict[str, Any]],
    sample_rate: int,
    range_mode: str = "full",
    loop_range: list[int] | tuple[int, int] | None = None,
) -> np.ndarray:
    """Render one track through Surge XT 1.3.4 VST3 via Pedalboard."""
    bpm = max(20.0, float(meta.get("bpm") or 120.0))
    sec_per_beat = get_sec_per_beat(bpm)
    notes, cc_events, _start_beat, duration_beats = _collect_track_events(
        meta, track, clips, range_mode=range_mode, loop_range=loop_range
    )
    total_sec = duration_beats * sec_per_beat
    target_samples = max(1, round(total_sec * sample_rate))
    if not notes:
        return np.zeros((2, target_samples), dtype=np.float32)

    surge_cfg = cfg.get("surge") or {}
    surge_bin = str(surge_cfg.get("binary") or surge_cfg.get("path") or "")
    if not surge_bin or not Path(surge_bin).is_file():
        raise FileNotFoundError(f"Surge XT binary not found: {surge_bin}")
    if not fxp_path.is_file():
        raise FileNotFoundError(f"Surge patch not found: {fxp_path}")

    cached = _get_cached_surge(surge_bin)
    synth = cached["synth"]
    named = cached["named"]
    state_prop = cached["state_prop"]
    base_state = cached["base_state"]

    fxp_bytes = at_tempo(fxp_path.read_bytes(), bpm)
    patched_state = with_patch(base_state, fxp_bytes)
    if state_prop is not None:
        state_prop.__set__(synth, patched_state)
    else:
        synth.raw_state = patched_state

    # Surge applies its VC2! patch state on the first audio block.
    synth([], duration=512 / sample_rate, sample_rate=sample_rate, num_channels=2, buffer_size=512, reset=True)

    def _set_raw(param_name: str, val: float) -> None:
        raw_f = float(val)
        if not math.isfinite(raw_f):
            return
        clamped = max(0.0, min(1.0, raw_f))
        if named and param_name in named:
            named[param_name].raw_value = clamped
        elif hasattr(synth, "parameters") and param_name in synth.parameters:
            synth.parameters[param_name].raw_value = clamped

    macros = track.get("instrumentMacros") or {}
    for idx in range(1, 9):
        if str(idx) in macros and macros[str(idx)] is not None:
            v = float(macros[str(idx)])
            _set_raw(f"m{idx}", v / 100.0)
        elif f"m{idx}" in macros and macros[f"m{idx}"] is not None:
            v = float(macros[f"m{idx}"])
            _set_raw(f"m{idx}", v / 100.0)

    if "cutoff" in macros or "resonance" in macros:
        slot_map = [("cutoff", "m1"), ("resonance", "m2"), ("attack", "m3"), ("release", "m4")]
    else:
        slot_map = [("tone", "m1"), ("attack", "m2"), ("release", "m3"), ("width", "m4")]
    for macro_key, param_name in slot_map:
        if macro_key in macros and macros[macro_key] is not None:
            _set_raw(param_name, float(macros[macro_key]) / 100.0)

    for scene in ("a", "b"):
        for way in ("up", "down"):
            _set_raw(f"{scene}_pitch_bend_{way}_range", 2.0 / 24.0)

    lead_sec = 0.1
    lead_samples = round(lead_sec * sample_rate)
    # Sort tuple: (seconds, rank, seq, raw_bytes)
    raw_events: list[tuple[float, int, int, bytes]] = []
    seq = 0

    for pitch, rel_start, dur, vel in notes:
        t_on = rel_start * sec_per_beat + lead_sec
        t_off = max(t_on + 0.002, (rel_start + dur) * sec_per_beat + lead_sec)
        raw_events.append((t_on, 3, seq, bytes([0x90, pitch, vel])))
        seq += 1
        raw_events.append((t_off, 1, seq, bytes([0x80, pitch, 0])))
        seq += 1

    for cc_num, rel_beat, val in cc_events:
        msg = _build_cc_midi_bytes(0, cc_num, val)
        if msg is not None:
            raw_events.append((rel_beat * sec_per_beat + lead_sec, 2, seq, msg))
            seq += 1

    raw_events.sort(key=lambda item: (item[0], item[1], item[2]))
    midi_tuples = [(msg, t_sec) for t_sec, _rank, _seq, msg in raw_events]

    out = synth(
        midi_tuples,
        duration=total_sec + lead_sec,
        sample_rate=sample_rate,
        num_channels=2,
        buffer_size=512,
        reset=False,
    )
    arr = np.asarray(out, dtype=np.float32)
    if arr.ndim == 2 and arr.shape[0] != 2 and arr.shape[1] == 2:
        arr = arr.T
    trimmed = arr[:, lead_samples:]
    if not np.isfinite(trimmed).all():
        raise ValueError("Surge XT produced non-finite samples")
    return fit_audio_length(trimmed, target_samples)


def _resolve_surge_patch_path(cfg: dict[str, Any], sound_item: dict[str, Any] | None) -> Path | None:
    if not sound_item:
        return None
    file_path = sound_item.get("filePath")
    if file_path:
        p = Path(file_path)
        if p.is_file():
            return p
        surge_cfg = cfg.get("surge") or {}
        for root_key in ("patches", "catalog"):
            root = surge_cfg.get(root_key)
            if root:
                cand = Path(root) / file_path
                if cand.is_file():
                    return cand
    return None


def _resolve_soundfont_target(
    cfg: dict[str, Any],
    track: dict[str, Any],
    sound_by_id: dict[str, dict[str, Any]],
) -> tuple[Path, int, int]:
    """Resolve (sf_path, bank, program) for a SoundFont-rendered track."""
    default_sf = Path(cfg["soundfont"]["path"])
    soundfonts = cfg.get("soundfonts") or {}
    inst_id = str(track.get("instrumentId") or "")
    sound_item = sound_by_id.get(inst_id)
    is_drums = track.get("type") == "drums"

    sf_path = default_sf
    mapped_bank = 128 if is_drums else 0
    mapped_program = 0

    if sound_item and sound_item.get("source") == "sf2" and sound_item.get("filePath"):
        custom_p = Path(sound_item["filePath"])
        if custom_p.is_file():
            sf_path = custom_p
            if sound_item.get("bank") is not None:
                mapped_bank = int(sound_item["bank"])
            if sound_item.get("program") is not None:
                mapped_program = int(sound_item["program"])

    if sf_path == default_sf and sound_item and sound_item.get("runtimeKey"):
        rk = str(sound_item["runtimeKey"])
        if rk == "default":
            sf_path = default_sf
        elif rk in soundfonts and Path(soundfonts[rk]["path"]).is_file():
            sf_path = Path(soundfonts[rk]["path"])
        if sound_item.get("bank") is not None:
            mapped_bank = int(sound_item["bank"])
        if sound_item.get("program") is not None:
            mapped_program = int(sound_item["program"])
    elif sf_path == default_sf and inst_id in BUILTIN_SF_MAP:
        spec = BUILTIN_SF_MAP[inst_id]
        sf_key = spec["sf_key"]
        if sf_key != "default" and sf_key in soundfonts and Path(soundfonts[sf_key]["path"]).is_file():
            sf_path = Path(soundfonts[sf_key]["path"])
            mapped_bank = int(spec["bank"])
            mapped_program = int(spec["program"])
        else:
            sf_path = default_sf
            mapped_bank = int(spec.get("fallback_bank", spec["bank"]))
            mapped_program = int(spec.get("fallback_program", spec["program"]))

    presets = read_sf_presets(sf_path)
    preset_pairs = {(b, p) for _name, b, p in presets}
    bank_128_presets = sorted([(b, p) for b, p in preset_pairs if b == 128], key=lambda item: item[1])

    req_bank = track.get("bank")
    req_prog = track.get("program")

    if is_drums and bank_128_presets and (req_bank is None or int(req_bank) == 0):
        target_prog = int(req_prog) if req_prog is not None else mapped_program
        if (128, target_prog) in preset_pairs:
            return sf_path, 128, target_prog
        if (128, 0) in preset_pairs:
            return sf_path, 128, 0
        return sf_path, bank_128_presets[0][0], bank_128_presets[0][1]

    if req_bank is not None and req_prog is not None:
        candidate = (int(req_bank), int(req_prog))
        if not preset_pairs or candidate in preset_pairs:
            return sf_path, candidate[0], candidate[1]
    elif req_bank is not None and req_prog is None:
        target_bank = int(req_bank)
        candidate = (target_bank, mapped_program)
        if not preset_pairs or candidate in preset_pairs:
            return sf_path, candidate[0], candidate[1]
        bank_matches = sorted([(b, p) for b, p in preset_pairs if b == target_bank], key=lambda item: item[1])
        if bank_matches:
            return sf_path, bank_matches[0][0], bank_matches[0][1]
    elif req_prog is not None and req_bank is None:
        candidate = (mapped_bank, int(req_prog))
        if not preset_pairs or candidate in preset_pairs:
            return sf_path, candidate[0], candidate[1]

    if not preset_pairs or (mapped_bank, mapped_program) in preset_pairs:
        return sf_path, mapped_bank, mapped_program

    # Fallback safely to the first available preset in the SoundFont
    _, first_bank, first_prog = presets[0]
    return sf_path, first_bank, first_prog


# --- Pedalboard + NumPy DSP FX Chain ---

def _fx_param(fx: dict[str, Any], param_id: str, default: float) -> float:
    for p in fx.get("params") or []:
        if p.get("id") == param_id and p.get("value") is not None:
            try:
                val = float(p["value"])
            except (TypeError, ValueError):
                return float(default)
            return val if math.isfinite(val) else float(default)
    return float(default)


def _apply_sidechain_comp(
    dry: np.ndarray,
    sc_audio: np.ndarray,
    sr: int,
    thresh_db: float,
    ratio: float,
    attack_ms: float,
    release_ms: float,
) -> np.ndarray:
    """Apply smooth block-rate RMS sidechain ducking from sc_audio onto dry."""
    n = dry.shape[1]
    if n == 0 or sc_audio.shape[1] == 0:
        return dry
    sc = fit_audio_length(sc_audio, n)
    hop = 64
    pad_len = (hop - (n % hop)) % hop
    sc_mono = np.sqrt(0.5 * (sc[0] * sc[0] + sc[1] * sc[1]))
    if pad_len:
        sc_mono = np.concatenate([sc_mono, np.zeros(pad_len, dtype=np.float32)])
    blocks = sc_mono.reshape(-1, hop)
    rms_blocks = np.sqrt(np.mean(blocks * blocks, axis=1) + 1e-12)

    ctrl_sr = sr / float(hop)
    att_coeff = math.exp(-1.0 / max(1e-4, (attack_ms / 1000.0) * ctrl_sr))
    rel_coeff = math.exp(-1.0 / max(1e-4, (release_ms / 1000.0) * ctrl_sr))

    env_vals = np.empty(len(rms_blocks), dtype=np.float32)
    env = 0.0
    for i, lvl in enumerate(rms_blocks.tolist()):
        coeff = att_coeff if lvl > env else rel_coeff
        env = coeff * env + (1.0 - coeff) * lvl
        env_vals[i] = env

    env_db = 20.0 * np.log10(np.maximum(env_vals, 1e-6))
    over_db = np.maximum(0.0, env_db - thresh_db)
    gain_red_db = -over_db * (1.0 - 1.0 / max(1.0, ratio))
    gain_ctrl = np.power(10.0, gain_red_db / 20.0).astype(np.float32)

    ctrl_x = np.arange(len(gain_ctrl), dtype=np.float32) * hop + (hop * 0.5)
    sample_x = np.arange(n, dtype=np.float32)
    gain_full = np.interp(sample_x, ctrl_x, gain_ctrl).astype(np.float32)
    return dry * gain_full[np.newaxis, :]


def apply_fx_instance(
    audio: np.ndarray,
    fx: dict[str, Any],
    sr: int,
    bpm: float,
    raw_stems: dict[str, np.ndarray] | None = None,
    noise_seed: int = 0,
) -> np.ndarray:
    """Process stereo (2, N) audio through one TrackFxInstance."""
    if fx.get("bypassed", False):
        return audio
    try:
        raw_mix = float(fx.get("mix", 100.0))
    except (TypeError, ValueError):
        raw_mix = 100.0
    if not math.isfinite(raw_mix):
        raw_mix = 100.0
    mix = max(0.0, min(1.0, raw_mix / 100.0))
    if mix <= 0.0:
        return audio

    fx_type = str(fx.get("fxTypeId") or "")
    dry = audio
    wet = dry
    nyquist_safe = max(100.0, sr * 0.45)

    if fx_type == "fx_eq":
        hpf = max(20.0, min(min(2000.0, nyquist_safe), _fx_param(fx, "hpf", 80.0)))
        low_g = max(-36.0, min(36.0, _fx_param(fx, "lowGain", 0.0)))
        mid_g = max(-36.0, min(36.0, _fx_param(fx, "midGain", 0.0)))
        high_g = max(-36.0, min(36.0, _fx_param(fx, "highGain", 0.0)))
        board = pedalboard.Pedalboard(
            [
                pedalboard.HighpassFilter(cutoff_frequency_hz=hpf),
                pedalboard.LowShelfFilter(cutoff_frequency_hz=120.0, gain_db=low_g),
                pedalboard.PeakFilter(cutoff_frequency_hz=1000.0, gain_db=mid_g),
                pedalboard.HighShelfFilter(cutoff_frequency_hz=6500.0, gain_db=high_g),
            ]
        )
        wet = board(dry, sr)

    elif fx_type == "fx_comp":
        thresh = max(-60.0, min(0.0, _fx_param(fx, "threshold", -16.0)))
        ratio = max(1.0, min(100.0, _fx_param(fx, "ratio", 3.0)))
        attack_ms = max(0.5, min(500.0, _fx_param(fx, "attack", 12.0)))
        release_ms = max(5.0, min(5000.0, _fx_param(fx, "release", 110.0)))
        sc_id = fx.get("sidechainSourceTrackId")
        if sc_id and raw_stems and sc_id in raw_stems:
            wet = _apply_sidechain_comp(dry, raw_stems[sc_id], sr, thresh, ratio, attack_ms, release_ms)
        else:
            board = pedalboard.Pedalboard(
                [
                    pedalboard.Compressor(
                        threshold_db=thresh, ratio=ratio, attack_ms=attack_ms, release_ms=release_ms
                    )
                ]
            )
            wet = board(dry, sr)

    elif fx_type == "fx_limiter":
        ceiling = min(0.0, max(-24.0, _fx_param(fx, "ceiling", -0.8)))
        gain_db = max(-24.0, min(24.0, _fx_param(fx, "gain", 2.5)))
        release_ms = max(5.0, min(5000.0, _fx_param(fx, "release", 80.0)))
        board = pedalboard.Pedalboard(
            [
                pedalboard.Gain(gain_db=gain_db),
                pedalboard.Limiter(threshold_db=ceiling, release_ms=release_ms),
            ]
        )
        wet = board(dry, sr)

    elif fx_type == "fx_reverb":
        decay = max(0.3, min(8.0, _fx_param(fx, "decay", 1.8)))
        pre_delay_ms = max(0.0, min(500.0, _fx_param(fx, "preDelay", 18.0)))
        damping = max(0.0, min(100.0, _fx_param(fx, "damping", 52.0)))
        pre_samples = round(pre_delay_ms * 0.001 * sr)
        if 0 < pre_samples < dry.shape[1]:
            shifted = np.zeros_like(dry)
            shifted[:, pre_samples:] = dry[:, :-pre_samples]
        else:
            shifted = dry
        board = pedalboard.Pedalboard(
            [
                pedalboard.Reverb(
                    room_size=min(0.98, decay / 8.0),
                    damping=damping / 100.0,
                    wet_level=1.0,
                    dry_level=0.0,
                )
            ]
        )
        wet = board(shifted, sr)

    elif fx_type == "fx_delay":
        division = max(1.0, min(32.0, _fx_param(fx, "division", 3.0)))
        feedback = max(0.0, min(95.0, _fx_param(fx, "feedback", 34.0)))
        tone = max(0.0, min(100.0, _fx_param(fx, "tone", 46.0)))
        delay_sec = max(0.01, min(2.0, division * (60.0 / max(20.0, bpm) / 4.0)))
        cutoff = max(20.0, min(nyquist_safe, 800.0 + (tone / 100.0) * 9000.0))
        board = pedalboard.Pedalboard(
            [
                pedalboard.Delay(delay_seconds=delay_sec, feedback=feedback / 100.0, mix=1.0),
                pedalboard.LowpassFilter(cutoff_frequency_hz=cutoff),
            ]
        )
        wet = board(dry, sr)

    elif fx_type == "fx_chorus":
        rate = min(100.0, max(0.05, _fx_param(fx, "rate", 0.65)))
        depth = max(0.0, min(100.0, _fx_param(fx, "depth", 44.0)))
        board = pedalboard.Pedalboard([pedalboard.Chorus(rate_hz=rate, depth=depth / 100.0, mix=1.0)])
        wet = board(dry, sr)

    elif fx_type == "fx_sat":
        drive = max(0.0, min(100.0, _fx_param(fx, "drive", 24.0)))
        output_db = max(-24.0, min(24.0, _fx_param(fx, "output", -1.0)))
        board = pedalboard.Pedalboard(
            [
                pedalboard.Distortion(drive_db=drive * 0.32),
                pedalboard.Gain(gain_db=output_db),
            ]
        )
        wet = board(dry, sr)

    elif fx_type == "fx_lofi":
        wobble = max(0.0, min(100.0, _fx_param(fx, "wobble", 26.0)))
        age = max(0.0, min(100.0, _fx_param(fx, "age", 38.0)))
        noise = max(0.0, min(100.0, _fx_param(fx, "noise", 14.0)))
        cutoff = max(900.0, min(nyquist_safe, 14000.0 - age * 115.0))
        board = pedalboard.Pedalboard(
            [
                pedalboard.LowpassFilter(cutoff_frequency_hz=cutoff),
                pedalboard.Chorus(rate_hz=0.45, depth=wobble / 400.0, mix=min(0.6, wobble / 120.0)),
            ]
        )
        wet = board(dry, sr)
        if noise > 0.0:
            rng = np.random.default_rng(1337 + noise_seed)
            dust = rng.normal(0.0, 0.00025 * (noise / 100.0), size=wet.shape).astype(np.float32)
            wet = wet + dust

    elif fx_type == "fx_filter":
        cutoff = max(40.0, min(min(19500.0, nyquist_safe), _fx_param(fx, "cutoff", 4200.0)))
        res = max(0.0, min(95.0, _fx_param(fx, "res", 18.0)))
        drive = max(0.0, min(100.0, _fx_param(fx, "drive", 10.0)))
        board = pedalboard.Pedalboard(
            [
                pedalboard.LadderFilter(
                    mode=pedalboard.LadderFilter.Mode.LPF12,
                    cutoff_hz=cutoff,
                    resonance=min(0.95, res / 100.0),
                    drive=1.0 + drive / 25.0,
                )
            ]
        )
        wet = board(dry, sr)

    out = wet if mix >= 0.9999 else (dry * (1.0 - mix) + wet * mix)
    return np.nan_to_num(out, nan=0.0, posinf=0.0, neginf=0.0).astype(np.float32)


def apply_fx_chain(
    audio: np.ndarray,
    fx_chain: list[dict[str, Any]],
    sr: int,
    bpm: float,
    raw_stems: dict[str, np.ndarray] | None = None,
    noise_seed: int = 0,
) -> np.ndarray:
    cur = audio
    for idx, fx in enumerate(fx_chain or []):
        cur = apply_fx_instance(cur, fx, sr, bpm, raw_stems=raw_stems, noise_seed=noise_seed + idx * 17)
    return cur


def apply_gain_and_pan(audio: np.ndarray, volume_db: float, pan: float) -> np.ndarray:
    """Apply dB gain and constant-power stereo pan (-100..+100)."""
    vol = float(volume_db)
    if vol <= -59.9:
        return np.zeros_like(audio)
    gain = 10.0 ** (vol / 20.0)
    pan_norm = max(-1.0, min(1.0, float(pan) / 100.0))
    angle = (pan_norm + 1.0) * (math.pi / 4.0)
    gain_l = np.float32(gain * math.cos(angle) * math.sqrt(2.0))
    gain_r = np.float32(gain * math.sin(angle) * math.sqrt(2.0))
    out = np.empty_like(audio)
    out[0] = audio[0] * gain_l
    out[1] = audio[1] * gain_r
    return out


def evaluate_automation_curve(points: list[dict[str, Any]], beat: float) -> float | None:
    """Evaluate a sorted AutomationPoint list at an absolute beat (linear / exp / step)."""
    if not points:
        return None
    pts = sorted(points, key=lambda p: float(p.get("beat", 0.0)))
    first_b = float(pts[0].get("beat", 0.0))
    if beat <= first_b:
        return max(0.0, min(1.0, float(pts[0].get("value", 0.0))))
    last_b = float(pts[-1].get("beat", 0.0))
    if beat >= last_b:
        return max(0.0, min(1.0, float(pts[-1].get("value", 0.0))))
    for idx in range(len(pts) - 1):
        p0, p1 = pts[idx], pts[idx + 1]
        b0 = float(p0.get("beat", 0.0))
        b1 = float(p1.get("beat", 0.0))
        if b0 <= beat <= b1:
            v0 = float(p0.get("value", 0.0))
            v1 = float(p1.get("value", 0.0))
            span = max(1e-6, b1 - b0)
            t = (beat - b0) / span
            curve = str(p0.get("curve") or "linear")
            if curve == "step":
                return max(0.0, min(1.0, v0))
            if curve == "exp":
                return max(0.0, min(1.0, v0 + (v1 - v0) * (t * t)))
            return max(0.0, min(1.0, v0 + (v1 - v0) * t))
    return None


def _apply_one_pole_lowpass_automated(
    audio: np.ndarray,
    lane: dict[str, Any],
    sample_rate: int,
    start_beat: float,
    bpm: float,
    block_size: int = 256,
) -> np.ndarray:
    """Apply block-wise 1-pole lowpass filter sweep driven by normalized [0..1] automation."""
    pts = lane.get("points") or []
    if not pts or audio.shape[1] == 0:
        return audio
    out = audio.copy()
    n_samples = out.shape[1]
    beats_per_sample = (max(20.0, bpm) / 60.0) / float(sample_rate)
    state_l = 0.0
    state_r = 0.0
    for start in range(0, n_samples, block_size):
        end = min(n_samples, start + block_size)
        mid_beat = start_beat + ((start + end) * 0.5) * beats_per_sample
        val = evaluate_automation_curve(pts, mid_beat)
        if val is None:
            continue
        cutoff_hz = 120.0 * (140.0 ** max(0.0, min(1.0, val)))
        alpha = min(0.99, max(0.01, (2.0 * math.pi * cutoff_hz) / (2.0 * math.pi * cutoff_hz + sample_rate)))
        one_minus = 1.0 - alpha
        ch0 = out[0, start:end]
        ch1 = out[1, start:end]
        for i in range(len(ch0)):
            state_l = alpha * float(ch0[i]) + one_minus * state_l
            state_r = alpha * float(ch1[i]) + one_minus * state_r
            ch0[i] = state_l
            ch1[i] = state_r
    return out


def _apply_track_automation(
    audio: np.ndarray,
    track: dict[str, Any],
    lanes: list[dict[str, Any]],
    sample_rate: int,
    start_beat: float,
    bpm: float,
    block_size: int = 256,
) -> tuple[np.ndarray, float, float]:
    """Apply block-wise track automation (volume, pan, cutoff, sends) and return (audio, rev_send, del_send)."""
    tid = str(track.get("id") or "")
    track_lanes = [
        l for l in (lanes or [])
        if not l.get("bypassed", False)
        and l.get("targetType") == "track"
        and str(l.get("targetBusId")) == tid
        and (l.get("points") or [])
    ]
    base_rev = max(0.0, min(1.0, float(track.get("sendReverb", 0.0)) / 100.0))
    base_del = max(0.0, min(1.0, float(track.get("sendDelay", 0.0)) / 100.0))
    if not track_lanes:
        fader_audio = apply_gain_and_pan(audio, float(track.get("volumeDb", 0.0)), float(track.get("pan", 0.0)))
        return fader_audio, base_rev, base_del

    cur = audio.copy()
    vol_lane = next((l for l in track_lanes if l.get("paramId") == "volume"), None)
    pan_lane = next((l for l in track_lanes if l.get("paramId") == "pan"), None)
    cutoff_lane = next((l for l in track_lanes if l.get("paramId") in ("cutoff", "hpf")), None)
    rev_lane = next((l for l in track_lanes if l.get("paramId") == "sendReverb"), None)
    del_lane = next((l for l in track_lanes if l.get("paramId") == "sendDelay"), None)

    if cutoff_lane is not None:
        cur = _apply_one_pole_lowpass_automated(cur, cutoff_lane, sample_rate, start_beat, bpm, block_size)

    n_samples = cur.shape[1]
    beats_per_sample = (max(20.0, bpm) / 60.0) / float(sample_rate)
    base_vol_db = float(track.get("volumeDb", 0.0))
    base_pan = float(track.get("pan", 0.0))

    for start in range(0, n_samples, block_size):
        end = min(n_samples, start + block_size)
        mid_beat = start_beat + ((start + end) * 0.5) * beats_per_sample
        vol_db = base_vol_db
        pan_val = base_pan
        if vol_lane is not None:
            v_norm = evaluate_automation_curve(vol_lane.get("points") or [], mid_beat)
            if v_norm is not None:
                vol_db = -60.0 + v_norm * 66.0
        if pan_lane is not None:
            p_norm = evaluate_automation_curve(pan_lane.get("points") or [], mid_beat)
            if p_norm is not None:
                pan_val = -100.0 + p_norm * 200.0
        cur[:, start:end] = apply_gain_and_pan(cur[:, start:end], vol_db, pan_val)

    if rev_lane is not None:
        r_val = evaluate_automation_curve(rev_lane.get("points") or [], start_beat)
        if r_val is not None:
            base_rev = max(0.0, min(1.0, r_val))
    if del_lane is not None:
        d_val = evaluate_automation_curve(del_lane.get("points") or [], start_beat)
        if d_val is not None:
            base_del = max(0.0, min(1.0, d_val))

    return cur, base_rev, base_del


def _render_single_track_raw(
    cfg: dict[str, Any],
    meta: dict[str, Any],
    track: dict[str, Any],
    clips: list[dict[str, Any]],
    sound_by_id: dict[str, dict[str, Any]],
    sample_rate: int,
    range_mode: str,
    loop_range: list[int] | None,
    job_dir: Path,
    track_idx: int,
    target_samples: int,
) -> tuple[np.ndarray, str]:
    """Render raw instrument stem for a track via Surge XT or FluidSynth."""
    inst_id = str(track.get("instrumentId") or "")
    sound_item = sound_by_id.get(inst_id)

    # Check if this track should use Surge XT VST3
    use_surge = bool(sound_item and sound_item.get("source") == "surge") or inst_id.startswith("surge_")
    if use_surge:
        fxp_path = _resolve_surge_patch_path(cfg, sound_item)
        if fxp_path is not None:
            try:
                audio = render_surge_track(
                    cfg,
                    fxp_path,
                    meta,
                    track,
                    clips,
                    sample_rate,
                    range_mode=range_mode,
                    loop_range=loop_range,
                )
                return audio, "surge"
            except Exception as exc:
                sys.stderr.write(f"[render_engine] Surge fallback for {track.get('id')}: {exc}\n")

    sf_path, bank, program = _resolve_soundfont_target(cfg, track, sound_by_id)
    mid_path = job_dir / f"trk_{track_idx:02d}.mid"
    wav_path = job_dir / f"trk_{track_idx:02d}.wav"
    _start_beat, _dur_beats, note_count = write_track_midi(
        mid_path,
        meta,
        track,
        clips,
        range_mode=range_mode,
        loop_range=loop_range,
        bank=bank,
        program=program,
    )
    if note_count == 0:
        return np.zeros((2, target_samples), dtype=np.float32), "fluidsynth"

    audio = render_fluidsynth(cfg, sf_path, mid_path, wav_path, sample_rate)
    return fit_audio_length(audio, target_samples), "fluidsynth"


def _render_project_mix(
    cfg: dict[str, Any],
    project: dict[str, Any],
    sound_library: list[dict[str, Any]],
    sample_rate: int,
    range_mode: str,
    job_dir: Path,
) -> dict[str, Any]:
    """Full 2-pass project render: Pass 1 raw stems (for sidechain), Pass 2 FX + returns + master."""
    meta = project.get("meta") or {}
    bpm = max(20.0, float(meta.get("bpm") or 120.0))
    beats_per_bar = get_quarter_beats_per_bar(meta.get("timeSignature"))
    total_bars = max(1, int(meta.get("totalBars") or 4))
    loop_range = project.get("loopRange")

    if range_mode == "loop" and loop_range and len(loop_range) >= 2:
        l_start = max(1, int(loop_range[0]))
        l_end = max(l_start, int(loop_range[1]))
        start_beat = (l_start - 1) * beats_per_bar
        duration_beats = max(beats_per_bar, (l_end - l_start + 1) * beats_per_bar)
    else:
        start_beat = 0.0
        duration_beats = total_bars * beats_per_bar

    sec_per_beat = get_sec_per_beat(bpm)
    duration_sec = duration_beats * sec_per_beat
    target_samples = max(1, round(duration_sec * sample_rate))

    tracks = project.get("tracks") or []
    clips = project.get("clips") or []
    automation_lanes = project.get("automationLanes") or []
    sound_by_id = {str(item.get("id")): item for item in (sound_library or []) if item.get("id")}

    has_solo = any(bool(t.get("solo", False)) for t in tracks)
    audible_ids = {
        str(t.get("id"))
        for t in tracks
        if (not bool(t.get("mute", False))) and (not has_solo or bool(t.get("solo", False)))
    }

    # Determine tracks needed as sidechain keys even if muted/unsoloed
    sc_needed_ids: set[str] = set()
    for t in tracks:
        for fx in t.get("fxChain") or []:
            sc_id = fx.get("sidechainSourceTrackId")
            if sc_id:
                sc_needed_ids.add(str(sc_id))
    for rb in project.get("returnBuses") or []:
        for fx in rb.get("fxChain") or []:
            sc_id = fx.get("sidechainSourceTrackId")
            if sc_id:
                sc_needed_ids.add(str(sc_id))
    for fx in (project.get("master") or {}).get("fxChain") or []:
        sc_id = fx.get("sidechainSourceTrackId")
        if sc_id:
            sc_needed_ids.add(str(sc_id))

    # Pass 1: Render raw instrument stems
    raw_stems: dict[str, np.ndarray] = {}
    engines_used: list[str] = []
    for idx, track in enumerate(tracks):
        tid = str(track.get("id") or f"trk_{idx}")
        if tid not in audible_ids and tid not in sc_needed_ids:
            continue
        raw_audio, engine = _render_single_track_raw(
            cfg,
            meta,
            track,
            clips,
            sound_by_id,
            sample_rate,
            range_mode,
            loop_range,
            job_dir,
            idx,
            target_samples,
        )
        raw_stems[tid] = raw_audio
        if engine not in engines_used:
            engines_used.append(engine)

    # Pass 2: Per-track FX, gain/pan, sends
    post_fx_stems: list[tuple[dict[str, Any], np.ndarray]] = []
    mix_sum = np.zeros((2, target_samples), dtype=np.float32)
    reverb_send_sum = np.zeros((2, target_samples), dtype=np.float32)
    delay_send_sum = np.zeros((2, target_samples), dtype=np.float32)

    for idx, track in enumerate(tracks):
        tid = str(track.get("id") or f"trk_{idx}")
        if tid not in audible_ids:
            continue
        raw_audio = raw_stems.get(tid, np.zeros((2, target_samples), dtype=np.float32))
        fx_audio = apply_fx_chain(
            raw_audio,
            track.get("fxChain") or [],
            sample_rate,
            bpm,
            raw_stems=raw_stems,
            noise_seed=idx * 31,
        )
        fader_audio, send_rev, send_del = _apply_track_automation(
            fx_audio,
            track,
            automation_lanes,
            sample_rate,
            start_beat,
            bpm,
        )
        post_fx_stems.append((track, fader_audio))
        mix_sum += fader_audio

        if send_rev > 0.0:
            reverb_send_sum += fader_audio * np.float32(send_rev)
        if send_del > 0.0:
            delay_send_sum += fader_audio * np.float32(send_del)

    # Return A (ret_reverb) & Return B (ret_delay)
    for r_idx, rb in enumerate(project.get("returnBuses") or []):
        if rb.get("mute", False):
            continue
        rb_id = str(rb.get("id") or "")
        if rb_id == "ret_reverb" or r_idx == 0 and "delay" not in rb_id:
            bus_in = reverb_send_sum
        elif rb_id == "ret_delay" or r_idx == 1 or "delay" in rb_id:
            bus_in = delay_send_sum
        else:
            continue
        if float(np.max(np.abs(bus_in))) < 1e-7:
            continue
        rb_fx = apply_fx_chain(
            bus_in,
            rb.get("fxChain") or [],
            sample_rate,
            bpm,
            raw_stems=raw_stems,
            noise_seed=500 + r_idx * 29,
        )
        rb_out = apply_gain_and_pan(rb_fx, float(rb.get("volumeDb", 0.0)), float(rb.get("pan", 0.0)))
        mix_sum += rb_out

    # Master Bus
    master = project.get("master") or {}
    master_fx = apply_fx_chain(
        mix_sum,
        master.get("fxChain") or [],
        sample_rate,
        bpm,
        raw_stems=raw_stems,
        noise_seed=900,
    )
    master_gain = apply_gain_and_pan(master_fx, float(master.get("volumeDb", 0.0)), 0.0)
    if master.get("mono", False):
        mono = np.float32(0.5) * (master_gain[0] + master_gain[1])
        master_gain = np.stack([mono, mono], axis=0)

    # Sample-wise safety soft-clip only on samples exceeding 0.95 to guard digital overs cleanly
    if master_gain.size:
        abs_x = np.abs(master_gain)
        if float(np.max(abs_x)) > 0.95:
            master_gain = np.where(
                abs_x > 0.95,
                np.sign(master_gain) * (0.95 + 0.04 * np.tanh((abs_x - 0.95) / 0.04)),
                master_gain,
            ).astype(np.float32)

    return {
        "mix": master_gain,
        "post_fx_stems": post_fx_stems,
        "duration_sec": float(duration_sec),
        "start_beat": float(start_beat),
        "engines_used": engines_used,
    }


def _run_ffmpeg_encode(
    cfg: dict[str, Any],
    wav_in: Path,
    out_file: Path,
    fmt: str,
    sample_rate: int,
    bit_depth: int,
    normalize_lufs: bool,
) -> None:
    ffmpeg_exe = str(cfg["ffmpeg"]["path"])
    cmd = [ffmpeg_exe, "-hide_banner", "-nostdin", "-y", "-i", str(wav_in)]
    if normalize_lufs:
        cmd += ["-af", "loudnorm=I=-14:TP=-1.0:LRA=11"]

    if fmt == "wav":
        codec = "pcm_s24le" if int(bit_depth) == 24 else "pcm_s16le"
        cmd += ["-c:a", codec, "-ar", str(sample_rate)]
    elif fmt == "flac":
        cmd += ["-c:a", "flac", "-ar", str(sample_rate)]
        if int(bit_depth) == 16:
            cmd += ["-sample_fmt", "s16"]
    elif fmt == "mp3":
        cmd += ["-c:a", "libmp3lame", "-b:a", "320k", "-ar", str(sample_rate)]
    else:
        raise ValueError(f"Unsupported output format: {fmt}")

    cmd.append(str(out_file))
    kwargs: dict[str, Any] = {"capture_output": True, "text": True, "encoding": "utf-8", "errors": "replace"}
    if os.name == "nt":
        kwargs["creationflags"] = subprocess.CREATE_NO_WINDOW
    proc = subprocess.run(cmd, **kwargs)
    if proc.returncode != 0 or not out_file.is_file():
        raise RuntimeError(f"FFmpeg encode failed (rc={proc.returncode}): {proc.stderr.strip()}")


def _measure_encoded_levels(cfg: dict[str, Any], audio_path: Path) -> dict[str, float]:
    """Read overall decoded sample peak and RMS for the delivered file in dBFS."""
    cmd = [
        str(cfg["ffmpeg"]["path"]), "-hide_banner", "-nostdin", "-nostats", "-i", str(audio_path),
        "-af", "astats=metadata=0:reset=0:measure_perchannel=none:measure_overall=Peak_level+RMS_level",
        "-f", "null", "-",
    ]
    kwargs: dict[str, Any] = {"capture_output": True, "text": True, "encoding": "utf-8", "errors": "replace"}
    if os.name == "nt":
        kwargs["creationflags"] = subprocess.CREATE_NO_WINDOW
    proc = subprocess.run(cmd, **kwargs)
    if proc.returncode != 0:
        raise RuntimeError(f"FFmpeg output metering failed (rc={proc.returncode})")
    levels: dict[str, float] = {}
    for label, key in (("Peak", "peakDb"), ("RMS", "rmsDb")):
        match = re.search(rf"{label} level dB:\s*(-inf|[-+]?\d+(?:\.\d+)?)", proc.stderr)
        if not match:
            raise RuntimeError(f"FFmpeg omitted the overall {label} level")
        levels[key] = round(max(-140.0, float(match.group(1))), 2)
    return levels


def cmd_render_project(cfg: dict[str, Any], job: dict[str, Any]) -> dict[str, Any]:
    ensure_tmp_dirs()
    job_id = uuid.uuid4().hex[:12]
    job_dir = CADENCE_TMP / "render" / job_id
    job_dir.mkdir(parents=True, exist_ok=True)
    try:
        project = job["project"]
        sound_library = job.get("soundLibrary") or []
        fmt = str(job.get("format") or "wav").lower()
        sample_rate = int(job.get("sampleRate") or 44100)
        bit_depth = int(job.get("bitDepth") or 24)
        range_mode = str(job.get("range") or "full")
        normalize_lufs = bool(job.get("normalizeLufs", False))
        export_stems = bool(job.get("exportStems", False))
        output_path = Path(job["outputPath"])
        stems_dir = Path(job["stemsDir"]) if job.get("stemsDir") else None

        res = _render_project_mix(cfg, project, sound_library, sample_rate, range_mode, job_dir)
        mix = res["mix"]

        tmp_wav = job_dir / "master_float.wav"
        tmp_out = job_dir / f"master_out.{fmt}"
        write_float_wav(tmp_wav, mix, sample_rate)
        _run_ffmpeg_encode(cfg, tmp_wav, tmp_out, fmt, sample_rate, bit_depth, normalize_lufs)
        levels: dict[str, float] = {}
        try:
            levels = _measure_encoded_levels(cfg, tmp_out)
        except (OSError, RuntimeError) as exc:
            sys.stderr.write(f"[render_engine] Output metering unavailable: {exc}\n")

        _atomic_publish_file(tmp_out, output_path)

        stem_paths: list[str] = []
        if export_stems and stems_dir is not None:
            stems_dir.mkdir(parents=True, exist_ok=True)
            for idx, (track, stem_audio) in enumerate(res["post_fx_stems"], start=1):
                raw_name = str(track.get("name") or f"Track_{idx}")
                safe_name = re.sub(r'[<>:"/\\|?*]+', "_", raw_name).strip() or f"Track_{idx}"
                stem_tmp_in = job_dir / f"stem_{idx:02d}_in.wav"
                stem_tmp_out = job_dir / f"stem_{idx:02d}_out.wav"
                write_float_wav(stem_tmp_in, stem_audio, sample_rate)
                _run_ffmpeg_encode(cfg, stem_tmp_in, stem_tmp_out, "wav", sample_rate, bit_depth, False)
                dest = stems_dir / f"{idx:02d}_{safe_name}.wav"
                _atomic_publish_file(stem_tmp_out, dest)
                stem_paths.append(str(dest))

        return {
            "ok": True,
            "outputPath": str(output_path),
            "stems": stem_paths,
            "durationSec": round(res["duration_sec"], 3),
            **levels,
            "enginesUsed": res["engines_used"],
        }
    finally:
        shutil.rmtree(job_dir, ignore_errors=True)


def cmd_audition(cfg: dict[str, Any], job: dict[str, Any]) -> dict[str, Any]:
    ensure_tmp_dirs()
    sound = job["sound"]
    pitches = [max(0, min(127, int(p))) for p in (job.get("pitches") or [60])]
    bpm = max(20.0, float(job.get("bpm") or 120.0))
    is_drums = bool(job.get("isDrums", sound.get("category") == "Drums"))
    bank = job.get("bank", sound.get("bank"))
    program = job.get("program", sound.get("program"))

    cache_payload = json.dumps(
        {
            "id": sound.get("id"),
            "source": sound.get("source"),
            "filePath": sound.get("filePath"),
            "runtimeKey": sound.get("runtimeKey"),
            "bank": bank,
            "program": program,
            "pitches": pitches,
            "bpm": bpm,
            "isDrums": is_drums,
        },
        sort_keys=True,
        ensure_ascii=False,
    )
    key = hashlib.sha1(cache_payload.encode("utf-8")).hexdigest()
    cache_wav = CADENCE_TMP / "audition-cache" / f"{key}.wav"
    if cache_wav.is_file() and cache_wav.stat().st_size > 44:
        return {"ok": True, "wavPath": str(cache_wav), "cached": True}

    sample_rate = 44100
    duration_sec = 1.4
    target_samples = round(duration_sec * sample_rate)
    # Construct a 1-bar 120 BPM-like synthetic project for 1.4s audition
    aud_bpm = 120.0
    # 1.4s at 120 BPM = 2.8 beats
    notes = []
    for idx, p in enumerate(pitches):
        notes.append(
            {
                "id": f"aud_{idx}",
                "pitch": p,
                "startBeat": 0.04 + idx * 0.04,
                "durationBeats": 1.6 if not is_drums else 0.5,
                "velocity": 96,
            }
        )
    track = {
        "id": "trk_aud",
        "name": "Audition",
        "type": "drums" if is_drums else "midi",
        "instrumentId": sound.get("id"),
        "bank": bank,
        "program": program,
        "instrumentMacros": {m["id"]: m["value"] for m in (sound.get("defaultMacros") or [])},
    }
    meta = {
        "bpm": aud_bpm,
        "timeSignature": [4, 4],
        "totalBars": 1,
        "ppq": 480,
    }
    clip = {
        "id": "clip_aud",
        "trackId": "trk_aud",
        "startBar": 1,
        "lengthBars": 1,
        "muted": False,
        "notes": notes,
        "ccEvents": [],
    }
    sound_by_id = {str(sound.get("id")): sound}
    job_dir = CADENCE_TMP / "render" / f"aud_{uuid.uuid4().hex[:10]}"
    job_dir.mkdir(parents=True, exist_ok=True)
    try:
        raw_audio, _eng = _render_single_track_raw(
            cfg,
            meta,
            track,
            [clip],
            sound_by_id,
            sample_rate,
            "full",
            None,
            job_dir,
            0,
            target_samples,
        )
        write_pcm16_wav(cache_wav, raw_audio, sample_rate)
        return {"ok": True, "wavPath": str(cache_wav), "cached": False}
    finally:
        shutil.rmtree(job_dir, ignore_errors=True)


def cmd_render_preview(cfg: dict[str, Any], job: dict[str, Any]) -> dict[str, Any]:
    ensure_tmp_dirs()
    project = job["project"]
    sound_library = job.get("soundLibrary") or []
    range_mode = str(job.get("range") or "full")
    sample_rate = 44100

    digest = hashlib.sha1(
        json.dumps({"project": project, "soundLibrary": sound_library, "range": range_mode}, sort_keys=True).encode(
            "utf-8"
        )
    ).hexdigest()[:16]
    preview_wav = CADENCE_TMP / "preview" / f"{digest}.wav"

    meta = project.get("meta") or {}
    bpm = max(20.0, float(meta.get("bpm") or 120.0))
    beats_per_bar = get_quarter_beats_per_bar(meta.get("timeSignature"))
    total_bars = max(1, int(meta.get("totalBars") or 4))
    loop_range = project.get("loopRange")
    if range_mode == "loop" and loop_range and len(loop_range) >= 2:
        l_start = max(1, int(loop_range[0]))
        l_end = max(l_start, int(loop_range[1]))
        start_beat = (l_start - 1) * beats_per_bar
        dur_beats = max(beats_per_bar, (l_end - l_start + 1) * beats_per_bar)
    else:
        start_beat = 0.0
        dur_beats = total_bars * beats_per_bar
    dur_sec = dur_beats * get_sec_per_beat(bpm)

    if preview_wav.is_file() and preview_wav.stat().st_size > 44:
        return {
            "ok": True,
            "wavPath": str(preview_wav),
            "durationSec": round(dur_sec, 3),
            "startBeat": start_beat,
        }

    job_dir = CADENCE_TMP / "render" / f"prev_{uuid.uuid4().hex[:10]}"
    job_dir.mkdir(parents=True, exist_ok=True)
    try:
        res = _render_project_mix(cfg, project, sound_library, sample_rate, range_mode, job_dir)
        write_pcm16_wav(preview_wav, res["mix"], sample_rate)
        return {
            "ok": True,
            "wavPath": str(preview_wav),
            "durationSec": round(res["duration_sec"], 3),
            "startBeat": res["start_beat"],
        }
    finally:
        shutil.rmtree(job_dir, ignore_errors=True)


def main(argv: list[str] | None = None) -> int:
    args = argv if argv is not None else sys.argv[1:]
    if len(args) < 2:
        print(json.dumps({"ok": False, "error": "Usage: render_engine.py <render-project|audition|render-preview|--job> <job.json>"}))
        return 1

    cmd = args[0]
    job_path = Path(args[1])
    try:
        job = json.loads(job_path.read_text(encoding="utf-8"))
        if cmd == "--job":
            cmd = str(job.get("mode") or "").replace("_", "-")
        cfg = load_local_config(job.get("configPath"))
        if cmd == "render-project":
            result = cmd_render_project(cfg, job)
        elif cmd == "audition":
            result = cmd_audition(cfg, job)
        elif cmd == "render-preview":
            result = cmd_render_preview(cfg, job)
        else:
            result = {"ok": False, "error": f"Unknown command: {cmd}"}
            print(json.dumps(result, ensure_ascii=False))
            return 1
        print(json.dumps(result, ensure_ascii=False))
        return 0
    except Exception as exc:
        print(json.dumps({"ok": False, "error": str(exc)}, ensure_ascii=False))
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
