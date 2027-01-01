class_name Weather
extends Node3D
## 天气。用法：set_preset("downpour", 6.0)，6 秒里渐变过去，0 是立刻。名字和数值沿用 three.js 版 climate.js。
## 雨丝、水花、雪花、雪面、闪电、雾块都在开场就建好，平时藏着；换天气只改数值，不会现编译着色器。

signal changed(name: String)   ## 开始换天气
signal settled(name: String)   ## 渐变结束

## [中文名, 雨, 雪, 雾, 风, 云]
const PRESETS := {
	"clear": ["晴朗", 0.0, 0.0, 0.0, 0.16, 0.0],
	"breeze": ["海风", 0.0, 0.0, 0.08, 0.71, 0.2],
	"cloudy": ["阴天", 0.0, 0.0, 0.16, 0.27, 0.87],
	"mist": ["海雾", 0.0, 0.0, 0.86, 0.14, 0.54],
	"drizzle": ["细雨", 0.19, 0.0, 0.18, 0.16, 0.49],
	"rain": ["阵雨", 0.53, 0.0, 0.26, 0.41, 0.78],
	"downpour": ["大雨", 0.85, 0.0, 0.38, 0.63, 0.95],
	"storm": ["雷暴", 1.0, 0.0, 0.44, 0.94, 1.0],
	"snow": ["飘雪", 0.0, 0.55, 0.19, 0.17, 0.46],
	"blizzard": ["暴雪", 0.0, 1.0, 0.64, 0.85, 0.92],
}
const AXES := ["rain", "snowfall", "fog", "wind", "cloud"]
const DROPS := 15000
const SPLASHES := 3200
const FLAKES := 26000
const PETALS := 260
const BOLTS := 3
const RELIGHT := 0.4       ## 渐变时隔这么多秒让环境光重算一次

var preset := "clear"
var state := {"rain": 0.0, "snowfall": 0.0, "fog": 0.0, "wind": 0.16, "cloud": 0.0, "wet": 0.0, "snow": 0.0}
var daylight: Daylight
var wind: Wind
var reflections: Reflections
var petals := 1.0          ## 花瓣多少，0 是关
var _from := {}
var _goal := {}
var _t := 1.0
var _seconds := 0.0
var _relight := 0.0
var _path := Vector3.ZERO       # 雨：风带走的 xz、落下的米数
var _slow_path := Vector3.ZERO  # 雪和花瓣
var _roll := 0.0
var _rain: MultiMeshInstance3D
var _splash: MultiMeshInstance3D
var _drip: MultiMeshInstance3D
var _flakes: MultiMeshInstance3D
var _petals: MultiMeshInstance3D
var _curtain: MeshInstance3D
var _mist := FogVolume.new()
var _mist_mat := ShaderMaterial.new()
var _snow: Node3D
var _film: Array[MeshInstance3D] = []  # 路面上的水膜
var _bolts: Array[MeshInstance3D] = []
var _bolt := 0
var _flash_at := -99.0
var _next_bolt := 0.0
var _clock := 0.0
var _flash := 0.0
var _side := Vector2(0, 1)
var _warm := 4             # 开场先全部画几帧，把着色器管线备好


static func names() -> Array:
	return PRESETS.keys()


func setup() -> void:
	_rain = _cloud("rain", DROPS)
	_splash = _cloud("splash", SPLASHES)
	_flakes = _cloud("flakes", FLAKES)
	_petals = _cloud("flakes", PETALS)
	_petals.material_override.set_shader_parameter("petal", true)
	_drip = _make_drips()
	_curtain = _make_curtain()
	_make_film()
	_snow = load("res://assets/snow.scn").instantiate()
	add_child(_snow)
	for i in BOLTS:
		_bolts.append(_make_bolt(7919 * (i + 1) + 13))
	_mist_mat.shader = load("res://shaders/mist.gdshader")
	_mist.shape = RenderingServer.FOG_VOLUME_SHAPE_BOX
	_mist.size = Vector3(400, 40, 400)
	_mist.material = _mist_mat
	add_child(_mist)
	set_preset(preset, 0.0)


## 换天气。seconds 是渐变时长；湿和积雪跟着一起走，放晴时干得慢一些
func set_preset(id: String, seconds := 6.0) -> void:
	if not PRESETS.has(id):
		push_warning("没有这种天气：%s，可用 %s" % [id, names()])
		return
	preset = id
	var p: Array = PRESETS[id]
	for i in AXES.size():
		_goal[AXES[i]] = p[i + 1]
	_goal.wet = sqrt(float(_goal.rain)) if _goal.rain > 0.0 else 0.0
	_goal.snow = minf(1.0, 1.28 * float(_goal.snowfall))
	_from = state.duplicate()
	_seconds = seconds
	_t = 0.0 if seconds > 0.0 else 1.0
	if id == "storm":
		_next_bolt = _clock + 2.6 + seconds
	changed.emit(id)
	if seconds <= 0.0:
		state.merge(_goal, true)
		_apply()
		_finish()


func _process(delta: float) -> void:
	delta = minf(delta, 0.1)
	_clock += delta
	if _t < 1.0:
		_t = minf(_t + delta / _seconds, 1.0)
		var k := smoothstep(0.0, 1.0, _t)
		for a: String in _goal:
			# 天先阴，雨雪再下来；停的时候反过来。地面干、雪化得慢半拍
			var lag := k
			if a in ["rain", "snowfall"]:
				lag = smoothstep(0.3, 1.0, _t) if _goal[a] > _from[a] else smoothstep(0.0, 0.6, _t)
			elif a in ["wet", "snow"]:
				lag = smoothstep(0.35, 1.0, _t)
			state[a] = lerpf(_from[a], _goal[a], lag)
		_apply()
		_relight -= delta
		if _relight <= 0.0:
			_relight = RELIGHT
			daylight.relight()
		if _t >= 1.0:
			_finish()
	_drift(delta)
	_lightning()
	if _warm > 0:
		_warm -= 1
		if _warm == 0:
			_show()


func _finish() -> void:
	daylight.relight()
	if reflections:
		reflections.gloomy = daylight.overcast > 0.8
		reflections.weather_changed(_seconds <= 0.0)
	settled.emit(preset)


func _apply() -> void:
	wind.strength = state.wind
	for a in ["cloud", "rain", "fog", "snowfall"]:
		daylight.air[a] = state[a]
	daylight.air.wind = state.wind
	daylight.apply_weather()
	RenderingServer.global_shader_parameter_set("weather", Vector4(state.wet, state.snow, state.rain, state.snowfall))
	_storm()
	for n in [_rain, _splash, _drip, _curtain]:
		n.material_override.set_shader_parameter("amount", state.rain)
	_flakes.material_override.set_shader_parameter("amount", state.snowfall)
	# 花瓣：晴天、有风时才飘，下雨下雪就没有了
	_petals.material_override.set_shader_parameter("amount", petals * clampf(0.35 + state.wind, 0.0, 1.0) * clampf(1.0 - 4.0 * (state.rain + state.snowfall), 0.0, 1.0) * (1.0 - 0.6 * state.fog))
	_mist_mat.set_shader_parameter("thickness", pow(state.fog, 1.5) * (1.0 - 0.55 * state.snowfall) * (1.0 - 0.5 * state.rain))
	_mist_mat.set_shader_parameter("beam", Vector3(daylight.beam.r, daylight.beam.g, daylight.beam.b))
	_mist_mat.set_shader_parameter("to_sun", daylight.sun.global_basis.z)
	if _warm <= 0:
		_show()


## 量为零的整层藏起来，不占绘制
func _show() -> void:
	_flakes.multimesh.visible_instance_count = int(FLAKES * clampf(state.snowfall * 1.15, 0.1, 1.0))
	_rain.visible = state.rain > 0.01
	_splash.visible = _rain.visible
	_curtain.visible = state.rain > 0.12
	_drip.visible = state.rain > 0.01 or state.wet > 0.35 and state.snow < 0.1
	_flakes.visible = state.snowfall > 0.01
	_petals.visible = petals > 0.0 and state.rain + state.snowfall < 0.25
	_snow.visible = state.snow > 0.03
	for n in _film:
		n.visible = state.wet > 0.02 and state.snow < 0.95
	_mist.visible = state.fog > 0.1
	_rain.multimesh.visible_instance_count = int(DROPS * clampf(0.45 + 0.6 * state.rain, 0.0, 1.0))
	_splash.multimesh.visible_instance_count = int(SPLASHES * clampf(state.rain * 1.1, 0.05, 1.0))


func _storm() -> void:
	RenderingServer.global_shader_parameter_set("storm", Vector4(_flash, state.fog, _side.x, _side.y))
	daylight.flash(_flash)


## 雨雪花瓣共用一份漂移：一阵风过来大家一起加速，不会跳
func _drift(delta: float) -> void:
	var cam := get_viewport().get_camera_3d()
	if cam == null:
		return
	var gust := wind.gust_at(Vector2(cam.global_position.x, cam.global_position.z))
	var heavy := smoothstep(0.12, 0.85, state.rain)
	var push: float = (gust + 0.35 * state.wind) * delta
	var head := wind.heading
	_path += Vector3(head.x * push * (3.0 + 0.8 * heavy), head.y * push * (3.0 + 0.8 * heavy), delta * (3.6 + 5.9 * heavy))
	_slow_path += Vector3(head.x * push * 3.4, head.y * push * 3.4, delta * (0.75 + 0.7 * gust))
	_roll += delta * (0.35 + 3.0 * state.wind)
	if _rain.visible:
		for n in [_rain, _splash, _curtain]:
			n.material_override.set_shader_parameter("path", _path)
	if _flakes.visible:
		_flakes.material_override.set_shader_parameter("path", _slow_path)
	if _petals.visible:
		_petals.material_override.set_shader_parameter("path", _slow_path)
	if _mist.visible:
		_mist.position = Vector3(cam.global_position.x, 14.0, cam.global_position.z)
		_mist_mat.set_shader_parameter("roll", _roll)


## 雷暴：隔 8–18 秒一道，亮一下再闪两下。只改一个全局量和一条现成网格的位置
func _lightning() -> void:
	if preset == "storm" and state.rain > 0.55 and _clock >= _next_bolt:
		strike()
	var t := _clock - _flash_at
	var now := 1.6 * exp(-t * 5.0) * (0.8 + 0.2 * cos(25.0 * t)) if t < 1.4 else 0.0
	if now > 0.0 or _flash > 0.0:
		_flash = now
		_storm()
		if now == 0.0:
			_bolts[_bolt].visible = false


func strike() -> void:
	var cam := get_viewport().get_camera_3d()
	_bolt = (_bolt + 1) % BOLTS
	_flash_at = _clock
	_next_bolt = _clock + 8.0 + 5.0 * (1.0 + sin(_clock * 7.13))
	var ahead := -cam.global_basis.z
	var turn := atan2(ahead.x, ahead.z) + (fmod(_clock * 0.618, 1.0) - 0.5) * 0.9
	_side = Vector2(sin(turn), cos(turn))
	_bolts[_bolt].position = Vector3(cam.global_position.x + _side.x * 1500.0, 0.0, cam.global_position.z + _side.y * 1500.0)
	_bolts[_bolt].rotation.y = turn
	_bolts[_bolt].visible = true


# ---- 开场建好的东西 ----

func _cloud(shader: String, count: int) -> MultiMeshInstance3D:
	var quad := QuadMesh.new()
	var mm := MultiMesh.new()
	mm.transform_format = MultiMesh.TRANSFORM_3D
	mm.mesh = quad
	mm.instance_count = count
	var rows := PackedFloat32Array()
	rows.resize(count * 12)
	for i in count:
		rows[i * 12] = 1.0
		rows[i * 12 + 5] = 1.0
		rows[i * 12 + 10] = 1.0
	mm.buffer = rows
	return _layer(shader, mm)


func _layer(shader: String, mm: MultiMesh) -> MultiMeshInstance3D:
	var n := MultiMeshInstance3D.new()
	n.multimesh = mm
	_plain(n, shader)
	n.custom_aabb = AABB(Vector3(-300, -50, -300), Vector3(600, 150, 600))
	add_child(n)
	return n


func _plain(n: GeometryInstance3D, shader: String) -> void:
	var m := ShaderMaterial.new()
	m.shader = load("res://shaders/%s.gdshader" % shader)
	m.render_priority = 20
	n.material_override = m
	n.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	n.gi_mode = GeometryInstance3D.GI_MODE_DISABLED
	n.ignore_occlusion_culling = true
	n.layers = 2


func _make_drips() -> MultiMeshInstance3D:
	var e := FileAccess.get_file_as_bytes("res://assets/eaves.bin").to_float32_array()
	var points := e.size() / 4
	var mm := MultiMesh.new()
	mm.transform_format = MultiMesh.TRANSFORM_3D
	mm.use_custom_data = true
	mm.mesh = QuadMesh.new()
	mm.instance_count = points * 2
	for i in points * 2:
		var k := (i % points) * 4
		mm.set_instance_transform(i, Transform3D(Basis.IDENTITY, Vector3(e[k], e[k + 1], e[k + 2])))
		mm.set_instance_custom_data(i, Color(e[k + 3], float(i / points), 0, 0))
	return _layer("drip", mm)


## 水膜：马路、人行道各自的网格再画一遍，材质换成 wet.gdshader。远的不画
func _make_film() -> void:
	var mats := {}
	for cls in ["road", "ground"]:
		var m := ShaderMaterial.new()
		m.shader = load("res://shaders/wet.gdshader")
		m.render_priority = -5
		m.set_shader_parameter("mottle_map", load("res://assets/tex/surface-mottle.png"))
		m.set_shader_parameter("paving", 1.0 if cls == "ground" else 0.0)
		mats[cls] = m
	# 站前广场的地砖和墙是同一个网格，这里铺一张平的（广场是平地，高 0.02 米）
	var plaza := MeshInstance3D.new()
	var plane := PlaneMesh.new()
	plane.size = Vector2(38.0, 24.5)
	plaza.mesh = plane
	plaza.position = Vector3(-3.0, 0.02, -28.0)
	plaza.material_override = mats.ground
	plaza.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	plaza.gi_mode = GeometryInstance3D.GI_MODE_DISABLED
	plaza.layers = 2
	add_child(plaza)
	_film.append(plaza)
	for src: Node in get_parent().get_node("Static").get_children():
		for cls: String in mats:
			if src is MeshInstance3D and ("_%s_" % cls) in src.name and not String(src.name).begins_with("far"):
				var n := MeshInstance3D.new()
				n.mesh = src.mesh
				n.material_override = mats[cls]
				n.transform = src.transform
				n.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
				n.gi_mode = GeometryInstance3D.GI_MODE_DISABLED
				n.layers = 2
				n.visibility_range_end = 120.0
				add_child(n)
				_film.append(n)


## 两层圆筒，半径 14 和 30 米
func _make_curtain() -> MeshInstance3D:
	var pos := PackedVector3Array()
	var idx := PackedInt32Array()
	const SIDES := 48
	for r: float in [30.0, 14.0]:
		var from := pos.size()
		for i in SIDES + 1:
			var a := TAU * i / SIDES
			pos.append(Vector3(sin(a) * r, -r * 0.8, cos(a) * r))
			pos.append(Vector3(sin(a) * r, r * 0.8, cos(a) * r))
		for i in SIDES:
			var k := from + i * 2
			idx.append_array([k, k + 1, k + 2, k + 1, k + 3, k + 2])
	var a := []
	a.resize(Mesh.ARRAY_MAX)
	a[Mesh.ARRAY_VERTEX] = pos
	a[Mesh.ARRAY_INDEX] = idx
	var mesh := ArrayMesh.new()
	mesh.add_surface_from_arrays(Mesh.PRIMITIVE_TRIANGLES, a)
	var n := MeshInstance3D.new()
	n.mesh = mesh
	_plain(n, "rain_far")
	n.material_override.render_priority = 19
	n.custom_aabb = AABB(Vector3(-300, -50, -300), Vector3(600, 150, 600))
	add_child(n)
	return n


## 一条带分叉的闪电
func _make_bolt(random_seed: int) -> MeshInstance3D:
	var rng := RandomNumberGenerator.new()
	rng.seed = random_seed
	var lines: Array = []
	_grow(rng, lines, 0.0, 1250.0, -40.0, (rng.randf() - 0.5) * 0.7, 1.0, 0)
	var pos := PackedVector3Array()
	var data := PackedFloat32Array()
	var idx := PackedInt32Array()
	for l: Array in lines:
		var k := pos.size()
		for i in 4:
			pos.append(Vector3(l[2] if i > 1 else l[0], l[3] if i > 1 else l[1], 0))
			data.append_array([l[2] - l[0], l[3] - l[1], l[4], 1.0 if i % 2 else -1.0])
		idx.append_array([k, k + 1, k + 2, k + 2, k + 1, k + 3])
	var a := []
	a.resize(Mesh.ARRAY_MAX)
	a[Mesh.ARRAY_VERTEX] = pos
	a[Mesh.ARRAY_CUSTOM0] = data
	a[Mesh.ARRAY_INDEX] = idx
	var mesh := ArrayMesh.new()
	mesh.add_surface_from_arrays(Mesh.PRIMITIVE_TRIANGLES, a, [], {}, Mesh.ARRAY_CUSTOM_RGBA_FLOAT << Mesh.ARRAY_FORMAT_CUSTOM0_SHIFT)
	var n := MeshInstance3D.new()
	n.mesh = mesh
	_plain(n, "bolt")
	n.material_override.render_priority = 0
	n.extra_cull_margin = 100.0
	add_child(n)
	n.visible = false
	return n


func _grow(rng: RandomNumberGenerator, lines: Array, x: float, y: float, end: float, lean: float, width: float, depth: int) -> void:
	while y > end and lines.size() < 420:
		var step := 14.0 + 34.0 * rng.randf()
		var nx := x + (rng.randf() - 0.5) * 46.0 + lean * step
		var ny := y - step
		lines.append([x, y, nx, ny, width])
		if depth < 3 and rng.randf() < (0.12 if depth else 0.2):
			_grow(rng, lines, nx, ny, maxf(end, ny - (100.0 + 380.0 * rng.randf()) / (depth + 1)), lean + (-1.0 if rng.randf() < 0.5 else 1.0) * (0.5 + rng.randf() * 0.8), width * 0.45, depth + 1)
		x = nx
		y = ny
		width *= 0.93 if depth else 0.995
		lean *= 0.9 if depth else 0.8
