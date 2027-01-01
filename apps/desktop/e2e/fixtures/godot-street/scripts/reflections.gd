class_name Reflections
extends Node3D
## 反射：沿街几个反射探头，加两张对街照片给朝街的橱窗。都是拍一次就定格，换钟点才重拍。

const EYE := Vector3(-5.6, 2.0, 0.5)
const PROBES := [Vector3(-5.6, 2.4, -26), Vector3(-5.6, 2.4, -2), Vector3(-5.6, 2.8, 20), Vector3(-5.6, 3.6, 46), Vector3(9.0, 3.0, 11.0)]
const SHOT_FRAMES := 5
const FLOW_STEP := 1.0     ## 时间在走时，隔这么多小时才重拍一轮
const GAP := 1.5           ## 而且一次只拍一个探头，隔这么多秒（引擎拍一个探头要在一帧里画六面）
const LAYERS := 0xFFFFD    ## 第 2 层是小件，不拍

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
		r.mesh_lod_threshold = 4.0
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
	_left = SHOT_FRAMES * _shots.size()
	_queue = _probes.duplicate()
	if not flowing:
		while _queue.size():
			_next_probe()


## 天气换完了：反射要跟上。at_once 是出图用，平时一次只拍一个探头
func weather_changed(at_once: bool) -> void:
	if _probes.is_empty() or _shot_hour < 0.0:
		return
	_left = SHOT_FRAMES * _shots.size()
	_queue = _probes.duplicate()
	while at_once and _queue.size():
		_next_probe()


## 改一下范围会让引擎重拍
func _next_probe() -> void:
	var r: ReflectionProbe = _queue.pop_front()
	# 阴雨雪雾里没有太阳影子，远处也看不见：不画影子、只拍近处，一个探头便宜好几倍，换天气不顿
	var far := 180.0 if gloomy else 600.0
	r.enable_shadows = not gloomy
	r.mesh_lod_threshold = 12.0 if gloomy else 4.0
	r.max_distance = far if r.max_distance != far else far + 1.0
	_wait = GAP


## 两张照片轮流拍，每帧最多多画一张；探头见 GAP
func _process(delta: float) -> void:
	_wait -= delta
	if _wait <= 0.0 and _queue.size():
		_next_probe()
	if _left > 0:
		_left -= 1
		_shots[_left / SHOT_FRAMES].render_target_update_mode = SubViewport.UPDATE_ONCE
