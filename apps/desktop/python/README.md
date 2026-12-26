# 本地转写 sidecar（D-34b）

`transcribe.py` 是主控机上的本地语音转写进程（faster-whisper）。主进程用「一行一条 JSON」和它通信，
协议见脚本开头的注释。

**只走 GPU（CUDA / float16）**：江浩 2026-11-02 明确「不要 CPU 版本」，**CPU 转写已经删掉**。
`--device auto`（默认）/ `cuda` 一律用 CUDA；没有可用 CUDA 会直接报错（错误会带进主进程日志），
不会退回 CPU。传 `--device cpu` 会被参数校验拒掉；旧 `asr.json` 里写了 `"device": "cpu"` 的按 `auto`
处理并打一条警告。

## 装到别的电脑上

导入 `asr-runtime` 和 `asr-model` 两个包就能用，不用下面这些步骤（见 `docs/封装-安装包.md`）。

## 准备（开发机 / 打包机）

```powershell
# 1. 一个装了 faster-whisper 的 Python（模型自带 av，不用系统装 ffmpeg）
#    要打成安装包的话，用语音合成那份可移植 Python 3.11 建 venv
E:\AI\TTS\pythons\cpython-3.11.13-windows-x86_64-none\python.exe -m venv E:\AI\TTS\faster-whisper
E:\AI\TTS\faster-whisper\Scripts\pip install faster-whisper

# 2. CUDA 运行时 DLL（Windows 上 CTranslate2 需要；不装会报 Library cublas64_12.dll is not found）
E:\AI\TTS\faster-whisper\Scripts\pip install nvidia-cublas-cu12 nvidia-cudnn-cu12 nvidia-cuda-runtime-cu12

# 3. 模型（small，约 461 MB，ModelScope: pengzhendong/faster-whisper-small）
#    目录里要有 model.bin / config.json / tokenizer.json

# 4. 告诉应用用哪个 python、哪个模型：userData/asr.json
```

`transcribe.py` 启动时会自己把 `site-packages/nvidia/*/bin` 加进 DLL 搜索路径（`os.add_dll_directory`），
不用改系统 PATH。

`asr.json`（放 Electron 的 userData 目录，和 `comfyui.json` 同级）：

```json
{
  "python": "E:\\AI\\TTS\\faster-whisper\\Scripts\\python.exe",
  "modelDir": "E:\\AI\\TTS\\models\\faster-whisper-small",
  "modelName": "faster-whisper-small",
  "script": "可选：显式指定 transcribe.py 的路径；默认用应用自带的",
  "device": "可选：auto（默认）/ cuda（只支持 GPU）",
  "computeType": "可选：auto（= float16）/ float16 / int8_float16 / float32"
}
```

既没导入包、也没有 `asr.json` 时 `chat.voice.import` 会明确报「本地转写还没配好」，不会假装转写。

## 真机验证

直接跑脚本，喂两行 JSON（一行 probe、一行 transcribe）：

```powershell
@(
  '{"id":1,"cmd":"probe","path":"E:/AI/TTS/samples/B_cosyvoice2.wav"}',
  '{"id":2,"cmd":"transcribe","path":"E:/AI/TTS/samples/B_cosyvoice2.wav"}'
) -join "`n" | & 'E:\AI\TTS\faster-whisper\Scripts\python.exe' 'apps/desktop/python/transcribe.py' --model 'E:/AI/TTS/models/faster-whisper-small'
```

启动日志会写 `sidecar ready, device: cuda float16`。

## 实测（2026-11-02，7.64 秒音频）

| 设备 | 模型加载 | 第一次转写 | 第二次（热） |
|---|---|---|---|
| **cuda / float16** | 0.67 s | 0.83 s | **0.45 s** |
| cpu / int8（旧默认，**已删除**） | 1.06 s | 3.45 s | 3.43 s |

热转写 **0.45 s 对 3.43 s，约 7.6 倍**；第一次（含加载）1.5 s 对 4.5 s。
（2026-11-01 那次「6.4 秒」是 CPU 冷启动的旧数字，已作废。）
