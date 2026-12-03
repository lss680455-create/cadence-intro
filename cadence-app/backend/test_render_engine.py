"""Comprehensive test suite for Cadence DAW Python Native Render Engine."""

from __future__ import annotations

import json
import shutil
import struct
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

BACKEND_DIR = Path(__file__).resolve().parent
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

import numpy as np  # noqa: E402
import render_engine as re_mod  # noqa: E402
import audio_analyzer as aa_mod  # noqa: E402


def _assert_non_silent(test_case: unittest.TestCase, audio: np.ndarray, label: str, min_peak: float = 1e-4) -> None:
    test_case.assertEqual(audio.ndim, 2, f"{label}: expected 2D stereo array")
    test_case.assertEqual(audio.shape[0], 2, f"{label}: expected 2 channels")
    test_case.assertGreater(audio.shape[1], 100, f"{label}: expected non-empty samples")
    test_case.assertTrue(np.isfinite(audio).all(), f"{label}: non-finite samples found")
    peak = float(np.max(np.abs(audio)))
    test_case.assertGreater(peak, min_peak, f"{label}: audio appears silent (peak={peak})")


class RenderEngineTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        re_mod.ensure_tmp_dirs()
        cls.cfg = re_mod.load_local_config()
        cls.tmp_root = Path(tempfile.mkdtemp(prefix="cadence_test_"))

    @classmethod
    def tearDownClass(cls) -> None:
        shutil.rmtree(cls.tmp_root, ignore_errors=True)

    def test_compound_time_math_and_midi_writer(self) -> None:
        self.assertAlmostEqual(re_mod.get_quarter_beats_per_bar([6, 8]), 3.0)
        self.assertAlmostEqual(re_mod.get_quarter_beats_per_bar([7, 8]), 3.5)
        self.assertAlmostEqual(re_mod.get_quarter_beats_per_bar([4, 4]), 4.0)
        self.assertAlmostEqual(re_mod.get_sec_per_beat(120.0), 0.5)

        meta = {
            "bpm": 100,
            "timeSignature": [6, 8],
            "totalBars": 4,
            "ppq": 480,
        }
        track = {"id": "trk_1", "type": "midi"}
        clips = [
            {
                "id": "c1",
                "trackId": "trk_1",
                "startBar": 1,
                "lengthBars": 2,
                "loopLengthBars": 1,
                "transposeSemitones": 2,
                "muted": False,
                "notes": [{"id": "n1", "pitch": 60, "startBeat": 0.0, "durationBeats": 0.5, "velocity": 90}],
                "ccEvents": [{"id": "cc1", "cc": -1, "beat": 0.25, "value": 64}],
            }
        ]
        mid_path = self.tmp_root / "compound.mid"
        start_b, dur_b, count = re_mod.write_track_midi(mid_path, meta, track, clips, range_mode="full", bank=0, program=4)
        self.assertEqual(start_b, 0.0)
        self.assertAlmostEqual(dur_b, 12.0)  # 4 bars * 3.0 quarter beats
        self.assertEqual(count, 2)  # 1-bar loop repeated across 2 bars
        raw = mid_path.read_bytes()
        self.assertTrue(raw.startswith(b"MThd"))
        # Time sig FF 58 04 06 03 24 08 -> 6, 3 (8 = 2^3), 36 clocks (0x24), 8
        self.assertIn(bytes([0xFF, 0x58, 0x04, 6, 3, 36, 8]), raw)
        # Centered pitch bend 64 -> 8192 -> LSB 0x00, MSB 0x40
        self.assertIn(bytes([0xE0, 0x00, 0x40]), raw)

        # Loop range crop test: loop bars [2, 2] -> beats [3.0, 6.0)
        loop_mid = self.tmp_root / "compound_loop.mid"
        l_start, l_dur, l_count = re_mod.write_track_midi(
            loop_mid, meta, track, clips, range_mode="loop", loop_range=[2, 2], bank=0, program=4
        )
        self.assertAlmostEqual(l_start, 3.0)
        self.assertAlmostEqual(l_dur, 3.0)
        self.assertEqual(l_count, 1)

    def test_fluidsynth_soundfonts_and_unicode_path(self) -> None:
        meta = {"bpm": 110, "timeSignature": [4, 4], "totalBars": 1, "ppq": 480}
        # Test MS Basic (Rhodes), piano_osiris, and rusty (Big Rusty Kit)
        cases = [
            ("inst_rhodes_mk1", "midi", [60, 64, 67]),
            ("inst_felt_piano", "midi", [60, 67]),
            ("inst_boom_bap_kit", "drums", [36, 38, 42]),
        ]
        for idx, (inst_id, trk_type, pitches) in enumerate(cases):
            track = {"id": f"t_{idx}", "type": trk_type, "instrumentId": inst_id}
            clips = [
                {
                    "id": f"c_{idx}",
                    "trackId": track["id"],
                    "startBar": 1,
                    "lengthBars": 1,
                    "muted": False,
                    "notes": [
                        {"id": f"n_{j}", "pitch": p, "startBeat": j * 0.25, "durationBeats": 0.5, "velocity": 100}
                        for j, p in enumerate(pitches)
                    ],
                    "ccEvents": [],
                }
            ]
            sf_path, bank, prog = re_mod._resolve_soundfont_target(self.cfg, track, {})
            mid_p = re_mod.CADENCE_TMP / "render" / f"test_fs_{idx}.mid"
            wav_p = re_mod.CADENCE_TMP / "render" / f"test_fs_{idx}.wav"
            try:
                re_mod.write_track_midi(mid_p, meta, track, clips, bank=bank, program=prog)
                audio = re_mod.render_fluidsynth(self.cfg, sf_path, mid_p, wav_p, 44100)
                _assert_non_silent(self, audio, f"fluidsynth:{inst_id}")
            finally:
                mid_p.unlink(missing_ok=True)
                wav_p.unlink(missing_ok=True)

        # Unicode SF2 path safety check (CJK directory & filename)
        cjk_dir = self.tmp_root / "中文音色库"
        cjk_dir.mkdir(parents=True, exist_ok=True)
        cjk_sf2 = cjk_dir / "鼓组音色.sf2"
        shutil.copy2(self.cfg["soundfonts"]["rusty"]["path"], cjk_sf2)
        safe_sf = re_mod.win_short_path(str(cjk_sf2))
        self.assertTrue(all(ord(c) < 128 for c in safe_sf), f"Non-ASCII path leaked: {safe_sf}")

        track = {"id": "t_cjk", "type": "drums", "instrumentId": "custom_cjk", "bank": 0, "program": 0}
        clips = [
            {
                "id": "c_cjk",
                "trackId": "t_cjk",
                "startBar": 1,
                "lengthBars": 1,
                "muted": False,
                "notes": [{"id": "n0", "pitch": 36, "startBeat": 0.0, "durationBeats": 0.5, "velocity": 105}],
                "ccEvents": [],
            }
        ]
        mid_p = re_mod.CADENCE_TMP / "render" / "test_cjk.mid"
        wav_p = re_mod.CADENCE_TMP / "render" / "test_cjk.wav"
        try:
            re_mod.write_track_midi(mid_p, meta, track, clips, bank=0, program=0)
            audio = re_mod.render_fluidsynth(self.cfg, cjk_sf2, mid_p, wav_p, 44100)
            _assert_non_silent(self, audio, "fluidsynth:unicode_sf2_path")
        finally:
            mid_p.unlink(missing_ok=True)
            wav_p.unlink(missing_ok=True)

    def test_surge_xt_render_and_patch_math(self) -> None:
        fxp_path = Path(self.cfg["surge"]["patches"]) / "Keys" / "Soft Suitcase.fxp"
        self.assertTrue(fxp_path.is_file(), f"Missing patch: {fxp_path}")

        fxp_bytes = fxp_path.read_bytes()
        tempo_fxp = re_mod.at_tempo(fxp_bytes, 96.0)
        self.assertEqual(tempo_fxp[:4], b"CcnK")

        meta = {"bpm": 96, "timeSignature": [4, 4], "totalBars": 1, "ppq": 480}
        track = {
            "id": "trk_surge",
            "type": "midi",
            "instrumentId": "surge_soft_suitcase",
            "instrumentMacros": {"tone": 62, "attack": 10, "release": 50, "width": 40},
        }
        clips = [
            {
                "id": "c_surge",
                "trackId": "trk_surge",
                "startBar": 1,
                "lengthBars": 1,
                "muted": False,
                "notes": [
                    {"id": "n1", "pitch": 60, "startBeat": 0.0, "durationBeats": 1.5, "velocity": 88},
                    {"id": "n2", "pitch": 64, "startBeat": 0.02, "durationBeats": 1.5, "velocity": 82},
                    {"id": "n3", "pitch": 67, "startBeat": 0.04, "durationBeats": 1.5, "velocity": 85},
                ],
                "ccEvents": [{"id": "pb1", "cc": -1, "beat": 0.5, "value": 72}],
            }
        ]
        audio = re_mod.render_surge_track(self.cfg, fxp_path, meta, track, clips, 44100)
        _assert_non_silent(self, audio, "surge:Soft Suitcase")

    def test_all_fx_sidechain_and_master_mono(self) -> None:
        sr = 44100
        n = sr  # 1 second
        t = np.linspace(0.0, 1.0, n, endpoint=False, dtype=np.float32)
        sine = (0.3 * np.sin(2.0 * np.pi * 220.0 * t)).astype(np.float32)
        stereo = np.stack([sine, sine * 0.5], axis=0)

        # Sidechain key bursts loudly in the middle [0.25s, 0.6s)
        sc_key = np.zeros((2, n), dtype=np.float32)
        sc_key[:, sr // 4 : (sr * 3) // 5] = 0.9

        all_fx = [
            {"fxTypeId": "fx_eq", "bypassed": False, "mix": 100, "params": [{"id": "hpf", "value": 80}, {"id": "lowGain", "value": 2}, {"id": "midGain", "value": 1}, {"id": "highGain", "value": 1.5}]},
            {"fxTypeId": "fx_comp", "bypassed": False, "mix": 100, "sidechainSourceTrackId": "trk_key", "params": [{"id": "threshold", "value": -24}, {"id": "ratio", "value": 8.0}, {"id": "attack", "value": 2}, {"id": "release", "value": 40}]},
            {"fxTypeId": "fx_comp", "bypassed": False, "mix": 80, "params": [{"id": "threshold", "value": -16}, {"id": "ratio", "value": 3.0}, {"id": "attack", "value": 10}, {"id": "release", "value": 90}]},
            {"fxTypeId": "fx_limiter", "bypassed": False, "mix": 100, "params": [{"id": "ceiling", "value": -1.0}, {"id": "gain", "value": 2.0}, {"id": "release", "value": 70}]},
            {"fxTypeId": "fx_reverb", "bypassed": False, "mix": 35, "params": [{"id": "decay", "value": 2.0}, {"id": "preDelay", "value": 20}, {"id": "damping", "value": 50}]},
            {"fxTypeId": "fx_delay", "bypassed": False, "mix": 30, "params": [{"id": "division", "value": 3}, {"id": "feedback", "value": 35}, {"id": "tone", "value": 50}]},
            {"fxTypeId": "fx_chorus", "bypassed": False, "mix": 45, "params": [{"id": "rate", "value": 0.7}, {"id": "depth", "value": 50}, {"id": "width", "value": 80}]},
            {"fxTypeId": "fx_sat", "bypassed": False, "mix": 50, "params": [{"id": "drive", "value": 35}, {"id": "bias", "value": 40}, {"id": "output", "value": -1.0}]},
            {"fxTypeId": "fx_lofi", "bypassed": False, "mix": 60, "params": [{"id": "wobble", "value": 25}, {"id": "age", "value": 40}, {"id": "noise", "value": 15}]},
            {"fxTypeId": "fx_filter", "bypassed": False, "mix": 100, "params": [{"id": "cutoff", "value": 3200}, {"id": "res", "value": 22}, {"id": "drive", "value": 15}]},
        ]
        # Verify sidechain specifically ducks the middle section vs start
        sc_only = re_mod.apply_fx_instance(stereo, all_fx[1], sr, 120.0, raw_stems={"trk_key": sc_key})
        rms_before = float(np.sqrt(np.mean(sc_only[:, : sr // 8] ** 2)))
        rms_during = float(np.sqrt(np.mean(sc_only[:, (sr * 3) // 8 : sr // 2] ** 2)))
        self.assertLess(rms_during, rms_before * 0.6, "Sidechain compressor did not duck target")

        chained = re_mod.apply_fx_chain(stereo, all_fx, sr, 120.0, raw_stems={"trk_key": sc_key})
        _assert_non_silent(self, chained, "fx_chain_all_9")

    def test_cli_render_project_stems_mp3_audition_preview(self) -> None:
        fxp_path = Path(self.cfg["surge"]["patches"]) / "Keys" / "Soft Suitcase.fxp"
        sound_library = [
            {
                "id": "surge_soft_suitcase",
                "name": "Soft Suitcase",
                "category": "Keys",
                "source": "surge",
                "filePath": str(fxp_path),
                "defaultMacros": [
                    {"id": "tone", "value": 60},
                    {"id": "attack", "value": 8},
                    {"id": "release", "value": 45},
                    {"id": "width", "value": 35},
                ],
            },
            {
                "id": "inst_boom_bap_kit",
                "name": "Dusty Boom-Bap Kit",
                "category": "Drums",
                "source": "builtin",
                "defaultMacros": [],
            },
        ]
        project = {
            "meta": {
                "id": "proj_test",
                "name": "Test Song",
                "bpm": 100,
                "timeSignature": [4, 4],
                "keyRoot": "C",
                "scale": "Minor",
                "totalBars": 2,
                "ppq": 480,
            },
            "loopEnabled": True,
            "loopRange": [1, 1],
            "tracks": [
                {
                    "id": "trk_drums",
                    "name": "Drums/Kit",
                    "type": "drums",
                    "instrumentId": "inst_boom_bap_kit",
                    "instrumentMacros": {},
                    "fxChain": [],
                    "volumeDb": -1.0,
                    "pan": 0,
                    "mute": False,
                    "solo": False,
                    "sendReverb": 15,
                    "sendDelay": 0,
                },
                {
                    "id": "trk_keys",
                    "name": "Keys 中文",
                    "type": "midi",
                    "instrumentId": "surge_soft_suitcase",
                    "instrumentMacros": {"tone": 58, "attack": 6, "release": 42, "width": 30},
                    "fxChain": [
                        {
                            "fxTypeId": "fx_comp",
                            "bypassed": False,
                            "mix": 100,
                            "sidechainSourceTrackId": "trk_drums",
                            "params": [
                                {"id": "threshold", "value": -22},
                                {"id": "ratio", "value": 4.0},
                                {"id": "attack", "value": 5},
                                {"id": "release", "value": 80},
                            ],
                        }
                    ],
                    "volumeDb": -2.0,
                    "pan": 10,
                    "mute": False,
                    "solo": False,
                    "sendReverb": 30,
                    "sendDelay": 25,
                },
            ],
            "returnBuses": [
                {
                    "id": "ret_reverb",
                    "name": "Return A",
                    "volumeDb": -6.0,
                    "pan": 0,
                    "mute": False,
                    "fxChain": [
                        {
                            "fxTypeId": "fx_reverb",
                            "bypassed": False,
                            "mix": 100,
                            "params": [{"id": "decay", "value": 1.6}, {"id": "preDelay", "value": 15}, {"id": "damping", "value": 50}],
                        }
                    ],
                },
                {
                    "id": "ret_delay",
                    "name": "Return B",
                    "volumeDb": -8.0,
                    "pan": 0,
                    "mute": False,
                    "fxChain": [
                        {
                            "fxTypeId": "fx_delay",
                            "bypassed": False,
                            "mix": 100,
                            "params": [{"id": "division", "value": 3}, {"id": "feedback", "value": 30}, {"id": "tone", "value": 50}],
                        }
                    ],
                },
            ],
            "master": {
                "volumeDb": 0.0,
                "mono": True,
                "fxChain": [
                    {
                        "fxTypeId": "fx_limiter",
                        "bypassed": False,
                        "mix": 100,
                        "params": [{"id": "ceiling", "value": -1.0}, {"id": "gain", "value": 1.5}, {"id": "release", "value": 80}],
                    }
                ],
            },
            "clips": [
                {
                    "id": "c_drums",
                    "trackId": "trk_drums",
                    "startBar": 1,
                    "lengthBars": 2,
                    "loopLengthBars": 1,
                    "muted": False,
                    "notes": [
                        {"id": "d1", "pitch": 36, "startBeat": 0.0, "durationBeats": 0.3, "velocity": 110},
                        {"id": "d2", "pitch": 38, "startBeat": 1.0, "durationBeats": 0.3, "velocity": 100},
                    ],
                    "ccEvents": [],
                },
                {
                    "id": "c_keys",
                    "trackId": "trk_keys",
                    "startBar": 1,
                    "lengthBars": 2,
                    "muted": False,
                    "notes": [
                        {"id": "k1", "pitch": 60, "startBeat": 0.0, "durationBeats": 3.5, "velocity": 86},
                        {"id": "k2", "pitch": 64, "startBeat": 0.02, "durationBeats": 3.5, "velocity": 82},
                        {"id": "k3", "pitch": 67, "startBeat": 0.04, "durationBeats": 3.5, "velocity": 84},
                    ],
                    "ccEvents": [],
                },
            ],
        }

        # 1. Render WAV + Stems to a Unicode output directory
        out_dir = self.tmp_root / "导出结果"
        stems_dir = out_dir / "stems"
        wav_out = out_dir / "测试混音.wav"
        res_wav = re_mod.cmd_render_project(
            self.cfg,
            {
                "project": project,
                "soundLibrary": sound_library,
                "format": "wav",
                "sampleRate": 44100,
                "bitDepth": 24,
                "range": "full",
                "normalizeLufs": False,
                "exportStems": True,
                "outputPath": str(wav_out),
                "stemsDir": str(stems_dir),
            },
        )
        self.assertTrue(res_wav["ok"])
        self.assertTrue(wav_out.is_file())
        self.assertEqual(len(res_wav["stems"]), 2)
        self.assertIn("fluidsynth", res_wav["enginesUsed"])
        self.assertIn("surge", res_wav["enginesUsed"])
        mix_arr, sr = re_mod.read_wav_stereo(wav_out)
        self.assertEqual(sr, 44100)
        _assert_non_silent(self, mix_arr, "render-project:wav")
        # Master mono check
        self.assertTrue(np.allclose(mix_arr[0], mix_arr[1], atol=1e-4), "Master mono did not sum L/R equally")
        for stem_p in res_wav["stems"]:
            stem_arr, _ = re_mod.read_wav_stereo(Path(stem_p))
            _assert_non_silent(self, stem_arr, f"stem:{Path(stem_p).name}")

        # 2. Render MP3 (loop range + LUFS normalization)
        mp3_out = out_dir / "loop_norm.mp3"
        res_mp3 = re_mod.cmd_render_project(
            self.cfg,
            {
                "project": project,
                "soundLibrary": sound_library,
                "format": "mp3",
                "sampleRate": 44100,
                "bitDepth": 16,
                "range": "loop",
                "normalizeLufs": True,
                "exportStems": False,
                "outputPath": str(mp3_out),
            },
        )
        self.assertTrue(res_mp3["ok"])
        self.assertTrue(mp3_out.is_file())
        self.assertGreater(mp3_out.stat().st_size, 2000)
        decoded = subprocess.run(
            [
                str(self.cfg["ffmpeg"]["path"]), "-v", "error", "-nostdin", "-i", str(mp3_out),
                "-f", "f32le", "pipe:1",
            ],
            check=True,
            capture_output=True,
        )
        samples = np.frombuffer(decoded.stdout, dtype="<f4")
        self.assertAlmostEqual(res_mp3["peakDb"], 20 * np.log10(np.max(np.abs(samples))), places=1)
        self.assertAlmostEqual(res_mp3["rmsDb"], 20 * np.log10(np.sqrt(np.mean(samples**2))), places=1)

        # 3. Audition cache miss -> hit (and CLI JSON stdout check)
        aud_req = {
            "sound": sound_library[0],
            "pitches": [60, 64, 67],
            "bpm": 100,
            "isDrums": False,
        }
        aud_probe = re_mod.cmd_audition(self.cfg, aud_req)
        Path(aud_probe["wavPath"]).unlink(missing_ok=True)

        aud_job = self.tmp_root / "aud_job.json"
        aud_job.write_text(json.dumps(aud_req), encoding="utf-8")
        self.assertEqual(re_mod.main(["audition", str(aud_job)]), 0)
        aud_wav = Path(aud_probe["wavPath"])
        self.assertTrue(aud_wav.is_file())
        aud_arr, aud_sr = re_mod.read_wav_stereo(aud_wav)
        self.assertEqual(aud_sr, 44100)
        _assert_non_silent(self, aud_arr, "audition")

        aud2 = re_mod.cmd_audition(self.cfg, aud_req)
        self.assertTrue(aud2["ok"])
        self.assertTrue(aud2["cached"])
        self.assertEqual(aud2["wavPath"], str(aud_wav))

        # 4. Render-preview (loop range) via CLI main()
        prev_job = self.tmp_root / "prev_job.json"
        prev_job.write_text(
            json.dumps({"project": project, "soundLibrary": sound_library, "range": "loop"}),
            encoding="utf-8",
        )
        self.assertEqual(re_mod.main(["render-preview", str(prev_job)]), 0)
        prev_res = re_mod.cmd_render_preview(
            self.cfg,
            {"project": project, "soundLibrary": sound_library, "range": "loop"},
        )
        self.assertTrue(prev_res["ok"])
        prev_wav = Path(prev_res["wavPath"])
        self.assertTrue(prev_wav.is_file())
        prev_arr, _ = re_mod.read_wav_stereo(prev_wav)
        _assert_non_silent(self, prev_arr, "render-preview")
        self.assertAlmostEqual(prev_res["durationSec"], 2.4, places=2)  # 1 bar 4/4 at 100 BPM = 2.4s
        self.assertAlmostEqual(prev_res["startBeat"], 0.0)

    def test_bank_128_midi_track_and_gm_drum_resolution(self) -> None:
        meta = {"bpm": 120, "timeSignature": [4, 4], "totalBars": 1, "ppq": 480}
        ms_basic_path = Path(self.cfg["soundfont"]["path"])
        sound_lib_by_id = {
            "sf_soundfont": {
                "id": "sf_soundfont",
                "source": "sf2",
                "filePath": str(ms_basic_path),
                "runtimeKey": "soundfont",
                "bank": 0,
                "program": 0,
            }
        }

        # P0 #4: Bank 128, Program 17 (or 0) on a type='midi' track routes to channel 9 without invalid CC0=128
        for prog in (0, 17):
            midi_drum_track = {
                "id": f"trk_midi_b128_{prog}",
                "type": "midi",
                "instrumentId": "sf_soundfont",
                "bank": 128,
                "program": prog,
            }
            clips = [
                {
                    "id": f"c_b128_{prog}",
                    "trackId": midi_drum_track["id"],
                    "startBar": 1,
                    "lengthBars": 1,
                    "muted": False,
                    "notes": [
                        {"id": "n1", "pitch": 36, "startBeat": 0.0, "durationBeats": 0.4, "velocity": 110},
                        {"id": "n2", "pitch": 38, "startBeat": 0.5, "durationBeats": 0.4, "velocity": 100},
                    ],
                    "ccEvents": [],
                }
            ]
            sf_path, bank, resolved_prog = re_mod._resolve_soundfont_target(self.cfg, midi_drum_track, sound_lib_by_id)
            self.assertEqual(sf_path, ms_basic_path)
            self.assertEqual(bank, 128)
            self.assertEqual(resolved_prog, prog)

            mid_p = re_mod.CADENCE_TMP / "render" / f"test_b128_{prog}.mid"
            wav_p = re_mod.CADENCE_TMP / "render" / f"test_b128_{prog}.wav"
            try:
                re_mod.write_track_midi(mid_p, meta, midi_drum_track, clips, bank=bank, program=resolved_prog)
                raw = mid_p.read_bytes()
                self.assertIn(bytes([0xC9, prog]), raw)
                self.assertIn(bytes([0x99, 36, 110]), raw)
                self.assertNotIn(bytes([0xB9, 0x00, 128]), raw)
                self.assertNotIn(bytes([0xB0, 0x00]), raw)
                audio = re_mod.render_fluidsynth(self.cfg, sf_path, mid_p, wav_p, 44100)
                _assert_non_silent(self, audio, f"bank128_midi_prog_{prog}")
            finally:
                mid_p.unlink(missing_ok=True)
                wav_p.unlink(missing_ok=True)

        # P0 #5: Imported GM drum track (type='drums', bank=0, program=0) on MS Basic.sf3 resolves to bank 128
        gm_drum_track = {
            "id": "trk_gm_drums",
            "type": "drums",
            "instrumentId": "sf_soundfont",
            "bank": 0,
            "program": 0,
        }
        sf_path, bank, prog = re_mod._resolve_soundfont_target(self.cfg, gm_drum_track, sound_lib_by_id)
        self.assertEqual(sf_path, ms_basic_path)
        self.assertEqual(bank, 128)
        self.assertEqual(prog, 0)

        # Verify rusty-b1.sf2 (no bank 128 presets) continues to resolve to (0, 0)
        rusty_track = {"id": "trk_rusty", "type": "drums", "instrumentId": "inst_boom_bap_kit", "bank": 0, "program": 0}
        rusty_sf, rusty_bank, rusty_prog = re_mod._resolve_soundfont_target(self.cfg, rusty_track, {})
        self.assertEqual(rusty_sf, Path(self.cfg["soundfonts"]["rusty"]["path"]))
        self.assertEqual(rusty_bank, 0)
        self.assertEqual(rusty_prog, 0)

    def test_surge_macro_scaling_and_empty_short_circuit(self) -> None:
        fxp_path = Path(self.cfg["surge"]["patches"]) / "Keys" / "Soft Suitcase.fxp"
        meta = {"bpm": 120, "timeSignature": [4, 4], "totalBars": 1, "ppq": 480}
        track = {
            "id": "trk_surge_macro",
            "type": "midi",
            "instrumentId": "surge_soft_suitcase",
            "instrumentMacros": {"m1": 1},
        }
        clips = [
            {
                "id": "c_macro",
                "trackId": "trk_surge_macro",
                "startBar": 1,
                "lengthBars": 1,
                "muted": False,
                "notes": [{"id": "n1", "pitch": 60, "startBeat": 0.0, "durationBeats": 0.5, "velocity": 90}],
                "ccEvents": [],
            }
        ]
        audio = re_mod.render_surge_track(self.cfg, fxp_path, meta, track, clips, 44100)
        _assert_non_silent(self, audio, "surge:macro_scale_1")

        surge_bin = str(self.cfg["surge"]["binary"])
        cached = re_mod._get_cached_surge(surge_bin)
        named = cached["named"]
        synth = cached["synth"]
        m1_val = named["m1"].raw_value if (named and "m1" in named) else synth.parameters["m1"].raw_value
        self.assertAlmostEqual(float(m1_val), 0.01, places=4)

        # Empty Surge track short-circuits to exact silence without loading VST3
        silent = re_mod.render_surge_track(
            {"surge": {"binary": "nonexistent.vst3"}},
            Path("nonexistent.fxp"),
            meta,
            track,
            [],
            44100,
        )
        self.assertEqual(silent.shape, (2, 88200))
        self.assertEqual(float(np.max(np.abs(silent))), 0.0)

    def test_fx_param_nan_inf_and_chorus_bounds(self) -> None:
        self.assertEqual(
            re_mod._fx_param({"params": [{"id": "rate", "value": float("nan")}]}, "rate", 0.65),
            0.65,
        )
        self.assertEqual(
            re_mod._fx_param({"params": [{"id": "rate", "value": float("inf")}]}, "rate", 0.65),
            0.65,
        )
        self.assertEqual(
            re_mod._fx_param({"params": [{"id": "rate", "value": float("-inf")}]}, "rate", 0.65),
            0.65,
        )

        sr = 44100
        t = np.linspace(0.0, 0.25, sr // 4, endpoint=False, dtype=np.float32)
        sine = (0.25 * np.sin(2.0 * np.pi * 220.0 * t)).astype(np.float32)
        stereo = np.stack([sine, sine], axis=0)

        chorus_fx = {
            "fxTypeId": "fx_chorus",
            "bypassed": False,
            "mix": 100,
            "params": [{"id": "rate", "value": 150.0}, {"id": "depth", "value": 50.0}],
        }
        chorus_out = re_mod.apply_fx_instance(stereo, chorus_fx, sr, 120.0)
        _assert_non_silent(self, chorus_out, "fx_chorus:clamped_rate_150")

        nan_eq_fx = {
            "fxTypeId": "fx_eq",
            "bypassed": False,
            "mix": float("nan"),
            "params": [
                {"id": "hpf", "value": float("nan")},
                {"id": "lowGain", "value": float("inf")},
                {"id": "midGain", "value": float("-inf")},
            ],
        }
        eq_out = re_mod.apply_fx_instance(stereo, nan_eq_fx, sr, 120.0)
        _assert_non_silent(self, eq_out, "fx_eq:nan_safe")

    def test_automation_lane_render(self) -> None:
        sr = 44100
        n = sr * 2  # 2 seconds at 120 BPM = 4 beats
        t = np.linspace(0.0, 2.0, n, endpoint=False, dtype=np.float32)
        sine = (0.4 * np.sin(2.0 * np.pi * 220.0 * t)).astype(np.float32)
        stereo = np.stack([sine, sine], axis=0)
        track = {"id": "trk_auto", "volumeDb": 0.0, "pan": 0.0, "sendReverb": 0.0, "sendDelay": 0.0}
        lanes = [
            {
                "id": "lane_vol",
                "targetType": "track",
                "targetBusId": "trk_auto",
                "fxInstanceId": "volume",
                "paramId": "volume",
                "bypassed": False,
                "points": [
                    {"id": "p1", "beat": 0.0, "value": 0.1, "curve": "linear"},
                    {"id": "p2", "beat": 4.0, "value": 0.9, "curve": "linear"},
                ],
            },
            {
                "id": "lane_cut",
                "targetType": "track",
                "targetBusId": "trk_auto",
                "fxInstanceId": "fx_filter",
                "paramId": "cutoff",
                "bypassed": False,
                "points": [
                    {"id": "c1", "beat": 0.0, "value": 0.15, "curve": "exp"},
                    {"id": "c2", "beat": 4.0, "value": 0.95, "curve": "linear"},
                ],
            },
        ]
        out, _rev, _del = re_mod._apply_track_automation(stereo, track, lanes, sr, 0.0, 120.0)
        _assert_non_silent(self, out, "automation:volume_and_cutoff")
        rms_first = float(np.sqrt(np.mean(out[:, : sr // 2] ** 2)))
        rms_last = float(np.sqrt(np.mean(out[:, -sr // 2 :] ** 2)))
        self.assertGreater(rms_last, rms_first * 3.0, "Volume/cutoff ramp should increase late RMS")

    def test_audio_analyzer_mix_diagnostics(self) -> None:
        sr = 44100
        t = np.linspace(0.0, 1.0, sr, endpoint=False, dtype=np.float32)
        # Anti-phase loud stereo buffer
        sig = (0.75 * np.sin(2.0 * np.pi * 80.0 * t)).astype(np.float32)
        anti = np.stack([sig, -sig], axis=0)
        stats = aa_mod.analyze_stereo_buffer(anti, sr)
        self.assertLess(stats["correlation"], -0.9)
        self.assertGreater(stats["bands"]["Bass"], -20.0)

        # End-to-end analyze_project + temp cleanup verification
        before_diags = {p.name for p in re_mod.CADENCE_TMP.glob("diag-*")}
        proj = {
            "meta": {"id": "p_diag", "name": "Diag", "bpm": 120, "timeSignature": [4, 4], "keyRoot": "C", "scale": "Minor", "totalBars": 1, "ppq": 480},
            "loopEnabled": False,
            "loopRange": [1, 1],
            "tracks": [
                {"id": "t_keys", "name": "Keys", "type": "midi", "instrumentId": "inst_rhodes_mk1", "volumeDb": 2.0, "pan": 0, "mute": False, "solo": False, "fxChain": [], "sendReverb": 0, "sendDelay": 0},
                {"id": "t_bass", "name": "Bass", "type": "midi", "instrumentId": "inst_analog_sub", "volumeDb": 2.0, "pan": 0, "mute": False, "solo": False, "fxChain": [], "sendReverb": 0, "sendDelay": 0},
            ],
            "returnBuses": [],
            "master": {"volumeDb": 0.0, "mono": False, "fxChain": []},
            "clips": [
                {"id": "ck", "trackId": "t_keys", "startBar": 1, "lengthBars": 1, "muted": False, "notes": [{"id": "n1", "pitch": 48, "startBeat": 0, "durationBeats": 2.0, "velocity": 115}], "ccEvents": []},
                {"id": "cb", "trackId": "t_bass", "startBar": 1, "lengthBars": 1, "muted": False, "notes": [{"id": "n2", "pitch": 36, "startBeat": 0, "durationBeats": 2.0, "velocity": 120}], "ccEvents": []},
            ],
        }
        res = aa_mod.cmd_analyze_project(self.cfg, {"project": proj, "soundLibrary": [], "range": "full"})
        self.assertTrue(res["ok"])
        self.assertGreaterEqual(len(res["issues"]), 1)
        after_diags = {p.name for p in re_mod.CADENCE_TMP.glob("diag-*")}
        self.assertEqual(before_diags, after_diags, "Temporary diag-* folders must be cleaned up")

    def test_audio_analyzer_reference_and_amt(self) -> None:
        sr = 44100
        # 2-second synthetic C4 (261.63Hz) -> E4 (329.63Hz) -> G4 (392.0Hz) pulsed melody at 120 BPM
        dur_sec = 2.0
        n = int(sr * dur_sec)
        t = np.linspace(0.0, dur_sec, n, endpoint=False, dtype=np.float32)
        audio = np.zeros(n, dtype=np.float32)
        freqs = [261.6256, 329.6276, 391.9954, 523.2511]
        for idx, f in enumerate(freqs):
            s = int(idx * 0.5 * sr)
            e = int((idx * 0.5 + 0.4) * sr)
            env = np.hanning(e - s).astype(np.float32)
            audio[s:e] = 0.45 * np.sin(2.0 * np.pi * f * t[s:e]) * env
        wav_path = self.tmp_root / "ref_amt.wav"
        re_mod.write_pcm16_wav(wav_path, np.stack([audio, audio], axis=0), sr)

        ref_res = aa_mod.cmd_analyze_reference(self.cfg, {"filePath": str(wav_path)})
        self.assertTrue(ref_res["ok"])
        self.assertIn("profile", ref_res)
        self.assertGreater(ref_res["profile"]["bpm"], 50.0)

        amt_res = aa_mod.cmd_transcribe_audio(self.cfg, {"filePath": str(wav_path), "bpm": 120.0})
        self.assertTrue(amt_res["ok"])
        pitches = [n["pitch"] for n in amt_res["notes"]]
        self.assertGreaterEqual(len(pitches), 3, f"Expected >=3 transcribed notes, got {pitches}")
        self.assertIn(60, pitches)
        self.assertIn(64, pitches)
        self.assertIn(67, pitches)


if __name__ == "__main__":
    unittest.main(verbosity=2)
