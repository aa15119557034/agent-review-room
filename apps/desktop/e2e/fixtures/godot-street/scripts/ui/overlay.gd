extends Control
## 左上角的小浮层：帧数、每帧毫秒、1% 低帧。一直在记，打开“显示帧数”才画。F3 的详细浮层是另一个插件。

const UiSkin := preload("skin.gd")
const KEEP := 600

var skin: UiSkin
var fps := 0.0
var ms := 0.0
var low := 0.0
var _times := PackedFloat32Array()
var _last := 0
var _since := 0.0
var _next := 0


func _init(the_skin: UiSkin) -> void:
	skin = the_skin
	mouse_filter = Control.MOUSE_FILTER_IGNORE


func _process(_delta: float) -> void:
	var now := Time.get_ticks_usec()
	if _last > 0:
		var t := (now - _last) / 1000.0
		if _times.size() < KEEP:
			_times.append(t)
		else:
			_times[_next] = t
			_next = (_next + 1) % KEEP
		_since += t
	_last = now
	if _since >= 250.0 or fps == 0.0 and _times.size() > 2:
		_since = 0.0
		var recent := 0.0
		var n := mini(_times.size(), 30)
		for i in n:
			recent += _times[posmod((_next if _times.size() == KEEP else _times.size()) - 1 - i, _times.size())]
		ms = recent / maxi(n, 1)
		fps = 1000.0 / maxf(ms, 0.001)
		var sorted := _times.duplicate()
		sorted.sort()
		low = 1000.0 / maxf(sorted[int((sorted.size() - 1) * 0.99)], 0.001)
		queue_redraw()


func _draw() -> void:
	var text := "%.0f 帧    %.1f 毫秒    1%% 低帧 %.0f" % [fps, ms, low]
	var font := skin.regular
	var s := skin.font_size(13)
	var w := font.get_string_size(text, HORIZONTAL_ALIGNMENT_LEFT, -1, s).x
	var r := Rect2(skin.px(16), skin.px(16), ceilf(w) + skin.px(28), skin.px(32))
	UiSkin.box(self, r, Color(0.08, 0.11, 0.19, 0.55), r.size.y, 1.0, Color(1, 1, 1, 0.35))
	draw_string(font, Vector2(r.position.x + skin.px(14), roundf(r.position.y + (r.size.y - font.get_height(s)) * 0.5 + font.get_ascent(s))), text, HORIZONTAL_ALIGNMENT_LEFT, -1, s, Color.WHITE)
