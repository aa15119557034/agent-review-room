class_name Moving
extends Node3D
## 会动的东西：列车按 120 秒一圈的时刻表进出站、道口、车站的钟、店门、锦鲤。
## 每帧只挪几个节点；旗、布、灯笼、风车在着色器里跟着风动（shaders/wind.gdshaderinc），锦鲤也是（shaders/koi.gdshader）。

const PERIOD := 120.0
const HALF := 18.0           ## 半列车长
const LIMIT := 402.0         ## 车站坐标里离站多远就藏起来
const STATION := -5.6        ## 车站坐标的 x 加这个就是场景坐标
const WHEEL := 0.43
const DOOR_SLIDE := 0.66
const TRAINS := {
	"train-A": {"dir": -1.0, "stop": 17.0, "arrive": 0.0, "depart": 48.0, "doors": [2.0, 44.0], "acc": 0.8, "top": 25.0, "cruise": 20.0, "brake": 0.75},
	"train-B": {"dir": 1.0, "stop": 17.0, "arrive": 32.0, "depart": 76.0, "doors": [34.0, 70.0], "acc": 0.8, "top": 25.0, "cruise": 18.0, "brake": 0.611},
}
const CROSSING_X := -12.0
const ARM_UP := 1.53
## 店门：节点、店门中心（场景坐标 xz）、多近才开、每扇挪多少
const DOORS := [
	{"at": Vector2(-13.18, -9.4), "near": 2.7, "speed": 1.5, "leaves": {"w1-auto-door_0": -0.95, "w1-auto-door_1": 0.95}},
]

var clock := 0.0            ## 时刻表走到第几秒
var player: Node3D
var closing := 0.0          ## 道口栏杆，0 抬起 1 放下
var _root: Node3D
var _trains: Array[Dictionary] = []
var _doors: Array[Dictionary] = []
var _wheels: Array[Dictionary] = []
var _arms: Array[Node3D] = []
var _lamps: Dictionary = {}
var _signals: Array = []
var _hands: Array[Dictionary] = []
var _busy: PackedByteArray   # 每 0.25 秒道口要不要响：1 有车从东来，2 从西来
var _hand_wait := 0.0


func setup(who: Node3D) -> void:
	player = who
	_root = load("res://assets/moving.scn").instantiate()
	add_child(_root)
	for id: String in TRAINS:
		var n := part(id)
		_trains.append({"node": n, "cfg": TRAINS[id], "left": _slides(n, "doorsNeg"), "right": _slides(n, "doorsPos"), "wheels": []})
	var sets := part("train-wheelsets")
	for i in sets.get_child_count():
		var w: Node3D = sets.get_child(i)
		var owner_train := _trains[0] if absf(w.position.z - sets.get_child(0).position.z) < 1.0 else _trains[1]
		owner_train.wheels.append({"node": w, "gap": w.global_position.x - owner_train.node.global_position.x})
	for i in 2:
		var arm := part("crossing_arm_%d_0" % i)
		if arm:
			_arms.append(arm)
	for id in ["lens0", "lens1", "arrowE", "arrowW", "react"]:
		_lamps[id] = _glow_copy(part("crossing_lamp_" + id), Color(1, 0.16, 0.1) if id.begins_with("lens") else Color(1, 0.72, 0.3) if id.begins_with("arrow") else Color(1, 0.94, 0.8))
	for d: Dictionary in DOORS:
		var leaves := []
		for id: String in d.leaves:
			var n := part(id)
			leaves.append({"node": n, "from": n.position, "by": d.leaves[id]})
		_doors.append({"at": _middle(leaves), "near": d.near, "speed": d.speed, "leaves": leaves, "open": 0.0})
	_timetable()
	_place_koi()


func part(id: String) -> Node3D:
	return _root.find_child(id, true, false)


func _process(delta: float) -> void:
	delta = minf(delta, 0.1)
	clock = fmod(clock + delta, PERIOD)
	for t in _trains:
		_run(t)
	_crossing(delta)
	_open_doors(delta)


# ---- 列车：位置只由时刻决定 ----

static func _gone(t: float, acc: float, top: float) -> float:
	var ta := top / acc
	return 0.5 * acc * t * t if t <= ta else 0.5 * acc * ta * ta + top * (t - ta)


## 车中心在车站坐标里的 x；藏起来时是 INF
static func train_x(cfg: Dictionary, at: float) -> float:
	var since := fposmod(at - cfg.arrive, PERIOD)
	var dwell := fposmod(cfg.depart - cfg.arrive, PERIOD)
	if since <= dwell:
		return cfg.stop
	var out: float = cfg.stop + cfg.dir * _gone(since - dwell, cfg.acc, cfg.top)
	if absf(out) <= LIMIT:
		return out
	var coming: float = cfg.stop - cfg.dir * _gone(fposmod(cfg.arrive - at, PERIOD), cfg.brake, cfg.cruise)
	return coming if absf(coming) <= LIMIT else INF


func _run(t: Dictionary) -> void:
	var x := train_x(t.cfg, clock)
	var n: Node3D = t.node
	var shown := x != INF
	if n.visible != shown:
		n.visible = shown
		for w: Dictionary in t.wheels:
			w.node.visible = shown
	if not shown or absf(n.position.x - x - STATION) < 0.0001 and t.has("still") and not _doors_moving(t.cfg):
		return
	t.still = true
	n.position.x = x + STATION
	var turn: float = -t.cfg.dir * (x - t.cfg.stop) / WHEEL
	var yaw: float = PI if t.cfg.dir < 0.0 else 0.0
	for w: Dictionary in t.wheels:
		w.node.global_position.x = n.global_position.x + w.gap
		w.node.rotation = Vector3(0, yaw, turn)
	var open := _door_state(t.cfg)
	for side in ["left", "right"]:
		for s: Node3D in t[side]:
			s.position.x = (-DOOR_SLIDE if side == "left" else DOOR_SLIDE) * open


func _doors_moving(cfg: Dictionary) -> bool:
	return clock >= cfg.doors[0] and clock <= cfg.doors[1] + 2.4


func _door_state(cfg: Dictionary) -> float:
	return smoothstep(0.0, 1.0, (clock - cfg.doors[0]) / 1.8) * (1.0 - smoothstep(0.0, 1.0, (clock - cfg.doors[1]) / 2.2))


func _slides(train: Node3D, key: String) -> Array:
	return train.get_children().filter(func(n): return key in String(n.name))


# ---- 道口 ----

## 一圈时刻表里道口什么时候响：车头到之前 25 秒、260 米内开始，车尾过去就停。开场算好，运行时只查表
func _timetable() -> void:
	var steps := int(PERIOD / 0.25)
	_busy.resize(steps)
	for id: String in TRAINS:
		var cfg: Dictionary = TRAINS[id]
		var hit := PackedInt32Array()
		for i in steps:
			var x := train_x(cfg, i * 0.25)
			if x != INF and absf(x - CROSSING_X) < HALF + 4.0:
				hit.append(i)
		for i in steps:
			for h in hit:
				var ahead := posmod(h - i, steps) * 0.25
				var x := train_x(cfg, i * 0.25)
				var stopped: bool = x == cfg.stop
				if ahead == 0.0 or ahead < 16.0 and x != INF and (not stopped or fposmod(cfg.depart - i * 0.25, PERIOD) < 8.0) and absf(x - CROSSING_X) < 260.0:
					_busy[i] |= 1 if cfg.dir < 0.0 else 2
					break


func _crossing(delta: float) -> void:
	var now := _busy[int(clock / 0.25) % _busy.size()]
	# 先响 3 秒再放杆，5 秒放到底，4 秒抬起
	_hand_wait = _hand_wait + delta if now else 0.0
	var before := closing
	if now and _hand_wait > 3.0:
		closing = minf(closing + delta / 5.0, 1.0)
	elif not now:
		closing = maxf(closing - delta / 4.0, 0.0)
	if closing != before or not has_meta("armed"):
		set_meta("armed", true)
		var e := smoothstep(0.0, 1.0, closing)
		for a in _arms:
			a.rotation.z = (1.0 - e) * ARM_UP - e * 0.012
	var beat := int(clock / 0.6) % 2
	for id: String in _lamps:
		var on := now > 0
		match id:
			"lens0": on = on and beat == 0
			"lens1": on = on and beat == 1
			"arrowE": on = now & 2
			"arrowW": on = now & 1
		if _lamps[id] and _lamps[id].visible != on:
			_lamps[id].visible = on


## 灯亮的样子：同一网格再叠一层会发光的，平时藏着
func _glow_copy(n: Node3D, c: Color) -> Node3D:
	if n == null:
		return null
	var group := Node3D.new()
	var m := StandardMaterial3D.new()
	m.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED
	m.albedo_color = c
	m.emission_enabled = true
	m.emission = c
	m.emission_energy_multiplier = 5.0
	m.grow = true
	m.grow_amount = 0.004
	var meshes := n.find_children("*", "MeshInstance3D", true, false)
	if n is MeshInstance3D:
		meshes.append(n)
	for mi: MeshInstance3D in meshes:
		var copy := MeshInstance3D.new()
		copy.mesh = mi.mesh
		copy.material_override = m
		copy.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
		copy.gi_mode = GeometryInstance3D.GI_MODE_DISABLED
		group.add_child(copy)
		copy.transform = _root.global_transform.affine_inverse() * mi.global_transform
	_root.add_child(group)
	group.visible = false
	return group


# ---- 店门 ----

func _middle(leaves: Array) -> Vector2:
	var sum := Vector3.ZERO
	for l: Dictionary in leaves:
		sum += l.node.global_position
	sum /= leaves.size()
	return Vector2(sum.x, sum.z)


func _open_doors(delta: float) -> void:
	var cam := get_viewport().get_camera_3d()
	if cam == null:
		return
	var here := Vector2(cam.global_position.x, cam.global_position.z)
	for d in _doors:
		var goal := 1.0 if here.distance_to(d.at) < d.near else 0.0
		if d.open == goal:
			continue
		d.open = move_toward(d.open, goal, delta * d.speed)
		var e := smoothstep(0.0, 1.0, d.open)
		for l: Dictionary in d.leaves:
			l.node.position = l.from + Vector3(l.by * e, 0, 0)


# ---- 锦鲤 ----

## 导出里只有一条原型，做成八条的 MultiMesh，游动在着色器里
func _place_koi() -> void:
	var group := _root.get_node("koi")
	var proto: MeshInstance3D = group.find_children("*", "MeshInstance3D", true, false)[0]
	var mm := MultiMesh.new()
	mm.transform_format = MultiMesh.TRANSFORM_3D
	mm.mesh = proto.mesh
	mm.instance_count = 8
	for i in 8:
		mm.set_instance_transform(i, Transform3D.IDENTITY)
	var n := MultiMeshInstance3D.new()
	n.name = "koi_school"
	n.multimesh = mm
	var m := ShaderMaterial.new()
	m.shader = load("res://shaders/koi.gdshader")
	m.set_shader_parameter("skins", load("res://assets/tex/koi.res"))
	n.material_override = m
	n.position = Vector3(5.8, 0.8848, 9.2)
	n.custom_aabb = AABB(Vector3(-3.6, -0.2, -3.2), Vector3(7.2, 0.4, 6.4))
	n.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	n.gi_mode = GeometryInstance3D.GI_MODE_DISABLED
	group.add_child(n)
	proto.visible = false
