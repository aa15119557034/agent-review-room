# B3 远景塔楼

使用 B1 geometry.py，按原文件名与楼底中心替换，保留 windows、roof-detail 等节点。五种楼身各水箱、广告牌两种。2048² 共用底色和窗框法线，独立 windows-night.png 按窗格约三成随机冷暖亮灯，夜间按 windows 原 UV 挂接。

限制：只覆盖清单五款，不含旧 midrise。十栋均重导，三光每楼型抽一栋，近看取 slim。夜间接线及运行时窗光未验证。远景裙楼无室内。


## 复生成与检查

在本目录执行 `python -B source/towers.py`（Python 3.12、NumPy、Pillow）。几何与贴图均由林离为本项目自制，随项目授权，无第三方素材。现状取自项目四格图，按对象方向近似对照，未复用场景相机。

本地执行 `blender -b --factory-startup -t 6 --python-exit-code 1 -P check.py -- towers`。临时检查脚本不随包，读取 GLB 属性、检查单位法线及灰度 COLOR_0，再导入空场景统计。Cycles CPU 三光，单面材质背面透明。预览排布只用于查看，按根节点分别取用。

| 重导节点 | 三角面 | 宽 × 深 × 高 (m) | 材质 |
|---|---:|---|---:|
| skyline-tower-landmark-billboard | 6416 | 20.8 × 20.8 × 110.0 | 2 |
| skyline-tower-landmark-tank | 6664 | 20.8 × 20.8 × 110.0 | 2 |
| skyline-tower-midrise30-billboard | 5220 | 53.6 × 20.8 × 37.8 | 2 |
| skyline-tower-midrise30-tank | 5228 | 53.6 × 20.8 × 35.5 | 2 |
| skyline-tower-setback-billboard | 5580 | 30.8 × 30.8 × 60.0 | 2 |
| skyline-tower-setback-tank | 5924 | 30.8 × 30.8 × 60.0 | 2 |
| skyline-tower-slab-billboard | 5484 | 43.6 × 18.8 × 45.8 | 2 |
| skyline-tower-slab-tank | 5492 | 43.6 × 18.8 × 44.0 | 2 |
| skyline-tower-slim-billboard | 5748 | 25.8 × 25.8 × 80.0 | 2 |
| skyline-tower-slim-tank | 6020 | 25.8 × 25.8 × 80.0 | 2 |
