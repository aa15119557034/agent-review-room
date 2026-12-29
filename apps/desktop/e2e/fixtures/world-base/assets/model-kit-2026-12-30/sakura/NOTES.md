# B1 主街樱花

B0 实测 `blender --background --version` → Blender 5.2.2 LTS。临时副本执行 `street_end.py street-end.glb shots --fast`，色板调用已有外部 Pillow，跳过出图。空场景导入返回 FINISHED，8 个空根、10 个网格。原件未动。

根落点为车站本地 (-7,25.2)、(-3,-14)，正东为 +X。每次只显示对应的一档。树皮 1024²，双面裁剪花簇 2048²，UV1.x 控制摆动。检查两档花点离地 ≥4.3 m，街树西侧不越墙。五瓣花与花蕊画在分簇小卡上，细梢为几何。

限制：LOD 放大花簇保覆盖，切档需看跳变。近距离斜看仍能看出部分卡片。树杈用交叠锥管连接，非连续雕刻。顶点明暗按层指定，非光追 AO。


## 复生成与检查

在本目录执行 `python -B source/sakura.py`（Python 3.12、NumPy、Pillow）。几何与贴图均由林离为本项目自制，随项目授权，无第三方素材。现状取自项目四格图，按对象方向近似对照，未复用场景相机。

本地执行 `blender -b --factory-startup -t 6 --python-exit-code 1 -P check.py -- sakura`。临时检查脚本不随包，读取 GLB 属性、检查单位法线及灰度 COLOR_0，再导入空场景统计。Cycles CPU 三光，单面材质背面透明。预览排布只用于查看，按根节点分别取用。

| 重导节点 | 三角面 | 宽 × 深 × 高 (m) | 材质 |
|---|---:|---|---:|
| sakura-street | 86770 | 13.2 × 10.0 × 9.5 | 2 |
| sakura-street-lod1 | 28978 | 13.2 × 10.0 × 9.5 | 2 |
| sakura-plaza | 103936 | 17.0 × 17.0 × 10.8 | 2 |
| sakura-plaza-lod1 | 34684 | 17.0 × 17.0 × 10.8 | 2 |
