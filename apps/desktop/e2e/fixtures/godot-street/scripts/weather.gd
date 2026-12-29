class_name Weather
extends Node
## 天气的接口。wet、snow、rain 0-1，写进全局量 weather：路面已经会读 wet，积雪和雨丝以后接。

var state := {"wet": 0.0, "snow": 0.0, "rain": 0.0}


func set_state(s: Dictionary) -> void:
	state.merge(s, true)
	RenderingServer.global_shader_parameter_set("weather", Vector4(state.wet, state.snow, state.rain, 0.0))
