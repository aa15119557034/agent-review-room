# B9 常绿树

七款各带独立 -lod1，正 Z 朝参道。两樟后缘均为 −1.56 m，侧向仍需按墙的位置检查。院树 a 层云、b 圆冠、c 窄高，山茶 b 开红白花。参考清单图 3、10 与[樟树资料](https://ameblo.jp/com2-2-2/entry-12776960173.html)的冠形。生成依赖同包集 sakura/source/geometry.py。

A 冠团太密，B 拉开枝间空隙并压平层云，C 调整灌木底缘、叶片尺度。按重导前 GLB 卡片两轴奇异值和 104～112 像素叶长估算，叶片约 6.09～7.97 cm。共享双面裁剪图集，用 TEXCOORD_1.x 摆动。山茶特写提高透明穿透上限以消除密集卡片背后黑边。未在引擎复测透明开销、风和 LOD 切换。


## 复生成与检查

在本目录执行 `python -B source/evergreen.py`（Python 3.12、NumPy、Pillow）。几何与贴图均由林离为本项目自制，随项目授权，无第三方素材。现状取自第二张清单现状图，按对象方向近似对照，未复用场景相机。

本地执行 `blender -b --factory-startup -t 6 --python-exit-code 1 -P check.py -- evergreen`。临时检查脚本不随包，读取 GLB 属性、检查单位法线及灰度 COLOR_0，再导入空场景统计。Cycles CPU 三光，单面材质背面透明。预览排布只用于查看，按根节点分别取用。

| 重导节点 | 三角面 | 宽 × 深 × 高 (m) | 材质 |
|---|---:|---|---:|
| evergreen-kusu-a | 45856 | 4.0 × 3.56 × 5.6 | 2 |
| evergreen-kusu-a-lod1 | 8116 | 4.0 × 3.56 × 5.6 | 2 |
| evergreen-kusu-b | 45856 | 4.6 × 3.86 × 6.4 | 2 |
| evergreen-kusu-b-lod1 | 8116 | 4.6 × 3.86 × 6.4 | 2 |
| evergreen-garden-a | 12952 | 2.24 × 2.24 × 2.58 | 2 |
| evergreen-garden-a-lod1 | 2580 | 2.24 × 2.24 × 2.58 | 2 |
| evergreen-garden-b | 12952 | 2.04 × 2.04 × 2.24 | 2 |
| evergreen-garden-b-lod1 | 2580 | 2.04 × 2.04 × 2.24 | 2 |
| evergreen-garden-c | 12952 | 1.62 × 1.62 × 3.18 | 2 |
| evergreen-garden-c-lod1 | 2580 | 1.62 × 1.62 × 3.18 | 2 |
| evergreen-shrub-a | 5400 | 0.92 × 0.92 × 0.74 | 2 |
| evergreen-shrub-a-lod1 | 1244 | 0.92 × 0.92 × 0.74 | 2 |
| evergreen-shrub-b | 5400 | 1.06 × 1.06 × 0.88 | 2 |
| evergreen-shrub-b-lod1 | 1244 | 1.06 × 1.06 × 0.88 | 2 |
