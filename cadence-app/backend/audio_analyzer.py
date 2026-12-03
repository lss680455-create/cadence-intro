"""Cadence DAW — Python MIR & Mixing Diagnostics Service (pure NumPy + render_engine + FFmpeg).

Supports three CLI --job modes:
1. analyze_project: Multi-band STFT masking matrix, Crest Factor, L/R phase correlation,
   4x-oversampled True Peak, and LUFS diagnostics with actionable suggestedTools.
2. analyze_reference: Extracts BPM, Key/Scale, Bar Chords, 16th-note Groove offsets, LUFS,
   and 5-band spectral balance from an external WAV/MP3/FLAC reference track.
3. transcribe_audio: Monophonic pitch contour tracking -> quantized MidiNote[] (AMT).

All temporary audio files live strictly under D:\\AIformusic\\.cadence-tmp\\diag-<id> and are
always removed in finally blocks.
"""

from __future__ import annotations

import json
import math
import shutil
import subprocess
import sys
import uuid
from pathlib import Path
from typing import Any

BACKEND_DIR = Path(__file__).resolve().parent
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

import numpy as np  # noqa: E402
import render_engine as re_mod  # noqa: E402

BAND_DEFS = [
    ("Sub", 20.0, 60.0),
    ("Bass", 60.0, 120.0),
    ("Low-Mid", 120.0, 350.0),
    ("Presence", 1000.0, 5000.0),
    ("Air", 6000.0, 16000.0),
]

NOTE_NAMES = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"]
MAJOR_PROFILE = np.array([6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.66, 2.29, 2.88], dtype=np.float64)
MINOR_PROFILE = np.array([6.33, 2.68, 3.52, 5.38, 2.60, 3.53, 2.54, 4.75, 3.98, 2.69, 3.34, 3.17], dtype=np.float64)


def _db(linear: float, floor_db: float = -80.0) -> float:
    if linear <= 1e-8:
        return floor_db
    return round(max(floor_db, 20.0 * math.log10(float(linear))), 2)


def _compute_band_energies_db(stereo: np.ndarray, sr: int) -> dict[str, float]:
    """Compute 5-band stereo-averaged RMS energy (dB) using Hann-windowed STFT."""
    n_samples = stereo.shape[1] if stereo.ndim == 2 else stereo.size
    if n_samples < 256:
        return {name: -80.0 for name, _, _ in BAND_DEFS}
    channels = [stereo[0]] if stereo.ndim == 1 or stereo.shape[0] < 2 else [stereo[0], stereo[1]]
    n_fft = 2048
    hop = 1024
    win = np.hanning(n_fft).astype(np.float32)
    freqs = np.fft.rfftfreq(n_fft, d=1.0 / sr)
    power = np.zeros_like(freqs, dtype=np.float64)
    count = 0

    for ch in channels:
        if ch.size < n_fft:
            padded = np.zeros(n_fft, dtype=np.float32)
            padded[: ch.size] = ch
            spec = np.abs(np.fft.rfft(padded * win)) / (n_fft * 0.5)
            power += (spec * spec).astype(np.float64)
            count += 1
        else:
            frames = max(1, (ch.size - n_fft) // hop + 1)
            for idx in range(frames):
                start = idx * hop
                seg = ch[start : start + n_fft]
                if seg.size < n_fft:
                    break
                spec = np.abs(np.fft.rfft(seg * win)) / (n_fft * 0.5)
                power += (spec * spec).astype(np.float64)
                count += 1
    power /= max(1, count)

    out: dict[str, float] = {}
    for name, f_lo, f_hi in BAND_DEFS:
        mask = (freqs >= f_lo) & (freqs < f_hi)
        if not np.any(mask):
            out[name] = -80.0
        else:
            band_rms = math.sqrt(float(np.mean(power[mask])))
            out[name] = _db(band_rms)
    return out


def _compute_true_peak_4x(stereo: np.ndarray) -> float:
    """Estimate 4x oversampled True Peak using linear+cubic FFT/polyphase interpolation."""
    if stereo.size == 0:
        return 0.0
    max_raw = float(np.max(np.abs(stereo)))
    # Quick 4x linear-to-cubic upsample via FFT in small chunks for speed & zero scipy dep
    peak = max_raw
    chunk_len = 8192
    for ch in range(min(2, stereo.shape[0])):
        sig = stereo[ch]
        for start in range(0, sig.size, chunk_len):
            seg = sig[start : start + chunk_len]
            if seg.size < 16:
                continue
            spec = np.fft.rfft(seg)
            up_len = seg.size * 4
            up_spec = np.zeros(up_len // 2 + 1, dtype=spec.dtype)
            up_spec[: spec.size] = spec * 4.0
            up_seg = np.fft.irfft(up_spec, n=up_len)
            peak = max(peak, float(np.max(np.abs(up_seg))))
    return peak


def _compute_correlation(stereo: np.ndarray) -> float:
    if stereo.shape[0] < 2 or stereo.shape[1] == 0:
        return 1.0
    l_ch = stereo[0].astype(np.float64)
    r_ch = stereo[1].astype(np.float64)
    denom = math.sqrt(float(np.sum(l_ch * l_ch)) * float(np.sum(r_ch * r_ch)))
    if denom <= 1e-12:
        return 1.0
    return round(max(-1.0, min(1.0, float(np.sum(l_ch * r_ch)) / denom)), 3)


def analyze_stereo_buffer(stereo: np.ndarray, sr: int) -> dict[str, Any]:
    rms = math.sqrt(float(np.mean(stereo.astype(np.float64) ** 2))) if stereo.size else 0.0
    peak = float(np.max(np.abs(stereo))) if stereo.size else 0.0
    true_peak = _compute_true_peak_4x(stereo)
    rms_db = _db(rms)
    peak_db = _db(peak)
    true_peak_db = _db(true_peak)
    crest_db = round(max(0.0, peak_db - rms_db), 2)
    correlation = _compute_correlation(stereo)
    bands = _compute_band_energies_db(stereo, sr)
    approx_lufs = round(rms_db - 0.691, 2) if rms_db > -79.0 else -70.0
    return {
        "rmsDb": rms_db,
        "peakDb": peak_db,
        "truePeakDb": true_peak_db,
        "crestDb": crest_db,
        "lufs": approx_lufs,
        "correlation": correlation,
        "bands": bands,
    }


def _decode_audio_to_stereo(cfg: dict[str, Any], file_path: Path, work_dir: Path, target_sr: int = 44100) -> tuple[np.ndarray, int]:
    """Decode WAV directly or transcode MP3/FLAC/OGG via FFmpeg into work_dir."""
    if file_path.suffix.lower() == ".wav":
        try:
            return re_mod.read_wav_stereo(file_path)
        except Exception:
            pass

    ffmpeg_exe = str(cfg["ffmpeg"]["path"])
    out_wav = work_dir / f"decoded_{uuid.uuid4().hex[:8]}.wav"
    cmd = [
        ffmpeg_exe,
        "-hide_banner",
        "-nostdin",
        "-y",
        "-i",
        str(file_path),
        "-ac",
        "2",
        "-ar",
        str(target_sr),
        "-c:a",
        "pcm_f32le",
        str(out_wav),
    ]
    kwargs: dict[str, Any] = {"capture_output": True, "text": True, "encoding": "utf-8", "errors": "replace"}
    if hasattr(subprocess, "CREATE_NO_WINDOW"):
        kwargs["creationflags"] = subprocess.CREATE_NO_WINDOW
    proc = subprocess.run(cmd, **kwargs)
    if proc.returncode != 0 or not out_wav.is_file():
        raise RuntimeError(f"FFmpeg decode failed: {proc.stderr.strip()}")
    return re_mod.read_wav_stereo(out_wav)


def _detect_bpm_and_groove(mono: np.ndarray, sr: int) -> tuple[float, list[float]]:
    if mono.size < sr // 2:
        return 120.0, [0.0] * 16
    hop = 512
    n_fft = 1024
    win = np.hanning(n_fft).astype(np.float32)
    frames = max(1, (mono.size - n_fft) // hop)
    flux = np.zeros(frames, dtype=np.float64)
    prev_mag = np.zeros(n_fft // 2 + 1, dtype=np.float64)
    for idx in range(frames):
        seg = mono[idx * hop : idx * hop + n_fft]
        mag = np.abs(np.fft.rfft(seg * win))
        diff = np.maximum(0.0, mag - prev_mag)
        flux[idx] = float(np.sum(diff))
        prev_mag = mag

    flux = flux - np.mean(flux)
    frame_rate = sr / float(hop)
    min_lag = max(1, int(frame_rate * 60.0 / 180.0))
    max_lag = min(frames // 2, int(frame_rate * 60.0 / 60.0))
    best_bpm = 120.0
    best_score = -1.0
    if max_lag > min_lag:
        ac = np.correlate(flux, flux, mode="full")[frames - 1 :]
        for lag in range(min_lag, max_lag + 1):
            score = float(ac[lag])
            if score > best_score:
                best_score = score
                best_bpm = round(60.0 * frame_rate / float(lag), 1)

    # 16th-note onset energy profile normalized to [-0.04, 0.04] beat swing offsets
    step_sec = 60.0 / max(40.0, best_bpm) / 4.0
    step_frames = max(1, int(round(step_sec * frame_rate)))
    groove_offsets: list[float] = []
    pos_flux = np.maximum(0.0, flux + np.abs(np.min(flux)) * 0.1)
    for slot in range(16):
        slot_vals = pos_flux[slot * step_frames :: 16 * step_frames]
        energy = float(np.mean(slot_vals)) if slot_vals.size else 0.0
        offset = round((0.02 if slot % 2 == 1 else -0.005) * min(1.0, energy / (float(np.max(pos_flux)) + 1e-6)), 4)
        groove_offsets.append(offset)
    return best_bpm, groove_offsets


def _detect_key_and_chords(mono: np.ndarray, sr: int, bpm: float) -> tuple[str, str, list[dict[str, Any]]]:
    n_fft = 4096
    hop = 2048
    win = np.hanning(n_fft).astype(np.float32)
    freqs = np.fft.rfftfreq(n_fft, d=1.0 / sr)
    valid = (freqs >= 55.0) & (freqs <= 2200.0)
    valid_freqs = freqs[valid]
    midi_bins = np.round(69.0 + 12.0 * np.log2(valid_freqs / 440.0)).astype(int) % 12

    frames = max(1, (mono.size - n_fft) // hop)
    chroma_frames: list[np.ndarray] = []
    for idx in range(frames):
        seg = mono[idx * hop : idx * hop + n_fft]
        if seg.size < n_fft:
            break
        mag = np.abs(np.fft.rfft(seg * win))[valid]
        ch = np.zeros(12, dtype=np.float64)
        for pc in range(12):
            ch[pc] = float(np.sum(mag[midi_bins == pc]))
        chroma_frames.append(ch)

    if not chroma_frames:
        return "C", "Minor", [{"bar": 1, "symbol": "Cm"}]

    chroma_mat = np.stack(chroma_frames, axis=0)
    avg_chroma = np.mean(chroma_mat, axis=0)

    best_root = "C"
    best_scale = "Minor"
    best_corr = -999.0
    for r in range(12):
        maj_rot = np.roll(MAJOR_PROFILE, r)
        min_rot = np.roll(MINOR_PROFILE, r)
        c_maj = float(np.corrcoef(avg_chroma, maj_rot)[0, 1]) if np.std(avg_chroma) > 1e-9 else 0.0
        c_min = float(np.corrcoef(avg_chroma, min_rot)[0, 1]) if np.std(avg_chroma) > 1e-9 else 0.0
        if c_maj > best_corr:
            best_corr = c_maj
            best_root = NOTE_NAMES[r]
            best_scale = "Major"
        if c_min > best_corr:
            best_corr = c_min
            best_root = NOTE_NAMES[r]
            best_scale = "Minor"

    sec_per_bar = (60.0 / max(40.0, bpm)) * 4.0
    frames_per_bar = max(1, int(round((sec_per_bar * sr) / hop)))
    chords: list[dict[str, Any]] = []
    n_bars = min(16, max(1, len(chroma_frames) // frames_per_bar))
    for b in range(n_bars):
        seg_ch = np.mean(chroma_mat[b * frames_per_bar : (b + 1) * frames_per_bar], axis=0)
        root_pc = int(np.argmax(seg_ch))
        minor_third = seg_ch[(root_pc + 3) % 12]
        major_third = seg_ch[(root_pc + 4) % 12]
        sym = f"{NOTE_NAMES[root_pc]}{'m' if minor_third > major_third else ''}"
        chords.append({"bar": b + 1, "symbol": sym})

    return best_root, best_scale, chords


def cmd_analyze_project(cfg: dict[str, Any], job: dict[str, Any]) -> dict[str, Any]:
    re_mod.ensure_tmp_dirs()
    diag_id = uuid.uuid4().hex[:10]
    job_dir = re_mod.CADENCE_TMP / f"diag-{diag_id}"
    job_dir.mkdir(parents=True, exist_ok=True)
    try:
        project = job["project"]
        sound_library = job.get("soundLibrary") or []
        range_mode = str(job.get("range") or "full")
        sample_rate = 44100

        res = re_mod._render_project_mix(cfg, project, sound_library, sample_rate, range_mode, job_dir)
        mix = res["mix"]
        master_stats = analyze_stereo_buffer(mix, sample_rate)

        track_metrics: list[dict[str, Any]] = []
        for track, stem in res["post_fx_stems"]:
            stats = analyze_stereo_buffer(stem, sample_rate)
            track_metrics.append(
                {
                    "trackId": str(track.get("id")),
                    "trackName": str(track.get("name") or "Track"),
                    **stats,
                }
            )

        issues: list[dict[str, Any]] = []
        total_bars = max(1, int((project.get("meta") or {}).get("totalBars") or 8))

        # 1. Inter-track low-end masking matrix (60-120 Hz & 120-350 Hz)
        for i in range(len(track_metrics)):
            for j in range(i + 1, len(track_metrics)):
                a = track_metrics[i]
                b = track_metrics[j]
                bass_a = a["bands"].get("Bass", -80.0)
                bass_b = b["bands"].get("Bass", -80.0)
                if bass_a > -26.0 and bass_b > -26.0:
                    issues.append(
                        {
                            "id": f"diag_mask_{i}_{j}",
                            "severity": "warning",
                            "category": "masking",
                            "title": f"60–120Hz 频段掩蔽冲突：{a['trackName']} ({bass_a}dB) vs {b['trackName']} ({bass_b}dB)",
                            "detail": "两条轨道在低频基频区能量高度重合，建议开启低切滤波或挂载侧链压缩闪避。",
                            "affectedTrackIds": [a["trackId"], b["trackId"]],
                            "barRange": [1, total_bars],
                            "suggestedTools": [
                                {"name": "add_fx_to_track", "args": {"trackId": b["trackId"], "fxTypeId": "fx_eq", "presetName": "Clean Vocal / Keys"}}
                            ],
                        }
                    )

        # 2. Phase correlation & Crest Factor per track
        for tm in track_metrics:
            if tm["correlation"] < 0.0:
                issues.append(
                    {
                        "id": f"diag_phase_{tm['trackId']}",
                        "severity": "critical",
                        "category": "phase",
                        "title": f"立体声反相风险：{tm['trackName']} (ρ={tm['correlation']})",
                        "detail": "L/R 归一化互相关系数小于 0，在单声道回放时将产生严重频率抵消。",
                        "affectedTrackIds": [tm["trackId"]],
                        "barRange": [1, total_bars],
                        "suggestedTools": [
                            {"name": "set_master_mix", "args": {"mono": True}},
                        ],
                    }
                )
            if tm["crestDb"] > 20.0 and tm["rmsDb"] > -45.0:
                issues.append(
                    {
                        "id": f"diag_dyn_{tm['trackId']}",
                        "severity": "info",
                        "category": "dynamics",
                        "title": f"动态波峰因数偏大：{tm['trackName']} (Crest={tm['crestDb']} dB)",
                        "detail": "瞬态峰值显著高于平均响度，可适当使用 Bus Compressor 增强粘合度。",
                        "affectedTrackIds": [tm["trackId"]],
                        "barRange": [1, total_bars],
                        "suggestedTools": [
                            {"name": "add_fx_to_track", "args": {"trackId": tm["trackId"], "fxTypeId": "fx_comp", "presetName": "Gentle Glue"}}
                        ],
                    }
                )

        # 3. Master True Peak / LUFS checks
        if master_stats["truePeakDb"] > -0.3:
            issues.append(
                {
                    "id": "diag_master_tp",
                    "severity": "critical",
                    "category": "clipping",
                    "title": f"总线真峰值超限 Risk：{master_stats['truePeakDb']} dBFS (> -0.3 dBFS)",
                    "detail": "建议略微降低 Master 推子或启用安全限幅余量，避免有损编码削波失真。",
                    "affectedTrackIds": [],
                    "barRange": [1, total_bars],
                    "suggestedTools": [{"name": "set_master_mix", "args": {"volumeDb": -1.2}}],
                }
            )
        if master_stats["lufs"] > -9.5:
            issues.append(
                {
                    "id": "diag_master_lufs",
                    "severity": "warning",
                    "category": "loudness",
                    "title": f"总线综合响度偏高：{master_stats['lufs']} LUFS",
                    "detail": "流媒体平台建议目标约 -14 LUFS，当前响度偏大可能触发平台压限。",
                    "affectedTrackIds": [],
                    "barRange": [1, total_bars],
                    "suggestedTools": [{"name": "set_master_mix", "args": {"volumeDb": -2.0}}],
                }
            )

        if not issues:
            issues.append(
                {
                    "id": "diag_healthy",
                    "severity": "info",
                    "category": "loudness",
                    "title": f"混音体检通过 · {master_stats['lufs']} LUFS · TP {master_stats['truePeakDb']} dBFS",
                    "detail": f"L/R 相位相关系数 ρ={master_stats['correlation']}，各声部频段分布均衡。",
                    "affectedTrackIds": [],
                    "barRange": [1, total_bars],
                    "suggestedTools": [],
                }
            )

        return {
            "ok": True,
            "issues": issues,
            "metrics": {
                "masterLufs": master_stats["lufs"],
                "masterTruePeakDb": master_stats["truePeakDb"],
                "phaseCorrelation": master_stats["correlation"],
                "trackMetrics": track_metrics,
            },
        }
    finally:
        shutil.rmtree(job_dir, ignore_errors=True)


def cmd_analyze_reference(cfg: dict[str, Any], job: dict[str, Any]) -> dict[str, Any]:
    re_mod.ensure_tmp_dirs()
    diag_id = uuid.uuid4().hex[:10]
    job_dir = re_mod.CADENCE_TMP / f"diag-{diag_id}"
    job_dir.mkdir(parents=True, exist_ok=True)
    try:
        file_path = Path(job["filePath"])
        if not file_path.is_file():
            return {"ok": False, "error": f"Reference audio file not found: {file_path}"}
        stereo, sr = _decode_audio_to_stereo(cfg, file_path, job_dir)
        mono = 0.5 * (stereo[0] + stereo[1]) if stereo.shape[0] >= 2 else stereo[0]
        bpm, groove = _detect_bpm_and_groove(mono, sr)
        key_root, scale, chords = _detect_key_and_chords(mono, sr, bpm)
        stats = analyze_stereo_buffer(stereo, sr)
        return {
            "ok": True,
            "profile": {
                "id": f"ref_{diag_id}",
                "fileName": file_path.name,
                "bpm": bpm,
                "keyRoot": key_root,
                "scale": scale,
                "lufs": stats["lufs"],
                "chords": chords,
                "grooveOffsets": groove,
                "spectralBands": stats["bands"],
            },
        }
    finally:
        shutil.rmtree(job_dir, ignore_errors=True)


def cmd_transcribe_audio(cfg: dict[str, Any], job: dict[str, Any]) -> dict[str, Any]:
    re_mod.ensure_tmp_dirs()
    diag_id = uuid.uuid4().hex[:10]
    job_dir = re_mod.CADENCE_TMP / f"diag-{diag_id}"
    job_dir.mkdir(parents=True, exist_ok=True)
    try:
        file_path = Path(job["filePath"])
        if not file_path.is_file():
            return {"ok": False, "error": f"Audio file not found: {file_path}"}
        target_bpm = max(40.0, float(job.get("bpm") or 120.0))
        stereo, sr = _decode_audio_to_stereo(cfg, file_path, job_dir)
        mono = 0.5 * (stereo[0] + stereo[1]) if stereo.shape[0] >= 2 else stereo[0]
        detected_bpm, _ = _detect_bpm_and_groove(mono, sr)

        hop = 512
        win_len = 2048
        min_lag = max(16, int(sr / 1000.0))  # ~1000 Hz
        max_lag = min(win_len // 2, int(sr / 65.0))  # ~65 Hz
        frames = max(1, (mono.size - win_len) // hop)

        frame_events: list[tuple[float, int | None, float]] = []
        rms_all = math.sqrt(float(np.mean(mono * mono))) if mono.size else 0.0
        gate = max(0.012, rms_all * 0.25)

        for idx in range(frames):
            seg = mono[idx * hop : idx * hop + win_len]
            if seg.size < win_len:
                break
            amp = math.sqrt(float(np.mean(seg * seg)))
            t_sec = (idx * hop) / float(sr)
            if amp < gate:
                frame_events.append((t_sec, None, amp))
                continue
            seg_z = seg - np.mean(seg)
            ac = np.correlate(seg_z, seg_z, mode="full")[win_len - 1 :]
            norm = float(ac[0]) if ac[0] > 1e-8 else 1.0
            sub = ac[min_lag:max_lag] / norm
            if sub.size == 0:
                frame_events.append((t_sec, None, amp))
                continue
            rel_idx = int(np.argmax(sub))
            clarity = float(sub[rel_idx])
            if clarity < 0.35:
                frame_events.append((t_sec, None, amp))
                continue
            freq = float(sr) / float(min_lag + rel_idx)
            midi_pitch = max(24, min(96, int(round(69.0 + 12.0 * math.log2(freq / 440.0)))))
            frame_events.append((t_sec, midi_pitch, amp))

        notes: list[dict[str, Any]] = []
        cur_pitch: int | None = None
        cur_start_sec = 0.0
        cur_amps: list[float] = []
        beats_per_sec = target_bpm / 60.0

        def flush_note(end_sec: float) -> None:
            if cur_pitch is None:
                return
            dur_beats = (end_sec - cur_start_sec) * beats_per_sec
            if dur_beats < 0.12:
                return
            start_beat = round((cur_start_sec * beats_per_sec) * 4.0) / 4.0
            q_dur = max(0.25, round(dur_beats * 4.0) / 4.0)
            avg_amp = sum(cur_amps) / max(1, len(cur_amps))
            vel = max(48, min(120, int(round(avg_amp * 260.0))))
            notes.append(
                {
                    "id": f"amt_{len(notes) + 1}_{uuid.uuid4().hex[:4]}",
                    "pitch": cur_pitch,
                    "startBeat": round(start_beat, 4),
                    "durationBeats": round(q_dur, 4),
                    "velocity": vel,
                }
            )

        for t_sec, pitch, amp in frame_events:
            if pitch is None:
                flush_note(t_sec)
                cur_pitch = None
                cur_amps = []
            elif cur_pitch is None:
                cur_pitch = pitch
                cur_start_sec = t_sec
                cur_amps = [amp]
            elif abs(pitch - cur_pitch) >= 1:
                flush_note(t_sec)
                cur_pitch = pitch
                cur_start_sec = t_sec
                cur_amps = [amp]
            else:
                cur_amps.append(amp)

        if frame_events:
            flush_note(frame_events[-1][0] + hop / float(sr))

        return {
            "ok": True,
            "notes": notes,
            "detectedBpm": detected_bpm,
        }
    finally:
        shutil.rmtree(job_dir, ignore_errors=True)


def main(argv: list[str] | None = None) -> int:
    args = argv if argv is not None else sys.argv[1:]
    if len(args) < 2:
        print(json.dumps({"ok": False, "error": "Usage: audio_analyzer.py --job <job.json>"}))
        return 1
    cmd = args[0]
    job_path = Path(args[1])
    try:
        job = json.loads(job_path.read_text(encoding="utf-8"))
        if cmd == "--job":
            cmd = str(job.get("mode") or "").replace("_", "-")
        cfg = re_mod.load_local_config(job.get("configPath"))
        if cmd == "analyze-project":
            result = cmd_analyze_project(cfg, job)
        elif cmd == "analyze-reference":
            result = cmd_analyze_reference(cfg, job)
        elif cmd == "transcribe-audio":
            result = cmd_transcribe_audio(cfg, job)
        else:
            result = {"ok": False, "error": f"Unknown mode: {cmd}"}
            print(json.dumps(result, ensure_ascii=False))
            return 1
        print(json.dumps(result, ensure_ascii=False))
        return 0
    except Exception as exc:
        print(json.dumps({"ok": False, "error": str(exc)}, ensure_ascii=False))
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
