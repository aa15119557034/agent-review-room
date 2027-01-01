extends CanvasLayer
## 液态玻璃设置界面。全场只有一块采屏幕的玻璃（pane）：收起时是右上角的圆按钮，打开时“流”成右侧的卡片。
## 画质只经过 quality.apply()；钟点用 daylight.set_hour / flow；天气用 weather.set_preset()。

const UiSkin := preload("skin.gd")
const W := preload("widgets.gd")
const Store := preload("store.gd")
const Overlay := preload("overlay.gd")

const PAGES := [
	["quality", "画质", "spark", Color("5e5ce6")],
	["time", "时间", "clock", Color("ff9500")],
	["weather", "天气", "cloud", Color("32ade6")],
	["view", "界面", "window", Color("0a7aff")],
	["help", "操作", "keys", Color("8e8e93")],
]
const LATER := ["shadow", "clouds", "plants"] ## 换起来要重建东西的项：停手 0.3 秒再应用
const MARGIN := 60.0

var daylight: Node
var weather: Node
var quality: Node
var player: Node
var reflections: Node
var store: Store

var skin := UiSkin.new()
var is_open := false
var page := "quality"
var controls := {}          ## id → 控件（测试也从这里找）
var tabs := {}
var pending := {}
var dark_goal := 0.0
var force_dark := -1.0      ## 测试用：0 / 1 固定深浅
var _fade := ShaderMaterial.new()
var _t := W.Spring.new(0.62, 0.16)
var _later := 0.0
var _look_wait := 0.0
var _boot := 3
var _scrolled := 0
var _was_control := false
var _was_mouse := Input.MOUSE_MODE_VISIBLE
var _hour_want := -1.0
var _hour_wait := 0.0
var _text_wait := 0.0

var _root: Control
var _catcher: Control
var _overlay: Overlay
var _pane: Control
var _mat := ShaderMaterial.new()
var _clip: Control
var _card: Control
var _open_button: W.Push
var _close: W.Push
var _page_name: Label
var _scroll: ScrollContainer
var _pages := {}
var _load_line: Label
var _custom: Label
var _hour_label: Label
var _weather_label: Label
var _clear_label: Label
var _upscale_hint: Label
var _button_rect := Rect2()
var _card_rect := Rect2()


func setup(the_daylight: Node, the_weather: Node, the_quality: Node, the_player: Node, the_reflections: Node, the_store: Store) -> void:
	daylight = the_daylight
	weather = the_weather
	quality = the_quality
	player = the_player
	reflections = the_reflections
	store = the_store


func _ready() -> void:
	layer = 10
	_mat.shader = load("res://shaders/glass.gdshader")
	_fade.shader = load("res://shaders/ui_fade.gdshader")
	dark_goal = 1.0 if daylight.hour < 6.0 or daylight.hour > 18.5 else 0.0
	skin.dark = dark_goal
	quality.changed.connect(_quality_changed)
	weather.changed.connect(func(_n): _show_weather())
	get_viewport().size_changed.connect(func(): _build.call_deferred())
	_build()


# ---- 搭界面 ----

func _build() -> void:
	var view := get_viewport().get_visible_rect().size
	var focused := ""
	var owner_ := get_viewport().gui_get_focus_owner()
	for id: String in controls:
		if controls[id] == owner_:
			focused = id
	if _root:
		remove_child(_root)
		_root.queue_free()
	controls.clear()
	tabs.clear()
	_pages.clear()
	skin.s = clampf(minf(view.y / 900.0, view.x / 1600.0), 0.9, 1.6)
	skin.refresh_theme()
	var edge := clampf(view.x * 0.02, 12.0, 26.0 * skin.s)
	var d := skin.px(52)
	_button_rect = Rect2(roundf(view.x - edge - d), roundf(edge), d, d)
	var cw := roundf(minf(skin.px(740), view.x * 0.62))
	_card_rect = Rect2(roundf(view.x - edge - cw), roundf(edge), cw, roundf(view.y - 2.0 * edge))

	_root = Control.new()
	_root.theme = skin.theme
	_root.mouse_filter = Control.MOUSE_FILTER_IGNORE
	_root.size = view
	add_child(_root)
	_catcher = Control.new()
	_catcher.size = view
	_root.add_child(_catcher)
	_overlay = Overlay.new(skin)
	_overlay.size = view
	_overlay.visible = quality.values.fps
	_root.add_child(_overlay)
	var copy := BackBufferCopy.new()
	copy.copy_mode = BackBufferCopy.COPY_MODE_VIEWPORT
	_root.add_child(copy)
	_pane = Control.new()
	_pane.mouse_filter = Control.MOUSE_FILTER_IGNORE
	_pane.draw.connect(_draw_pane)
	_root.add_child(_pane)
	_clip = Control.new()
	_clip.clip_contents = true
	_clip.mouse_filter = Control.MOUSE_FILTER_IGNORE
	_root.add_child(_clip)
	_card = Control.new()
	_card.size = _card_rect.size
	_card.mouse_filter = Control.MOUSE_FILTER_PASS
	_clip.add_child(_card)
	_build_card()
	_open_button = W.Push.new(skin, "设置", "open")
	_open_button.position = _button_rect.position
	_open_button.size = _button_rect.size
	_open_button.focus_mode = Control.FOCUS_NONE
	_open_button.tooltip_text = "设置（Esc）"
	_open_button.pressed.connect(open)
	_root.add_child(_open_button)
	controls["open"] = _open_button
	_show_page(page, false)
	_sync(false)
	_place()
	if is_open:
		var c: Control = controls.get(focused, tabs[page])
		c.grab_focus.call_deferred()


func _label(text: String, kind := "", wrap := false) -> Label:
	var l := Label.new()
	l.text = text
	l.theme_type_variation = kind
	l.mouse_filter = Control.MOUSE_FILTER_IGNORE
	if wrap:
		l.autowrap_mode = TextServer.AUTOWRAP_ARBITRARY
		l.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	return l


func _margin(child: Control, left: float, top: float, right: float, bottom: float) -> MarginContainer:
	var m := MarginContainer.new()
	m.mouse_filter = Control.MOUSE_FILTER_PASS
	for pair: Array in [["margin_left", left], ["margin_top", top], ["margin_right", right], ["margin_bottom", bottom]]:
		m.add_theme_constant_override(pair[0], int(skin.px(pair[1])))
	m.add_child(child)
	return m


## 一行：左边名字和说明，右边控件。返回说明那个 Label
func _row(group: Control, title: String, hint: String, control: Control) -> Label:
	var line := HBoxContainer.new()
	line.mouse_filter = Control.MOUSE_FILTER_PASS
	line.add_theme_constant_override("separation", int(skin.px(12)))
	var words := VBoxContainer.new()
	words.mouse_filter = Control.MOUSE_FILTER_IGNORE
	words.add_theme_constant_override("separation", 0)
	words.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	words.size_flags_vertical = Control.SIZE_SHRINK_CENTER
	words.add_child(_label(title))
	var small := _label(hint, "Hint", true)
	small.visible = hint != ""
	words.add_child(small)
	line.add_child(words)
	if control:
		line.add_child(control)
	var m := _margin(line, 18, 8, 14, 8)
	m.custom_minimum_size.y = skin.px(54)
	group.add_child(m)
	return small


func _group(into: Control, lines := true) -> W.Group:
	var g := W.Group.new(skin, lines)
	into.add_child(g)
	return g


func _build_card() -> void:
	var size := _card_rect.size
	var title := _label("设置", "Title")
	title.position = Vector2(skin.px(28), skin.px(18))
	_card.add_child(title)
	var column := VBoxContainer.new()
	column.add_theme_constant_override("separation", int(skin.px(4)))
	column.position = Vector2(skin.px(14), skin.px(74))
	_card.add_child(column)
	for p: Array in PAGES:
		var b := W.Push.new(skin, p[1], "tab")
		b.icon = p[2]
		b.tile = p[3]
		b.pressed.connect(_show_page.bind(p[0]))
		column.add_child(b)
		tabs[p[0]] = b
		controls["tab_" + p[0]] = b
	var left := skin.px(14 + 166 + 16)
	_page_name = _label("", "Head")
	_page_name.position = Vector2(left + skin.px(8), skin.px(23))
	_card.add_child(_page_name)
	_scroll = ScrollContainer.new()
	_scroll.position = Vector2(left, skin.px(66))
	_scroll.size = Vector2(size.x - left - skin.px(12), size.y - skin.px(66) - skin.px(14))
	_scroll.horizontal_scroll_mode = ScrollContainer.SCROLL_MODE_DISABLED
	_scroll.vertical_scroll_mode = ScrollContainer.SCROLL_MODE_SHOW_NEVER
	_scroll.follow_focus = true
	_card.add_child(_scroll)
	var stack := VBoxContainer.new()
	stack.mouse_filter = Control.MOUSE_FILTER_PASS
	var pad := _margin(stack, 4, 4, 6, 10)
	pad.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	_scroll.add_child(pad)
	for p: Array in PAGES:
		var box := VBoxContainer.new()
		box.mouse_filter = Control.MOUSE_FILTER_PASS
		box.add_theme_constant_override("separation", int(skin.px(12)))
		stack.add_child(box)
		_pages[p[0]] = box
		call("_page_" + p[0], box)
	pad.material = _fade
	_use_parent_material(pad)
	_close = W.Push.new(skin, "关闭", "close")
	_close.position = Vector2(size.x - skin.px(56), skin.px(16))
	_close.size = _close.custom_minimum_size
	_close.tooltip_text = "关闭（Esc）"
	_close.pressed.connect(close)
	_card.add_child(_close)
	controls["close"] = _close


func _page_quality(into: Control) -> void:
	var ids := ["smooth", "normal", "high", "best"]
	var preset := W.Segmented.new(skin, ids.map(func(i): return [i, Quality.PRESET_LABELS[i]]))
	preset.picked.connect(_pick_preset)
	controls["preset"] = preset
	_custom = _row(_group(into), "画质档位", "%s：下面有单独改过的项" % Quality.PRESET_LABELS.custom, preset)
	_load_line = _label("正在读取帧数…", "Hint", true)
	into.add_child(_margin(_load_line, 18, 0, 14, 0))
	var list := _group(into)
	for o in Quality.OPTIONS:
		var hint: String = o.get("hint", "")
		if o.has("saves"):
			hint += ("；" if hint else "") + "调低主要省" + o.saves
		var c: Control
		if o.choices[0][0] is bool:
			var s := W.Switch.new(skin)
			s.toggled_by_user.connect(func(on): _change(o.id, on))
			c = s
		else:
			var s := W.Segmented.new(skin, o.choices)
			s.picked.connect(func(v): _change(o.id, v))
			c = s
		controls[o.id] = c
		var small := _row(list, o.label, hint, c)
		if o.id == "upscale":
			_upscale_hint = small


func _page_time(into: Control) -> void:
	var top := _group(into, false)
	_hour_label = _label("", "Big")
	top.add_child(_margin(_hour_label, 20, 8, 20, 0))
	var slider := W.Slide.new(skin, 0.0, 24.0, 0.05, 0.25)
	slider.changing.connect(func(h): _hour_want = h; _show_hour(h))
	slider.committed.connect(_commit_hour)
	controls["hour"] = slider
	top.add_child(_margin(slider, 16, 0, 16, 4))
	var chips := HBoxContainer.new()
	chips.add_theme_constant_override("separation", int(skin.px(8)))
	for pair: Array in [["清晨", 6.0], ["正午", 12.0], ["下午", 14.0], ["傍晚", 17.3], ["夜晚", 21.0]]:
		var b := W.Push.new(skin, pair[0])
		b.size_flags_horizontal = Control.SIZE_EXPAND_FILL
		b.pressed.connect(func(): slider.show_value(pair[1]); _commit_hour(pair[1]))
		controls["hour_%d" % int(pair[1])] = b
		chips.add_child(b)
	top.add_child(_margin(chips, 16, 4, 16, 16))
	var flow := W.Switch.new(skin)
	flow.toggled_by_user.connect(_set_flow)
	controls["flow"] = flow
	_row(_group(into), "时间流动", "20 分钟走完一天", flow)


func _page_weather(into: Control) -> void:
	var g := _group(into, false)
	_weather_label = _label("", "Head")
	g.add_child(_margin(_weather_label, 20, 14, 20, 10))
	var grid := GridContainer.new()
	grid.columns = 5
	grid.add_theme_constant_override("h_separation", int(skin.px(8)))
	grid.add_theme_constant_override("v_separation", int(skin.px(8)))
	for id: String in weather.PRESETS:
		var b := W.Push.new(skin, weather.PRESETS[id][0])
		b.size_flags_horizontal = Control.SIZE_EXPAND_FILL
		b.pressed.connect(_pick_weather.bind(id))
		controls["weather_" + id] = b
		grid.add_child(b)
	g.add_child(_margin(grid, 16, 0, 16, 16))
	into.add_child(_margin(_label("换天气要几秒钟渐变过去。雨、雪、雾、雷的画面还在调整。", "Hint", true), 18, 0, 14, 0))


func _page_view(into: Control) -> void:
	var g := _group(into)
	var off := W.Switch.new(skin)
	off.toggled_by_user.connect(func(on):
		store.glass_off = on
		_place()
		store.save_file())
	controls["glass_off"] = off
	_row(g, "关闭毛玻璃", "换成不透明底色，不再采样后面的画面", off)
	var line := HBoxContainer.new()
	line.add_theme_constant_override("separation", int(skin.px(10)))
	var slider := W.Slide.new(skin, 0.0, 100.0, 1.0, 5.0)
	slider.size_flags_horizontal = Control.SIZE_FILL
	slider.changing.connect(func(v):
		store.clear = v
		_clear_label.text = "%d%%" % v
		_place())
	slider.committed.connect(func(_v): store.save_file())
	controls["clear"] = slider
	line.add_child(slider)
	_clear_label = _label("", "Hint")
	_clear_label.custom_minimum_size.x = skin.px(40)
	_clear_label.horizontal_alignment = HORIZONTAL_ALIGNMENT_RIGHT
	line.add_child(_clear_label)
	_row(g, "通透度", "越高越透，越低字越清楚", line)


func _page_help(into: Control) -> void:
	var g := _group(into)
	for pair: Array in [["移动", "W  A  S  D"], ["跑", "Shift"], ["看四周", "鼠标"], ["打开 / 关闭设置", "Esc"], ["详细性能浮层", "F3"], ["在设置里选项目", "Tab  ↑ ↓"], ["改选项", "← →"], ["确认", "回车"]]:
		var back := _margin(_label(pair[1], "Hint"), 10, 4, 10, 4)
		back.size_flags_vertical = Control.SIZE_SHRINK_CENTER
		back.draw.connect(func(): UiSkin.box(back, Rect2(Vector2.ZERO, back.size), skin.c("key"), skin.px(9)))
		_row(g, pair[0], "", back)
	into.add_child(_margin(_label("界面字体：Noto Sans CJK（思源黑体）子集，SIL OFL 1.1 许可。", "Hint", true), 18, 0, 14, 0))


static func _use_parent_material(n: Node) -> void:
	for c in n.get_children():
		if c is CanvasItem:
			c.use_parent_material = true
		_use_parent_material(c)


# ---- 页面和同步 ----

func _show_page(id: String, animate := true) -> void:
	if not _pages.has(id):
		id = "quality"
	page = id
	for k: String in _pages:
		_pages[k].visible = k == id
		tabs[k].select(k == id)
	for p: Array in PAGES:
		if p[0] == id:
			_page_name.text = p[1]
	_scroll.scroll_vertical = 0
	if animate:
		_pages[id].modulate.a = 0.0
		create_tween().tween_property(_pages[id], "modulate:a", 1.0, 0.18)
		_sync(false)


## 现在界面上该显示的画质（还没应用的也算上）
func shown() -> Dictionary:
	return quality.values.merged(pending, true)


func _sync(animate := true) -> void:
	if not controls.has("preset"):
		return
	var v := shown()
	var preset := Quality.preset_of(v)
	controls.preset.show_value(preset if preset != "custom" else null, animate)
	_custom.visible = preset == "custom"
	for o in Quality.OPTIONS:
		controls[o.id].show_value(v[o.id], animate)
	_upscale_hint.text = "现在清晰度 100%，用不到放大" if v.clarity >= 1.0 else "清晰度低于 100% 时用哪种办法放大"
	controls.flow.show_value(daylight.flow != 0.0, animate)
	if not controls.hour.drag:
		controls.hour.show_value(daylight.hour)
		_show_hour(daylight.hour)
	controls.glass_off.show_value(store.glass_off, animate)
	controls.clear.show_value(store.clear)
	_clear_label.text = "%d%%" % store.clear
	_show_weather()


func _show_hour(h: float) -> void:
	var minutes := int(roundf(h * 60.0))
	_hour_label.text = "%02d:%02d" % [minutes / 60, minutes % 60]


func _show_weather() -> void:
	if not _weather_label:
		return
	_weather_label.text = "现在：" + str(weather.PRESETS[weather.preset][0])
	for id: String in weather.PRESETS:
		controls["weather_" + id].select(id == weather.preset)


# ---- 改设置 ----

func _change(id: String, v: Variant) -> void:
	if id in LATER:
		pending[id] = v
		_later = 0.3
		_sync()
	else:
		quality.apply({id: v})


func _pick_preset(id: String) -> void:
	var p := Quality.preset(id)
	for k: String in Quality.PERSONAL:
		p.erase(k)
	pending.clear()
	quality.apply(p)


func flush() -> void:
	if pending.is_empty():
		return
	var now := pending.duplicate()
	pending.clear()
	quality.apply(now)


func _quality_changed(values: Dictionary) -> void:
	store.quality = values.duplicate()
	store.save_file()
	if _overlay:
		_overlay.visible = values.fps
	_sync()


func _pick_weather(id: String) -> void:
	weather.set_preset(id, 6.0)
	store.weather = id
	store.save_file()
	_show_weather()


## 用很小的 flow 调 set_hour：天空按 0.5 秒一次换，反射探头一个一个拍，拖滑块才不会一下一下地卡
func _set_hour(h: float, final: bool) -> void:
	var was: float = daylight.flow
	daylight.flow = 1e-6
	if final:
		daylight.set("_sky_wait", 0.0)
	daylight.set_hour(minf(h, 23.999))
	daylight.flow = was
	if final and reflections and reflections.has_method("weather_changed"):
		reflections.weather_changed(false)


func _commit_hour(h: float) -> void:
	_hour_want = -1.0
	_set_hour(h, true)
	_show_hour(h)
	store.hour = h
	store.save_file()


func _set_flow(on: bool) -> void:
	daylight.flow = Store.FLOW if on else 0.0
	store.flow = on
	store.hour = daylight.hour
	store.save_file()


# ---- 开关 ----

func open(animate := true) -> void:
	if is_open:
		return
	is_open = true
	_was_mouse = Input.mouse_mode
	Input.mouse_mode = Input.MOUSE_MODE_VISIBLE
	if player:
		_was_control = player.control
		player.control = false
	_t.to = 1.0
	if not animate:
		_t.snap(1.0)
	_look_wait = 0.0
	_sync(false)
	_place()
	tabs[page].grab_focus()


func close() -> void:
	if not is_open:
		return
	flush()
	is_open = false
	_t.to = 0.0
	var f := get_viewport().gui_get_focus_owner()
	if f:
		f.release_focus()
	if player:
		player.control = _was_control
	Input.mouse_mode = Input.MOUSE_MODE_CAPTURED if _was_control else _was_mouse
	if daylight.flow != 0.0:
		store.hour = daylight.hour
	store.save_file()
	_place()


func _input(e: InputEvent) -> void:
	if e is InputEventMouseButton and e.pressed:
		skin.keys = false
		_redraw()
	if not (e is InputEventKey and e.pressed):
		return
	if not skin.keys:
		skin.keys = true
		_redraw()
	if e.keycode == KEY_ESCAPE:
		if not e.echo:
			if is_open:
				close()
			else:
				open()
		get_viewport().set_input_as_handled()
	elif is_open and get_viewport().gui_get_focus_owner() == null and e.keycode in [KEY_TAB, KEY_UP, KEY_DOWN, KEY_LEFT, KEY_RIGHT]:
		tabs[page].grab_focus()
		get_viewport().set_input_as_handled()


func _notification(what: int) -> void:
	if what == NOTIFICATION_WM_CLOSE_REQUEST and is_open:
		close()


# ---- 每帧 ----

func _process(delta: float) -> void:
	if _boot > 0:
		_boot -= 1
		if _boot == 0 and store.menu_page != "" and store.menu_page != "closed":
			page = store.menu_page
			_show_page(page, false)
			open(false)
	var moving := _t.step(delta)
	var redo := moving
	if is_open and _scroll.scroll_vertical != _scrolled:
		_scrolled = _scroll.scroll_vertical
		redo = true
	if force_dark >= 0.0:
		dark_goal = force_dark
	if not is_equal_approx(skin.dark, dark_goal):
		skin.dark = move_toward(skin.dark, dark_goal, delta * 3.3 if force_dark < 0.0 else 1.0)
		skin.refresh_theme()
		_redraw()
		redo = true
	if redo:
		_place()
	if _later > 0.0:
		_later -= delta
		if _later <= 0.0:
			flush()
	_hour_wait -= delta
	if _hour_want >= 0.0 and _hour_wait <= 0.0:
		_set_hour(_hour_want, false)
		_hour_want = -1.0
		_hour_wait = 0.1
	if not is_open:
		return
	if Input.mouse_mode == Input.MOUSE_MODE_CAPTURED: # --menu 出图时 main 后面才抓鼠标
		Input.mouse_mode = Input.MOUSE_MODE_VISIBLE
	_look_wait -= delta
	if _look_wait <= 0.0:
		_look_wait = 3.0
		_look_at_scene()
	_text_wait -= delta
	if _text_wait <= 0.0:
		_text_wait = 0.5
		if daylight.flow != 0.0 and not controls.hour.drag:
			controls.hour.show_value(daylight.hour)
			_show_hour(daylight.hour)
		var gpu := RenderingServer.viewport_get_measured_render_time_gpu(get_viewport().get_viewport_rid())
		if _overlay.fps > 0.0:
			_load_line.text = "%s 帧 · 每帧 %.1f 毫秒 · 显卡 %s" % [("%.1f" if _overlay.fps < 10.0 else "%.0f") % _overlay.fps, _overlay.ms, "%.1f 毫秒" % gpu if gpu > 0.0 else "读不到"]


func _redraw() -> void:
	if _root:
		_root.propagate_call("queue_redraw")


## 卡片左边露出来的画面有多亮，决定浅色还是深色玻璃。异步读回，不卡这一帧
func _look_at_scene() -> void:
	var rd := RenderingServer.get_rendering_device()
	if rd == null or DisplayServer.get_name() == "headless":
		return
	var texture := RenderingServer.texture_get_rd_texture(get_viewport().get_texture().get_rid())
	if texture.is_valid():
		var view := get_viewport().get_texture().get_size()
		rd.texture_get_data_async(texture, 0, _judge.bind(Vector2i(view), int(_card_rect.position.x - skin.px(50))))


func _judge(bytes: PackedByteArray, view: Vector2i, until: int) -> void:
	if bytes.size() != view.x * view.y * 4 or until < 16:
		return
	var sum := 0.0
	for j in 24:
		for i in 24:
			var at := (int((j + 0.5) / 24.0 * view.y) * view.x + int((i + 0.5) / 24.0 * until)) * 4
			sum += 0.2126 * bytes[at] + 0.7152 * bytes[at + 1] + 0.0722 * bytes[at + 2]
	var light := sum / 576.0
	# 两条线中间留一段，黄昏时不来回跳
	if light < 86.0:
		dark_goal = 1.0
	elif light > 104.0:
		dark_goal = 0.0


## 按弹簧的位置摆好玻璃和内容
func _place() -> void:
	if not _pane:
		return
	var t := _t.x
	var r := Rect2(_button_rect.position.lerp(_card_rect.position, t), _button_rect.size.lerp(_card_rect.size, t))
	if not is_open and t < 0.01 and _t.to == 0.0:
		r = _button_rect
	r = Rect2(r.position.round(), r.size.round().max(_button_rect.size * 0.9))
	var m := skin.px(MARGIN)
	_pane.position = r.position - Vector2(m, m)
	_pane.size = r.size + Vector2(m, m) * 2.0
	_clip.position = r.position
	_clip.size = r.size
	_card.position = _card_rect.position - r.position
	var top := _card_rect.position.y + _scroll.position.y
	_fade.set_shader_parameter("top", top - (skin.px(22) if _scroll.scroll_vertical == 0 else 0.0))
	_fade.set_shader_parameter("bottom", top + _scroll.size.y)
	_fade.set_shader_parameter("soft", skin.px(22))
	var k := clampf(t, 0.0, 1.0)
	_card.modulate.a = smoothstep(0.82, 1.0, t)
	_clip.visible = t > 0.6
	_catcher.mouse_filter = Control.MOUSE_FILTER_STOP if is_open else Control.MOUSE_FILTER_IGNORE
	_open_button.visible = not is_open and t < 0.25
	_open_button.modulate.a = 1.0 - clampf(t * 4.0, 0.0, 1.0)

	var radius := lerpf(_button_rect.size.y * 0.5, skin.px(38), smoothstep(0.0, 0.6, k))
	_pane.set_meta("radius", radius)
	_pane.set_meta("open", k)
	if store.glass_off:
		_pane.material = null
	else:
		var clear := store.clear / 100.0
		var card := Color8(244, 247, 252).lerp(Color8(24, 28, 38), skin.dark)
		card.a = lerpf(0.8, 0.84, skin.dark) - 0.55 * clear
		var button := Color8(20, 28, 48, int((0.46 - 0.3 * clear) * 255.0))
		var tint := button.lerp(card, smoothstep(0.0, 0.5, k))
		_mat.set_shader_parameter("area", _pane.size)
		_mat.set_shader_parameter("glass", Vector4(m, m, r.size.x, r.size.y))
		_mat.set_shader_parameter("radius", radius)
		_mat.set_shader_parameter("rim", skin.px(lerpf(24, 30, k)))
		_mat.set_shader_parameter("depth", skin.px(lerpf(26, 46, k)))
		_mat.set_shader_parameter("sigma", lerpf(5.0 - 4.0 * clear, 20.0 - 12.0 * clear, k) * skin.s)
		_mat.set_shader_parameter("tint", Vector4(tint.r, tint.g, tint.b, tint.a))
		_mat.set_shader_parameter("dark", skin.dark)
		_mat.set_shader_parameter("unit", skin.s)
		_pane.material = _mat
	_pane.queue_redraw()


func _draw_pane() -> void:
	if _pane.material:
		_pane.draw_rect(Rect2(Vector2.ZERO, _pane.size), Color.WHITE)
		return
	var m := skin.px(MARGIN)
	var k: float = _pane.get_meta("open", 0.0)
	var card := Color("eef1f6f0").lerp(Color("1f232df2"), skin.dark)
	var fill := Color("1c2437b8").lerp(card, smoothstep(0.0, 0.5, k))
	UiSkin.box(_pane, Rect2(Vector2(m, m), _pane.size - Vector2(m, m) * 2.0), fill, _pane.get_meta("radius", 20.0), 1.0, Color(1, 1, 1, 0.6 - 0.4 * skin.dark), skin.px(22), Color(0.04, 0.08, 0.18, 0.24))
