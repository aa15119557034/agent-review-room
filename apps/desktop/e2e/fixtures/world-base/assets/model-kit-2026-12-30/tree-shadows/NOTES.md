# B30 · Godot 投影代理

每个原树主档对应一个同原点的 `-shadow` 根节点。只用于投影，原树负责可见几何，避免两份同时投影。没有更改原 GLB、场景或引擎。

输入为同清单的 sakura、other-sakura、evergreen，以及 #377 的 garden-trees（固定 7f04602ca14961569e7a91e37753e269c93e3115）。基线未包含后者，需本地 Git 有该提交，由 git show 只读提取。保留原树局部坐标，树冠按花叶顶点分区，用各区协方差主轴构造有间隙的封闭体。干线取原木质部分的截面中位，粗枝中段贴近原木质顶点，末端接向不同冠团。约束三轴包围盒，不保证任意角度的每一像素都在原影内。

在仓库内本目录运行 `python -B source/tree-shadows.py`，再运行 `python -B source/projection.py`。Python、NumPy、Pillow，几何源自本项目树木，代理与投影脚本自制，随项目授权。

预览每行一棵，左半 50°，右半 15°，每组左原树、右代理。太阳来自 +X，向 Y=0 平面做平行投影，原树按 GLB 的 MASK 阈值点采样，双面硬影，2 倍线性超采样。同组两图共用比例与坐标，不同组单独适配。静态比较不含风、地形、软阴影和级联阴影贴图，未在 Godot 验证帧耗。

## 重导记录

本地检查 `blender -b --factory-startup -t 6 --python-exit-code 1 -P check7.py -- tree-shadows`，临时检查脚本不随包。读取单位法线、UV 有限值、灰度 COLOR_0，导入空场景检查网格和节点。表中为 Blender 坐标尺寸。

| 根节点 | 三角面 | 宽 × 深 × 高 (m) | 材质数 |
|---|---:|---|---:|
| sakura-street-shadow | 584 | 12.057 × 8.833 × 9.55 | 1 |
| sakura-plaza-shadow | 584 | 15.434 × 15.624 × 10.85 | 1 |
| sakura-medium-a-shadow | 584 | 7.672 × 7.681 × 7.05 | 1 |
| sakura-medium-b-shadow | 584 | 8.324 × 8.279 × 7.5 | 1 |
| sakura-medium-c-shadow | 584 | 9.05 × 9.12 × 8.1 | 1 |
| sakura-medium-d-shadow | 584 | 9.759 × 9.567 × 8.55 | 1 |
| sakura-small-a-shadow | 584 | 3.67 × 3.662 × 5.05 | 1 |
| sakura-small-b-shadow | 584 | 6.583 × 6.319 × 6.45 | 1 |
| sakura-weeping-shadow | 584 | 7.243 × 6.908 × 6.95 | 1 |
| evergreen-kusu-a-shadow | 584 | 3.442 × 3.003 × 5.349 | 1 |
| evergreen-kusu-b-shadow | 584 | 3.814 × 3.164 × 6.135 | 1 |
| evergreen-garden-a-shadow | 584 | 1.96 × 1.909 × 2.494 | 1 |
| evergreen-garden-b-shadow | 584 | 1.742 × 1.627 × 2.083 | 1 |
| evergreen-garden-c-shadow | 584 | 1.235 × 1.338 × 3.18 | 1 |
| evergreen-shrub-a-shadow | 584 | 0.815 × 0.876 × 0.74 | 1 |
| evergreen-shrub-b-shadow | 584 | 0.952 × 0.894 × 0.88 | 1 |
| garden-pine-a-shadow | 584 | 3.661 × 3.468 × 4.611 | 1 |
| garden-pine-b-shadow | 584 | 3.071 × 2.71 × 3.411 | 1 |
| maple-a-shadow | 584 | 3.915 × 4.245 × 3.911 | 1 |
| nandina-a-shadow | 584 | 0.776 × 0.687 × 1.293 | 1 |
