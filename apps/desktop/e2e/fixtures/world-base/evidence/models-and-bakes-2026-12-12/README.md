# 港湾岛模型与烘焙复查

同一台 RTX 3060 Laptop，同一份采样脚本，两个独立检出。左侧为上一轮 `ef97af59`，右侧为本轮 `048b1aa4`。使用 1440 × 900 的 Electron 离屏画面。两边各拍 47 张黄昏、22 张晴天、14 张夜间图，83 对相机世界矩阵与投影矩阵相同。以下为其中 13 组。图中没有引入外部参考作品的素材。

| 实拍 | 上轮 ef97af59 | 本轮 048b1aa4 |
|---|---|---|
| 货物与车板 | ![上轮货物与车板](evening-cart-crate-before.jpg) | ![本轮货物与车板](evening-cart-crate-after.jpg) |
| 轮圈、支脚和接地 | ![上轮轮圈、支脚和接地](afternoon-cart-rims-before.jpg) | ![本轮轮圈、支脚和接地](afternoon-cart-rims-after.jpg) |
| 码头与手推车 | ![上轮码头与手推车](evening-sample-e-harbour-before.jpg) | ![本轮码头与手推车](evening-sample-e-harbour-after.jpg) |
| 树干、树冠与林下 | ![上轮树干、树冠与林下](evening-forest-before.jpg) | ![本轮树干、树冠与林下](evening-forest-after.jpg) |
| 日间林缘 | ![上轮日间林缘](afternoon-edge-before.jpg) | ![本轮日间林缘](afternoon-edge-after.jpg) |
| 夜间树冠 | ![上轮夜间树冠](night-forest-before.jpg) | ![本轮夜间树冠](night-forest-after.jpg) |
| 山脊与山谷 | ![上轮山脊与山谷](afternoon-sample-f-hillside-before.jpg) | ![本轮山脊与山谷](afternoon-sample-f-hillside-after.jpg) |
| 崖壁收边 | ![上轮崖壁收边](afternoon-cascade-overview-before.jpg) | ![本轮崖壁收边](afternoon-cascade-overview-after.jpg) |
| 瀑布飞沫和岩台 | ![上轮瀑布飞沫和岩台](evening-cascade-bank-before.jpg) | ![本轮瀑布飞沫和岩台](evening-cascade-bank-after.jpg) |
| 公寓窗台 | ![上轮公寓窗台](evening-new-3-before.jpg) | ![本轮公寓窗台](evening-new-3-after.jpg) |
| 住宅入口 | ![上轮住宅入口](evening-new-4-before.jpg) | ![本轮住宅入口](evening-new-4-after.jpg) |
| 铁道与住宅 | ![上轮铁道与住宅](evening-sample-g-rail-before.jpg) | ![本轮铁道与住宅](evening-sample-g-rail-after.jpg) |
| 街面与窗户反射 | ![上轮街面与窗户反射](evening-art-a-street-before.jpg) | ![本轮街面与窗户反射](evening-art-a-street-after.jpg) |

## 本轮改动与局限

- 港口的木车、货箱、木桶、绳圈和柑橘使用一份 Blender 网格，共 13,612 个三角面。Cycles 将局部遮蔽、色块和木纹烘在 1536 × 1536 贴图里。城镇负责日照与投影。中景沿用原车简模，切换距离由原城镇分块控制。实际测到近景提交 40,836 个索引，转入中景后提交 1,749 个，回到近处恢复原值。
- 两种阔叶树各有一对近远模型，2,072 与 302 个三角面。树干、分枝和冠层带 UV 与顶点色。林下按水面、坡度、城镇、道路和障碍物过滤，共 887 组。林下机位启用四批，主街和码头四批实例数为零。远树仍有轮廓重复，林内光斑和树种多样性仍有差距。
- 瀑布改用 34,048 个三角面的连续岩壁、风化图和顶点遮蔽，528 个边界顶点全部入地。飞沫改用抛物弧片。崖口整体形状仍偏规则，水束宽度和近处泡沫形状还有调整空间。
- 住宅采用 1024 × 1024 纹理图集，窗洞遮蔽按半球采样。阳台、遮阳棚、帘子、花箱、外挂机复用街巷批次。新增装饰不写入角色碰撞或存档，未验证玩家可步行到达每个相机位置。
- 山体曝光按实际高度图的八向地平线和两档地形尺度烘成 2048 × 2048 单通道图，在着色器里复用花色纹理的透明通道。黄昏与夜间两张 4096 × 4096 光照图重烘后分别和原文件逐字节相同，继续由本机准备脚本生成。
- 晴天与黄昏各重烘六张 256 × 256 的街景反射图。每轮 67 次模型响应的路径、长度与 SHA-256 逐一相同。保留原有的超亮像素按比例映射，最大编码误差低于 0.009。夜间沿用黄昏反射。烘焙时先读完整个模型响应，再交给加载器。两轮均通过网络、接缝、非有限值、编码及状态恢复检查。
- 对墙面贴花的重算加入分段包围盒，保留原始面序和 Three.js 求交。对全场强制重算两次，原算法和加速算法均发射 3,474 条射线，26 张贴花及其场景指纹完全一致，也与 `weathering-decals-combined.json` 一致。正常启动继续使用缓存。截图冻结时钟，无法据此给出重算的精确耗时。

## 实测

以下为 1440 × 900 下八个静态机位的 GPU 帧耗时。两版依次交替三轮，各机位每轮预热 60 帧、记录 120 帧，剔除首尾后以 118 帧计算 P95，表内取三轮 P95 的中位数。两版各保留 2,832 个样本。上一轮有 3 帧超过 16.67 ms，本轮有 0 帧超过 16.67 ms。

| 固定镜头 | 上轮 P95 (ms) | 本轮 P95 (ms) | 差值 (ms) | 本轮常见绘制次数 |
|---|---:|---:|---:|---:|
| art-a-street | 10.317 | 9.537 | -0.781 | 1174 |
| art-b-konbini | 10.666 | 10.522 | -0.145 | 617 |
| art-c-alley | 10.083 | 9.861 | -0.222 | 462 |
| art-d-laundry | 6.782 | 6.974 | +0.192 | 445 |
| sample-e-harbour | 11.160 | 11.009 | -0.151 | 1075 |
| sample-f-hillside | 6.961 | 7.007 | +0.046 | 273 |
| sample-g-rail | 11.844 | 10.783 | -1.062 | 1092 |
| sample-h-north | 5.066 | 5.332 | +0.266 | 153 |

铁道镜头三轮都是每 120 帧有 116 帧常规绘制、4 帧刷新阴影。常规绘制从 1090 次变为 1092 次，刷新帧从 1646 次变为 1648 次。这解释了单张截图中偶发的 558 次差异。

实走为站区起点按住 W 约 4.4 秒。此项记录显示帧间隔，包含 CPU、GPU 和调度等待。最慢帧仍超过 30 ms，尚未覆盖长时或跨区行走。

| 视角 | 距离 | 平均 FPS | P95 (ms) | 最慢帧 (ms) | 超过 16.67 ms |
|---|---:|---:|---:|---:|---:|
| 第一人称 | 13.46 m | 77.5 | 15.8 | 31.1 | 10 / 342 |
| 第三人称 | 13.44 m | 78.5 | 15.0 | 30.7 | 2 / 346 |

可下载[汇总数据](report.json)、[采样原始值](samples.json.gz)、[时钟记录](gpu-clocks.csv.gz)和[机位与实走帧间隔](captures.json.gz)。截图和记录中没有加入参考图。

## 追加复测 · 车站北侧草地首帧

前面的 83 对画面、三轮 GPU 和短程实走记录对应 `048b1aa4`。之后将实走延长到每个视角 20 秒，复现了短程未经过的卡点。从站区起点向北前进，第一人称先走，第三人称在同一进程回到起点再走。

首次走到世界坐标约 (279.81, 8.00, 883.00)，首个岛屿草地网格进入视野。单独跟踪时发现这一帧首次使用草叶着色器，程序数从 191 增到 192，单次绘制用时约 279 ms。加载阶段改用正式离屏目标预编译一份真实草叶材质，保留原有按视野分配、密度与阴影。代价是编译耗时移到进入场景之前。

使用本次的 `scripts/check-landscape.cjs` 执行 `& $electron scripts/check-landscape.cjs $fixture $out walk20`。下表取未加逐次绘制跟踪的独立进程。修复后两个视角在行进中均未新增着色器程序。两段路线都没有跨出站区，个别帧仍超过 16.67 ms。

| 路线 | 水平位移 (m) | 平均 FPS | P95 (ms) | 最慢帧 (ms) | 超过 16.67 ms |
|---|---:|---:|---:|---:|---:|
| 修复前 · 第一人称 | 56.0 | 92.7 | 13.5 | 287.2 | 7 / 1855 |
| 修复前 · 第三人称 | 56.0 | 92.6 | 13.5 | 31.5 | 9 / 1852 |
| 修复后 · 第一人称 | 56.0 | 93.3 | 13.7 | 31.7 | 5 / 1867 |
| 修复后 · 第三人称 | 56.0 | 91.4 | 13.7 | 34.4 | 11 / 1829 |

原始帧间隔与单独跟踪的事件见[长程实走记录](walk20.json.gz)。

## 复现

在 `apps/desktop/e2e/fixtures/world-base` 执行。用相同的 Electron、相同的预备资产和空输出目录。上轮与本轮都用本轮的采样脚本。常规预览直接读取已提交的模型、纹理和反射图。重建素材需要本机已有的 Blender、Python、NumPy、SciPy、Pillow 和 Numba。

```powershell
node scripts/art-preview.cjs verify
node scripts/check-baked-art.cjs
node scripts/check-ground-transition.cjs
node scripts/check-camera-physics.cjs
node assets/station-foliage-2026-11-27/cascade-rocks/build-gorge.cjs --check
& $python -I assets/station-foliage-2026-11-27/dwelling-atlas/bake.py --check
& $electron scripts/check-landscape.cjs $old $oldOutput evening,afternoon,night
& $electron scripts/check-landscape.cjs $new $newOutput
node scripts/benchmark-render.cjs $electron $old $new $gpuOutput
```

重建命令会在资产目录更新输出文件。街道反射会另写到指定目录，先检查两份 `bake-report.json` 的 `ok`，再把对应六个面放入 `src/street-env` 和 `src/street-env-evening`。

```powershell
$art = 'assets/station-foliage-2026-11-27'
& $blender --background --factory-startup --threads 5 --python-exit-code 1 --python "$art/harbour-cart/build-cart.py"
node "$art/canopy-grove/build-canopy.cjs"
node "$art/cascade-rocks/build-gorge.cjs"
& $python -I "$art/dwelling-atlas/bake.py"
& $python -B scripts/bake-ridges.py
& $python -B scripts/bake-evening-light.py
& $python -B scripts/bake-evening-light.py --night
node scripts/bake-street-reflections.cjs "--electron=$electron" "--output=$day" --time=afternoon
node scripts/bake-street-reflections.cjs "--electron=$electron" "--output=$sunset" --time=evening
```
