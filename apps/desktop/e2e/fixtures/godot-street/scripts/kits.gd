class_name Kits
extends Node3D
## 街道零件：扫 assets/kits/*/placement.json，摆上新模型，按 replaces 把原来的物件藏起来。
## 新的零件包放进 kits/ 并导入后就生效，不用改代码。

const TOON := preload("res://shaders/toon_model.gdshader")
const FOLDER := "res://assets/kits/"

var _mats := {}


func setup(props: Node3D, origin: Vector3) -> void:
	for dir in DirAccess.get_directories_at(FOLDER):
		var path := FOLDER + dir + "/"
		if not FileAccess.file_exists(path + "placement.json"):
			continue
		var plan: Dictionary = JSON.parse_string(FileAccess.get_file_as_string(path + "placement.json"))
		for item: Dictionary in plan.items:
			var scene: PackedScene = load(path + item.file)
			if scene == null:
				push_warning("零件缺模型：" + path + item.file)
				continue
			var n: Node3D = scene.instantiate()
			var q: Array = item.quaternion
			n.transform = Transform3D(Basis(Quaternion(q[0], q[1], q[2], q[3]).normalized()).scaled(Vector3.ONE * float(item.get("scale", 1))),
				Vector3(item.position[0], item.position[1], item.position[2]) - origin)
			add_child(n)
			_dress(n)
			_hide(props, String(item.get("replaces", "")), n.position)


## "group named keiVan"：名字里有 keiVan、又离新模型最近的那件
func _hide(props: Node3D, rule: String, at: Vector3) -> void:
	var key := rule.get_slice("named ", 1).strip_edges() if "named " in rule else rule
	if key.is_empty():
		return
	var best: Node3D = null
	for p: Node3D in props.get_children():
		if p.visible and key in p.name and p.position.distance_to(at) < 3.0 and (best == null or p.position.distance_to(at) < best.position.distance_to(at)):
			best = p
	if best:
		best.visible = false
	else:
		push_warning("没找到要替换的物件：" + rule)


func _dress(root: Node3D) -> void:
	for m: MeshInstance3D in root.find_children("*", "MeshInstance3D", true, false):
		m.gi_mode = GeometryInstance3D.GI_MODE_DISABLED
		m.visibility_range_end = 160.0
		for i in m.mesh.get_surface_count():
			var src := m.mesh.surface_get_material(i) as BaseMaterial3D
			if src:
				m.set_surface_override_material(i, _convert(src))


func _convert(src: BaseMaterial3D) -> Material:
	if _mats.has(src):
		return _mats[src]
	var out: Material
	if src.transparency != BaseMaterial3D.TRANSPARENCY_DISABLED:
		var g: StandardMaterial3D = src.duplicate()
		g.vertex_color_use_as_albedo = false
		g.roughness = 0.05
		out = g
	else:
		var m := ShaderMaterial.new()
		m.shader = TOON
		m.set_shader_parameter("base_color", src.albedo_color)
		if src.albedo_texture:
			m.set_shader_parameter("albedo_map", src.albedo_texture)
		m.set_shader_parameter("roughness_value", src.roughness)
		m.set_shader_parameter("metallic_value", src.metallic)
		if src.roughness_texture:
			m.set_shader_parameter("orm_map", src.roughness_texture)
		if src.emission_enabled:
			m.set_shader_parameter("emission_color", src.emission * src.emission_energy_multiplier)
			if src.emission_texture:
				m.set_shader_parameter("emission_map", src.emission_texture)
		out = m
	_mats[src] = out
	return out
