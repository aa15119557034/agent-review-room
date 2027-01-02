class_name Lamps
extends Node3D
## 夜灯。整条街的灯光烘在一张体积图里（tools/bake_light.py），不占真灯；
## 真灯只有 POOL 盏，跟着人走，给最近的灯具补高光和影子。同时亮着的真灯永远不超过 POOL。

const POOL := 14
const SHADOWED := 1
const REACH := 26.0

var _spots: Array = []
var _lights: Array[OmniLight3D] = []
var _held: Array[int] = []
var _tick := 0.0


func setup() -> void:
	var meta: Dictionary = JSON.parse_string(FileAccess.get_file_as_string("res://assets/glow.json"))
	var d := Vector3i(int(meta.dims[0]), int(meta.dims[1]), int(meta.dims[2]))
	var bytes := FileAccess.get_file_as_bytes("res://assets/glow.bin")
	var slices: Array[Image] = []
	var each := d.x * d.y * 4
	for z in d.z:
		slices.append(Image.create_from_data(d.x, d.y, false, Image.FORMAT_RGBA8, bytes.slice(z * each, (z + 1) * each)))
	var tex := ImageTexture3D.new()
	tex.create(Image.FORMAT_RGBA8, d.x, d.y, d.z, false, slices)
	set_meta("volume", tex)
	RenderingServer.global_shader_parameter_set("glow_volume", tex)
	RenderingServer.global_shader_parameter_set("glow_box", Vector4(meta.lo[0], meta.lo[1], meta.lo[2], 0.35))
	var s := Vector3(d) * float(meta.voxel)
	RenderingServer.global_shader_parameter_set("glow_size", Vector4(s.x, s.y, s.z, meta.peak))
	# 三米之内只留最亮的一盏
	for l: Dictionary in meta.lamps:
		var p := Vector3(l.p[0], l.p[1], l.p[2])
		if not _spots.any(func(o): return o.p.distance_squared_to(p) < 9.0):
			_spots.append({"p": p, "c": Color(l.c[0], l.c[1], l.c[2]).linear_to_srgb(), "w": float(l.w), "street": l.has("street")})
	for i in POOL:
		var o := OmniLight3D.new()
		o.omni_range = 5.5
		o.light_size = 0.12
		o.light_energy = 0.0
		o.shadow_enabled = i < SHADOWED
		o.shadow_caster_mask = 0xFFFFFFFF & ~(1 << 19)
		o.visible = false
		_lights.append(o)
		_held.append(-1)
		add_child(o)
	print("lamp spots %d, pool %d" % [_spots.size(), POOL])


func _process(delta: float) -> void:
	_tick -= delta
	var cam := get_viewport().get_camera_3d()
	if cam == null:
		return
	if _tick <= 0.0:
		_tick = 0.3
		_choose(cam.global_position - cam.global_basis.z * 5.0)
	var gain: float = get_parent().daylight.look.get("lamp", 0.3)
	for i in POOL:
		var l := _lights[i]
		var goal := 0.0
		if _held[i] >= 0:
			var s: Dictionary = _spots[_held[i]]
			if l.position != s.p:
				if l.light_energy > 0.01: # 先暗下去再搬走，看不出跳
					l.light_energy = maxf(l.light_energy - delta * 3.0, 0.0)
					continue
				l.position = s.p
				l.light_color = s.c
				l.omni_range = 13.0 if s.street else 5.5 # 高杆路灯照得到路面；湿路上的光带靠它
				l.light_specular = 0.9 if s.street else 1.0
			# 白天只留一点：招牌前的小灯离板子只有十几厘米，不压会在招牌上亮出一团光斑
			goal = s.w * (3.0 if s.street else 1.0) * (0.35 + 0.75 * gain) * lerpf(0.2, 1.0, smoothstep(0.3, 1.0, gain)) * (1.0 - smoothstep(REACH * 0.6, REACH, cam.global_position.distance_to(s.p)))
		l.light_energy = move_toward(l.light_energy, goal, delta * 3.0)
		l.visible = l.light_energy > 0.01


## 已经在用的灯尽量留在原位，只替换掉队的
func _choose(at: Vector3) -> void:
	var order := range(_spots.size())
	order = order.filter(func(i): return _spots[i].p.distance_squared_to(at) < REACH * REACH)
	order.sort_custom(func(a, b): return _spots[a].p.distance_squared_to(at) / _spots[a].w < _spots[b].p.distance_squared_to(at) / _spots[b].w)
	order.resize(mini(order.size(), POOL))
	for i in POOL:
		if _held[i] in order:
			order.erase(_held[i])
		else:
			_held[i] = -1
	for i in POOL:
		if _held[i] < 0 and order.size():
			_held[i] = order.pop_front()
