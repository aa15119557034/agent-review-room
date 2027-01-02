# Godot 街角小样（桜月堂）

用官方版 Godot 4.7.1（Forward+）重搭 `world-base` 实验区的桜月堂街角，和 three.js 版同机位、同时段比，帮江浩决定要不要换引擎。只是小样，不接产品，不合并。

并排图在 `evidence/`。和 three.js 版不同的地方见 `ADDED.md`。

## 模型在哪

`assets/`（约 320 MB）从 three.js 版导出，里面有只能放本机的素材，不进 git。江浩的项目文件库里有打好的整包 `island/godot-corner/godot-corner.zip`，解压就能用 Godot 打开。

自己重导：按 `world-base/README.md` 备好素材，把 npm 包 three@0.187 的 `GLTFExporter.js` 放到 `export/vendor/`，运行 `node export/driver.cjs`。它打开页面后在 8799 端口等指令，`vis.js`、`export.js`、`scene.js`、`card.js` 依次在页面里执行，结果写到 `out/`。导出前要先停掉页面的 `requestAnimationFrame`，否则贴图编码会卡很久。

## 出图和测速

```
godot --path . --import
godot --path . -- --view=lab-shops --hour=17.3 --size=1600x900 --out=<绝对路径.png>
godot --path . -- --view=lab-shops --hour=17.3 --size=1440x900 --frames=300 --bench=600
```

机位 `lab-wagashi`、`lab-shops`、`lab-wagashi-near`，时段 `14`、`17.3`、`21`。`--fsr2` 用 0.67 倍 FSR2。云端是软件显卡，测出来的耗时不算数。

DLSS：官方 Godot 没有，用第三方插件 [godot-latency-upscaling](https://github.com/M-Rocchinotti/godot-latency-upscaling) 1.0.0（MIT）。把发布包里的 `addons/latency_upscaling/` 放进本机的工程副本，再加 `--dlss=2`（质量档）。它要另下 NVIDIA 的运行库并接受许可，由江浩本人决定。插件和运行库都不进 git。结果里的 `dlss` 一栏必须写着 `active`，才算真的在跑。
