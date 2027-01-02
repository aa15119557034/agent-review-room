extends Node3D
## 商店街入口：装场景、接各个模块、读命令行。
## 命令行（写在 -- 后面）：--view=art-a-street --hour=14 --size=1600x900 --frames=40 --out=/tmp/a.png --bench=600 --fsr2
##   --walk=main 沿固定路线走并统计（--speed=3 米/秒，--seconds= 只走这么久）  --quality=smooth|normal|high|best
##   --batch=机位,机位 --hours=14,21 一次出多张（加 --warm=42 先把反射探头拍完）  --trace 打印每帧耗时
##   --bench=600 / --walk 会打印平均帧数、1% 低帧和最慢的 10 帧在哪；默认关垂直同步，--set=vsync:on 打开
##   --weather=downpour 天气（名字见 weather.gd 的 PRESETS；出图时可写多个，用逗号隔开）  --turn=storm,6 开场后 6 秒渐变成另一种  --clock=52 列车时刻从第几秒开始  --series=4 每个机位连拍几张看动态
##   --menu=quality|time|weather|view|help|closed 出图时带上设置界面（不读不写存档）
##   --at=x,y,z --look=x,y,z 自定机位  --collide 碰撞自检  --nogi 关 SDFGI  --noocc 关遮挡剔除  --flow=0.5 每秒走几小时
## 不带 --view / --out / --walk 就是自己走路。

var args := {"view": "", "hour": "14", "frames": "40", "out": "", "size": ""}
var data: Dictionary
var daylight := Daylight.new()
var quality := Quality.new()
var lamps := Lamps.new()
var reflections := Reflections.new()
var water := Water.new()
var moving := Moving.new()
var kits := Kits.new()
var trees := Trees.new()
var wind := Wind.new()
var weather := Weather.new()
var player := Player.new()
var camera := Camera3D.new()


func _ready() -> void:
	for a in OS.get_cmdline_user_args():
		var kv := a.trim_prefix("--").split("=", true, 1)
		args[kv[0]] = kv[1] if kv.size() > 1 else "1"
	if args.size != "":
		var wh: PackedStringArray = args.size.split("x")
		get_window().size = Vector2i(int(wh[0]), int(wh[1]))
	data = JSON.parse_string(FileAccess.get_file_as_string("res://assets/scene.json"))
	var pair := {"Daylight": daylight, "Lamps": lamps, "Reflections": reflections, "Water": water, "Moving": moving, "Kits": kits, "TreesControl": trees, "Wind": wind, "Weather": weather, "Quality": quality, "Player": player}
	for id: String in pair:
		pair[id].name = id
	add_child(daylight)
	daylight.setup(data)
	var parts := {}
	for file in ["street", "proxy", "props", "instances", "trees", "hedges", "mountain", "collision"]:
		parts[file] = load("res://assets/%s.scn" % file).instantiate()
		add_child(parts[file])
	for n in [lamps, reflections, water, moving, kits, trees, wind, weather, player]:
		add_child(n)
	lamps.setup()
	if not args.has("noprobe"):
		reflections.setup()
	water.setup(data)
	moving.setup(player)
	moving.clock = fmod(float(args.get("clock", "90")), Moving.PERIOD)
	weather.daylight = daylight
	weather.wind = wind
	if not args.has("noprobe"):
		weather.reflections = reflections
	kits.setup(parts.props, Vector3(data.recentreOffset[0], data.recentreOffset[1], data.recentreOffset[2]))
	trees.setup(parts.trees, daylight)
	Player.add_walls(self, data.water.garden_pond.outlineXZ)
	_make_camera()
	player.setup(camera)
	quality.daylight = daylight
	quality.reflections = reflections
	quality.trees = trees
	add_child(quality)
	var chosen := Quality.preset(args.get("quality", "normal"))
	if args.has("clouds"): # 1024 / 2048 / 4096，试颜色时用小的
		chosen.clouds = int(args.clouds)
	for pair_text: String in args.get("set", "").split(",", false): # --set=beams:false,shadow:low,vsync:off 单改几项画质
		for o in Quality.OPTIONS:
			for c in o.choices:
				if o.id == pair_text.get_slice(":", 0) and str(c[0]) == pair_text.get_slice(":", 1):
					chosen[o.id] = c[0]
	if args.has("fsr2"):
		chosen.clarity = 0.67
	if args.out != "" or args.has("live") or args.has("bench") or args.has("walk"):
		chosen.auto = false
	var ui := preload("res://scripts/ui/store.gd").new(args) # 设置界面（Esc）：读存档；命令行出图、测量时什么都不做
	ui.startup(args, chosen)
	daylight.hour_changed.connect(func(h):
		reflections.flowing = daylight.flow != 0.0
		reflections.refresh(h))
	daylight.clouds.at_once = args.out != "" or args.has("live")
	daylight.set_hour(float(args.hour))
	daylight.flow = float(args.get("flow", "0"))
	weather.setup()
	weather.set_preset(args.get("weather", "clear").split(",")[0], 0.0)
	quality.apply(chosen)
	ui.attach(self)
	if args.has("nogi"):
		daylight.env.sdfgi_enabled = false
	get_viewport().use_occlusion_culling = not args.has("noocc")
	await get_tree().physics_frame
	await get_tree().physics_frame
	print("scene ready %d ms" % Time.get_ticks_msec())
	_start()


func _start() -> void:
	if args.has("turn"):
		var to: PackedStringArray = args.turn.split(",")
		weather.set_preset(to[0], float(to[1]) if to.size() > 1 else 6.0)
	RenderingServer.frame_post_draw.connect(func(): print("startup to first frame %d ms" % Time.get_ticks_msec()), CONNECT_ONE_SHOT)
	if args.has("live"):
		var live: Node = load("res://tools/live.gd").new()
		live.dir = args.live
		live.main = self
		add_child(live)
	elif args.has("collide"):
		var walk := Walk.new()
		add_child(walk)
		walk.setup("main", player)
		walk.check(player)
		await Walk.collision_test(player)
		_quit()
	elif args.has("walk"):
		_walk()
	elif args.has("batch"):
		_batch()
	elif args.view != "" or args.has("at"):
		_fix_view()
		if args.has("bench"):
			_bench(int(args.bench))
		elif args.out != "":
			_shoot(args.out)
	else:
		_seat_camera()


func _vec(v: Array) -> Vector3:
	return Vector3(v[0], v[1], v[2])


func _make_camera() -> void:
	camera.near = 0.08
	camera.far = 9000.0
	camera.fov = 60.0
	camera.cull_mask = 0xFFFFF & ~4 # 第 3 层是只给反射看的简树
	add_child(camera)
	camera.make_current()
	var quad := MeshInstance3D.new()
	var mesh := QuadMesh.new()
	mesh.size = Vector2(2, 2)
	quad.mesh = mesh
	var mat := ShaderMaterial.new()
	mat.shader = load("res://shaders/outline.gdshader")
	mat.render_priority = 127
	quad.material_override = mat
	quad.extra_cull_margin = 16384.0
	quad.position.z = -0.2
	quad.sorting_offset = 1000.0
	quad.ignore_occlusion_culling = true
	quad.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	quad.gi_mode = GeometryInstance3D.GI_MODE_DISABLED
	camera.add_child(quad)
	quality.outline = mat


func _seat_camera() -> void:
	player.place(Vector3(-5.6, 2.0, 18.0))
	camera.reparent(player, false)
	camera.transform = Transform3D(Basis.IDENTITY, Vector3(0, Player.EYE, 0))
	Input.mouse_mode = Input.MOUSE_MODE_CAPTURED


func _fix_view() -> void:
	player.control = false
	if args.has("at"):
		var p: PackedFloat64Array = args.at.split_floats(",")
		var l: PackedFloat64Array = args.look.split_floats(",")
		camera.look_at_from_position(Vector3(p[0], p[1], p[2]), Vector3(l[0], l[1], l[2]))
		return
	var v: Dictionary = data.cameras[args.view]
	camera.position = _vec(v.position)
	camera.quaternion = Quaternion(v.quaternion[0], v.quaternion[1], v.quaternion[2], v.quaternion[3])
	camera.fov = v.fovVerticalDeg


func _frames(n: int) -> void:
	for i in n:
		var t := Time.get_ticks_msec()
		await RenderingServer.frame_post_draw
		if args.has("trace"):
			print("frame %d: %d ms" % [i, Time.get_ticks_msec() - t])


func _shoot(file: String) -> void:
	var t := Time.get_ticks_msec()
	await _frames(int(args.frames))
	get_viewport().get_texture().get_image().save_png(file)
	print("saved %s after %d ms %s" % [file, Time.get_ticks_msec() - t, JSON.stringify(Stats.counts(get_viewport().get_viewport_rid()))])
	_quit()


## 一次出多张：--batch=art-a-street,lab-shops --hours=14,21 --weather=rain,snow --out=<目录>/godot。机位也可以写成 名字@x/y/z@x/y/z
func _batch() -> void:
	daylight.env.volumetric_fog_temporal_reprojection_amount = 0.5 # 出图只画几帧，雾别带着上一种天气的影子
	for sky: String in args.get("weather", "clear").split(","):
		weather.set_preset(sky, 0.0)
		for h: String in args.get("hours", args.hour).split(","):
			daylight.set_hour(float(h))
			weather.set_preset(sky, 0.0)
			if args.has("warm"): # 先用低清把反射探头和 SDFGI 跑满（一个探头约 8 帧），再正式出图
				get_viewport().scaling_3d_scale = 0.25
				await _frames(int(args.warm))
				get_viewport().scaling_3d_scale = quality.values.clarity
			for v: String in args.batch.split(","):
				var bits := v.split("@")
				if bits.size() == 3:
					args.at = bits[1].replace("/", ",")
					args.look = bits[2].replace("/", ",")
					camera.fov = 60.0
				else:
					args.erase("at")
					args.view = v
				_fix_view()
				await _frames(int(args.frames))
				for i in int(args.get("series", "1")):
					if i > 0:
						if args.has("later"): # 两张之间让云多走这么多秒
							daylight.clouds.skip(float(args.later))
						await _frames(int(args.get("gap", "2")))
					if args.has("strike"):
						weather.strike()
						await _frames(1) # 闪电很快就暗下去，只等一帧
					var file := "%s-%s-%s%s%s.png" % [args.out, bits[0], h, "" if sky == "clear" else "-" + sky, "-%d" % i if args.has("series") else ""]
					get_viewport().get_texture().get_image().save_png(file)
					print("saved %s %s" % [file, JSON.stringify(Stats.counts(get_viewport().get_viewport_rid()))])
	_quit()


func _report(kind: String, s: Stats, extra := {}) -> void:
	var out := {"view": args.view, "hour": args.hour, "size": get_viewport().get_visible_rect().size, "adapter": RenderingServer.get_video_adapter_name(),
		"fsr2": quality.values.clarity < 1.0, "dlss": "no plugin", "gpu_ms": Stats.summary(s.gpu, true), "frame_ms": Stats.summary(s.frame, true),
		"average_fps": s.average_fps(), "low1_fps": s.low1(), "vsync": DisplayServer.window_get_vsync_mode() != DisplayServer.VSYNC_DISABLED, "draw_calls": Stats.summary(s.draws), "primitives": Stats.summary(s.prims), "quality": quality.values}
	out.merge(extra)
	print(kind, " ", JSON.stringify(out))
	print("%s：平均 %.1f 帧，1%% 低帧 %.1f，垂直同步%s" % [kind, out.average_fps, out.low1_fps, "开" if out.vsync else "关"])
	for w: Dictionary in s.worst():
		print("  慢帧 第 %.2f 秒  x %.2f z %.2f  %.1f 毫秒（显卡 %.1f）" % [w.second, w.x, w.z, w.frame_ms, w.gpu_ms])


## 测速默认关垂直同步；命令行写了 --set=vsync:on 就照写的来
func _free_run() -> void:
	if not "vsync:" in args.get("set", ""):
		DisplayServer.window_set_vsync_mode(DisplayServer.VSYNC_DISABLED)


## 先跑一段让 SDFGI 收敛，再量每帧耗时
func _bench(count: int) -> void:
	_free_run()
	await _frames(int(args.frames))
	var s := Stats.new()
	s.start(get_viewport())
	for i in count:
		await RenderingServer.frame_post_draw
		s.add(camera.global_position)
	_report("bench", s)
	_quit()


func _walk() -> void:
	player.control = false
	_free_run()
	var walk := Walk.new()
	add_child(walk)
	walk.setup(args.walk, player)
	var speed := float(args.get("speed", "3"))
	var limit := float(args.get("seconds", "100000"))
	var fixed := float(args.get("step", "0")) # 软件显卡太慢时，每帧固定走这么多米
	camera.transform = walk.pose(0.0, player)
	await _frames(int(args.frames))
	var s := Stats.new()
	s.start(get_viewport())
	var gone := 0.0
	var begin := Time.get_ticks_usec()
	var shots := 0
	while gone < walk.length and (Time.get_ticks_usec() - begin) / 1e6 < limit:
		await RenderingServer.frame_post_draw
		s.add(camera.global_position)
		gone = gone + fixed if fixed > 0.0 else (Time.get_ticks_usec() - begin) / 1e6 * speed
		camera.transform = walk.pose(gone, player)
		if args.out != "" and gone > shots * 25.0:
			get_viewport().get_texture().get_image().save_png("%s-%03d.png" % [args.out, shots * 25])
			shots += 1
	_report("walk", s, {"walk": args.walk, "metres": gone, "route": walk.length, "frames": s.frame.size()})
	_quit()


## 软件显卡上正常退出会卡在释放资源，直接结束进程
func _quit() -> void:
	OS.kill(OS.get_process_id())


## 正常关窗口时：全局贴图引擎自己不收，先松开，不然报贴图没释放
func _exit_tree() -> void:
	for id in ["gust_map", "cover_map", "glow_volume"]:
		RenderingServer.global_shader_parameter_set(id, null)
