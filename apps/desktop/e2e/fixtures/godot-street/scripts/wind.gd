class_name Wind
extends Node
## 全场的风，只有一份。着色器读全局量 wind（见 shaders/wind.gdshaderinc），脚本要用时调 gust_at()。
## strength 0–1、bearing 由 weather.gd 按天气改；晴天也留一点微风。

const CALM := 0.16

var strength := CALM
var bearing := 28.0        ## 往哪边吹，度，0 是 +Z，90 是 +X
var heading := Vector2(0.47, 0.88)
var travelled := 0.0       ## 风走过的路程，只会加，改风力时不会跳
var _map: Image


func _ready() -> void:
	_map = (load("res://assets/tex/gust.res") as Texture2D).get_image()


func _process(delta: float) -> void:
	delta = minf(delta, 0.1)
	heading = Vector2(sin(deg_to_rad(bearing)), cos(deg_to_rad(bearing)))
	travelled += strength * delta
	RenderingServer.global_shader_parameter_set("wind", Vector4(heading.x, heading.y, strength, travelled))


## 某处此刻的风，和着色器里 gust_at 同一个式子
func gust_at(p: Vector2) -> float:
	var along := p.dot(heading) - travelled * 9.0
	var side := p.dot(Vector2(-heading.y, heading.x))
	var front := smoothstep(0.42, 0.72, _read(Vector2(along / 17.0, side / 30.0) / 16.0).r)
	return strength * (0.22 + 0.95 * front + 0.33 * _read(Vector2(along / 3.6, side / 4.4) / 32.0).g)


func _read(uv: Vector2) -> Color:
	return _map.get_pixel(posmod(int(uv.x * 128.0), 128), posmod(int(uv.y * 128.0), 128))
