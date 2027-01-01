extends RefCounted
## 玻璃里面的控件：弹簧、分段选择、开关、滑块、胶囊按钮、分组。都自己画，鼠标和键盘都能用。

const UiSkin := preload("skin.gd")


## 阻尼弹簧。seconds 越短越快，bounce 是回弹（和网页版 spring() 同一套数）
class Spring:
	var x := 0.0
	var v := 0.0
	var to := 0.0
	var _w: float
	var _z: float

	func _init(seconds := 0.5, bounce := 0.3, start := 0.0) -> void:
		_w = TAU * 1.25 / seconds
		_z = 1.0 - bounce
		x = start
		to = start

	func snap(value: float) -> void:
		x = value
		to = value
		v = 0.0

	## 走一步；返回还在不在动
	func step(dt: float) -> bool:
		if absf(x - to) < 0.0005 and absf(v) < 0.005:
			x = to
			v = 0.0
			return false
		var left := minf(dt, 0.05)
		while left > 0.0:
			var h := minf(left, 1.0 / 240.0)
			v += (-_w * _w * (x - to) - 2.0 * _z * _w * v) * h
			x += v * h
			left -= h
		return true


class Base extends Control:
	var skin: UiSkin

	func _init(the_skin: UiSkin) -> void:
		skin = the_skin
		focus_mode = Control.FOCUS_ALL
		size_flags_vertical = Control.SIZE_SHRINK_CENTER
		focus_entered.connect(queue_redraw)
		focus_exited.connect(queue_redraw)
		set_process(false)

	func wake() -> void:
		set_process(true)
		queue_redraw()


class Segmented extends Base:
	signal picked(value: Variant)
	var choices: Array
	var value: Variant = null
	var _widths: Array[float] = []
	var _x := Spring.new(0.5, 0.3)
	var _w := Spring.new(0.5, 0.3)
	var _grab := Spring.new(0.45, 0.3)
	var _drag := false
	var _before: Variant
	var _placed := false

	func _init(the_skin: UiSkin, list: Array, stretch := false) -> void:
		super(the_skin)
		choices = list
		var narrow := list.size() >= 4
		var total := skin.px(6)
		for c: Array in list:
			var text := skin.bold.get_string_size(c[1], HORIZONTAL_ALIGNMENT_LEFT, -1, skin.font_size(14)).x
			var w := ceilf(maxf(skin.px(50 if narrow else 58), text + skin.px(18 if narrow else 24)))
			_widths.append(w)
			total += w
		custom_minimum_size = Vector2(total, skin.px(38))
		if stretch:
			size_flags_horizontal = Control.SIZE_EXPAND_FILL
		resized.connect(func(): _aim(false))

	func index() -> int:
		for i in choices.size():
			if typeof(choices[i][0]) == typeof(value) and choices[i][0] == value:
				return i
		return -1

	func segment(i: int) -> Rect2:
		var spare := (size.x - custom_minimum_size.x) / choices.size()
		var x := skin.px(3)
		for k in i:
			x += _widths[k] + spare
		return Rect2(x, skin.px(3), _widths[i] + spare, size.y - skin.px(6))

	## 设值但不发信号。animate 为假时滑块直接到位
	func show_value(v: Variant, animate := true) -> void:
		value = v
		_aim(animate)

	func _aim(animate: bool) -> void:
		var i := index()
		if i >= 0 and size.x > 0.0:
			var r := segment(i)
			_x.to = r.position.x
			_w.to = r.size.x
			if not animate or not _placed:
				_x.snap(r.position.x)
				_w.snap(r.size.x)
			_placed = true
		else:
			_placed = false
		wake()

	func _pick(i: int) -> void:
		var v: Variant = choices[clampi(i, 0, choices.size() - 1)][0]
		if index() != clampi(i, 0, choices.size() - 1):
			show_value(v)
			picked.emit(v)

	func _at(x: float) -> int:
		for i in choices.size():
			if x < segment(i).end.x:
				return i
		return choices.size() - 1

	func _gui_input(e: InputEvent) -> void:
		if e is InputEventMouseButton and e.button_index == MOUSE_BUTTON_LEFT:
			if e.pressed:
				grab_focus()
				_drag = true
				_before = value
				_grab.to = 1.0
				show_value(choices[_at(e.position.x)][0])
			elif _drag: # 拖着走只动滑块，松手才算数
				_drag = false
				_grab.to = 0.0
				wake()
				if typeof(value) != typeof(_before) or value != _before:
					picked.emit(value)
			accept_event()
		elif e is InputEventMouseMotion and _drag:
			show_value(choices[_at(e.position.x)][0])
		elif e.is_action_pressed("ui_left", true) or e.is_action_pressed("ui_right", true):
			var step := 1 if e.is_action_pressed("ui_right", true) else -1
			var i := index()
			_pick(i + step if i >= 0 else (0 if step > 0 else choices.size() - 1))
			accept_event()

	func _process(delta: float) -> void:
		var a := _x.step(delta)
		var b := _w.step(delta)
		var c := _grab.step(delta)
		queue_redraw()
		set_process(a or b or c)

	func _draw() -> void:
		var r := Rect2(Vector2.ZERO, size)
		UiSkin.box(self, r, skin.c("well"), size.y)
		var i := index()
		var g := clampf(_grab.x, 0.0, 1.3)
		if i >= 0:
			var t := Rect2(_x.x, skin.px(3), _w.x, size.y - skin.px(6))
			t = t.grow_individual(t.size.x * 0.06 * g, t.size.y * 0.12 * g, t.size.x * 0.06 * g, t.size.y * 0.12 * g)
			var fill := skin.c("thumb")
			fill.a *= 1.0 - 0.65 * minf(g, 1.0)
			UiSkin.box(self, t, fill, t.size.y, 0.0, Color.TRANSPARENT, skin.px(5) * (1.0 - 0.5 * skin.dark), Color(0.04, 0.08, 0.18, 0.16))
			if g > 0.05: # 按住时变成一滴玻璃：只剩一圈高光
				UiSkin.box(self, t, Color.TRANSPARENT, t.size.y, maxf(1.0, skin.px(1.5)), Color(1, 1, 1, 0.9 * minf(g, 1.0)))
		for k in choices.size():
			var s := segment(k)
			var font := skin.bold if k == i else skin.regular
			var fs := skin.font_size(14)
			var y := roundf(s.position.y + (s.size.y - font.get_height(fs)) * 0.5 + font.get_ascent(fs))
			draw_string(font, Vector2(roundf(s.position.x), y), choices[k][1], HORIZONTAL_ALIGNMENT_CENTER, s.size.x, fs, skin.c("ink"))
		skin.focus_ring(self, r, size.y * 0.5)


class Switch extends Base:
	signal toggled_by_user(on: bool)
	var on := false
	var _t := Spring.new(0.5, 0.3)
	var _grab := Spring.new(0.45, 0.3)

	func _init(the_skin: UiSkin) -> void:
		super(the_skin)
		custom_minimum_size = Vector2(skin.px(64), skin.px(30))

	func show_value(v: bool, animate := true) -> void:
		on = v
		_t.to = 1.0 if v else 0.0
		if not animate:
			_t.snap(_t.to)
		wake()

	func _flip() -> void:
		show_value(not on)
		toggled_by_user.emit(on)

	func _gui_input(e: InputEvent) -> void:
		if e is InputEventMouseButton and e.button_index == MOUSE_BUTTON_LEFT:
			if e.pressed:
				grab_focus()
				_grab.to = 1.0
			else:
				_grab.to = 0.0
				if Rect2(Vector2.ZERO, size).has_point(e.position):
					_flip()
			wake()
			accept_event()
		elif e.is_action_pressed("ui_accept"):
			_flip()
			accept_event()

	func _process(delta: float) -> void:
		var a := _t.step(delta)
		var b := _grab.step(delta)
		queue_redraw()
		set_process(a or b)

	func _draw() -> void:
		var r := Rect2(Vector2.ZERO, size)
		var t := _t.x
		UiSkin.box(self, r, skin.c("well").lerp(skin.c("green"), clampf(t, 0.0, 1.0)), size.y)
		var knob := Rect2(skin.px(3) + t * (size.x - skin.px(6) - skin.px(38)), skin.px(3), skin.px(38), size.y - skin.px(6))
		var g := clampf(_grab.x, 0.0, 1.3)
		knob = knob.grow_individual(knob.size.x * 0.16 * g, knob.size.y * 0.2 * g, knob.size.x * 0.16 * g, knob.size.y * 0.2 * g)
		UiSkin.box(self, knob, Color(1, 1, 1, 1.0 - 0.7 * minf(g, 1.0)), knob.size.y, maxf(1.0, skin.px(1.5)) if g > 0.05 else 0.0, Color(1, 1, 1, 0.95), skin.px(4), Color(0.04, 0.08, 0.18, 0.22))
		skin.focus_ring(self, r, size.y * 0.5)


class Slide extends Base:
	signal changing(value: float)  ## 拖着或按着方向键时
	signal committed(value: float) ## 松手
	var lo := 0.0
	var hi := 1.0
	var step_by := 0.01
	var key_step := 0.05
	var value := 0.0
	var drag := false
	var _grab := Spring.new(0.45, 0.3)

	func _init(the_skin: UiSkin, from: float, to: float, snap: float, by_key: float) -> void:
		super(the_skin)
		lo = from
		hi = to
		step_by = snap
		key_step = by_key
		custom_minimum_size = Vector2(skin.px(200), skin.px(34))
		size_flags_horizontal = Control.SIZE_EXPAND_FILL

	func show_value(v: float) -> void:
		value = clampf(v, lo, hi)
		queue_redraw()

	func thumb_x(v: float) -> float:
		return skin.px(19) + (size.x - skin.px(38)) * (v - lo) / (hi - lo)

	func _set_from(x: float) -> void:
		var v := lo + (hi - lo) * clampf((x - skin.px(19)) / maxf(1.0, size.x - skin.px(38)), 0.0, 1.0)
		v = clampf(snappedf(v, step_by), lo, hi)
		if v != value:
			show_value(v)
			changing.emit(v)

	func _gui_input(e: InputEvent) -> void:
		if e is InputEventMouseButton and e.button_index == MOUSE_BUTTON_LEFT:
			if e.pressed:
				grab_focus()
				drag = true
				_grab.to = 1.0
				_set_from(e.position.x)
			elif drag:
				drag = false
				_grab.to = 0.0
				committed.emit(value)
			wake()
			accept_event()
		elif e is InputEventMouseMotion and drag:
			_set_from(e.position.x)
		elif e.is_action_pressed("ui_left", true) or e.is_action_pressed("ui_right", true):
			var v := clampf(snappedf(value + (key_step if e.is_action_pressed("ui_right", true) else -key_step), step_by), lo, hi)
			if v != value:
				show_value(v)
				changing.emit(v)
				committed.emit(v)
			accept_event()

	func _process(delta: float) -> void:
		var a := _grab.step(delta)
		queue_redraw()
		set_process(a)

	func _draw() -> void:
		var h := skin.px(6)
		var y := (size.y - h) * 0.5
		var x := thumb_x(value)
		UiSkin.box(self, Rect2(0, y, size.x, h), skin.c("well"), h)
		UiSkin.box(self, Rect2(0, y, x, h), skin.c("blue"), h)
		var g := clampf(_grab.x, 0.0, 1.3)
		var knob := Rect2(x - skin.px(19), (size.y - skin.px(24)) * 0.5, skin.px(38), skin.px(24))
		knob = knob.grow_individual(knob.size.x * 0.2 * g, knob.size.y * 0.2 * g, knob.size.x * 0.2 * g, knob.size.y * 0.2 * g)
		UiSkin.box(self, knob, Color(1, 1, 1, 1.0 - 0.75 * minf(g, 1.0)), knob.size.y, maxf(1.0, skin.px(1.5)) if g > 0.05 else 0.0, Color(1, 1, 1, 0.95), skin.px(4), Color(0.04, 0.08, 0.18, 0.25))
		skin.focus_ring(self, Rect2(Vector2.ZERO, size), size.y * 0.5)


## 按钮。look: capsule 胶囊（selected 时蓝底白字）、tab 侧栏页签、close 圆形叉、open 右上角入口
class Push extends Base:
	signal pressed
	var text := ""
	var look := "capsule"
	var icon := ""
	var tile := Color.WHITE
	var selected := false
	var _press := Spring.new(0.5, 0.3)
	var _touch := Vector2.ZERO
	var _hover := false
	var _down := false

	func _init(the_skin: UiSkin, label: String, kind := "capsule") -> void:
		super(the_skin)
		text = label
		look = kind
		var fs := skin.font_size(14)
		match look:
			"capsule":
				custom_minimum_size = Vector2(ceilf(skin.bold.get_string_size(text, HORIZONTAL_ALIGNMENT_LEFT, -1, fs).x) + skin.px(28), skin.px(36))
			"tab":
				custom_minimum_size = Vector2(skin.px(166), skin.px(46))
			"close":
				custom_minimum_size = Vector2(skin.px(40), skin.px(40))
		mouse_entered.connect(func():
			_hover = true
			queue_redraw())
		mouse_exited.connect(func():
			_hover = false
			queue_redraw())

	func select(v: bool) -> void:
		selected = v
		queue_redraw()

	func press() -> void:
		pressed.emit()

	func _gui_input(e: InputEvent) -> void:
		if e is InputEventMouseButton and e.button_index == MOUSE_BUTTON_LEFT:
			if e.pressed:
				_touch = e.position
				_down = true
				_press.to = 1.0
				if focus_mode != Control.FOCUS_NONE:
					grab_focus()
			else:
				_down = false
				_press.to = 0.0
				if Rect2(Vector2.ZERO, size).has_point(e.position):
					press()
			wake()
			accept_event()
		elif e.is_action_pressed("ui_accept"):
			_touch = size * 0.5
			_press.x = 1.0
			wake()
			press()
			accept_event()

	func _process(delta: float) -> void:
		var a := _press.step(delta)
		queue_redraw()
		set_process(a)

	func _draw() -> void:
		var grow := 0.03 * _press.x if look != "close" else 0.06 * _press.x
		var r := Rect2(Vector2.ZERO, size).grow_individual(size.x * grow * 0.5, size.y * grow, size.x * grow * 0.5, size.y * grow)
		var radius := r.size.y * 0.5
		var ink := skin.c("ink")
		var fs := skin.font_size(15 if look == "tab" else 14)
		var font := skin.bold if selected else skin.regular
		var y := roundf((size.y - font.get_height(fs)) * 0.5 + font.get_ascent(fs))
		match look:
			"capsule":
				var fill := skin.c("blue") if selected else skin.c("group")
				if _hover and not selected:
					fill = fill.lerp(Color(1, 1, 1, fill.a + 0.15), 0.3)
				UiSkin.box(self, r, fill, radius)
				draw_string(font, Vector2(0, y), text, HORIZONTAL_ALIGNMENT_CENTER, size.x, fs, Color.WHITE if selected else ink)
			"tab":
				if selected or _hover:
					var fill := skin.c("group")
					fill.a *= 1.6 if selected else 0.6
					UiSkin.box(self, r, fill, radius, 1.0 if selected else 0.0, Color(1, 1, 1, 0.45 - 0.3 * skin.dark))
				var d := skin.px(30)
				var at := Vector2(skin.px(9), roundf((size.y - d) * 0.5))
				UiSkin.box(self, Rect2(at, Vector2(d, d)), tile, skin.px(9))
				skin.icon(self, icon, at + Vector2.ONE * d * 0.18, d * 0.64, Color.WHITE)
				draw_string(font, Vector2(skin.px(50), y), text, HORIZONTAL_ALIGNMENT_LEFT, -1, fs, ink)
			"close":
				var fill := skin.c("group")
				fill.a = minf(1.0, fill.a * (2.2 if _hover else 1.5))
				UiSkin.box(self, r, fill, radius, 1.0, Color(1, 1, 1, 0.6 - 0.4 * skin.dark))
				var d := skin.px(18)
				skin.icon(self, "close", (size - Vector2(d, d)) * 0.5, d, ink, maxf(1.5, skin.px(2.2)))
			"open": # 底下的玻璃由 glass.gdshader 画，这里只画白色图标
				var d := size.y * 0.5 * (1.0 + 0.06 * _press.x)
				var at := (size - Vector2(d, d)) * 0.5
				skin.icon(self, "sliders", at + Vector2(0, 1), d, Color(0.04, 0.08, 0.18, 0.45))
				skin.icon(self, "sliders", at, d, Color.WHITE)
		if _down: # 手指下面亮一下
			draw_circle(_touch, size.y * 0.5, Color(1, 1, 1, 0.22), true, -1.0, true)
		skin.focus_ring(self, Rect2(Vector2.ZERO, size), size.y * 0.5)


## 圆角分组：一列行，行之间一条细线
class Group extends VBoxContainer:
	var skin: UiSkin
	var lines := true

	func _init(the_skin: UiSkin, with_lines := true) -> void:
		skin = the_skin
		lines = with_lines
		add_theme_constant_override("separation", 0)
		sort_children.connect(queue_redraw)

	func _draw() -> void:
		UiSkin.box(self, Rect2(Vector2.ZERO, size), skin.c("group"), skin.px(26))
		if not lines:
			return
		var first := true
		for n: Control in get_children():
			if not n.visible:
				continue
			if not first:
				draw_rect(Rect2(skin.px(18), roundf(n.position.y), size.x - skin.px(36), 1), skin.c("line"))
			first = false
