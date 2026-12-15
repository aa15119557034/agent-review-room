# X-51 · 林下、落水与后巷

画面版本 e65d70febcbaaef180fba3142a0ce06902b6a64f，基线为 S4（bf59a554d8a832efcb520c70aab2e4831d189c07）。保留草稿，冷启和美术均未验收。

## 画面和通行

- [林缘](forest.jpg) 左 S4，右 T5。岩脚随地形埋入，在迎光面布置苔斑和垂藤。临路幼树使用弯曲分枝和叶面，树冠向地面投射遮光。
- [瀑布](water.jpg) 和 [后巷](alley.jpg) 左 R2，右 T5。S4 改的是林口树皮。水幕外股回收，落水沿两侧加入翻卷和水滴，保留泡沫网。抹灰墙与走廊顶面使用连续 UV，电表、管道背后保留接触暗部。
- [运动抽帧](walk.jpg) 左 S4，右 T5。林间 66、108 帧，背水面 0、42、216 帧，后巷 31、105 帧。前两段用键盘和拖动视线，最后一段横移相机。
- [运动记录](motion.json.gz) 逐帧核对相机矩阵和位置。林间 480 帧和近岸 240 帧另核对脚下坐标、水波状态，其中近岸有 101 帧触发水波。后巷 210 帧。固定步长录制，930 帧解码共 31 秒，不作实时帧率依据。
- [固定机位](cameras.json.gz) 午后与黄昏各 47，夜间 14。与 R2 同位置、矩阵、投影。保留绘制量和图片摘要。例如午后洗衣店两图摘要一致、绘制次数不同，单次绘制计数不能说明画面质量。
- [通行](clearance.json.gz) 原地形实算，5 块苔岩、11 株幼树。2.2 米以下地上顶点距步行中线最小 1.693 米，岸底埋入至少 0.350 米，第三人称相机臂单步最大变化 0.086 米。此项只检查这条样板路线。

## 同机冷启动与首过

RTX 3060 Laptop，独立进程和浏览器配置，系统文件缓存可能保留。从页面导航开始记录，按键产生位移才算可操作。开关各一次，不能据此认定稳定收益。查看[原始时间、位置与帧间隔](entry.json.gz)。

| 路线与预热 | 资源到齐 s | 草预热 ms | 首绘 s | 可操作 s | 首过峰值 ms | 全段 P95 ms | 全段峰值 ms |
|---|---:|---:|---:|---:|---:|---:|---:|
| 晴天东草坪 关 | 14.82 | 0.0 | 24.74 | 24.78 | 944.7 | 10.4 | 944.7 |
| 晴天东草坪 开 | 14.85 | 655.6 | 25.48 | 25.52 | 32.2 | 11.3 | 32.2 |
| 黄昏北草坪 开 | 15.69 | 603.7 | 29.62 | 29.65 | 17.6 | 14.6 | 32.9 |
| 黄昏北草坪 关 | 15.86 | 0.0 | 29.13 | 29.16 | 625.4 | 14.0 | 625.4 |
| 黄昏 W1 关 | 15.83 | 0.0 | 29.22 | 29.26 | 15.5 | 13.4 | 644.0 |
| 黄昏 W1 开 | 16.07 | 645.5 | 30.20 | 30.24 | 14.4 | 13.7 | 32.5 |

首过区间分别取东草坪起步一米、北草坪首次跨入草地前后各一米和 W1 进门前门槛一米。仍有长帧和明显进场等待。

东草坪后进入林缘。按关、开顺序，首帧 68.5 / 72.1 ms，直行最长 29.7 / 29.3 ms，转头最长 9.9 / 14.2 ms。预热组在进入林缘前额外拍过 9 张图，两次切换不能直接比较。

### S4 独立诊断

[S4 跟踪摘要](S4-trace.json.gz) 来自上一版。B1 的 273.8 ms 帧中约 264.9 ms 落在命令缓冲区等待。同一时段，合成器派发到 GPU 进程主线程的任务历时约 318 ms，线程用时 311 ms。CPU 时间不能换算成 GPU 绘制时间。A2 相同位置绘制量一致，帧耗仅 5.5 ms。

C1 停止离屏绘制、C2 普通隐藏窗口禁用限速、C3 原离屏绘制，实走约 38.67 米，峰值依次 82.6、138.2、25.3 ms。各一次，无稳定因果结论。C4 使用普通窗口默认调度但窗口隐藏，车站实走超时。C5 短测十个回调间隔合计 10.123 秒，仅推进 0.5 秒模拟，仍在移动，排除该组。没有用隐藏窗口数据推断前台帧率。

## 本机复验

在 world-base 下执行以下命令。另对改动文件运行 node --check 和 git diff --check。校验脚本共输出 45 行 PASS，其中包括子检查。

```text
node scripts/check-baked-art.cjs
node scripts/check-grove-detail.cjs
node scripts/check-camera-physics.cjs
node scripts/check-wall-ray.cjs
node scripts/check-ground-transition.cjs
node scripts/check-station-materials.cjs
node scripts/check-konbini-front.cjs
node scripts/check-alley-fittings.cjs
node scripts/check-cairnwick.cjs
node assets/station-foliage-2026-11-27/cascade-rocks/build-gorge.cjs --check
python -I scripts/bake-surface-marks.py --check
python -I scripts/bake-dressed-stone.py --check
```

实测输出摘录

```text
PASS grove detail 704 patches, 26 meshes, 524363 source triangles
PASS wall rays: 79 queries, 185 ordered intersections, draw ranges restored
PASS W1 1432 triangles, clear sliding leaves, 1.9 m passage and three lamp cups
PASS alley 40884 fitting triangles, 432 contact triangles, seeded door pots, clear lamps and corridor
Matched surface marks (1024, 1024, 3)
Pool contacts 1024 pixels per side, 486082 bytes
Dressed stone (1024, 512, 3) mean tone 0.742
```

另执行 scripts/bake-street-reflections.cjs 的 afternoon 和 evening 两次独立烘焙，输出到独立目录。[烘焙摘要](bakes.json.gz) 各 75 个模型和 6 面，编码、边缘与还原检查通过，12 张图摘要均与原文件一致。新增 1960 × 640 后巷图集由场景创建并释放，含 mip 估算增加约 6.38 MiB。新增绘制和着色成本尚未单独解耦。

## 待修

背侧浪尖仍成排，近岸玻璃感偏重。林口右侧直树的分叉、草甸局部齐头草茬、左侧峡谷重复横纹、橱窗内的平面滚筒另做下一轮。未合并。
