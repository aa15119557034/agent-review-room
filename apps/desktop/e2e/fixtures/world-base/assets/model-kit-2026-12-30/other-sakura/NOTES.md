# B8 其他樱花

依赖 B1 生成脚本与同一套树皮 1024²、双面花簇 2048²。四款中树、两款小树、一款垂枝。原点在地面树根，单独取一档。垂枝的尺寸按木质结构和花共同限定，近看取垂枝。第二套 UV 的横轴供风动使用。

限制：不同档花簇密度和边界有差别，远档卡片偏大，未在场景里切换。七树未逐一做贴脸检查。


## 复生成与检查

在本目录执行 `python -B source/other-sakura.py`（Python 3.12、NumPy、Pillow）。几何与贴图均由林离为本项目自制，随项目授权，无第三方素材。现状取自项目四格图，按对象方向近似对照，未复用场景相机。

本地执行 `blender -b --factory-startup -t 6 --python-exit-code 1 -P check.py -- other-sakura`。临时检查脚本不随包，读取 GLB 属性、检查单位法线及灰度 COLOR_0，再导入空场景统计。Cycles CPU 三光，单面材质背面透明。预览排布只用于查看，按根节点分别取用。

| 重导节点 | 三角面 | 宽 × 深 × 高 (m) | 材质 |
|---|---:|---|---:|
| sakura-medium-a | 23660 | 8.4 × 8.4 × 7.0 | 2 |
| sakura-medium-a-lod1 | 4818 | 8.352 × 8.35 × 7.0 | 2 |
| sakura-medium-b | 23660 | 9.0 × 9.0 × 7.45 | 2 |
| sakura-medium-b-lod1 | 4818 | 8.958 × 9.0 × 7.45 | 2 |
| sakura-medium-c | 28204 | 9.8 × 9.8 × 8.05 | 2 |
| sakura-medium-c-lod1 | 5692 | 9.8 × 9.8 × 8.05 | 2 |
| sakura-medium-d | 28204 | 10.4 × 10.4 × 8.5 | 2 |
| sakura-medium-d-lod1 | 5692 | 10.385 × 10.4 × 8.5 | 2 |
| sakura-small-a | 19116 | 4.0 × 3.983 × 5.0 | 2 |
| sakura-small-a-lod1 | 3944 | 4.0 × 4.0 × 5.0 | 2 |
| sakura-small-b | 23660 | 7.0 × 7.0 × 6.4 | 2 |
| sakura-small-b-lod1 | 4818 | 7.0 × 7.0 × 6.4 | 2 |
| sakura-weeping | 28204 | 7.776 × 7.764 × 6.9 | 2 |
| sakura-weeping-lod1 | 5692 | 7.72 × 7.766 × 6.9 | 2 |
