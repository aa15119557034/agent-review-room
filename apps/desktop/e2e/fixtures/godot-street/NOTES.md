# 小岛 · 商店街（Godot 4.7.1 Forward+）

three.js 版 `?lab=1` 整条商店街和水景园的 Godot 重做。造型绝区零、光线新海诚、配色原神；白天要干净的白，傍晚才暖。

## 重建和运行

- 引擎：`/home/user/godot-dl/Godot_v4.7.1-stable_linux.x86_64`；一次只开一个（软件显卡，内存 15 GB）。
- 从 three.js 导出重建（只有改了导出或 `pack.py` 才需要），按顺序：
  1. `python3 -I tools/kit_diff.py ../out-street ../out-street2`：两次导出逐三角形比，得出旧模型哪些要切、新模型哪些要补（`build/diff.npz`）。`out-street2` 是 three.js 换上 Blender 模型以后（提交 6bcefc51）的导出，`kit-places.json` 是每棵树、每件模型的位置。
  2. `python3 -I tools/pack.py ../out-street ../out-street2`
  3. `python3 -I tools/blossom.py`（重画旧樱花贴图，pack 之后必跑），再 `python3 -I tools/bark.py`（重画树皮和它的法线）
  4. `python3 -I tools/dress.py`：第二批 Blender 模型（车、广场、神社、自行车、院子、瓦、墙上管线、花盆、园树、杂草）。见下面“摆新模型”
     然后 `python3 -I tools/proxy.py`：影子和 SDFGI 用的简化替身（`build/proxy.*`）。**dress.py 每跑一次都要接着跑它**
  5. `python3 -I tools/bake_light.py ../out-street`（夜灯体积图，自动并入新路灯 `build/kit-lamps.json`；先 `mkdir -p /tmp/w`；结果从 `build/glow.*` 拷到 `assets/`）
  6. `python3 -I tools/cover.py ../out-street`（雨雪遮挡，约 2.5 分钟）
  7. `tools/build.sh`，只重建一部分用 `--only=mat`（tex、mat、static、props、moving、plants、trees、hedges、mountain、water、proxy、collision、weather）。摆过模型后常用 `--only=static,props,plants,trees,hedges,proxy,collision,weather`；动了贴图加 tex,mat，动了雪山加 mountain。
- 自己走：直接运行工程。WASD、鼠标、Shift 跑、Esc 放鼠标。
- 出图：`tools/shot.sh --batch=art-a-street,lab-shops --hours=14,17.3 --size=960x540 --frames=12 --out=/绝对路径/godot`
- 其他参数见 `scripts/main.gd` 开头。机位名在 `assets/scene.json` 的 `cameras`，也可以写 `名字@x/y/z@看向x/y/z`。
- 原点是街角（three.js 世界坐标减 `recentreOffset`），北是 -Z，单位米。

## 模块

| 文件 | 管什么 |
| --- | --- |
| `scripts/main.gd` | 装场景、接模块、命令行 |
| `scripts/daylight.gd` | 钟点 0–24：太阳、天空、云、雾、调色。三套布光在 `LOOKS`，别处只听 `hour_changed` |
| `scripts/clouds.gd`、`shaders/cloud_march.gdshader` | 体积云：每帧步进一小块全景图，4.5 秒一圈再交叉淡入；颜色在 `sky.gdshader`，云形和天色按天气查 `assets/sky-table.json`；三维噪声和云堆由 `tools/clouds.py` 生成 |
| `scripts/quality.gd` | 画质选项和档位的唯一入口，`apply({...})` |
| `scripts/lamps.gd` | 夜灯：烘好的体积图 + 跟着人走的 14 盏真灯 |
| `scripts/reflections.gd` | 反射探头和橱窗倒影照片，换钟点才重拍；排队一次只拍一样，照片不带 SDFGI、SSAO、体积雾 |
| `scripts/water.gd` | 水面占位、海面、街区外的草地 |
| `scripts/moving.gd` | 列车、道口等，现在静止；`part("train-A")` 取节点 |
| `scripts/kits.gd` | 扫 `assets/kits/*/placement.json` 摆新模型并藏掉旧的 |
| `scripts/trees.gd`、`shaders/tree_*.gdshader` | 新樱花和常绿树：近处一棵四个节点（粗细枝干、两半花叶），24–36 米外一张一张卡片地换成 `-lod1`（着色器里的 `handover`），远的按 96 米一格合并（被墙和电线切掉的花团每棵不同，所以没用 MultiMesh）；住宅夜窗 `HomeLights` |
| `shaders/tree_hedge.gdshader` | 绿篱 `hedges.scn`：一格一种段一个 MultiMesh，14 米处一片片换成 `-lod1`，130 米外不画；和树共用 `tree_body`（宏 `SEGMENT`），始终不透明 |
| `shaders/mountain.gdshader` | 雪山 `mountain.scn`：一个网格、不投影；颜色图的 A 是积雪，新雪跟着天气盖下来，空气感在着色器里自己算 |
| `addons/debug_menu` | 性能浮层（MIT，godot-debug-menu ff12461），默认隐藏，F3 切换 |
| `scripts/player.gd`、`walk.gd`、`stats.gd` | 走路和碰撞、固定路线、统计 |
| `scripts/wind.gd`、`weather.gd` | 风和天气。晴天能跑，雨、雪、雾、雷都调过，见下面“影子和天气” |
| `shaders/toon_body.gdshaderinc` | 全街共用材质：顶点 CUSTOM0.x 是材质编号，去 `params` 贴图查颜色和贴图层 |

## 光和颜色的规矩

- **曲线**：引擎的 filmic 会把半亮以上压平，砖缝和抹灰就糊了。`_grade_slices` 先把它反算回场景亮度，再用自己的曲线：0.65 以下原样，往上慢慢收。所以“受光纯白 ≈ 1”，调亮度改 `LOOKS` 的 `sun` 和 `sky`，别动曝光。
- 目标：14 点向阳白线约 240 出头、奶油墙约 225、浅地砖 200 上下；影子是受光的 35–50%，偏蓝紫（`bounce`）。
- `fill` 不受遮挡影响，加大就会发灰发平，保持很小；檐下、墙角靠 `cover`（烘好的天空遮挡）和 SSAO 变暗。
- **SDFGI 的白天强度是 `LOOKS.gi`（1.15），别往上加**：天光的蓝（`bounce`）经 SDFGI 弹几次会把浅地砖染成淡紫。它要二十几帧才算满，刚打开时看着正常、站一会儿才变紫；判断颜色一定用 `--warm=42`。广场地砖目标：受光约 214,203,197。
- 店里的灯白天也开：`common.gdshaderinc` 的 `shop_lights()` 是便利店、花店两个盒子，店搬了要改；材质标记 4096 是店内陈设（不照街上的倒影）。跟人走的真灯白天压到两成，不然招牌上有光斑。
- 白天的白必须中性：太阳 `DAY_SUN`，`clean_white()` 把又亮又淡的奶黄收回白色。
- 墙、地砖的扫描细节和手绘底纹（`DETAIL`）强度来自导出材质的 extras.detail，写在 params 第 5、6 行。
- 樱花：天光的蓝靠 `PETAL_WARM` 收掉，阴面才是粉的；树影里的光斑在阴影那一遍打洞。
- 傍晚：`DUSK_SUN` 往西南转一点，光才扫得到路面和车站；`crown` 让高处花冠多留一点夕阳。
- 远山 `toon_terrain.gdshader` 按高度、坡度和离山顶的方位算颜色。导出的地形贴图是坏的（只有一层雾色），别用。
- 时间在走（`daylight.flow`）时：天空和调色 0.5 秒换一次，反射探头每过 1 个游戏小时才重拍、一次一个。停住改钟点则马上全部重拍。
- 渲染层：第 2 层是小件和近处的细树（不进探头）；第 3 层是只给探头、橱窗照片看的简树，主相机不看；第 20 层是 SDFGI 的替身，只投影不显示，灯和太阳的 `shadow_caster_mask` 都不含它。

- 花瓣边靠 `ALPHA_ANTIALIASING_EDGE` + MSAA 抹平；贴图小图在 `pack.py` 的 `coverage()` 里保过覆盖率，所以远处不变秃。别删 `ALPHA_TEXTURE_COORDINATE = vec2(0.0)`。
- 发光种类（params 第 3 行 w）：4 是天黑才亮的（远楼、路灯、门灯），5 是店铺二楼的窗（白天 0.2，夜里 0.9，顶点色 a=0 是没人的房间）。
- 街南头是海：草地 `meadow` 只铺到 z=110，栏杆外的草坡在 `water.gd` 的 `add_bank()`；能走到 z=115.6，见 `player.gd` 的 `SEA_END`。

## 影子和天气

- **投影全用替身**：看得见的街道、树、地面都不投影。`tools/proxy.py` 挑出要投影的件（小于 13 厘米的丢掉，叶片留一半再放大 1.3 倍），`build.gd` 的 `_build_proxy` 再减面，出 `assets/proxy.scn`。影子里的三角形从约 490 万降到 90 万。有东西没影子，先查是不是被 proxy.py 丢了。
- **树影**：用 Blender 工具箱的 `tree-shadows`（剪成五边形的叶簇），光斑洞在 `tree_shade.gdshader` 的像素里打，洞的多少改 `gaps`；`build.gd` 的 `_tree_caster`。
- **树别用 `VISIBILITY_RANGE_FADE_SELF`**：淡入淡出时整棵树改走透明那一遍，层层重画，以前广场樱花在商店街南段（z 1.4 到 -4.6）就是这样多花三分之一帧。现在按卡片随机收缩，始终不透明。园树叶子是实几何，仍用引擎的淡入淡出，只留 2 米。
- **绿篱的影子**：`-shadow` 简块写进 `man['casters']`，只给 proxy.py 看，不进画面。
- **广场大樱花的远档**：叶片由 `proxy.py` 的 `thin()` 从近档抽一半、放大 1.34 倍，枝干用近档，所以远近颜色和轮廓对得上。
- **SDFGI**：3 级，最小格 0.3 米。每走 8 格要整级重算一次，是走路时最大的尖峰；格子大一倍，次数少一半。
- **引擎 SSR 一直关**：开和关的画面差和噪声一样大。
- **雨里的路**：`shaders/wet.gdshader` 是盖在马路、人行道上的一层水膜（`weather.gd` 的 `_make_film`），自己在屏幕上找倒影，再到夜灯体积图里找屏幕外的灯。引擎的 SSR 在有点粗糙的面上几乎没有倒影，别指望它。`mirror.gdshaderinc` 和池塘共用。广场的地砖和墙同一个网格，另铺了一张平的水膜。
- **雾**：天空低处和雾同色在 `sky.gdshader`（storm.y 是雾量），近处 60 米是 `mist.gdshader`，远处是深度雾。
- **住宅高杆路灯**：`bake_light.py` 的 `street` 分支，往下照的一大圈；`lamps.gd` 里这几盏真灯照得更远。
- `tools/cover.py` 算雨雪遮挡和雪面时跳过自行车（不然车架上堆一团棉花）；改了要接着 `build.sh --only=weather`。

## 摆新模型（dress.py）

- **摆哪里只改 `tools/places.py`**，一类一个函数；房子、店铺的位置从 `tools/site.json` 查（three.js 里每次调用的矩阵）。带 `K.` 的工具在 `dress.py`：`put` 并进同格同档的大网格，`cut` 切掉盒子里的旧三角形，`scatter` 成批的走 MultiMesh，`drop` 找地面高度，`add_box` 加碰撞。
- 随便重跑（约 10 秒）：它先从 `build/base/` 恢复 pack 的结果再摆。**重跑 pack.py 之前要删掉 `build/base/`**，不然会恢复成旧的。之后 `tools/build.sh --only=mat,static,props,plants,trees,proxy,collision`（先跑 proxy.py）；动了大件再跑 cover.py 和 `--only=weather`。
- 绿篱 `hedges`：一米一段，坡上一段一段抬高；旧篱的叶片卡伸出篱身很多，所以切的盒子比篱身厚（±0.72 米）。图集只有左上那一条叶片是镂空的，别处着色器强制不透明（不然 20 米外暗芯会破洞）。
- 店内陈设 `interiors`：第 2 档（约 50 米内才画、不投影）；柜门玻璃用 glassin 类，先于橱窗画。
- 雪山 `mountain`：新山脚 560 米内的旧地形压到山面下 30 米，到 900 米恢复；山上的溪和悬空的树一起去掉。
- 结尾会报“没切到东西”的盒子，多半是那件旧物本来就没有；新旧重影先查这里。
- 模型的颜色图集烘进了顶点色，不占贴图层。远近档：1 约 102 米，2 约 50 米且不投影。
- 车的法线要按面积加权（`Kit(level=True)`），不然长车身会起波纹。
- 园子里的松、枫（`trees.near` 里 `kind: mesh`）叶子是实的几何，影子用 `-lod1`；树干在 `wood()` 里借常绿树的树皮。
- params 标记 1024 = 树皮：雪天枝背多积雪；2048 = 屋瓦：雪盖得更满，不看雨雪遮挡图。花柄是单独的 `stalk-pink` 材质。
- `wet.gdshader` 找倒影时当路面是平的，找到后再按波纹挪取色位置；反过来做会碎成带黑边的渣。

## 自检

- 碰撞：`godot --headless --path . -- --collide --noprobe`（约 1 分钟；带渲染会慢到超时）。
- 走一圈：`tools/shot.sh --walk=main --step=5 --size=640x360 --frames=3 --noprobe --out=/路径/w`，每 25 米存一张。
- 测速：`-- --view=art-a-street --hour=14 --frames=300 --bench=600` 或 `--walk=main`，结尾报平均帧率、1% 低帧和最慢 10 帧的时间、位置。默认关垂直同步，要开写 `--set=vsync:on`。
- 换钟点有没有卡顿：`GODOT_ARGS="--fixed-fps 60" tools/shot.sh --view=lab-shops --flow=0.5 --size=320x180 --frames=100 --trace --out=/tmp/f.png`，看每帧耗时的比例。

## 调色常驻模式

`tools/live.sh start --noprobe --clouds=1024` 开着不关，改着色器后 `tools/live.sh run x.gd` 自动重载并出图，不用每次等一分钟启动。x.gd 里写 `func run(main, live)`，用 `live.shot(机位, Rect2i(裁哪一块), 文件)` 按原大小只渲染一小块，`live.wide(机位, 文件)` 看整体。改了 .gd 要重开。换钟点后环境光要十几帧才跟上，判断颜色最好 `--hour=` 直接从那个钟点开。

## 容易踩的坑

- 软件显卡一帧 5–15 秒。试颜色用 960x540 加 `--noprobe --frames=7`；正式图用 `--warm=42`，等反射探头拍完。
- 改 `tools/build.gd` 里网格的影子、图层、可见距离后要重跑 `build.sh --only=static`；`pack.py` 改了要接着跑 `--only=mat,static,props,moving,plants`。
- `build.sh` 结尾一大串 “Leaked instance” 是引擎退出时的噪音，看 `OK` 就行。

- 出图和 `build.sh` 不能用 `--headless`，要真渲染器（xvfb + 软件 Vulkan）。
- 换了 kits 里的 glb 要重新导入：`godot --headless --path . --import`。
- 软件显卡上退出会卡住，`main.gd` 直接结束进程；云端的毫秒数没有意义。
- 素材部分有许可限制，只留本机。

## 设置界面（液态玻璃）

- Esc 或右上角圆按钮打开；页：画质、时间、天气、界面、操作。打开时放开鼠标、停走路，关上恢复。
- 代码：`scripts/ui/`（`menu.gd` 界面、`widgets.gd` 控件和弹簧、`skin.gd` 颜色字体图标、`store.gd` 存取和接入、`overlay.gd` 帧数浮层）、`shaders/glass.gdshader`、`shaders/ui_fade.gdshader`。`main.gd` 只多了 `ui.startup()`、`ui.attach()` 两处。
- **全场只有一块玻璃采屏幕**（`menu._pane`）：收起是按钮，打开时长成卡片。卡片里别再加采屏的东西。浮层是普通半透明底。
- 画质选项仍只在 `quality.gd`；`upscale`、`vsync`、`fps` 三项是 Godot 独有的，不属于任何档位（`Quality.PERSONAL`）。
- 存档 `user://settings.cfg`，改了就写；带 `--view/--batch/--out/--bench/--walk/--quality/--at/--live/--collide` 时不读不写、不显示界面。出图带界面加 `--menu=quality|time|weather|view|help|closed`。
- 拖钟点时用很小的 `daylight.flow` 调 `set_hour`，反射探头才会一个一个拍；松手后 `reflections.weather_changed(false)`。
- 字体：`assets/fonts/`，Noto Sans CJK SC 子集（GB2312 + 拉丁 + 假名），SIL OFL 1.1，见 `LICENSE.txt`。界面里用了子集外的字会缺字。
- 不装整条街的小测试：`tools/ui_test.tscn`。功能测试 `godot --headless --path . res://tools/ui_test.tscn -- --test`；出图参数见 `tools/ui_test.gd` 开头。
