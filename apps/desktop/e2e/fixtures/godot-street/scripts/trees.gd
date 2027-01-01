class_name Trees
extends Node
## 新樱花、常绿树（assets/trees.scn，由 tools/build.gd 的 trees 一步生成）和住宅夜窗。
## 近处细模、远处 -lod1 按距离换，切换距离在 build.gd；这里只管画质档位的远近和天黑亮窗。

var _homes: MeshInstance3D
var _near: Array[Node] = []
var _far: Array[Node] = []


func setup(root: Node3D, daylight: Daylight) -> void:
	_homes = root.get_node("HomeLights")
	for n in root.get_children():
		if n.is_in_group("tree_near"):
			n.set_meta("reach", n.visibility_range_end)
			_near.append(n)
		elif n.is_in_group("tree_far"):
			n.set_meta("reach", n.visibility_range_begin)
			_far.append(n)
	daylight.hour_changed.connect(_on_hour)


## 细模看得多远，1 是标准；画质选项“植被远近”调它
func set_reach(scale: float) -> void:
	for n in _near:
		n.visibility_range_end = float(n.get_meta("reach")) * scale
	for n in _far:
		n.visibility_range_begin = float(n.get_meta("reach")) * scale


func _on_hour(h: float) -> void:
	var on := clampf((h - 17.0) / 1.6 if h > 12.0 else (6.2 - h) / 1.2, 0.0, 1.0)
	_homes.visible = on > 0.0
	(_homes.mesh.surface_get_material(0) as ShaderMaterial).set_shader_parameter("on", on * 1.1)
