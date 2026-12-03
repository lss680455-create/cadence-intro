# Cadence 介绍视频

这支 **56 秒**短片演示 Cadence 如何把一句指令变成针对指定 MIDI 片段的可审阅编辑。实录在《Signal Bloom》的 Glass Arpeggio 音轨上提出 14 个音符的调整，切换原版与修改版，在钢琴卷帘里查看差异，最后还原并导出多轨 MIDI。片尾播放同一工程的原版成品。

[观看或下载成片](deliverables/cadence-intro.mp4)

| 文件 | 内容 |
| --- | --- |
| [cadence-app/](cadence-app/) | Cadence 应用源码、依赖锁文件、构建和测试脚本 |
| [edit/](edit/) | 剪辑时间线、字幕、画面与频谱动画代码 |
| [capture/](capture/) | Electron 实录脚本 |
| [assets/capture/](assets/capture/) | 实录片段 |
| [assets/music/](assets/music/) | 《Signal Bloom》编曲工程、原始 MIDI 和完整 MP3 |
| [deliverables/](deliverables/) | 1080p 成片与视频中实际导出的 MIDI |

## 剪辑结构

| 成片时间 | 内容 |
| --- | --- |
| 00:00–00:04 | 用真实工程数据绘制的编曲轨道概览 |
| 00:04–00:20 | 播放编曲、选中片段、输入指令 |
| 00:20–00:36 | 审阅 14 处音符变更，A/B 对照，接受并撤销 |
| 00:36–00:44 | 实际导出含 9 条乐器轨的 SMF Type 1 MIDI |
| 00:44–00:56 | 成品试听与交付清单 |

音轨使用原曲的 00:28–01:24。120 BPM、4/4，每 8 秒是一个四小节乐句。画面在乐句边界切换，片尾频谱由当帧音频计算。视频使用中文字幕和项目原声。

## 重渲染成片

需要 Python 3.10 以上、FFmpeg（带 libx264 和 AAC 编码器）和 Noto Sans CJK SC 或思源黑体。使用其他字体时设置 `CADENCE_FONT_REGULAR` 和 `CADENCE_FONT_BOLD` 为相应字体文件路径。

```sh
python -m pip install -r edit/requirements.txt
python edit/render.py
```

编辑 `edit/timeline.json` 可调整片段、时间、字幕和局部放大区域。预览和关键帧输出在 `.build/`。

```sh
python edit/render.py --preview
python edit/render.py --stills 2 5 17 24 32 41 49 54
python edit/render.py --scene review --preview
```

## 运行 Cadence

```sh
cd cadence-app
npm ci
npm run build
npm test
npm run dev:web
```

在 Cadence 里打开 `assets/music/Signal Bloom.cadence.json`。启动桌面端和配置本地音源的说明见 [Cadence 应用文档](cadence-app/README.md)。应用依赖通过锁文件安装，原生音源和插件由运行机器配置。

演示编曲工程保留音轨、音符和混音设置，已移除录制前的本地会话历史。演示使用 Cadence 本地制作工具，录屏实时操作后撤销了修改，因此最后听到的音频与交付编曲对应。

