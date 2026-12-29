# B3 第二轮

复用 B1 几何工具，按原名、朝向和楼底中心替换。参考图 1、5 与[东京住宅阳台](https://www.livable.co.jp/mansion/library/000000071096/)。五种楼各有两款屋顶，2048² 底色、法线、单独夜窗图 windows-night.png，底色无雾。

末排初版、试作、修订。楼型分别为阳台住宅、带楼梯间与外廊的板楼、陶土竖窗办公楼、医院、带顶冠的玻璃幕墙塔。试作塔楼分格仍像住宅，末版给幕墙单独一行图集，增加墙缝法线、设备线脚、空调与屋面百叶。

限制：十栋全量重导，三光按楼型抽一款，近看取 slim。夜窗图尚未挂接验证。

未接入场景，未测两引擎运行时表现。


## 复生成与检查

在本目录执行 `python -B source/towers.py`（Python 3.12、NumPy、Pillow）。几何与贴图均由林离为本项目自制，随项目授权，无第三方素材。现状取自项目四格图，按对象方向近似对照，未复用场景相机。

本地执行 `blender -b --factory-startup -t 6 --python-exit-code 1 -P check.py -- towers`。临时检查脚本不随包，读取 GLB 属性、检查单位法线及灰度 COLOR_0，再导入空场景统计。Cycles CPU 三光，单面材质背面透明。预览排布只用于查看，按根节点分别取用。

| 重导节点 | 三角面 | 宽 × 深 × 高 (m) | 材质 |
|---|---:|---|---:|
| skyline-tower-landmark-billboard | 6192 | 20.8 × 20.8 × 110.0 | 2 |
| skyline-tower-landmark-tank | 6296 | 20.8 × 20.8 × 110.0 | 2 |
| skyline-tower-midrise30-billboard | 4064 | 53.6 × 20.8 × 37.8 | 2 |
| skyline-tower-midrise30-tank | 4072 | 53.6 × 20.8 × 35.5 | 2 |
| skyline-tower-setback-billboard | 5052 | 30.8 × 30.8 × 60.0 | 2 |
| skyline-tower-setback-tank | 5268 | 30.8 × 30.8 × 60.0 | 2 |
| skyline-tower-slab-billboard | 4256 | 43.6 × 18.8 × 45.8 | 2 |
| skyline-tower-slab-tank | 4264 | 43.6 × 18.8 × 44.0 | 2 |
| skyline-tower-slim-billboard | 10112 | 25.8 × 25.8 × 80.0 | 2 |
| skyline-tower-slim-tank | 10720 | 25.8 × 25.8 × 80.0 | 2 |
