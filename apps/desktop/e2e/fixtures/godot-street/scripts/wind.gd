class_name Wind
extends Node
## 风的接口。strength 0-1；植物着色器读全局量 wind。默认 0，不动。旗子、晾衣绳在 moving 里，之后接。

var strength := 0.0
var heading := Vector2(0.9, 0.4)
var _phase := 0.0


func _process(delta: float) -> void:
	if strength > 0.0:
		_phase += delta * (0.6 + strength)
		RenderingServer.global_shader_parameter_set("wind", Vector4(heading.x, heading.y, strength, _phase))
