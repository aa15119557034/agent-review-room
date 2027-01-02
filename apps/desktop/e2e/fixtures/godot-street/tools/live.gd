extends Node
## 调色用的常驻模式：main.gd 收到 --live=目录 时挂上。目录里出现 cmd.gd 就执行其中的 run(main)，做完写 done。
## 着色器改了会自动重新载入。空着时不渲染，省处理器。用 tools/live.sh 发命令。
var dir := ""
var main: Node3D
var _seen := {}


func _ready() -> void:
	_scan()
	RenderingServer.render_loop_enabled = false
	_mark("ready")
	while true:
		await get_tree().create_timer(0.2).timeout
		if not FileAccess.file_exists(dir + "/cmd.gd"):
			continue
		var s := GDScript.new()
		s.source_code = FileAccess.get_file_as_string(dir + "/cmd.gd")
		DirAccess.remove_absolute(dir + "/cmd.gd")
		if s.reload() == OK:
			_scan()
			RenderingServer.render_loop_enabled = true
			await s.new().run(main, self)
			RenderingServer.render_loop_enabled = false
		_mark("done")


func _mark(id: String) -> void:
	FileAccess.open(dir + "/" + id, FileAccess.WRITE).store_string("1")


func _scan() -> void:
	var files: Array[String] = []
	for f in DirAccess.get_files_at("res://shaders"):
		if f.ends_with(".gdshader") or f.ends_with(".gdshaderinc"):
			files.append("res://shaders/" + f)
	var inc := false
	for f in files:
		var t := FileAccess.get_file_as_string(f)
		if _seen.has(f) and _seen[f] != t:
			if f.ends_with("inc"):
				inc = true
				load(f).code = t
			else:
				load(f).code = t
			print("reload ", f)
		_seen[f] = t
	if inc:
		for f in files:
			if f.ends_with(".gdshader"):
				var sh: Shader = load(f)
				sh.code = _seen[f] + "\n"
				sh.code = _seen[f]


func frames(n: int) -> void:
	for i in n:
		await RenderingServer.frame_post_draw


## 1600x900 画面里的一块，按原大小渲染
func shot(view: String, box: Rect2i, file: String, n := 7) -> void:
	main.args.erase("at")
	var bits := view.split("@")
	if bits.size() == 3:
		main.args.at = bits[1].replace("/", ",")
		main.args.look = bits[2].replace("/", ",")
		main.camera.fov = 60.0
	main.args.view = bits[0]
	main.camera.projection = Camera3D.PROJECTION_PERSPECTIVE
	main._fix_view()
	var cam: Camera3D = main.camera
	var fov := cam.fov
	if get_window().size != box.size:
		get_window().size = box.size
	var tall := 2.0 * cam.near * tan(deg_to_rad(fov) / 2.0)
	var mid := Vector2(box.position) + Vector2(box.size) / 2.0
	cam.set_frustum(tall * box.size.y / 900.0, Vector2((mid.x - 800.0) / 900.0, (450.0 - mid.y) / 900.0) * tall, cam.near, cam.far)
	await frames(n)
	get_viewport().get_texture().get_image().save_png(file)
	cam.set_perspective(fov, cam.near, cam.far)


## 整个画面，缩小渲染，看大关系
func wide(view: String, file: String, n := 7) -> void:
	main.args.erase("at")
	main.args.view = view
	if get_window().size != Vector2i(800, 450):
		get_window().size = Vector2i(800, 450)
	main._fix_view()
	await frames(n)
	get_viewport().get_texture().get_image().save_png(file)
