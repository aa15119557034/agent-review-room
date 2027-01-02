extends SceneTree
## 把 tools/pack.py 的中间文件存成 Godot 资源（assets/ 下的 .res、.scn、材质）。
## 用法：godot --headless --path . --script res://tools/build.gd [-- --only=tex,mat,static,props,moving,plants,trees,hedges,mountain,proxy,water,collision,weather]

const B := "res://build/"
const A := "res://assets/"
## 每种分类用的着色器和默认渲染顺序
const CLASSES := {
	"solid": ["toon", 0], "double": ["toon_double", 0], "cut": ["toon_cutout", 0], "leaf": ["toon_leaf", 0], "plant": ["toon_plant", 0], "plant2": ["toon_plant_double", 0],
	"terrain": ["toon_terrain", 0], "wires": ["toon", 0], "ground": ["toon_ground", 0], "road": ["toon_road", 0], "glass": ["toon_glass", 5], "glassin": ["toon_glass", 4],
	"blend0": ["toon_blend", 0], "blend1": ["toon_blend", 1], "blend2": ["toon_blend", 2], "blend3": ["toon_blend", 3],
}
## 能看见的最远距离（米，再加半个格子）。0 是不限。
const BAND_RANGE := {0: 0.0, 1: 85.0, 2: 42.0, 3: 38.0}
const NO_SHADOW := ["terrain", "wires", "glass", "glassin", "blend0", "blend1", "blend2", "blend3"]
## 这些自己不投影，由替身投；leaf、cut 靠贴图镂空，还是自己投
const STAND_IN := ["solid", "double", "plant", "plant2", "ground", "road"]

var man: Dictionary
var geo: FileAccess
var mats := {}
var _proxy_info := {}
var _proxy_file: FileAccess


func _initialize() -> void:
	var only := PackedStringArray()
	for a in OS.get_cmdline_user_args():
		if a.begins_with("--only="):
			only = a.trim_prefix("--only=").split(",")
	man = JSON.parse_string(FileAccess.get_file_as_string(B + "manifest.json"))
	geo = FileAccess.open(B + "geometry.bin", FileAccess.READ)
	for d in ["tex", "materials"]:
		DirAccess.make_dir_recursive_absolute(A + d)
	for step in ["tex", "mat", "static", "props", "moving", "plants", "trees", "hedges", "mountain", "proxy", "water", "collision", "weather"]:
		if only.size() and not step in only:
			continue
		var t := Time.get_ticks_msec()
		call("_build_" + step)
		print("%s %.1f s" % [step, (Time.get_ticks_msec() - t) / 1000.0])
	OS.kill(OS.get_process_id()) # 软件显卡上正常退出会卡很久


# ---- 贴图 ----

func _build_tex() -> void:
	for kind: String in man.textures:
		var images: Array[Image] = []
		images.resize(int(man.textures[kind]))
		var work := func(i: int) -> void:
			var img := Image.load_from_file(ProjectSettings.globalize_path(B + "tex/%s_%03d.png" % [kind, i]))
			img.convert(Image.FORMAT_RGBA8)
			img.generate_mipmaps(kind == "normal")
			img.compress(Image.COMPRESS_BPTC, Image.COMPRESS_SOURCE_GENERIC)
			images[i] = img
		WorkerThreadPool.wait_for_group_task_completion(WorkerThreadPool.add_group_task(work, images.size(), 2))
		var tex := Texture2DArray.new()
		tex.create_from_images(images)
		ResourceSaver.save(tex, A + "tex/array_%s.res" % kind, ResourceSaver.FLAG_COMPRESS)


## 扫描的石头、抹灰各一层
func _scans() -> void:
	for kind in ["color", "normal"]:
		var images: Array[Image] = []
		for id in ["stone", "plaster"]:
			var img := Image.load_from_file(ProjectSettings.globalize_path("res://../out-street/textures/scan-%s-%s.jpg" % [id, kind]))
			img.convert(Image.FORMAT_RGBA8)
			img.generate_mipmaps(kind == "normal")
			img.compress(Image.COMPRESS_BPTC, Image.COMPRESS_SOURCE_GENERIC)
			images.append(img)
		var tex := Texture2DArray.new()
		tex.create_from_images(images)
		ResourceSaver.save(tex, A + "tex/scan_%s.res" % kind, ResourceSaver.FLAG_COMPRESS)


func _build_mat() -> void:
	_scans()
	var n := int(man.params.count)
	var img := Image.create_from_data(n, 6, false, Image.FORMAT_RGBAF, FileAccess.get_file_as_bytes(B + "params.bin"))
	ResourceSaver.save(ImageTexture.create_from_image(img), A + "tex/params.res")
	for cls: String in CLASSES:
		var m := ShaderMaterial.new()
		m.resource_name = cls
		m.shader = load("res://shaders/%s.gdshader" % CLASSES[cls][0])
		m.render_priority = CLASSES[cls][1]
		m.set_shader_parameter("params", load(A + "tex/params.res"))
		for s in ["2048", "1024", "512", "256"]:
			m.set_shader_parameter("maps_" + s, load(A + "tex/array_%s.res" % s))
		if cls in ["solid", "double", "plant2", "cut"]:
			m.set_shader_parameter("normal_maps", load(A + "tex/array_normal.res"))
		if cls in ["ground", "road", "solid"]:
			m.set_shader_parameter("mottle_map", load(A + "tex/surface-mottle.png"))
		if cls in ["ground", "solid"]:
			m.set_shader_parameter("scan_color", load(A + "tex/scan_color.res"))
			m.set_shader_parameter("scan_normal", load(A + "tex/scan_normal.res"))
		if cls == "road":
			m.set_shader_parameter("wet_mask", load(A + "tex/wet-road-mask.png"))
		ResourceSaver.save(m, A + "materials/%s.tres" % cls)


func _mat(cls: String) -> Material:
	if not mats.has(cls):
		mats[cls] = load(A + "materials/%s.tres" % cls)
	return mats[cls]


# ---- 网格 ----

func _bytes(span: Array) -> PackedByteArray:
	geo.seek(int(span[0]))
	return geo.get_buffer(int(span[1]))


func _arrays(s: Dictionary) -> Array:
	var a := []
	a.resize(Mesh.ARRAY_MAX)
	a[Mesh.ARRAY_VERTEX] = _bytes(s.pos).to_vector3_array()
	a[Mesh.ARRAY_NORMAL] = _bytes(s.nrm).to_vector3_array()
	a[Mesh.ARRAY_COLOR] = _bytes(s.col).to_color_array()
	a[Mesh.ARRAY_TEX_UV] = _bytes(s.uv).to_vector2_array()
	a[Mesh.ARRAY_TEX_UV2] = _bytes(s.uv2).to_vector2_array()
	a[Mesh.ARRAY_CUSTOM0] = _bytes(s.mat).to_float32_array()
	a[Mesh.ARRAY_INDEX] = _bytes(s.idx).to_int32_array()
	return a


func _mesh(surfaces: Dictionary, lods := true) -> ArrayMesh:
	var im := ImporterMesh.new()
	for cls: String in surfaces:
		var flags: int = Mesh.ARRAY_CUSTOM_R_FLOAT << Mesh.ARRAY_FORMAT_CUSTOM0_SHIFT
		if not surfaces[cls].fine: # 贴图坐标范围大的不压缩，招牌才不会错位
			flags |= Mesh.ARRAY_FLAG_COMPRESS_ATTRIBUTES
		im.add_surface(Mesh.PRIMITIVE_TRIANGLES, _arrays(surfaces[cls]), [], {}, _mat(cls), cls, flags)
	if lods:
		im.generate_lods(25.0, 60.0, [])
	return im.get_mesh()


func _finish(n: GeometryInstance3D, cls: String) -> void:
	n.gi_mode = GeometryInstance3D.GI_MODE_DISABLED # 间接光和影子由 proxy.scn 里的替身出，见 _build_proxy
	if cls in NO_SHADOW or cls in STAND_IN:
		n.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF


func _range(n: GeometryInstance3D, reach: float) -> void:
	n.visibility_range_end = reach
	n.visibility_range_end_margin = minf(2.0, reach * 0.12) # 淡出时整个网格走半透明那一遍，别拖太长
	n.visibility_range_fade_mode = GeometryInstance3D.VISIBILITY_RANGE_FADE_SELF


func _save(root: Node, file: String) -> void:
	for n in root.find_children("*", "", true, false):
		n.owner = root
	var p := PackedScene.new()
	p.pack(root)
	print(file, " ", error_string(ResourceSaver.save(p, A + file, ResourceSaver.FLAG_COMPRESS)))


func _build_static() -> void:
	var root := Node3D.new()
	root.name = "Static"
	var meshes: Array = []
	meshes.resize(man.static.size())
	for i in man.static.size():
		var e: Dictionary = man.static[i]
		var n := MeshInstance3D.new()
		n.name = e.name
		n.mesh = _mesh({e.cls: e.surface}, not e.cls in ["leaf", "plant", "plant2", "wires", "road", "ground", "terrain"] and not e.cls.begins_with("blend"))
		_finish(n, e.cls)
		var band := int(e.band)
		if BAND_RANGE[band] > 0.0:
			var far_cell: bool = e.part == "far"
			_range(n, BAND_RANGE[band] + (8.0 if band == 2 and not far_cell else 68.0 if far_cell else 17.0))
			if band == 3: # 花团的另一半：不投影，另一半的影子已经够密
				n.add_to_group("plant_detail", true)
				n.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
		if band >= 2: # 小件和花团的另一半放第 2 层，反射探头和橱窗照片不拍
			n.layers = 2
		if band == 2:
			n.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
		if e.cls in ["leaf", "plant", "plant2"]:
			n.add_to_group("wind", true)
		if e.cls == "wires" and not e.part == "far":
			_range(n, 130.0)
		root.add_child(n)
	var occ := OccluderInstance3D.new()
	occ.name = "Occluder"
	var shape := ArrayOccluder3D.new()
	var v := _bytes(man.occluder).to_vector3_array()
	var idx := PackedInt32Array(range(v.size()))
	shape.set_arrays(v, idx)
	occ.occluder = shape
	root.add_child(occ)
	_save(root, "street.scn")


func _transform(m: Array) -> Transform3D:
	return Transform3D(Vector3(m[0], m[1], m[2]), Vector3(m[3], m[4], m[5]), Vector3(m[6], m[7], m[8]), Vector3(m[9], m[10], m[11]))


func _build_props() -> void:
	var root := Node3D.new()
	root.name = "Props"
	for e: Dictionary in man.props:
		var n := MeshInstance3D.new()
		n.name = e.name
		n.transform = _transform(e.matrix)
		n.mesh = _mesh(e.surfaces, not e.surfaces.keys().any(func(c): return c in ["plant", "plant2"])) # 盆栽的叶片一简化就糊成一团
		n.gi_mode = GeometryInstance3D.GI_MODE_STATIC if float(e.size) > 2.5 and not String(e.name).begins_with("car_") else GeometryInstance3D.GI_MODE_DISABLED
		_range(n, clampf(float(e.size) * 45.0, 35.0, 180.0))
		root.add_child(n)
	_save(root, "props.scn")


func _tree(e: Dictionary) -> Node3D:
	var n: Node3D
	if e.has("surfaces"):
		var mi := MeshInstance3D.new()
		mi.mesh = _mesh(e.surfaces, false)
		mi.gi_mode = GeometryInstance3D.GI_MODE_DISABLED
		var glassy: bool = e.surfaces.keys().all(func(k): return k in NO_SHADOW)
		if glassy:
			mi.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
		_range(mi, 130.0 if mi.mesh.get_aabb().size.length() < 6.0 else 300.0)
		n = mi
	else:
		n = Node3D.new()
	n.name = e.name
	n.transform = _transform(e.matrix)
	for c: Dictionary in e.children:
		n.add_child(_tree(c))
	return n


func _build_moving() -> void:
	var root := Node3D.new()
	root.name = "Moving"
	for item: Dictionary in man.moving:
		var g := Node3D.new()
		g.name = item.name
		for c: Dictionary in item.children:
			g.add_child(_tree(c))
		root.add_child(g)
	_save(root, "moving.scn")


## 草、石子、轨枕：每种一个 MultiMesh，按格子切开
func _build_plants() -> void:
	var root := Node3D.new()
	root.name = "Instances"
	for e: Dictionary in man.instances:
		var mesh := _mesh(e.surfaces, true)
		var plant: bool = e.sway != null
		for c: Dictionary in e.cells:
			var f := _bytes(c.rows).to_float32_array()
			var mm := MultiMesh.new()
			mm.transform_format = MultiMesh.TRANSFORM_3D
			mm.use_colors = true
			mm.mesh = mesh
			mm.instance_count = int(c.count)
			for i in int(c.count):
				var r := f.slice(i * 15, i * 15 + 15)
				mm.set_instance_transform(i, _transform(Array(r)))
				mm.set_instance_color(i, Color(r[12], r[13], r[14]))
			var n := MultiMeshInstance3D.new()
			n.name = "%s_%s%s" % [String(e.name).validate_node_name(), c.cell, "" if c.near else "_far"]
			n.multimesh = mm
			n.gi_mode = GeometryInstance3D.GI_MODE_DISABLED
			var tall: bool = float(e.height) > 2.5 or not c.near
			if not e.shadow and not tall:
				n.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
			if c.near and not tall:
				_range(n, (55.0 if plant else 40.0) + 17.0)
				n.add_to_group("plant_detail", true)
			if plant:
				n.add_to_group("wind", true)
			root.add_child(n, true)
	_save(root, "instances.scn")


## 新樱花、常绿树、住宅夜窗。缩小图是 pack.py 自己算的，叶子的疏密不随远近变
func _build_trees() -> void:
	var root := Node3D.new()
	root.name = "Trees"
	for kind: String in man.trees.kinds:
		var size := int(man.trees.kinds[kind])
		var img := Image.create_from_data(size, size, true, Image.FORMAT_RGBA8, FileAccess.get_file_as_bytes(B + kind + ".bin"))
		img.compress(Image.COMPRESS_BPTC, Image.COMPRESS_SOURCE_GENERIC)
		_save_tex(img, kind)
		var m := ShaderMaterial.new()
		m.resource_name = "tree_" + kind
		m.shader = load("res://shaders/tree_%s.gdshader" % kind)
		m.set_shader_parameter("leaf_map", load(A + "tex/%s.res" % kind))
		ResourceSaver.save(m, A + "materials/tree_%s.tres" % kind)
	for t: Dictionary in man.trees.near:
		var swap := 36.0 if t.name in ["sakura_w3", "sakura_plaza"] else 24.0 if t.kind == "petal" else 16.0
		if t.kind == "mesh":
			_mesh_tree(root, t, swap)
		else:
			_card_tree(root, t, swap)
		var shade := MeshInstance3D.new()
		shade.name = "%s_shade" % String(t.name).validate_node_name()
		shade.position = Vector3(t.at[0], t.at[1], t.at[2])
		shade.mesh = _tree_caster(t)
		shade.gi_mode = GeometryInstance3D.GI_MODE_DISABLED
		shade.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_SHADOWS_ONLY
		root.add_child(shade)
	for e: Dictionary in man.trees.far:
		var n := MeshInstance3D.new()
		n.name = String(e.name).validate_node_name()
		n.mesh = _tree_mesh({e.part: e.surface}, e.kind)
		n.gi_mode = GeometryInstance3D.GI_MODE_DISABLED
		n.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
		root.add_child(n)
	var room := Image.load_from_file(ProjectSettings.globalize_path(B + "home-atlas.png"))
	room.generate_mipmaps()
	_save_tex(room, "home_rooms")
	var glow := ShaderMaterial.new()
	glow.shader = load("res://shaders/home_lights.gdshader")
	glow.set_shader_parameter("room_map", load(A + "tex/home_rooms.res"))
	var a := _arrays(man.homes)
	a[Mesh.ARRAY_CUSTOM0] = null
	var mesh := ArrayMesh.new()
	mesh.add_surface_from_arrays(Mesh.PRIMITIVE_TRIANGLES, a)
	mesh.surface_set_material(0, glow)
	var homes := MeshInstance3D.new()
	homes.name = "HomeLights"
	homes.mesh = mesh
	homes.gi_mode = GeometryInstance3D.GI_MODE_DISABLED
	homes.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	root.add_child(homes)
	_save(root, "trees.scn")


## 影子用的树：tools/proxy.py 摆好的替身（一团团封闭的花叶加枝干），叶子边上的碎光斑由 tree_shade.gdshader 打洞
func _tree_caster(t: Dictionary) -> ArrayMesh:
	var e: Dictionary = _proxy().trees.filter(func(q): return q.name == t.name)[0]
	var arrays := []
	arrays.resize(Mesh.ARRAY_MAX)
	arrays[Mesh.ARRAY_VERTEX] = _proxy_bytes(e.pos).to_vector3_array()
	arrays[Mesh.ARRAY_CUSTOM0] = _proxy_bytes(e.sway).to_float32_array()
	arrays[Mesh.ARRAY_INDEX] = _proxy_bytes(e.idx).to_int32_array()
	var mesh := ArrayMesh.new()
	mesh.add_surface_from_arrays(Mesh.PRIMITIVE_TRIANGLES, arrays, [], {}, Mesh.ARRAY_CUSTOM_R_FLOAT << Mesh.ARRAY_FORMAT_CUSTOM0_SHIFT)
	mesh.surface_set_material(0, _shade("tree_shade"))
	return mesh


func _shade(id: String) -> ShaderMaterial:
	if not mats.has(id):
		var m := ShaderMaterial.new()
		m.resource_name = id
		m.shader = load("res://shaders/%s.gdshader" % id)
		ResourceSaver.save(m, A + "materials/%s.tres" % id)
		mats[id] = load(A + "materials/%s.tres" % id)
	return mats[id]


func _proxy() -> Dictionary:
	if _proxy_info.is_empty():
		_proxy_info = JSON.parse_string(FileAccess.get_file_as_string(B + "proxy.json"))
		_proxy_file = FileAccess.open(B + "proxy.bin", FileAccess.READ)
	return _proxy_info


func _proxy_bytes(span: Array) -> PackedByteArray:
	_proxy_file.seek(int(span[0]))
	return _proxy_file.get_buffer(int(span[1]))


## 简化到偏差不超过 off 米，更粗的几级留给远处
func _simplify(a: Array, off: float, mat: Material, flags: int) -> ArrayMesh:
	var im := ImporterMesh.new()
	im.add_surface(Mesh.PRIMITIVE_TRIANGLES, a, [], {}, mat, "", flags)
	im.generate_lods(60.0, 60.0, [])
	var lods := {}
	var base: PackedInt32Array = a[Mesh.ARRAY_INDEX]
	for i in im.get_surface_lod_count(0):
		if im.get_surface_lod_size(0, i) <= off:
			base = im.get_surface_lod_indices(0, i)
		else:
			lods[im.get_surface_lod_size(0, i)] = im.get_surface_lod_indices(0, i)
	a[Mesh.ARRAY_INDEX] = base
	# 没用到的顶点扔掉
	var map := PackedInt32Array()
	var size: int = a[Mesh.ARRAY_VERTEX].size()
	map.resize(size); map.fill(-1)
	var keep := PackedInt32Array()
	for list: PackedInt32Array in [base] + lods.values():
		for v in list:
			if map[v] < 0:
				map[v] = keep.size()
				keep.append(v)
	var out := []
	out.resize(Mesh.ARRAY_MAX)
	for k in Mesh.ARRAY_MAX:
		if a[k] == null or k == Mesh.ARRAY_INDEX or k == Mesh.ARRAY_NORMAL and flags == 0:
			continue
		var w: int = a[k].size() / size
		var q: Variant = a[k].duplicate()
		q.resize(keep.size() * w)
		for i in keep.size():
			for j in w:
				q[i * w + j] = a[k][keep[i] * w + j]
		out[k] = q
	var renumber := func(list: PackedInt32Array) -> PackedInt32Array:
		for i in list.size():
			list[i] = map[list[i]]
		return list
	out[Mesh.ARRAY_INDEX] = renumber.call(base)
	for k: float in lods:
		lods[k] = renumber.call(lods[k])
	var mesh := ArrayMesh.new()
	mesh.add_surface_from_arrays(Mesh.PRIMITIVE_TRIANGLES, out, [], lods, flags)
	mesh.surface_set_material(0, mat)
	return mesh


## 看不见的替身：shade 只投影子（一格一个、只有位置），light 只给 SDFGI 看（第 20 层，太阳和灯的影子都不认这一层）
func _build_proxy() -> void:
	var root := Node3D.new()
	root.name = "Proxy"
	var total := {}
	for e: Dictionary in _proxy().shade:
		var a := []
		a.resize(Mesh.ARRAY_MAX)
		a[Mesh.ARRAY_VERTEX] = _proxy_bytes(e.pos).to_vector3_array()
		var up := PackedVector3Array()
		up.resize(a[Mesh.ARRAY_VERTEX].size())
		up.fill(Vector3.UP)
		a[Mesh.ARRAY_NORMAL] = up
		a[Mesh.ARRAY_INDEX] = _proxy_bytes(e.idx).to_int32_array()
		var n := MeshInstance3D.new()
		n.name = e.name
		n.mesh = _simplify(a, 0.08 if e.far else 0.03, _shade("shade" if e.kind == "solid" else "shade_double"), 0)
		n.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_SHADOWS_ONLY
		n.gi_mode = GeometryInstance3D.GI_MODE_DISABLED
		n.ignore_occlusion_culling = true
		if e.kind == "plant":
			n.visibility_range_end = 50.0
		root.add_child(n)
		var key: String = e.kind + (" far" if e.far else "")
		total[key] = total.get(key, 0) + n.mesh.surface_get_array_index_len(0) / 3
	for e: Dictionary in _proxy().light:
		var a := []
		a.resize(Mesh.ARRAY_MAX)
		var s: Dictionary = e.surface
		a[Mesh.ARRAY_VERTEX] = _proxy_bytes(s.pos).to_vector3_array()
		a[Mesh.ARRAY_NORMAL] = _proxy_bytes(s.nrm).to_vector3_array()
		a[Mesh.ARRAY_COLOR] = _proxy_bytes(s.col).to_color_array()
		a[Mesh.ARRAY_TEX_UV] = _proxy_bytes(s.uv).to_vector2_array()
		a[Mesh.ARRAY_TEX_UV2] = _proxy_bytes(s.uv2).to_vector2_array()
		a[Mesh.ARRAY_CUSTOM0] = _proxy_bytes(s.mat).to_float32_array()
		a[Mesh.ARRAY_INDEX] = _proxy_bytes(s.idx).to_int32_array()
		var n := MeshInstance3D.new()
		n.name = "light_" + e.name
		n.mesh = _simplify(a, 0.25, _mat(e.cls), Mesh.ARRAY_CUSTOM_R_FLOAT << Mesh.ARRAY_FORMAT_CUSTOM0_SHIFT)
		n.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_SHADOWS_ONLY
		n.gi_mode = GeometryInstance3D.GI_MODE_STATIC
		n.layers = 1 << 19
		n.ignore_occlusion_culling = true
		root.add_child(n)
		total["light"] = total.get("light", 0) + n.mesh.surface_get_array_index_len(0) / 3
	print("proxy triangles ", total)
	_save(root, "proxy.scn")


func _tree_node(root: Node, id: String, t: Dictionary, mesh: Mesh, far: bool, reach: float) -> MeshInstance3D:
	var n := MeshInstance3D.new()
	n.name = "%s_%s" % [String(t.name).validate_node_name(), id]
	n.position = Vector3(t.at[0], t.at[1], t.at[2])
	n.mesh = mesh
	n.gi_mode = GeometryInstance3D.GI_MODE_DISABLED
	n.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	if far:
		n.visibility_range_begin = reach
	else:
		n.visibility_range_end = reach
	n.add_to_group("tree_far" if far else "tree_near", true)
	root.add_child(n)
	return n


## 园子里叶子是实面的树：远近两档淡入淡出
func _mesh_tree(root: Node, t: Dictionary, swap: float) -> void:
	for i in 2:
		var n := _tree_node(root, str(i), t, _tree_mesh(t.lods[i], t.kind), i == 1, swap)
		n.visibility_range_fade_mode = GeometryInstance3D.VISIBILITY_RANGE_FADE_SELF
		if i:
			n.visibility_range_begin_margin = 2.0
		else:
			n.visibility_range_end_margin = 2.0


## 花叶卡片的树：别用引擎的淡入淡出，那会把整个树冠挪进半透明那一遍，几十层全算一次（原来走到广场前掉到 30 帧就是它）。
## 换成在 swap 前后 2.5 米里一片片交接（tree_body.gdshaderinc 的 handover），枝干到了距离直接换
func _card_tree(root: Node, t: Dictionary, swap: float) -> void:
	var leaves: Array = _proxy().leaves[t.name]
	var nodes: Array[MeshInstance3D] = []
	var box := AABB()
	for i in 2:
		# 大樱花的枝干远近同一份，靠引擎自己的简化：换成粗枝的远档，细枝会一下少一半
		var wood := _tree_node(root, "wood%d" % i, t, _wood_mesh(t.lods[0 if swap > 30.0 else i].solid), i == 1, swap)
		var a := []
		a.resize(Mesh.ARRAY_MAX)
		var s: Dictionary = leaves[i]
		a[Mesh.ARRAY_VERTEX] = _proxy_bytes(s.pos).to_vector3_array()
		a[Mesh.ARRAY_NORMAL] = _proxy_bytes(s.nrm).to_vector3_array()
		a[Mesh.ARRAY_COLOR] = _proxy_bytes(s.col).to_color_array()
		a[Mesh.ARRAY_TEX_UV] = _proxy_bytes(s.uv).to_vector2_array()
		a[Mesh.ARRAY_TEX_UV2] = _proxy_bytes(s.uv2).to_vector2_array()
		a[Mesh.ARRAY_INDEX] = _proxy_bytes(s.idx).to_int32_array()
		var mesh := ArrayMesh.new()
		mesh.add_surface_from_arrays(Mesh.PRIMITIVE_TRIANGLES, a, [], {}, Mesh.ARRAY_FLAG_COMPRESS_ATTRIBUTES)
		mesh.surface_set_material(0, load(A + "materials/tree_%s.tres" % t.kind))
		var crown := _tree_node(root, "leaf%d" % i, t, mesh, i == 1, swap + (3.5 if i == 0 else -3.5))
		crown.add_to_group("tree_crown", true)
		for n in [wood, crown]:
			nodes.append(n)
			box = n.mesh.get_aabb() if nodes.size() == 1 else box.merge(n.mesh.get_aabb())
	for i in 2: # 近的细树不进反射探头，换成这份简树（同一个网格，第 3 层，主镜头不看）
		nodes[i].layers = 2
		var twin := _tree_node(root, ["wood", "leaf"][i] + "_mirror", t, nodes[2 + i].mesh, false, 0.0)
		twin.remove_from_group("tree_near")
		twin.layers = 4
		nodes[2 + i].layers = 2
	for n in nodes: # 引擎按盒子中心量距离，四个用同一个盒子才会同时换
		n.custom_aabb = box
		if n.is_in_group("tree_crown"):
			var c := box.get_center()
			n.set_instance_shader_parameter("handover", Vector4(c.x, c.y, c.z, swap if n.is_in_group("tree_near") else -swap))


func _wood_mesh(s: Dictionary) -> ArrayMesh:
	var im := ImporterMesh.new()
	im.add_surface(Mesh.PRIMITIVE_TRIANGLES, _arrays(s), [], {}, _mat("solid"), "solid", Mesh.ARRAY_FLAG_COMPRESS_ATTRIBUTES | (Mesh.ARRAY_CUSTOM_R_FLOAT << Mesh.ARRAY_FORMAT_CUSTOM0_SHIFT))
	im.generate_lods(25.0, 60.0, [])
	return im.get_mesh()


func _tree_mesh(parts: Dictionary, kind: String) -> ArrayMesh:
	var mesh := ArrayMesh.new()
	for part: String in parts:
		var a := _arrays(parts[part])
		var flags := Mesh.ARRAY_FLAG_COMPRESS_ATTRIBUTES
		if part == "leaf":
			a[Mesh.ARRAY_CUSTOM0] = null
		else:
			flags |= Mesh.ARRAY_CUSTOM_R_FLOAT << Mesh.ARRAY_FORMAT_CUSTOM0_SHIFT
		mesh.add_surface_from_arrays(Mesh.PRIMITIVE_TRIANGLES, a, [], {}, flags)
		mesh.surface_set_material(mesh.get_surface_count() - 1, load(A + "materials/tree_%s.tres" % kind) if part == "leaf" else _mat(part))
	return mesh


## 绿篱：一段一段的 MultiMesh。近处细模 14 米外一片片换成 -lod1，不走半透明
func _build_hedges() -> void:
	var root := Node3D.new()
	root.name = "Hedges"
	var mat: Material = load(A + "materials/tree_hedge.tres")
	var meshes := {}
	for id: String in man.hedges.meshes:
		var a := _arrays(man.hedges.meshes[id])
		a[Mesh.ARRAY_CUSTOM0] = null
		meshes[id] = ArrayMesh.new()
		meshes[id].add_surface_from_arrays(Mesh.PRIMITIVE_TRIANGLES, a, [], {}, Mesh.ARRAY_FLAG_COMPRESS_ATTRIBUTES)
		meshes[id].surface_set_material(0, mat)
	for c: Dictionary in man.hedges.cells:
		var f := _bytes(c.rows).to_float32_array()
		for far: bool in [false, true]:
			var mm := MultiMesh.new()
			mm.transform_format = MultiMesh.TRANSFORM_3D
			mm.use_colors = true
			mm.mesh = meshes[c.name + ("-lod1" if far else "")]
			mm.instance_count = int(c.count)
			for i in int(c.count):
				var r := f.slice(i * 15, i * 15 + 15)
				mm.set_instance_transform(i, _transform(Array(r)))
				mm.set_instance_color(i, Color(r[12], r[13], r[14]))
			var n := MultiMeshInstance3D.new()
			n.name = "%s_%s%s" % [c.name, c.cell, "_far" if far else ""]
			n.multimesh = mm
			n.gi_mode = GeometryInstance3D.GI_MODE_DISABLED
			n.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
			n.visibility_range_end = 130.0 if far else 14.0 + 3.5 + mm.get_aabb().size.length() * 0.5
			if not far: # 反射探头只拍远档
				n.layers = 2
			n.set_instance_shader_parameter("handover", Vector4(0, 0.6, 0, -14.0 if far else 14.0))
			root.add_child(n)
	_save(root, "hedges.scn")


## 雪山：tools/dress.py 的 mountain 写的网格和三张图
func _build_mountain() -> void:
	var m := ShaderMaterial.new()
	m.resource_name = "mountain"
	m.shader = load("res://shaders/mountain.gdshader")
	for id in ["color", "normal"]: # 颜色图的 A 是积雪
		var img := Image.load_from_file(ProjectSettings.globalize_path(B + "mountain-%s.png" % id))
		img.convert(Image.FORMAT_RGBA8)
		img.generate_mipmaps(id == "normal")
		img.compress(Image.COMPRESS_BPTC, Image.COMPRESS_SOURCE_GENERIC)
		_save_tex(img, "mountain_" + id)
		m.set_shader_parameter("map_" + id, load(A + "tex/mountain_%s.res" % id))
	ResourceSaver.save(m, A + "materials/mountain.tres")
	var a := _arrays(man.mountain.surface)
	a[Mesh.ARRAY_CUSTOM0] = null
	a[Mesh.ARRAY_TEX_UV2] = null
	var mesh := ArrayMesh.new()
	mesh.add_surface_from_arrays(Mesh.PRIMITIVE_TRIANGLES, a, [], {}, Mesh.ARRAY_FLAG_COMPRESS_ATTRIBUTES)
	mesh.surface_set_material(0, load(A + "materials/mountain.tres"))
	var root := Node3D.new()
	root.name = "Mountain"
	var n := MeshInstance3D.new()
	n.name = "mass"
	n.mesh = mesh
	n.gi_mode = GeometryInstance3D.GI_MODE_DISABLED
	n.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	root.add_child(n)
	_save(root, "mountain.scn")


func _build_water() -> void:
	var root := Node3D.new()
	root.name = "Water"
	for e: Dictionary in man.water:
		var s: Dictionary = e.surface
		var a := _arrays(s)
		a[Mesh.ARRAY_CUSTOM0] = null
		var flags := 0
		if s.has("flow"):
			a[Mesh.ARRAY_CUSTOM0] = _bytes(s.flow).to_float32_array()
			flags = Mesh.ARRAY_CUSTOM_RGBA_FLOAT << Mesh.ARRAY_FORMAT_CUSTOM0_SHIFT
		var mesh := ArrayMesh.new()
		mesh.add_surface_from_arrays(Mesh.PRIMITIVE_TRIANGLES, a, [], {}, flags)
		var n := MeshInstance3D.new()
		n.name = e.name
		n.mesh = mesh
		n.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
		n.gi_mode = GeometryInstance3D.GI_MODE_DISABLED
		n.add_to_group("water", true)
		root.add_child(n)
	_save(root, "water.scn")


func _build_collision() -> void:
	var root := StaticBody3D.new()
	root.name = "Ground"
	for span: Array in man.collision:
		var shape := ConcavePolygonShape3D.new()
		shape.backface_collision = true
		shape.set_faces(_bytes(span).to_vector3_array())
		var c := CollisionShape3D.new()
		c.shape = shape
		root.add_child(c, true)
	_save(root, "collision.scn")


## tools/cover.py 的结果：遮挡图、阵风图、积雪的雪面、屋檐滴水点，外加锦鲤的花色图
func _build_weather() -> void:
	var info: Dictionary = JSON.parse_string(FileAccess.get_file_as_string(B + "weather.json"))
	var c: Dictionary = info.cover
	_save_tex(Image.create_from_data(int(c.w), int(c.d), false, Image.FORMAT_RGH, FileAccess.get_file_as_bytes(B + "cover.bin")), "cover")
	_save_tex(Image.create_from_data(128, 128, false, Image.FORMAT_RG8, FileAccess.get_file_as_bytes(B + "gust.bin")), "gust")
	var fish := Image.load_from_file(ProjectSettings.globalize_path(B + "tex/%s_%03d.png" % [["2048", "1024", "512", "256"][int(man.koi) / 1000], int(man.koi) % 1000]))
	fish.convert(Image.FORMAT_RGB8)
	fish.generate_mipmaps()
	_save_tex(fish, "koi")
	var f := FileAccess.open(B + "snow.bin", FileAccess.READ)
	var root := Node3D.new()
	root.name = "Snow"
	var mat := ShaderMaterial.new()
	mat.shader = load("res://shaders/snow.gdshader")
	for e: Dictionary in info.snow:
		f.seek(int(e.v[0]))
		var v := f.get_buffer(int(e.v[1]) * 32).to_float32_array()
		var n := int(e.v[1])
		var pos := PackedVector3Array(); pos.resize(n)
		var up := PackedVector3Array(); up.resize(n); up.fill(Vector3.UP)
		var uv := PackedVector2Array(); uv.resize(n)
		var slope := PackedFloat32Array(); slope.resize(n * 4)
		for i in n:
			var k := i * 8
			pos[i] = Vector3(v[k], v[k + 1], v[k + 2])
			uv[i] = Vector2(v[k + 7], 0)
			for j in 4:
				slope[i * 4 + j] = v[k + 3 + j]
		f.seek(int(e.i[0]))
		var a := []
		a.resize(Mesh.ARRAY_MAX)
		a[Mesh.ARRAY_VERTEX] = pos
		a[Mesh.ARRAY_NORMAL] = up
		a[Mesh.ARRAY_TEX_UV] = uv
		a[Mesh.ARRAY_CUSTOM0] = slope
		a[Mesh.ARRAY_INDEX] = f.get_buffer(int(e.i[1]) * 4).to_int32_array()
		var im := ImporterMesh.new()
		im.add_surface(Mesh.PRIMITIVE_TRIANGLES, a, [], {}, mat, "snow", Mesh.ARRAY_CUSTOM_RGBA_FLOAT << Mesh.ARRAY_FORMAT_CUSTOM0_SHIFT)
		im.generate_lods(25.0, 60.0, [])
		var m := MeshInstance3D.new()
		m.name = e.name
		m.mesh = im.get_mesh()
		m.gi_mode = GeometryInstance3D.GI_MODE_DISABLED
		m.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
		root.add_child(m)
	_save(root, "snow.scn")
	var out := FileAccess.open(A + "eaves.bin", FileAccess.WRITE)
	out.store_buffer(FileAccess.get_file_as_bytes(B + "eaves.bin"))


func _save_tex(img: Image, id: String) -> void:
	print(id, " ", error_string(ResourceSaver.save(ImageTexture.create_from_image(img), A + "tex/%s.res" % id, ResourceSaver.FLAG_COMPRESS)))
