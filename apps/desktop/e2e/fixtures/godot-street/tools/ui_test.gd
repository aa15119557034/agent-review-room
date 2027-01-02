extends Node
## 设置界面的小测试场景：一张街景截图垫底，真的菜单和 quality.gd，钟点和天气用假的。不装整条街。
##   出图：godot --path . --fixed-fps 30 res://tools/ui_test.tscn -- --bg=<png> --hour=14 --page=quality --out=/tmp/a.png
##         --shots=3,6,9  打开动画的第几帧各存一张  --glass=off  --clear=100  --scroll=600  --focus=clarity  --frames=40
##   功能测试：godot --headless --path . res://tools/ui_test.tscn -- --test

const Store := preload("res://scripts/ui/store.gd")
const PATH := "user://ui_test.cfg"


class FakeDaylight extends Daylight:
	func set_hour(h: float) -> void:
		hour = fposmod(h, 24.0)
		hour_changed.emit(hour)

	func set_cloud_size(_width: int) -> void:
		pass


class FakeWeather extends Weather:
	func set_preset(id: String, _seconds := 6.0) -> void:
		preset = id
		changed.emit(id)

	func _process(_delta: float) -> void:
		pass


class FakePlayer extends Node:
	var control := true


var args := {}
var daylight := FakeDaylight.new()
var weather := FakeWeather.new()
var quality := Quality.new()
var player := FakePlayer.new()
var reflections := Reflections.new()
var menu: CanvasLayer
var store: Store
var failures := 0
var checks := 0


func _ready() -> void:
	for a in OS.get_cmdline_user_args():
		var kv := a.trim_prefix("--").split("=", true, 1)
		args[kv[0]] = kv[1] if kv.size() > 1 else "1"
	var wh: PackedStringArray = args.get("size", "1600x900" if args.has("test") else "1280x720").split("x")
	get_window().size = Vector2i(int(wh[0]), int(wh[1]))
	var under := CanvasLayer.new()
	under.layer = -200
	add_child(under)
	var picture := TextureRect.new()
	if args.has("bg"):
		picture.texture = ImageTexture.create_from_image(Image.load_from_file(args.bg))
	picture.expand_mode = TextureRect.EXPAND_IGNORE_SIZE
	picture.stretch_mode = TextureRect.STRETCH_KEEP_ASPECT_COVERED
	picture.set_anchors_preset(Control.PRESET_FULL_RECT)
	under.add_child(picture)
	quality.daylight = daylight
	quality.reflections = reflections
	quality.outline = ShaderMaterial.new()
	daylight.hour = float(args.get("hour", "14"))
	for n in [daylight, weather, player, quality]:
		add_child(n)
	quality.apply(Quality.preset("normal"))
	if args.has("test"):
		await _test()
	else:
		await _shoot()


func _make_menu(the_store: Store) -> void:
	store = the_store
	menu = load("res://scripts/ui/menu.gd").new()
	menu.setup(daylight, weather, quality, player, reflections, store)
	add_child(menu)


func _frames(n: int) -> void:
	for i in n:
		await get_tree().process_frame


func _wait(seconds: float) -> void:
	await get_tree().create_timer(seconds).timeout


# ---- 出图 ----

func _save(file: String) -> void:
	await RenderingServer.frame_post_draw
	get_viewport().get_texture().get_image().save_png(file)
	print("saved ", file)


func _shoot() -> void:
	var s := Store.new()
	s.interactive = false
	s.glass_off = args.get("glass", "") == "off"
	s.clear = float(args.get("clear", "50"))
	if args.has("fps"):
		quality.apply({"fps": true})
	_make_menu(s)
	menu.page = args.get("page", "quality")
	await _frames(8)
	var out: String = args.get("out", "/tmp/ui.png")
	if args.page != "closed":
		menu._show_page(menu.page, false)
		if args.has("shots"):
			menu.open()
			var at := 0
			for f: String in args.shots.split(","):
				await _frames(int(f) - at)
				at = int(f)
				await _save(out.replace(".png", "-f%s.png" % f))
			_quit()
			return
		menu.open(false)
		if args.has("pick"): # 选一档再改一项，看“自定义”
			menu._change("sharp", 0.4)
	await _frames(int(args.get("frames", "30")))
	if args.has("scroll"):
		menu._scroll.scroll_vertical = int(args.scroll)
	if args.has("focus"):
		menu.skin.keys = true
		menu.controls[args.focus].grab_focus()
	await _frames(12)
	await _save(out)
	_quit()


func _quit() -> void:
	OS.kill(OS.get_process_id())


# ---- 功能测试 ----

func _check(ok: bool, what: String) -> void:
	checks += 1
	if not ok:
		failures += 1
		print("FAIL ", what)


func _mouse(at: Vector2, pressed: bool) -> void:
	var e := InputEventMouseButton.new()
	e.button_index = MOUSE_BUTTON_LEFT
	e.pressed = pressed
	e.position = at
	e.global_position = at
	get_viewport().push_input(e, true)


func _click(c: Control, at := Vector2(-1, -1)) -> void:
	if menu._scroll.is_ancestor_of(c):
		menu._scroll.ensure_control_visible(c)
		await _frames(2)
	var p := c.get_global_rect().position + (c.size * 0.5 if at.x < 0.0 else at)
	_mouse(p, true)
	await _frames(1)
	_mouse(p, false)
	await _frames(1)


func _key(code: Key) -> void:
	for down in [true, false]:
		var e := InputEventKey.new()
		e.keycode = code
		e.physical_keycode = code
		e.pressed = down
		get_viewport().push_input(e, true)
		await _frames(1)


func _open_page(id: String) -> void:
	await _click(menu.tabs[id])
	await _wait(0.25)


func _test() -> void:
	DirAccess.remove_absolute(PATH)
	var s := Store.new()
	s.path = PATH
	_make_menu(s)
	await _frames(5)
	_check(not menu.is_open, "开始时应当是收起的")
	await _click(menu.controls.open)
	await _wait(0.8)
	_check(menu.is_open, "点右上角按钮应当打开")
	_check(not player.control, "打开时不能走路")
	_check(Input.mouse_mode == Input.MOUSE_MODE_VISIBLE, "打开时鼠标可见")

	# 滚轮能滚动设置页（落在控件上也算）
	var over: Control = menu.controls.clarity
	for down in [true, false]:
		var w := InputEventMouseButton.new()
		w.button_index = MOUSE_BUTTON_WHEEL_DOWN
		w.pressed = down
		w.position = over.get_global_rect().get_center()
		w.global_position = w.position
		get_viewport().push_input(w, true)
	await _frames(2)
	_check(menu._scroll.scroll_vertical > 0, "滚轮滚动设置页")
	menu._scroll.scroll_vertical = 0

	# 每个画质选项的每个值，都用鼠标点
	var clicked := 0
	for o in Quality.OPTIONS:
		var order: Array = o.choices.duplicate()
		order.reverse()
		order.append_array(o.choices)
		for choice: Array in order:
			var v: Variant = choice[0]
			if quality.values[o.id] == v:
				continue
			var c: Control = menu.controls[o.id]
			if v is bool:
				await _click(c)
			else:
				var i: int = o.choices.find(choice)
				await _click(c, c.segment(i).get_center())
			if o.id in menu.LATER:
				_check(menu.shown()[o.id] == v, "%s 界面应当马上显示 %s" % [o.id, v])
				await _wait(0.45)
			clicked += 1
			_check(quality.values[o.id] == v, "点 %s → %s，实际 %s" % [o.label, v, quality.values[o.id]])
	print("画质选项点击切换次数：", clicked)

	# 档位和自定义
	for id: String in ["smooth", "high", "best", "normal"]:
		var i: int = ["smooth", "normal", "high", "best"].find(id)
		await _click(menu.controls.preset, menu.controls.preset.segment(i).get_center())
		await _wait(0.1)
		_check(Quality.preset_of(quality.values) == id, "选档位 %s，实际 %s" % [id, Quality.preset_of(quality.values)])
		_check(not menu._custom.visible, "%s 时不应显示自定义" % id)
	await _click(menu.controls.contact)
	_check(Quality.preset_of(quality.values) == "custom", "改一项后应当是自定义")
	_check(menu._custom.visible and menu.controls.preset.value == null, "界面应当显示自定义、档位滑块收起")
	_check(Quality.PRESET_LABELS.custom == "自定义", "档位名")
	await _click(menu.controls.preset, menu.controls.preset.segment(1).get_center())
	await _click(menu.controls.fps)
	_check(Quality.preset_of(quality.values) == "normal", "显示帧数不算进档位")
	if not quality.values.fps:
		await _click(menu.controls.fps)
	_check(quality.values.fps and menu._overlay.visible, "打开显示帧数后浮层可见")

	# 键盘
	menu._scroll.scroll_vertical = 0
	menu.controls.clarity.grab_focus()
	await _key(KEY_LEFT)
	_check(quality.values.clarity == 0.88, "左键把清晰度调低一档，实际 %s" % quality.values.clarity)
	await _key(KEY_RIGHT)
	_check(quality.values.clarity == 1.0, "右键调回")
	await _key(KEY_DOWN)
	var f := get_viewport().gui_get_focus_owner()
	_check(f == menu.controls.auto, "下键应到自动降档，实际 %s" % _name(f))
	var was: bool = quality.values.auto
	await _key(KEY_ENTER)
	_check(quality.values.auto != was, "回车切开关")
	await _key(KEY_TAB)
	f = get_viewport().gui_get_focus_owner()
	_check(f == menu.controls.sharp, "Tab 应到锐化，实际 %s" % _name(f))
	_check(menu.skin.keys, "键盘操作后要画焦点框")
	menu.tabs.time.grab_focus()
	await _key(KEY_ENTER)
	await _wait(0.25)
	_check(menu.page == "time", "回车切到时间页")

	# 时间
	var h: Control = menu.controls.hour
	var y: float = h.size.y * 0.5
	_mouse(h.global_position + Vector2(h.thumb_x(daylight.hour), y), true)
	var move := InputEventMouseMotion.new()
	move.position = h.global_position + Vector2(h.thumb_x(6.0), y)
	move.button_mask = MOUSE_BUTTON_MASK_LEFT
	get_viewport().push_input(move, true)
	await _wait(0.2)
	_check(absf(daylight.hour - 6.0) < 0.1, "拖钟点滑块（拖着时），实际 %s" % daylight.hour)
	_mouse(move.position, false)
	await _frames(2)
	_check(absf(store.hour - 6.0) < 0.1, "松手后存钟点")
	await _click(menu.controls.hour_21)
	_check(absf(daylight.hour - 21.0) < 0.01, "夜晚按钮")
	_check(menu._hour_label.text == "21:00", "钟点文字 %s" % menu._hour_label.text)
	h.grab_focus()
	await _key(KEY_LEFT)
	_check(absf(daylight.hour - 20.75) < 0.01, "方向键调钟点，实际 %s" % daylight.hour)
	await _click(menu.controls.flow)
	_check(daylight.flow == Store.FLOW, "时间流动开")
	var t0: float = daylight.hour
	await _wait(0.6)
	_check(daylight.hour > t0, "时间在走")
	await _click(menu.controls.flow)
	_check(daylight.flow == 0.0, "时间流动关")
	await _click(menu.controls.flow)

	# 天气
	await _open_page("weather")
	for id: String in Weather.PRESETS:
		await _click(menu.controls["weather_" + id])
		_check(weather.preset == id, "天气 " + id)
	await _click(menu.controls.weather_rain)

	# 界面
	await _open_page("view")
	await _click(menu.controls.glass_off)
	_check(store.glass_off and menu._pane.material == null, "关闭毛玻璃后不再用采屏材质")
	await _click(menu.controls.glass_off)
	_check(not store.glass_off and menu._pane.material != null, "重新打开毛玻璃")
	await _click(menu.controls.glass_off)
	var c: Control = menu.controls.clear
	await _click(c, Vector2(c.thumb_x(80.0), c.size.y * 0.5))
	_check(absf(store.clear - 80.0) <= 1.0, "通透度 80，实际 %s" % store.clear)

	# 收起
	await _key(KEY_ESCAPE)
	_check(not menu.is_open and player.control, "Esc 收起并恢复走路")
	await _wait(0.9)
	_check(menu._open_button.visible, "收起后按钮回来")
	await _key(KEY_ESCAPE)
	_check(menu.is_open and not player.control, "Esc 再打开")
	await _wait(0.5)
	await _click(menu.controls.close)
	_check(not menu.is_open and player.control, "叉号收起")

	# 改窗口大小
	for size: Vector2i in [Vector2i(1280, 720), Vector2i(2560, 1440), Vector2i(1600, 900)]:
		get_window().size = size
		await _frames(4)
		menu.open(false)
		await _frames(4)
		var view := get_viewport().get_visible_rect()
		var card := Rect2(menu._clip.position, menu._clip.size)
		_check(view.encloses(card), "%s 下卡片在画面内：%s / %s" % [size, card, view])
		for p: String in menu._pages:
			menu._show_page(p, false)
			await _frames(2)
			var inner: Control = menu._pages[p]
			_check(inner.get_combined_minimum_size().x <= menu._scroll.size.x, "%s %s 页内容宽 %d > %d" % [size, p, inner.get_combined_minimum_size().x, menu._scroll.size.x])
		menu._show_page("quality", false)
		menu.close()
		await _frames(2)

	# 存了再读
	var q := quality.values.duplicate()
	var r := Store.new()
	r.path = PATH
	r.load_file()
	_check(r.quality == q, "画质存读一致 %s / %s" % [r.quality, q])
	_check(r.glass_off and absf(r.clear - 80.0) <= 1.0, "界面设置存读 %s %s" % [r.glass_off, r.clear])
	_check(r.flow and r.weather == "rain" and r.hour >= 20.7, "时间天气存读 %s %s %s" % [r.flow, r.weather, r.hour])
	var chosen := Quality.preset("normal")
	var a := {"hour": "14"}
	r.startup(a, chosen, PackedStringArray())
	_check(chosen == q and a.hour == str(r.hour) and a.weather == "rain" and a.has("flow"), "启动时并入存档")
	var b := {"hour": "21"}
	r.startup(b, Quality.preset("normal"), PackedStringArray(["--hour=21"]))
	_check(b.hour == "21", "命令行明写的钟点优先")

	# 命令行运行不看存档
	for k: String in ["view", "batch", "out", "bench", "walk", "quality"]:
		var cli := Store.new({k: "x", "hour": "14"})
		cli.path = PATH
		var ch := Quality.preset("normal")
		var aa := {"hour": "14", k: "x"}
		cli.startup(aa, ch, PackedStringArray(["--%s=x" % k]))
		_check(not cli.interactive and ch == Quality.preset("normal") and aa.hour == "14" and not aa.has("weather"), "--%s 不读存档" % k)
		var host := Node.new()
		cli.attach(host)
		_check(host.get_child_count() == 0, "--%s 不挂界面" % k)
		host.free()
		var before := FileAccess.get_file_as_string(PATH)
		cli.save_file()
		_check(FileAccess.get_file_as_string(PATH) == before, "--%s 不写存档" % k)
	_check(Store.new({"view": "", "out": "", "hour": "14"}).interactive, "main 的默认空参数不算命令行运行")
	var shot := Store.new({"view": "x", "menu": "time"})
	_check(not shot.interactive and shot.menu_page == "time", "--menu 出图参数")

	# 坏文件和坏值
	var file := FileAccess.open(PATH, FileAccess.WRITE)
	file.store_string("[quality\nclarity = = garbage {{{")
	file.close()
	var bad := Store.new()
	bad.path = PATH
	bad.load_file()
	_check(bad.quality == Quality.preset("normal") and bad.hour < 0.0 and not bad.glass_off, "坏文件退回推荐")
	var cfg := ConfigFile.new()
	for pair: Array in [["clarity", "abc"], ["auto", 1], ["cap", 45], ["shadow", 3], ["sharp", true], ["clouds", 1024.0], ["plants", INF], ["upscale", "dlss"]]:
		cfg.set_value("quality", pair[0], pair[1])
	cfg.set_value("ui", "clear", -5)
	cfg.set_value("ui", "glass_off", "yes")
	cfg.set_value("time", "hour", 99)
	cfg.set_value("weather", "preset", "volcano")
	cfg.save(PATH)
	var odd := Store.new()
	odd.path = PATH
	odd.load_file()
	var want := Quality.preset("normal")
	want.clouds = 1024
	_check(odd.quality == want and typeof(odd.quality.clouds) == TYPE_INT, "坏值逐项退回推荐 %s" % odd.quality)
	_check(odd.clear == 50.0 and not odd.glass_off and odd.hour < 0.0 and odd.weather == "", "坏的界面/时间/天气值")

	DirAccess.remove_absolute(PATH)
	print("RESULT %d checks, %d failed" % [checks, failures])
	get_tree().quit(1 if failures else 0)


func _name(c: Control) -> String:
	for id: String in menu.controls:
		if menu.controls[id] == c:
			return id
	return str(c)
