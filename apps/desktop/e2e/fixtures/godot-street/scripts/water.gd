class_name Water
extends Node3D
## 水面：水景园的池塘、山上的溪流瀑布、远处的海，还有池里的锦鲤。波浪、倒影、折射、雨点圈都在 shaders/water.gdshader。


func setup(data: Dictionary) -> void:
	var root: Node3D = load("res://assets/water.scn").instantiate()
	add_child(root)
	for n: MeshInstance3D in root.get_children():
		n.material_override = _make({} if n.name == "garden_pond" else {"shallow": Color(0.75, 0.86, 0.88), "clarity": 1.4})
	var sea := MeshInstance3D.new()
	sea.name = "sea"
	var plane := PlaneMesh.new()
	plane.size = Vector2(14000, 14000)
	sea.mesh = plane
	sea.position.y = data.water.sea.surfaceY
	sea.gi_mode = GeometryInstance3D.GI_MODE_DISABLED
	sea.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	sea.material_override = _make({"is_sea": true})
	add_child(sea)
	add_meadow()
	add_bank()


func _make(p: Dictionary) -> ShaderMaterial:
	var m := ShaderMaterial.new()
	m.shader = load("res://shaders/water.gdshader")
	for k: String in p:
		m.set_shader_parameter(k, p[k])
	return m


## 岛屿地形在街区底下是空的，铺一块草地垫着；南边到路的尽头为止，再往外是导出的地形斜坡和海
func add_meadow() -> void:
	var land := MeshInstance3D.new()
	land.name = "meadow"
	var plane := PlaneMesh.new()
	plane.size = Vector2(760, 400)
	land.mesh = plane
	land.position = Vector3(-5, -1.3, -90)
	var m := StandardMaterial3D.new()
	m.albedo_color = Color(0.36, 0.52, 0.22)
	m.roughness = 1.0
	m.metallic_specular = 0.1
	land.material_override = m
	land.gi_mode = GeometryInstance3D.GI_MODE_DISABLED
	land.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	add_child(land)


## 街南头栏杆外的草坡：两边松树脚下是平的，中间一出栏杆就往下，让出海面
func add_bank() -> void:
	var st := SurfaceTool.new()
	st.begin(Mesh.PRIMITIVE_TRIANGLES)
	st.set_smooth_group(0)
	var at := func(i: int, j: int) -> Vector3:
		var x := -34.0 + i * 2.0
		var z := 115.75 + j * 1.0
		var pines := smoothstep(5.5, 10.0, absf(x - 3.0))
		var fall := maxf(z - (115.9 + 8.6 * pines + sin(x * 0.7) * 0.5), 0.0)
		var ends := maxf(absf(x - 4.0) - 24.0, 0.0)
		return Vector3(x, 3.76 - fall * 0.62 - ends * 0.35, z)
	for i in 38:
		for j in 26:
			for c: Array in [[0, 0], [1, 0], [1, 1], [0, 0], [1, 1], [0, 1]]:
				st.add_vertex(at.call(i + c[0], j + c[1]))
	st.index()
	st.generate_normals()
	var bank := MeshInstance3D.new()
	bank.name = "bank"
	bank.mesh = st.commit()
	bank.material_override = load("res://assets/materials/terrain.tres")
	bank.gi_mode = GeometryInstance3D.GI_MODE_DISABLED
	bank.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	add_child(bank)
