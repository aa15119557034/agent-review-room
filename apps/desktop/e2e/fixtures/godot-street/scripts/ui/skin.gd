extends RefCounted
## 界面的共用外观：尺寸系数、深浅两套颜色、字体。控件都从这里取，深浅切换只改这里再重画。

## [浅色, 深色]，数值同网页版 style.css
const COLORS := {
	"ink": [Color("0d0f14"), Color("ffffff")],
	"ink2": [Color("1a1f2ccc"), Color("ebeef8bf")],
	"group": [Color("ffffff5c"), Color("ffffff17")],
	"line": [Color("1a1f2c1f"), Color("ffffff1f")],
	"well": [Color("56607429"), Color("a9b3c93d")],
	"thumb": [Color("ffffff"), Color("a8b0c28c")],
	"key": [Color("ffffffb8"), Color("ffffff33")],
	"blue": [Color("0a7aff"), Color("2a93ff")],
	"green": [Color("34c759"), Color("30d158")],
}

var s := 1.0          ## 尺寸系数，跟着窗口高度走
var dark := 0.0       ## 0 浅色 … 1 深色（过渡时在中间）
var keys := false     ## 最后一次操作是不是键盘：是才画焦点框
var theme := Theme.new()
var regular: Font
var bold: Font


func _init() -> void:
	regular = _font("res://assets/fonts/NotoSansSC-Regular-sub.otf")
	bold = _font("res://assets/fonts/NotoSansSC-Bold-sub.otf")


static func _font(path: String) -> Font:
	if ResourceLoader.exists(path):
		return load(path)
	var f := FontFile.new() # 还没导入过工程时直接读文件
	f.load_dynamic_font(path)
	return f


func c(id: String) -> Color:
	return (COLORS[id][0] as Color).lerp(COLORS[id][1], dark)


func px(v: float) -> float:
	return roundf(v * s)


func font_size(v: float) -> int:
	return int(roundf(v * s))


func refresh_theme() -> void:
	theme.default_font = regular
	theme.default_font_size = font_size(15)
	theme.set_color("font_color", "Label", c("ink"))
	for pair: Array in [["Hint", 12, "ink2", regular], ["Title", 24, "ink", bold], ["Head", 17, "ink", bold], ["Section", 13, "ink2", bold], ["Big", 40, "ink", regular]]:
		theme.set_type_variation(pair[0], "Label")
		theme.set_color("font_color", pair[0], c(pair[2]))
		theme.set_font_size("font_size", pair[0], font_size(pair[1]))
		theme.set_font("font", pair[0], pair[3])


## 圆角矩形（带抗锯齿），radius 超过一半就是胶囊
static func box(ci: CanvasItem, r: Rect2, color: Color, radius: float, border := 0.0, border_color := Color.TRANSPARENT, shadow := 0.0, shadow_color := Color(0.04, 0.08, 0.18, 0.22)) -> void:
	var b := StyleBoxFlat.new()
	b.bg_color = color
	b.set_corner_radius_all(int(minf(radius, minf(r.size.x, r.size.y) * 0.5)))
	b.corner_detail = 12
	b.anti_aliasing_size = 0.8
	if border > 0.0:
		b.set_border_width_all(int(border))
		b.border_color = border_color
	if shadow > 0.0:
		b.shadow_size = int(shadow)
		b.shadow_color = shadow_color
		b.shadow_offset = Vector2(0, shadow * 0.4)
	ci.draw_style_box(b, r)


## 键盘焦点框：蓝色 3px，离控件 2px
func focus_ring(ci: Control, r: Rect2, radius: float) -> void:
	if ci.has_focus() and keys:
		var g := r.grow(px(4))
		box(ci, g, Color.TRANSPARENT, radius + px(4), maxf(2.0, px(3)), c("blue"))


# ---- 自己画的图标：在边长 d 的方框里，线条风格 ----

func icon(ci: CanvasItem, id: String, at: Vector2, d: float, color: Color, width := 0.0) -> void:
	var w := width if width > 0.0 else d * 0.085
	var P := func(x: float, y: float) -> Vector2: return at + Vector2(x, y) * d
	var line := func(pts: Array) -> void:
		var v := PackedVector2Array()
		for p: Array in pts:
			v.append(P.call(p[0], p[1]))
		ci.draw_polyline(v, color, w, true)
	var ring := func(x: float, y: float, r: float, from := 0.0, to := TAU) -> void:
		ci.draw_arc(P.call(x, y), r * d, from, to, 32, color, w, true)
	match id:
		"close":
			line.call([[0.24, 0.24], [0.76, 0.76]])
			line.call([[0.76, 0.24], [0.24, 0.76]])
		"sliders": # 三根推子
			for row: Array in [[0.22, 0.64], [0.5, 0.34], [0.78, 0.58]]:
				line.call([[0.08, row[0]], [row[1] - 0.11, row[0]]])
				line.call([[row[1] + 0.11, row[0]], [0.92, row[0]]])
				ring.call(row[1], row[0], 0.11)
		"spark": # 画质：大小两颗四角星
			line.call([[0.42, 0.08], [0.52, 0.40], [0.80, 0.52], [0.52, 0.64], [0.42, 0.94], [0.32, 0.64], [0.06, 0.52], [0.32, 0.40], [0.42, 0.08]])
			line.call([[0.78, 0.08], [0.78, 0.32]])
			line.call([[0.66, 0.20], [0.90, 0.20]])
		"clock":
			ring.call(0.5, 0.5, 0.40)
			line.call([[0.5, 0.27], [0.5, 0.52], [0.67, 0.61]])
		"cloud":
			ring.call(0.31, 0.62, 0.18, PI * 0.5, PI * 1.5)
			ring.call(0.48, 0.48, 0.22, PI * 1.03, PI * 1.86)
			ring.call(0.70, 0.62, 0.18, PI * 1.45, PI * 2.5)
			line.call([[0.31, 0.80], [0.70, 0.80]])
		"window": # 界面：一扇窗
			line.call([[0.14, 0.16], [0.86, 0.16], [0.86, 0.84], [0.14, 0.84], [0.14, 0.16]])
			line.call([[0.14, 0.36], [0.86, 0.36]])
			line.call([[0.58, 0.36], [0.58, 0.84]])
		"keys": # 操作：键盘
			line.call([[0.08, 0.24], [0.92, 0.24], [0.92, 0.76], [0.08, 0.76], [0.08, 0.24]])
			for x: float in [0.26, 0.42, 0.58, 0.74]:
				ci.draw_circle(P.call(x, 0.42), w * 0.6, color)
			line.call([[0.30, 0.60], [0.70, 0.60]])
