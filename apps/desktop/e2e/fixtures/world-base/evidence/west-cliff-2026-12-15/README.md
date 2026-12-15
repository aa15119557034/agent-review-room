# X-51 · 西林到山口、瀑布和洗衣店

本轮实机 3057e98e2a4f980ece6806cc1257017249cd0b12，左列 T5 基线 85e30a01dcfe03274c5ce286a1a68acece586739，右列 TU5。保留草稿。日夜、静帧与运动均在原地图取景，未以降细节或固定帧率录像代替实测。

## 看改动

- [林缘与草甸](grove.jpg) 路右单株补反向分叉、顺枝轴树皮和投影，枝领沿主干切线长出。补短草的侧向分叉和低位弧线，保留踩踏和土路中心。对岸白色横纹来自峡谷材质过渡外的原地形。用连续岩面接入原坡背，按坡度控制冷暖、裂隙和苔色，撤下了有悬浮感的八块单独岩台。
- [林间转头与远眺](trail.jpg) 96、98、100 帧从枝下经过，176、291 帧看对岸。逐帧记录中这组枝条横移时颜色变化较大，仍需留意边界。
- [瀑布和浅水](water.jpg) 迎光、悬垂和背阴面随水流分层。主水幕用下落时间和横向坐标控制短亮纹，贴水回浪横向连成有破口的一层，沿用潭面和岸线网沫。附实走第 0、42、65、216 帧。背侧还有个别尖浪，主幕与原图宽瀑的轮廓和厚度仍有距离。
- [洗衣店](shop.jpg) 橱窗正面和横移第 4、104、204 帧。四台滚筒增加旋压曲面、内圈、玻璃折光、铰链、旋钮和计时面板。复用原材质，一批共 10146 个三角形。没有替换标签和告示。
- [机位](cameras.json.gz) 午后与黄昏各 47、夜间 14，核对位置、矩阵与投影。每帧另存绘制计数和图像摘要，计数可能包含额外渲染，不能当作单个模型开销。
- [移动](motion.json.gz) 两版逐帧核对相机，前两段还核对脚下坐标和水波。林间 480 帧、近岸 240 帧含 101 帧踏水、洗衣店横移 210 帧。固定步长 30 帧每秒，解码 930 帧。末段是横移观察镜头。
- [通行](clearance.json.gz) 样板路线原地形采样，路边 5 块苔岩和 11 株幼树的低处可见顶点距中心至少 1.693 米。相机臂单步最大变化 0.086 米。未覆盖全地图。

## 冷启动与首过

RTX 3060 Laptop。同构建、每次新进程和独立浏览器配置，系统文件缓存可能保留。计到按键产生位移，草地预热是其中单独量测的阶段。每种条件一轮。[完整数据](entry.json.gz) 包含加载阶段、首次输入、路线和帧间隔。

| 路线与预热 | 资源到齐 s | 草预热 ms | 首绘 s | 可操作 s | 首过峰值 ms | 全段 P95 ms | 全段峰值 ms |
|---|---:|---:|---:|---:|---:|---:|---:|
| 晴天东草坪 关 | 14.71 | 0.0 | 24.63 | 24.66 | 979.9 | 9.4 | 979.9 |
| 晴天东草坪 开 | 14.77 | 650.0 | 25.51 | 25.55 | 33.8 | 10.4 | 33.8 |
| 黄昏北草坪 开 | 15.38 | 631.6 | 29.52 | 29.56 | 13.9 | 14.4 | 32.0 |
| 黄昏北草坪 关 | 15.61 | 0.0 | 28.93 | 28.96 | 641.9 | 14.1 | 641.9 |
| 黄昏 W1 关 | 15.46 | 0.0 | 28.94 | 28.97 | 14.4 | 13.4 | 661.0 |
| 黄昏 W1 开 | 15.57 | 635.1 | 29.29 | 29.32 | 15.8 | 13.2 | 32.5 |

首过取东草坪起步一米、北草坪首次跨进草地前后各一米和 W1 进门前门槛一米。黄昏湿路五区总阶段约 7.80–7.92 秒，包含材质准备与等待，未将整段归算为绘制开销。

| 路线 | 湿路首区 ms | 后四区合计 ms | 预热结束至首绘 ms | 首绘至按键位移 ms |
|---|---:|---:|---:|---:|
| lawn-off | — | — | 9901.9 | 36.4 |
| lawn-on | — | — | 10082.3 | 43.5 |
| walk20-on | 7620.2 | 198.6 | 5174.3 | 33.5 |
| walk20-off | 7717 | 177.7 | 4945.3 | 32.7 |
| w1-off | 7737 | 178.1 | 5017.9 | 34.4 |
| w1-on | 7614.6 | 183.2 | 4839.5 | 34.6 |

东草坪后切入林缘，按关、开预热排列，首次切换 538 / 52.6 ms，直行最长 287.1 / 30.1 ms，转头最长 17.4 / 9.6 ms。开预热组切入林缘前还拍过 9 张图，两次切换不可直接比较。冷启与偶发长帧仍未解决。

### 不拍照的同版复测

[跟踪摘要](trace-no-photos.json.gz) 采用相同入口、路线和独立进程，两次均不在林缘前拍照，额外启用跟踪。U5A 关预热，切入首帧 477.5 ms，实走 P95 10.4 ms，最长 28.1 ms。U5B 开预热，切入首帧 351.1 ms，实走 P95 10.6 ms，最长 292.9 ms。两次实走的程序数均维持在 192。

U5B 第 1600 帧在 x = −320.28 处等待命令缓冲约 283.3 ms，未记录到 GC 或阴影更新。同期合成器派发到 GPU 进程主线程的任务历时 318.9 ms，其中线程用时约 313.0 ms。采样中有无预热都曾复现长帧，尚无法判断前台窗口是否有同一问题，也无法把它归到某棵树。

## 本机复验

在 world-base 下执行以下命令。改动文件也经过 node --check 和 git diff --check。校验脚本共输出 45 行 PASS，包括子检查。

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

实际输出摘录

```text
PASS grove detail 704 patches, 26 meshes, 530125 source triangles
PASS wall rays: 79 queries, 185 ordered intersections, draw ranges restored
PASS W1 1432 triangles, clear sliding leaves, 1.9 m passage and three lamp cups
PASS alley 40884 fitting triangles, 432 contact triangles, seeded door pots, clear lamps and corridor
Matched surface marks (1024, 1024, 3)
Pool contacts 1024 pixels per side, 486082 bytes
Dressed stone (1024, 512, 3) mean tone 0.742
```

另执行 scripts/bake-street-reflections.cjs 的 afternoon 和 evening 两次烘焙。[烘焙摘要](bakes.json.gz) 每次核对 75 个模型与 6 面，编码、边缘与还原检查通过，12 张图摘要均与已有文件一致。新增几何和着色开销未单独分离。本次不合并。
