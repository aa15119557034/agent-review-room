# B11 住宅门廊和围墙

12 个根，+Z 朝街，门廊和窗以后底边贴墙，其余以地面中心摆放。参考清单图 2、5、[住宅门廊](https://sml-estate.com/?p=13495&post_type=fudo)和[镂空花砖](https://inoue-ca.com/gallery/detail/20220801144052/)。2048² 色板，门柱名牌分别在从左上起第 5 行第 1、2 格，256 px 方格，留约 4px 边距。四材质 exterior、window-glass、lamp-paper、curtain。依赖前项 shrine/source/craft.py 及同清单 florist、towers、sakura 工具。

A 灯被柱遮住，B 前移到柱面并改第二款门柱为竖板横灯，C 增加院门斜格、檐口尺寸修正、台阶防滑条和筒瓦端部。窗、门柱与墙另有约 2 m 近景。临时脚本 repeat.py 在空目录复制源复生成，GLB 逐字节一致。两窗玻璃和帘中心距均为 0.1 m。砌块墙、瓦墙和栏杆左右端面顶点的高度和深度逐一配对，分别 144、60、48 个。墙按 2 m、栏杆按 1 m 重复，墙端收口中心离末段中心 1.072 m。未测引擎透明排序、实景贴墙遮挡和灯光联动。


## 复生成与检查

在本目录执行 `python -B source/house-parts.py`（Python 3.12、NumPy、Pillow）。几何与贴图均由林离为本项目自制，随项目授权，无第三方素材。现状取自第二张清单现状图，按对象方向近似对照，未复用场景相机。

本地执行 `blender -b --factory-startup -t 6 --python-exit-code 1 -P check.py -- house-parts`。临时检查脚本不随包，读取 GLB 属性、检查单位法线及灰度 COLOR_0，再导入空场景统计。Cycles CPU 三光，单面材质背面透明。预览排布只用于查看，按根节点分别取用。

| 重导节点 | 三角面 | 宽 × 深 × 高 (m) | 材质 |
|---|---:|---|---:|
| porch-a | 2996 | 2.1 × 1.1 × 2.4 | 3 |
| porch-b | 2508 | 1.88 × 1.1 × 2.4 | 3 |
| gatepost-a | 770 | 0.46 × 0.506 × 1.4 | 2 |
| gatepost-b | 602 | 0.52 × 0.506 × 1.4 | 2 |
| gate-a | 1152 | 0.9 × 0.137 × 1.15 | 1 |
| balcony-rail | 448 | 1.0 × 0.066 × 1.1 | 1 |
| wall-block | 1932 | 2.0 × 0.12 × 1.1 | 1 |
| wall-block-end | 152 | 0.144 × 0.12 × 1.1 | 1 |
| wall-tile | 1908 | 2.0 × 0.12 × 1.1 | 1 |
| wall-tile-end | 208 | 0.144 × 0.12 × 1.1 | 1 |
| window-a | 1288 | 1.65 × 0.251 × 1.2 | 3 |
| window-b | 868 | 0.75 × 0.251 × 0.95 | 3 |
