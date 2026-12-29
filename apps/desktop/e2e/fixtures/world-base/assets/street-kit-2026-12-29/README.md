# 街道零件（两个引擎共用）

three.js 版和 Godot 版都能直接用的模型。全部由同目录 `source/` 里的 Blender 脚本从零生成，没有用外部模型或贴图，无第三方许可；公司名、电话和车牌都是虚构的。

| 文件 | 内容 | 三角面 |
| --- | --- | --- |
| `kei-van.glb` | 停在街边的白色小货车：车灯、车门缝、轮毂、内饰、车顶梯子、车身字 | 57,280 |
| `shop-front.glb` | 店铺二楼：20 种窗（铝框、木格、奶白木框、灰框）、花箱、栏杆、空调外机、支架和管线 | 全部节点合计 133,714 |

- 单位米，Y 向上，车头朝 +Z，原点在地面中心。材质按 `body`、`glass`、`decal`、`lamp-*` 分开，颜色来自一张小色板贴图，烘焙的明暗在顶点色里。
- `shop-front.glb` 每个零件是一个空节点（如 `window-wood-160x130`，数字是宽×高厘米），下面挂 `-body`、`-leaves`、`-glass`；原点在底边中心、贴墙，正面朝 +Z。三种材质 `shop-front-body`、`shop-front-leaves`、`shop-front-glass`。夜里亮灯的办法：玻璃贴图同时当发光贴图，五扇里亮三扇，白天 0.16，夜里 0.78。
- 位置在 `placement.json`（世界坐标、朝向、缩放、替换掉的旧物件名）。

重新生成（`bpy` 5.3.1 和 Pillow；最后一个参数是预览图目录，加 `--fast` 跳过明暗烘焙）：

```sh
python source/kei_van.py "$PWD/kei-van.glb" /tmp/van
python source/shop_front.py "$PWD/shop-front.glb" /tmp/front
```
