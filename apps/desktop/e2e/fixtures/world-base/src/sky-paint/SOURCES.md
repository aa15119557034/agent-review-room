# 天空底稿来源

五张 JPG 由 `scripts/bake-sky-paint.py` 从 [Poly Haven](https://polyhaven.com/hdris) 的天空照片画成。照片许可都是 [CC0](https://polyhaven.com/license)，不要求署名，这里照记。只取云形和明暗，不含原照片颜色；原始 HDR 不进仓库，脚本会自己下载（约 300 MB）。

| 照片 | 作者 | 用在 |
|---|---|---|
| [kloofendal_48d_partly_cloudy_puresky](https://polyhaven.com/a/kloofendal_48d_partly_cloudy_puresky) | Greg Zaal、Jarod Guest | clear、breeze、storm 的积云 |
| [sunflowers_puresky](https://polyhaven.com/a/sunflowers_puresky) | Sergej Majboroda、Jarod Guest | breeze 的小云 |
| [rocky_ridge_puresky](https://polyhaven.com/a/rocky_ridge_puresky) | Greg Zaal、Jarod Guest | breeze 的卷云 |
| [overcast_soil_puresky](https://polyhaven.com/a/overcast_soil_puresky) | Sergej Majboroda、Jarod Guest | overcast、storm 的云层 |
| [mud_road_puresky](https://polyhaven.com/a/mud_road_puresky) | Sergey Rudavin、Jarod Guest | rain（雾、尘、雪也用它） |

通道：R 明暗，G 不透明度，B 厚薄。横向是方位角，纵向是仰角的平方根，第一行是天顶。
