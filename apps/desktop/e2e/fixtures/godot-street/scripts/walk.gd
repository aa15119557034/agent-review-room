class_name Walk
extends Node
## 固定路线匀速走，量帧时间用。--walk=main 是内置路线：主街 → 广场 → 折回 → 水院 → 回街上。
## --walk=路径.json 用自己的路线：[[x, z], ...]，单位米。有几段会转头看两边。

const ROUTES := {
	"main": [[-0.5, 78], [-2.0, 60], [-3.6, 46], [-5.1, 28], [-5.6, 14], [-5.6, -10], [-4.5, -20], [-1.6, -26], [-8, -30], [-7.5, -18], [-5.6, -4], [-4.2, 3], [-2.2, 6.8],
		[0.8, 7.0], [1.0, 9.0], [1.0, 5.4], [-2.2, 7.4], [-5.0, 13], [-5.1, 30]],
}

var length := 0.0
var _points: PackedVector3Array = []
var _starts: PackedFloat32Array = []


func setup(route: String, player: Player) -> void:
	var list: Array = ROUTES[route] if ROUTES.has(route) else JSON.parse_string(FileAccess.get_file_as_string(route))
	for p: Array in list:
		var at := Vector3(p[0], 0, p[1])
		at.y = player.ground_at(at, 4.0 if _points.is_empty() else _points[-1].y + 1.0)
		if _points.size():
			length += _points[-1].distance_to(at)
		_points.append(at)
		_starts.append(length)


## 走了 d 米时的机位
func pose(d: float, player: Player) -> Transform3D:
	d = clampf(d, 0.0, length - 0.01)
	var i := 0
	while i < _starts.size() - 2 and _starts[i + 1] <= d:
		i += 1
	var at := _on(d)
	var ahead := _on(minf(d + 3.0, length)) - _on(maxf(d - 1.0, 0.0))
	var yaw := atan2(-ahead.x, -ahead.z)
	# 每 40 米里有 16 米边走边转头，左右轮流
	var turn := fposmod(d, 40.0)
	var side := 1.0 if int(d / 40.0) % 2 == 0 else -1.0
	yaw += side * 1.2 * smoothstep(20.0, 25.0, turn) * (1.0 - smoothstep(31.0, 36.0, turn))
	at.y = lerpf(_points[i].y, _points[mini(i + 1, _points.size() - 1)].y, inverse_lerp(_starts[i], _starts[i + 1], d))
	at.y = player.ground_at(at, at.y + 0.9) + Player.EYE
	return Transform3D(Basis(Vector3.UP, yaw), at)


func _on(d: float) -> Vector3:
	for i in _points.size() - 1:
		if d <= _starts[i + 1]:
			return _points[i].lerp(_points[i + 1], inverse_lerp(_starts[i], _starts[i + 1], d))
	return _points[-1]


## 路线上有没有一头扎进墙里的地方
func check(player: Player) -> void:
	var ball := SphereShape3D.new()
	ball.radius = 0.15
	var q := PhysicsShapeQueryParameters3D.new()
	q.shape = ball
	var bad := PackedFloat32Array()
	for d in range(0, int(length)):
		q.transform = Transform3D(Basis.IDENTITY, pose(d, player).origin)
		if player.get_world_3d().direct_space_state.intersect_shape(q, 1).size():
			bad.append(d)
	print("route %.0f m, blocked at %s" % [length, bad])


## 碰撞自检：顶墙、上路沿、进水院、走到边界，打印位置
static func collision_test(player: Player) -> void:
	player.control = false
	for leg: Array in [["在街上", Vector3(-5.6, 1.5, 0.0), Vector3.ZERO, 30], ["往东走上人行道，顶住桜月堂", Vector3(-5.6, 1.5, 0.0), Vector3(1.9, 0, 0), 420],
			["往西上人行道，顶住便利店", Vector3(-5.6, 1.5, -5.0), Vector3(-1.9, 0, 0), 420], ["从街上走进水院，停在池边", Vector3(-5.6, 2.0, 8.6), Vector3(1.9, 0, 0), 420],
			["上车站台阶", Vector3(-1.4, 1.0, -30.0), Vector3(0, 0, -1.9), 600], ["往北走到边界", Vector3(-17.6, 1.5, -60.0), Vector3(0, 0, -4.6), 420],
			["往南走到边界", Vector3(-0.5, 6.0, 95.0), Vector3(0, 0, 4.6), 420], ["往西走到边界", Vector3(-50.0, 2.0, -19.4), Vector3(-4.6, 0, 0), 420],
			["往东走到边界", Vector3(40.0, 2.0, -19.4), Vector3(4.6, 0, 0), 420], ["顶住停着的小货车", Vector3(-3.0, 1.5, 4.0), Vector3(0, 0, -1.9), 300]]:
		player.place(leg[1])
		player.drive = Vector3.ZERO
		for i in 10:
			await player.get_tree().physics_frame
		var from := player.global_position
		var high := from.y
		player.drive = leg[2]
		for i in leg[3]:
			await player.get_tree().physics_frame
			high = maxf(high, player.global_position.y)
		print("collide %s: %s -> %s, 最高 %.2f, 着地 %s" % [leg[0], from.snappedf(0.01), player.global_position.snappedf(0.01), high, player.is_on_floor()])
