# B10 神社石件和木件

七个可拆根，+Z 正面。参考[稻荷石狐](https://www.travel.co.jp/guide/article/15671/)口衔物、[六角雪见灯笼](https://www.bambus-kultur.de/granit/steinlaternen/japanische-steinlaternen/258/steinlaterne-rokkaku-yukimi)宽笠比例及清单流造长前坡。石狐采用隐式场连续塑形，底座各 0.52 方、高 0.78，宝珠略伸出。鸟居柱距 2.10，灯纸 lamp-paper。手水钵子节点 water 局部 (0,0.447,0)，无水面。2048² 图集从左上起第 5 行第 1、2 格分别为匾、箱正面，格宽 256 px，留约 4px 边距。生成使用同清单 florist、towers、sakura 的 source 工具。

A 屋面翻面且笠木端部超宽，B 修绕序和尺寸，C 连续起翘笠木、增加耳内和足部雕线、围兜加厚解决重面黑纹。石材用实际缺角、短刀纹和暖灰色块，未模拟细砂粒。石狐近照距座前约 1.5 m。未测场景遮挡、灯光联动、换字及注水。


## 复生成与检查

在本目录执行 `python -B source/shrine.py`（Python 3.12、NumPy、Pillow）。几何与贴图均由林离为本项目自制，随项目授权，无第三方素材。现状取自第二张清单现状图，按对象方向近似对照，未复用场景相机。

本地执行 `blender -b --factory-startup -t 6 --python-exit-code 1 -P check.py -- shrine`。临时检查脚本不随包，读取 GLB 属性、检查单位法线及灰度 COLOR_0，再导入空场景统计。Cycles CPU 三光，单面材质背面透明。预览排布只用于查看，按根节点分别取用。

| 重导节点 | 三角面 | 宽 × 深 × 高 (m) | 材质 |
|---|---:|---|---:|
| shrine-torii | 5438 | 3.56 × 0.326 × 2.95 | 1 |
| shrine-lantern | 1036 | 0.8 × 0.693 × 1.7 | 2 |
| shrine-fox-key | 9104 | 0.52 × 0.521 × 1.53 | 2 |
| shrine-fox-jewel | 8848 | 0.52 × 0.544 × 1.53 | 2 |
| shrine-basin | 1056 | 1.0 × 0.62 × 0.75 | 2 |
| shrine-hokora | 13168 | 1.9 × 1.5 × 2.002 | 2 |
| shrine-saisen | 562 | 0.66 × 0.42 × 0.42 | 1 |
