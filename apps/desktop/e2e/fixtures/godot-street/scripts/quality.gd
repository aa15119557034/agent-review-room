class_name Quality
extends Node
## 画质设置唯一的入口。界面以后只要读 OPTIONS / PRESETS，改 values 后调 apply()。
## 选项名和档位与 three.js 版 kit/src/quality-options.js 一致。

signal changed(values: Dictionary)

const OPTIONS := [
	{"id": "clarity", "label": "画面清晰度", "choices": [[0.67, "67%"], [0.77, "77%"], [0.88, "88%"], [1.0, "100%"]]},
	{"id": "auto", "label": "自动降档", "choices": [[false, "关"], [true, "开"]]},
	{"id": "sharp", "label": "锐化", "choices": [[0.0, "关"], [0.4, "弱"], [0.8, "标准"], [1.0, "强"]]},
	{"id": "cap", "label": "帧率上限", "choices": [[30, "30"], [60, "60"], [0, "不限"]]},
	{"id": "shadow", "label": "阴影", "choices": [["low", "低"], ["normal", "标准"], ["high", "高"]]},
	{"id": "contact", "label": "接触阴影", "choices": [[false, "关"], [true, "开"]]},
	{"id": "beams", "label": "光束", "choices": [[false, "关"], [true, "开"]]},
	{"id": "reflect", "label": "反射", "choices": [["low", "省"], ["normal", "标准"]]},
	{"id": "plants", "label": "植被远近", "choices": [[0.5, "近"], [1.0, "标准"], [1.5, "远"]]},
	{"id": "clouds", "label": "云", "choices": [[1024, "低"], [2048, "中"], [4096, "高"]]},
]
const NORMAL := {"clarity": 1.0, "auto": true, "sharp": 0.8, "cap": 0, "shadow": "normal", "contact": true, "beams": true, "reflect": "normal", "plants": 1.0, "clouds": 4096}
const PRESETS := {
	"smooth": {"clarity": 0.67, "shadow": "low", "contact": false, "beams": false, "reflect": "low", "plants": 0.5, "clouds": 1024},
	"normal": {},
	"high": {"shadow": "high", "plants": 1.5},
	"best": {"auto": false, "shadow": "high", "plants": 1.5},
}
const SHADOWS := {
	"low": {"size": 2048, "reach": 70.0, "splits": DirectionalLight3D.SHADOW_PARALLEL_2_SPLITS, "filter": RenderingServer.SHADOW_QUALITY_SOFT_LOW},
	"normal": {"size": 8192, "reach": 80.0, "splits": DirectionalLight3D.SHADOW_PARALLEL_4_SPLITS, "filter": RenderingServer.SHADOW_QUALITY_SOFT_ULTRA},
	"high": {"size": 8192, "reach": 110.0, "splits": DirectionalLight3D.SHADOW_PARALLEL_4_SPLITS, "filter": RenderingServer.SHADOW_QUALITY_SOFT_ULTRA},
}
const STEPS := [0.67, 0.77, 0.88, 1.0]

var values := NORMAL.duplicate()
var daylight: Daylight
var reflections: Reflections
var trees: Trees
var outline: ShaderMaterial
var _live_clarity := 1.0
var _sharpen: ColorRect
var _busy := 0.0
var _calm := 0.0


static func preset(id: String) -> Dictionary:
	return NORMAL.merged(PRESETS.get(id, {}), true)


## 只传要改的几项也行，例如 apply({"shadow": "low"})
func apply(settings: Dictionary) -> void:
	for o in OPTIONS:
		if settings.has(o.id) and o.choices.any(func(c): return c[0] == settings[o.id]):
			values[o.id] = settings[o.id]
	_set_clarity(values.clarity)
	get_viewport().fsr_sharpness = 2.0 * (1.0 - float(values.sharp)) # Godot 里 0 最锐，2 最软
	_set_sharpen()
	Engine.max_fps = values.cap
	_set_shadow(SHADOWS[values.shadow])
	var env := daylight.env
	env.ssao_enabled = values.contact
	env.ssil_enabled = values.contact
	env.volumetric_fog_enabled = values.beams
	env.ssr_enabled = values.reflect == "normal"
	reflections.follow_time = values.reflect == "normal"
	daylight.set_cloud_size(values.clouds)
	for n: GeometryInstance3D in get_tree().get_nodes_in_group("plant_detail"):
		if not n.has_meta("reach"):
			n.set_meta("reach", n.visibility_range_end)
		n.visibility_range_end = float(n.get_meta("reach")) * float(values.plants)
	if trees:
		trees.set_reach(values.plants)
	get_viewport().mesh_lod_threshold = 1.0 if values.plants >= 1.0 else 2.0
	RenderingServer.viewport_set_measure_render_time(get_viewport().get_viewport_rid(), values.auto)
	changed.emit(values)


## 满清晰度时引擎没有锐化这一步（只有 FSR2 带），自己在最后加一张全屏的；界面的图层要大于 -100 才不会被它锐化
func _set_sharpen() -> void:
	if _sharpen == null:
		var layer := CanvasLayer.new()
		layer.name = "Sharpen"
		layer.layer = -100
		add_child(layer)
		_sharpen = ColorRect.new()
		_sharpen.set_anchors_preset(Control.PRESET_FULL_RECT)
		_sharpen.mouse_filter = Control.MOUSE_FILTER_IGNORE
		var m := ShaderMaterial.new()
		m.shader = load("res://shaders/sharpen.gdshader")
		_sharpen.material = m
		layer.add_child(_sharpen)
	_sharpen.visible = _live_clarity >= 1.0 and values.sharp > 0.0
	_sharpen.material.set_shader_parameter("amount", values.sharp)


func _set_clarity(scale: float) -> void:
	_live_clarity = scale
	if _sharpen:
		_sharpen.visible = scale >= 1.0 and values.sharp > 0.0
	var vp := get_viewport()
	var full := scale >= 1.0
	vp.scaling_3d_mode = Viewport.SCALING_3D_MODE_BILINEAR if full else Viewport.SCALING_3D_MODE_FSR2
	vp.scaling_3d_scale = scale
	vp.msaa_3d = Viewport.MSAA_4X if full else Viewport.MSAA_DISABLED
	vp.screen_space_aa = Viewport.SCREEN_SPACE_AA_SMAA if full else Viewport.SCREEN_SPACE_AA_DISABLED
	# 描边最细是一个渲染像素，放大后会变粗，按比例调淡
	outline.set_shader_parameter("strength", 0.72 * scale)


func _set_shadow(s: Dictionary) -> void:
	RenderingServer.directional_shadow_atlas_set_size(s.size, true)
	RenderingServer.directional_soft_shadow_filter_set_quality(s.filter)
	daylight.sun.directional_shadow_max_distance = s.reach
	daylight.sun.directional_shadow_mode = s.splits


## 自动降档：显卡连续忙 2 秒降一档，连续闲 10 秒升回一档，不超过设定值
func _process(delta: float) -> void:
	if not values.auto or get_window().mode == Window.MODE_MINIMIZED:
		return
	var rid := get_viewport().get_viewport_rid()
	var gpu := RenderingServer.viewport_get_measured_render_time_gpu(rid)
	var goal: float = 1000.0 / float(values.cap if values.cap > 0 else 60)
	_busy = _busy + delta if gpu > goal * 0.95 else 0.0
	_calm = _calm + delta if gpu > 0.0 and gpu < goal * 0.6 else 0.0
	var i := STEPS.find(_live_clarity)
	if _busy > 2.0 and i > 0:
		_set_clarity(STEPS[i - 1])
		_busy = 0.0
	elif _calm > 10.0 and _live_clarity < values.clarity:
		_set_clarity(STEPS[i + 1])
		_calm = 0.0
