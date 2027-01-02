class_name Player
extends CharacterBody3D
## 第一人称走路：WASD 走，鼠标看，Shift 跑，Esc 放开鼠标。台阶和路沿自动迈上去。

const EYE := 1.6
const STEP := 0.36
const WALK := 1.9
const RUN := 4.6
## 能走的范围（以街角为原点，米），外面有看不见的墙
const BOUNDS := Rect2(-64, -74, 117, 189.6)
## 街的南头：z 大于第三个数以后，只有这个 x 区间能走（海边那段栏杆前的步道）
const SEA_END := [-17.7, 20.5, 109.0]

var camera: Camera3D
var control := true         ## 关掉后由脚本给 drive 赋值
var drive := Vector3.ZERO   ## 脚本驾驶时的水平速度
var _smooth_y := 0.0


func setup(cam: Camera3D) -> void:
	camera = cam
	var shape := CollisionShape3D.new()
	var cap := CapsuleShape3D.new()
	cap.radius = 0.24
	cap.height = 1.7
	shape.shape = cap
	shape.position.y = 0.85
	add_child(shape)
	floor_max_angle = deg_to_rad(50)
	floor_snap_length = 0.3


## pond 是池塘轮廓 [[x, z], ...]，围一圈，免得走进水里
static func add_walls(parent: Node3D, pond: Array) -> void:
	var body := StaticBody3D.new()
	body.name = "Bounds"
	var c := BOUNDS.get_center()
	for side: Array in [[Vector3.RIGHT, -BOUNDS.end.x], [Vector3.LEFT, BOUNDS.position.x], [Vector3.BACK, -BOUNDS.end.y], [Vector3.FORWARD, BOUNDS.position.y], [Vector3.DOWN, -6.0]]:
		var s := CollisionShape3D.new()
		var w := WorldBoundaryShape3D.new()
		w.plane = Plane(-side[0], side[1])
		s.shape = w
		body.add_child(s)
	var fence := PackedVector3Array()
	for i in pond.size():
		var a: Array = pond[i]
		var b: Array = pond[(i + 1) % pond.size()]
		var p := [Vector3(a[0], 0, a[1]), Vector3(b[0], 0, b[1]), Vector3(b[0], 4, b[1]), Vector3(a[0], 4, a[1])]
		fence.append_array([p[0], p[1], p[2], p[0], p[2], p[3]])
	for side in [[BOUNDS.position.x, SEA_END[0]], [SEA_END[1], BOUNDS.end.x]]:
		var block := CollisionShape3D.new()
		var box := BoxShape3D.new()
		box.size = Vector3(side[1] - side[0], 30, BOUNDS.end.y - SEA_END[2])
		block.shape = box
		block.position = Vector3((side[0] + side[1]) / 2.0, 0, (BOUNDS.end.y + SEA_END[2]) / 2.0)
		body.add_child(block)
	var ring := ConcavePolygonShape3D.new()
	ring.backface_collision = true
	ring.set_faces(fence)
	var s := CollisionShape3D.new()
	s.shape = ring
	body.add_child(s)
	parent.add_child(body)


## 把人放到某处的地面上
func place(at: Vector3, yaw := 0.0) -> void:
	global_position = Vector3(at.x, ground_at(at, at.y + 1.0) + 0.02, at.z)
	rotation.y = yaw
	velocity = Vector3.ZERO
	_smooth_y = global_position.y


func ground_at(at: Vector3, from: float) -> float:
	var q := PhysicsRayQueryParameters3D.create(Vector3(at.x, from, at.z), Vector3(at.x, from - 14.0, at.z))
	q.exclude = [get_rid()]
	var hit := get_world_3d().direct_space_state.intersect_ray(q)
	return hit.position.y if hit else 0.0


func _unhandled_input(e: InputEvent) -> void:
	if not control:
		return
	if e is InputEventMouseButton and e.pressed:
		Input.mouse_mode = Input.MOUSE_MODE_CAPTURED
	elif e.is_action_pressed("ui_cancel"):
		Input.mouse_mode = Input.MOUSE_MODE_VISIBLE
	elif e is InputEventMouseMotion and Input.mouse_mode == Input.MOUSE_MODE_CAPTURED:
		rotate_y(-e.relative.x * 0.0022)
		camera.rotation.x = clampf(camera.rotation.x - e.relative.y * 0.0022, -1.45, 1.45)


func _physics_process(delta: float) -> void:
	var want := drive
	if control:
		var i := Vector2(float(Input.is_physical_key_pressed(KEY_D)) - float(Input.is_physical_key_pressed(KEY_A)),
				float(Input.is_physical_key_pressed(KEY_S)) - float(Input.is_physical_key_pressed(KEY_W))).normalized()
		want = basis * Vector3(i.x, 0, i.y) * (RUN if Input.is_physical_key_pressed(KEY_SHIFT) else WALK)
	var flat := Vector3(velocity.x, 0, velocity.z).move_toward(want, delta * 18.0)
	velocity = Vector3(flat.x, velocity.y - 9.8 * delta if not is_on_floor() else -0.1, flat.z)
	if is_on_floor():
		_step_up(flat * delta)
	move_and_slide()
	if global_position.y < -5.0:
		place(Vector3(-5.6, 3.0, 12.0), rotation.y)


## 前面被矮东西挡住时，试着抬高、前移、再落下
func _step_up(motion: Vector3) -> void:
	if motion.length() < 0.001 or not test_move(global_transform, motion):
		return
	var up := global_transform.translated(Vector3.UP * STEP)
	var ahead := motion.normalized() * maxf(motion.length(), 0.08)
	if test_move(global_transform, Vector3.UP * STEP) or test_move(up, ahead):
		return
	var hit := KinematicCollision3D.new()
	if test_move(up.translated(ahead), Vector3.DOWN * STEP, hit) and hit.get_normal().y > 0.6:
		var rise := STEP + hit.get_travel().y
		if rise > 0.01:
			global_position += Vector3.UP * (rise + 0.01)


## 眼睛的高度慢慢跟上，迈台阶不会一跳
func _process(delta: float) -> void:
	if camera == null or camera.get_parent() != self:
		return
	_smooth_y = lerpf(_smooth_y, global_position.y, 1.0 - exp(-delta * 12.0)) if absf(_smooth_y - global_position.y) < 1.0 else global_position.y
	camera.position.y = EYE + _smooth_y - global_position.y
