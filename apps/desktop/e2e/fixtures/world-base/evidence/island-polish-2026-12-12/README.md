# 港湾岛 · 环境修整对照

在站区、港镇、林下、河道和峡谷做了六轮场景迭代，另对夜间树冠做了一次专门复拍。11 张街景、5 张自然场景和补充生态、云层、流体、卡通光照图只在本机评审，未纳入版本库。

## 如何复拍

在 fixture 目录准备两份已运行过 `node scripts/art-preview.cjs prepare` 的干净检出。两边应使用同一 Electron 可执行文件和独立空输出目录。下面的 `$electron` 指向 Electron，`$old` 和 `$new` 是两份 world-base 目录。请从新目录执行，确保两边用同一个检查脚本。

```powershell
node scripts/art-preview.cjs verify
node scripts/check-ground-transition.cjs
node scripts/check-camera-physics.cjs
& $electron scripts/check-landscape.cjs $old $oldOutput
& $electron scripts/check-landscape.cjs $new $newOutput
node scripts/benchmark-render.cjs $electron $old $new $gpuOutput
```

- 使用 1440 × 900、DPR 1。静帧固定时间 5 秒，种子 `0x254`。先检查实际显卡、WebGL、控制台和资源错误，再保存 44 个傍晚、19 个下午和 11 个夜间视角。逐对比对相机世界矩阵和投影矩阵，74 组一致。
- 11 个场景预设由工程提供，28 个额外姿态固定在 [landscape-views.json](../../scripts/landscape-views.json)。最后 5 个视角使用独立种子 1212463 和脚底位置、视线检测生成。固定相机只用于观察，未把相机能到达当成角色能到达。
- 对比开发线 `f9967cd4`。正式基准检出为 `554cf4a8`，`git diff 554cf4a8 f9967cd4 -- .` 在 fixture 目录为空。傍晚、下午以及实时步行用 `5111d724`。后续单独修正了夜间树冠色板，并用同脚本重拍夜景。最后一次色板修正后的版本未重跑整套计时。
- [汇总](report.json) 保留逐镜头提交量、计时、像素统计和显卡型号。[原始样本](samples.json.gz) 收录相机、帧间隔、GPU 查询以及预热记录。[时钟采样](gpu-clocks.csv.gz) 按 250 毫秒记录。对照图为原始帧导出的 JPEG，不带人工修图。

## 修了哪些问题

- 住宅边庭、店铺收货口、港镇侧墙增加实际几何和立面层次，车道增加随坡格栅、伸缩缝及墙上器件。清除站区裁切出来的孤立屋顶。W1 冷柜和货筐避开坡道，沿用货架图集调整包装高矮、深浅与朝向。
- 东西两侧草地共用土地用途遮罩和同一采样器，土路保留渐变，停车区、农田和道路单独排除。更新草层、根部高度、临水遮罩和树冠细节。近景林下投影按树木高度、树冠轮廓与日照方向计算。
- 调整云层体积、边缘受光和明暗层次。河面按岸边地形收边，补入浅滩碎石和折叶草。瀑布分束，落水处有冲击泡沫、雾和涟漪，岩壁加了有根基的灌木和岩台。

## RTX 3060 Laptop 实测

Electron 44.9.0，ANGLE D3D11。正式基准交替运行三组，每个场景预热 60 帧，使用 WebGL 计时查询采集每组 118 帧。下表取三组 GPU P95 的中位数，单位为毫秒。三组显卡时钟检查都在第一次通过。

| 机位 | 原版 | 修整后 | 差值 |
|---|---:|---:|---:|
| A 站前主街 | 9.227 | 10.451 | +1.224 |
| B 便利店 | 9.680 | 10.094 | +0.414 |
| C 公寓后巷 | 9.284 | 9.179 | -0.104 |
| D 洗衣店 | 5.961 | 6.331 | +0.371 |
| E 港口 | 10.398 | 10.921 | +0.523 |
| F 山麓 | 5.887 | 6.633 | +0.747 |
| G 铁路 | 12.118 | 11.237 | -0.880 |
| H 灯塔 | 4.586 | 4.930 | +0.343 |

两边分别有 2,832 帧，GPU 计时超过 16.7 毫秒的样本均为 0。新版最大值 16.023 毫秒。主街和山麓开销有上升，港口截图所在帧多提交约 59 万个三角面，仍需关注较慢设备。

另从车站起点实际按住前进键，每种视角约 4.4 秒，前进约 13.4 米。此处统计请求动画帧回调之间的间隔，包含 CPU 与调度开销。基线复拍末段与另一进程加载场景有时间重叠，未用它判断实走性能提升。

| 新版步行 | 平均 FPS | P95 毫秒 | 最慢毫秒 | 超过 1000/60 毫秒 |
|---|---:|---:|---:|---:|
| 第一人称 | 79.47 | 15.2 | 34.3 | 12 / 350 |
| 第三人称 | 78.94 | 15.2 | 31.4 | 7 / 348 |

针对夜间树冠修正后的 `33320f50` 再跑傍晚和实走。44 张傍晚 PNG 中 32 张逐字节相同，另 12 张解码为 RGB 后共 107 个像素有差异，单通道差值最大为 8 / 255。两种视角复测平均 78.6 / 77.9 FPS，P95 为 15.0 / 15.1 毫秒，最慢帧为 31.6 / 17.0 毫秒。

## 可复查的画面变化

西侧草地 `blind-4` 下半帧内，R ≥ 220、G ≥ 172、B < 100 的像素由 82.592% 降至 0.272%。夜间店内整帧按 8 位 RGB 加权亮度 0.2126 R + 0.7152 G + 0.0722 B ≥ 235 统计，高亮占比从 11.103% 降到 4.266%。这些阈值用于定位大块黄斑和接近白色的货架区域。

## 还需继续检查

- 林下阴影使用树干和五组树冠投影近似，33 到 55 米逐步淡出。草层最远约 83 米，远景交给地表着色。山体、港镇街角和部分空地的细节仍较少。
- 贴岸修的是可见网格，原水位查询和行走碰撞没有扩展。岩壁局部仍有柱状感，贴近落点时部分白沫有团块感。
- 本次覆盖独立环境预览。跨日、存档恢复、同伴行为、全岛连续行走和低配设备均未验收。视觉距离由人看图判断，像素统计不提供相似度。

## 选图

| 镜头 | f9967cd4 | 修整后 |
|---|---|---|
| 住宅车道和对街后门 | ![旧版 住宅车道和对街后门](evening-ground-01-before.jpg) | ![新版 住宅车道和对街后门](evening-ground-01-after.jpg) |
| 港镇侧墙与窗廊 | ![旧版 港镇侧墙与窗廊](evening-ground-02-before.jpg) | ![新版 港镇侧墙与窗廊](evening-ground-02-after.jpg) |
| 便利店入口 | ![旧版 便利店入口](evening-art-b-konbini-before.jpg) | ![新版 便利店入口](evening-art-b-konbini-after.jpg) |
| 夜间货架与吊顶 | ![旧版 夜间货架与吊顶](night-shop-interior-before.jpg) | ![新版 夜间货架与吊顶](night-shop-interior-after.jpg) |
| 铁路沿线树冠 | ![旧版 铁路沿线树冠](evening-sample-g-rail-before.jpg) | ![新版 铁路沿线树冠](evening-sample-g-rail-after.jpg) |
| 西侧草皮与土路 | ![旧版 西侧草皮与土路](evening-blind-4-before.jpg) | ![新版 西侧草皮与土路](evening-blind-4-after.jpg) |
| 东侧草地与悬空屋顶 | ![旧版 东侧草地与悬空屋顶](evening-lawn-before.jpg) | ![新版 东侧草地与悬空屋顶](evening-lawn-after.jpg) |
| 山麓的草与花 | ![旧版 山麓的草与花](evening-sample-f-hillside-before.jpg) | ![新版 山麓的草与花](evening-sample-f-hillside-after.jpg) |
| 黄昏林下 | ![旧版 黄昏林下](evening-forest-before.jpg) | ![新版 黄昏林下](evening-forest-after.jpg) |
| 夜间林下 | ![旧版 夜间林下](night-forest-before.jpg) | ![新版 夜间林下](night-forest-after.jpg) |
| 北端灯塔与积云 | ![旧版 北端灯塔与积云](evening-sample-h-north-before.jpg) | ![新版 北端灯塔与积云](evening-sample-h-north-after.jpg) |
| 上游水色和碎石滩 | ![旧版 上游水色和碎石滩](afternoon-river-run-before.jpg) | ![新版 上游水色和碎石滩](afternoon-river-run-after.jpg) |
| 河道转入瀑布 | ![旧版 河道转入瀑布](evening-lip-top-before.jpg) | ![新版 河道转入瀑布](evening-lip-top-after.jpg) |
| 峡谷岩台和瀑布 | ![旧版 峡谷岩台和瀑布](afternoon-cascade-overview-before.jpg) | ![新版 峡谷岩台和瀑布](afternoon-cascade-overview-after.jpg) |
| 近岸泡沫 | ![旧版 近岸泡沫](evening-cascade-bank-before.jpg) | ![新版 近岸泡沫](evening-cascade-bank-after.jpg) |
| 新增铁道侧径抽样 | ![旧版 新增铁道侧径抽样](evening-new-2-before.jpg) | ![新版 新增铁道侧径抽样](evening-new-2-after.jpg) |
| 新增住宅转角抽样 | ![旧版 新增住宅转角抽样](evening-new-4-before.jpg) | ![新版 新增住宅转角抽样](evening-new-4-after.jpg) |
