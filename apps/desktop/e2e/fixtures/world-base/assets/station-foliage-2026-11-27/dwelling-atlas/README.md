# 站区住宅图集

`bake.py` 从几何图形和调色板生成 `src/home-atlas.png`，不读取原作者的图片或模型。PNG 随检出提供，运行场景无需 Python。

## 重建与检查

在 `apps/desktop/e2e/fixtures/world-base` 下运行。生成器使用 CPU，本版验证环境为 Python 3.12.10、NumPy 2.5.2、Pillow 12.3.0。第一条命令重新生成 PNG，第二条仅在内存中生成并逐像素比较，发现差异时退出码为非零。

```sh
python assets/station-foliage-2026-11-27/dwelling-atlas/bake.py
python assets/station-foliage-2026-11-27/dwelling-atlas/bake.py --check
```

## 图集和遮蔽

图集为 1024 × 1024 的 sRGB 图片，每格 256 × 256，按从左到右、从上到下编号。

| 格号 | 内容 |
| --- | --- |
| 0–7 | 八种室内背景，包括厨柜、餐桌和挂画、书架，搭配窗帘、百叶或盆栽 |
| 8–11 | 竖纹玻璃、障子、百叶、横档磨砂玻璃 |
| 12–15 | 遮阳布、竖格木条、帘片、阳台饰面 |

每个像素用 192 个余弦加权半球方向计算窗洞可见度，按洞口尺寸、退深和中梃遮挡分三组烘焙。结果直接写入颜色。檐口、窗台、遮阳棚、阳台和外挂机下方的接触遮蔽由 `src/home-fittings.js` 在建模时按实际挑深和宽度写入顶点透明度，复用街区接地阴影批次。

## 运行接入

站区在 `src/station.js` 的住宅构建步骤加载图片。`upstream/sakuragaoka/src/world/houses/tex.js` 将前 11 格采样到原住宅图集的窗洞位置，后 5 格装入尾部空行。原图集尺寸和既有 UV 坐标不变。若增加原图集的物件，需保留尾部至少 96 像素的可用高度。

`house.js` 和 `apartment.js` 记录未落闸的窗、实体阳台栏板、檐口和后墙设备预留区。大窗直接加深原有窗框和窗台，避开窄窗格栅的滑轨。`src/city-lanes.js` 在原建筑合批后生成附属构件，不改变原住宅布局的随机数序列。复拍时可用 `new-3` 看公寓立面、`new-4` 看独栋阳台、`blind-2` 看向阳后墙，另用 `ground-01` 检查近身过道和商铺背面的上层雨遮，并查看元数据中 `decals` 是否仍为 `baked`。
