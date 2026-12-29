class_name Moving
extends Node3D
## 会动的东西：列车、道口、钟、自动门、旗、鲤鱼。现在都停在导出时的姿势。
## 之后每样写一个小脚本，用 part("train-A") 取节点；驱动方式见 assets/moving.json 的 driver 和 formula。

var info: Array
var _root: Node3D


func setup() -> void:
	_root = load("res://assets/moving.scn").instantiate()
	add_child(_root)
	info = JSON.parse_string(FileAccess.get_file_as_string("res://assets/moving.json")).items
	_place_koi()


func part(id: String) -> Node3D:
	return _root.find_child(id, true, false)


## 鲤鱼只导出了一条原型，按 moving.json 里的位置复制
func _place_koi() -> void:
	var group := _root.get_node("koi")
	var proto: MeshInstance3D = group.find_children("*", "MeshInstance3D", true, false)[0]
	for item: Dictionary in info:
		if item.node != "koi" or not item.has("instances"):
			continue
		for t: Array in item.instances:
			var fish: MeshInstance3D = proto.duplicate()
			fish.transform = Transform3D(Vector3(t[0], t[1], t[2]), Vector3(t[3], t[4], t[5]), Vector3(t[6], t[7], t[8]), Vector3(t[9], t[10], t[11]))
			group.add_child(fish, true)
	proto.visible = false
