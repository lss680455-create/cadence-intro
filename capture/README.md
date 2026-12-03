# Cadence screen recordings

From this folder on Windows, run `npm ci` and `npm run record`. Use Node 20 or newer, FFmpeg on `PATH`, and the bundled Electron app with `dist/` and `dist-electron/` already built. By default the script uses the local Antigravity Cadence checkout. Set `CADENCE_APP_ROOT` to use another built checkout and `CADENCE_FFMPEG` to use a specific encoder executable.

The script opens the supplied Signal Bloom project in a temporary Electron profile. It provides two OS-picker paths for project import and MIDI export and turns off the capture profile’s MCP server. Cadence performs the actual project import, playback, score changes and MIDI export. A capture-only pointer follows the automated mouse events. Set `CADENCE_CAPTURE_POINTER=0` to record without the cue.

Each source clip is silent H.264 video at 1600×900, 30 fps and exactly 8 seconds. `CADENCE_CAPTURE_STAGE=1` writes clips to `.capture-work/recorded/` for inspection. Otherwise each finished clip replaces its counterpart in `assets/capture/`.

| Source | Recorded action |
| --- | --- |
| `01-arrangement.mp4` | Playback starting at bar 17 |
| `02-context-prompt.mp4` | Select Glass Arpeggio’s Lift clip, bars 17–24, and enter a humanization prompt |
| `03-agent-review.mp4` | Run Cadence’s local producer, review 14 modified notes, and switch between original and proposed |
| `04-piano-roll.mp4` | Inspect the piano-roll comparison, accept, adjust one note and undo both edits |
| `05-midi-export.mp4` | Export a Type 1 MIDI file and show Cadence’s confirmation |
| `06-showcase.mp4` | Playback starting at bar 37 |

The export is written to `.capture-work/signal_bloom.mid`. The script verifies the MIDI header and checks that the post-undo export is byte-for-byte identical to the pre-edit export.
