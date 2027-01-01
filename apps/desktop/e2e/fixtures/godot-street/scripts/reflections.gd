class_name Reflections
extends Node3D
## 反射：沿街几个反射探头，加两张对街照片给朝街的橱窗。都是拍一次就定格，换钟点才重拍。

const EYE := Vector3(-5.6, 2.0, 0.5)
const PROBES := [Vector3(-5.6, 2.4, -26), Vector3(-5.6, 2.4, -2), Vector3(-5.6, 2.8, 20), Vector3(-5.6, 3.6, 46), Vector3(9.0, 3.0, 11.0)]
const SHOT_GAP := 0.3      ## 两张橱窗照片之间隔这么多秒
const FLOW_STEP := 1.0     ## 时间在走时，隔这么多小时才重拍一轮
const GAP := 1.5           ## 而且一次只拍一个探头，隔这么多秒（引擎在一帧里画完六个面，之后六帧做模糊；所以要让一个探头本身便宜）
const LAYERS := 0x7FFFD    ## 第 2 层是小件和近处的细树，不拍；第 20 层是 SDFGI 的替身。第 3 层是只给这里看的简树

var follow_time := true
var _probes: Array[ReflectionProbe] = []
var _shots: Array[SubViewport] = []
var _shot_hour := -99.0
var _left := 0
var _wait := 0.0
var _queue: Array[ReflectionProbe] = []
var gloomy := false       ## 阴天、雨雪雾，weather.gd 写
var flowing := false      ## 时间在走


func setup() -> void:
	for p: Vector3 in PROBES:
		var r := ReflectionProbe.new()
		r.position = p
		r.size = Vector3(34, 16, 28) if p.x < 0.0 else Vector3(18, 12, 18)
		r.max_distance = 600.0
		r.box_projection = true
		r.enable_shadows = true
		r.ambient_mode = ReflectionProbe.AMBIENT_DISABLED
		r.mesh_lod_threshold = 8.0
		r.cull_mask = LAYERS
		add_child(r)
		_probes.append(r)
	var glass: ShaderMaterial = load("res://assets/materials/glass.tres")
	for side in ["west", "east"]:
		var v := SubViewport.new()
		v.size = Vector2i(1024, 512)
		v.world_3d = get_world_3d()
		v.render_target_update_mode = SubViewport.UPDATE_DISABLED
		add_child(v)
		var cam := Camera3D.new()
		cam.position = EYE
		cam.rotation = Vector3(0, PI / 2 if side == "west" else -PI / 2, 0)
		cam.fov = 80.0
		cam.near = 0.1
		cam.far = 2000.0
		cam.cull_mask = LAYERS
		v.mesh_lod_threshold = 3.0
		v.add_child(cam)
		cam.make_current()
		_shots.append(v)
		glass.set_shader_parameter("shot_" + side, v.get_texture())
	glass.set_shader_parameter("shot_eye", EYE)
	glass.set_shader_parameter("shot_on", 1.0)


## 省电档只在换钟点超过半小时才重拍
func refresh(hour: float) -> void:
	var gone := absf(wrapf(hour - _shot_hour, -12.0, 12.0)) if _shot_hour >= 0.0 else 99.0
	if _probes.is_empty() or gone < (FLOW_STEP if flowing else 0.1 if follow_time else 0.5) or _queue.size():
		return
	_shot_hour = hour
	_left = _shots.size()
	_queue = _probes.duplicate()
	if not flowing:
		_all_now()


## 天气换完了：反射要跟上。at_once 是出图用，平时一次只拍一个探头
func weather_changed(at_once: bool) -> void:
	if _probes.is_empty() or _shot_hour < 0.0:
		return
	_left = _shots.size()
	_queue = _probes.duplicate()
	if at_once:
		_all_now()


func _all_now() -> void:
	while _left > 0:
		_next_shot()
	while _queue.size():
		_next_probe()


## 橱窗照片用一份省掉屏幕特效的环境：每个视口都会自建一套 SDFGI（四层体素从头算、占几百兆显存），为一张照片不值
func _next_shot() -> void:
	_left -= 1
	var env: Environment = get_parent().daylight.env.duplicate()
	env.sdfgi_enabled = false
	env.ssao_enabled = false
	env.ssil_enabled = false
	env.ssr_enabled = false
	env.volumetric_fog_enabled = false
	env.glow_enabled = false
	(_shots[_left].get_child(0) as Camera3D).environment = env
	_shots[_left].render_target_update_mode = SubViewport.UPDATE_ONCE


## 改一下范围会让引擎重拍
func _next_probe() -> void:
	var r: ReflectionProbe = _queue.pop_front()
	# 阴雨雪雾里没有太阳影子，远处也看不见：不画影子、只拍近处，一个探头便宜好几倍，换天气不顿
	var far := 180.0 if gloomy else 600.0
	r.enable_shadows = not gloomy and _shot_hour > 5.0 and _shot_hour < 19.0 # 月光的影子在倒影里看不出
	r.mesh_lod_threshold = 12.0 if gloomy else 8.0
	r.max_distance = far if r.max_distance != far else far + 1.0
	_wait = GAP


## 一帧里最多动一样：先两张照片，再一个个探头
func _process(delta: float) -> void:
	_wait -= delta
	if _wait > 0.0:
		return
	if _left > 0:
		_next_shot()
		_wait = SHOT_GAP
	elif _queue.size():
		_next_probe()


func _exit_tree() -> void:
	if _shots.size(): # 玻璃材质是共用资源，活得比视口久，先松开照片
		var glass: ShaderMaterial = load("res://assets/materials/glass.tres")
		glass.set_shader_parameter("shot_west", null)
		glass.set_shader_parameter("shot_east", null)
