class_name Water
extends Node3D
## 水面：现在是静止反光的占位材质。以后的水面模拟换掉这里的材质即可（节点在 water 组：garden_pond、hill_stream、hill_waterfall）。

var _mats: Array[ShaderMaterial] = []


func setup(data: Dictionary) -> void:
	var root: Node3D = load("res://assets/water.scn").instantiate()
	add_child(root)
	for n: MeshInstance3D in root.get_children():
		var pond := n.name == "garden_pond"
		n.material_override = _make({} if pond else {"shallow": Color(0.55, 0.68, 0.7), "clarity": 0.8})
	var sea := MeshInstance3D.new()
	sea.name = "sea"
	var plane := PlaneMesh.new()
	plane.size = Vector2(14000, 14000)
	sea.mesh = plane
	sea.position.y = data.water.sea.surfaceY
	sea.gi_mode = GeometryInstance3D.GI_MODE_DISABLED
	sea.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	sea.material_override = _make({"opaque_water": true, "deep": Color(0.10, 0.42, 0.62), "shallow": Color(0.10, 0.42, 0.62), "ripple": 0.01})
	add_child(sea)
	add_meadow()


func _make(p: Dictionary) -> ShaderMaterial:
	var m := ShaderMaterial.new()
	m.shader = load("res://shaders/water.gdshader")
	for k: String in p:
		m.set_shader_parameter(k, p[k])
	_mats.append(m)
	return m


func set_sky(c: Vector3) -> void:
	for m in _mats:
		m.set_shader_parameter("sky_colour", c)


## 原版的岛屿地形是运行时生成的，没有导出；街区外面先铺一块草地，路的尽头才不会露出海面
func add_meadow() -> void:
	var land := MeshInstance3D.new()
	land.name = "meadow"
	var plane := PlaneMesh.new()
	plane.size = Vector2(760, 620)
	land.mesh = plane
	land.position = Vector3(-5, -1.3, 20)
	var m := StandardMaterial3D.new()
	m.albedo_color = Color(0.36, 0.52, 0.22)
	m.roughness = 1.0
	m.metallic_specular = 0.1
	land.material_override = m
	land.gi_mode = GeometryInstance3D.GI_MODE_DISABLED
	land.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	add_child(land)
