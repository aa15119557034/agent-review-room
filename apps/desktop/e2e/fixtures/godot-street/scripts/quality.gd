class_name Quality
extends Node
## 画质设置唯一的入口。界面以后只要读 OPTIONS / PRESETS，改 values 后调 apply()。
## 选项名和档位与 three.js 版 kit/src/quality-options.js 一致。

signal changed(values: Dictionary)

const OPTIONS := [
	{"id": "clarity", "saves": "显卡", "label": "画面清晰度", "choices": [[0.67, "67%"], [0.77, "77%"], [0.88, "88%"], [1.0, "100%"]]},
	{"id": "auto", "hint": "显卡忙时临时降低清晰度，空了再升回来；关掉就固定用上面的清晰度", "label": "自动降档", "choices": [[false, "关"], [true, "开"]]},
	{"id": "sharp", "label": "锐化", "choices": [[0.0, "关"], [0.4, "弱"], [0.8, "标准"], [1.0, "强"]]},
	{"id": "cap", "saves": "处理器和显卡", "label": "帧率上限", "choices": [[30, "30"], [60, "60"], [0, "不限"]]},
	{"id": "shadow", "saves": "处理器和显卡", "label": "阴影", "choices": [["low", "低"], ["normal", "标准"], ["high", "高"]]},
	{"id": "contact", "saves": "显卡", "label": "接触阴影", "choices": [[false, "关"], [true, "开"]]},
	{"id": "beams", "saves": "显卡", "label": "光束", "choices": [[false, "关"], [true, "开"]]},
	{"id": "reflect", "hint": "省：天气慢慢变时不重拍", "saves": "处理器", "label": "反射", "choices": [["low", "省"], ["normal", "标准"]]},
	{"id": "plants", "hint": "多远以内的树用精细模型", "saves": "处理器和显卡", "label": "植被远近", "choices": [[0.5, "近"], [1.0, "标准"], [1.5, "远"]]},
	{"id": "clouds", "saves": "显卡", "label": "云", "choices": [[1024, "低"], [2048, "中"], [4096, "高"]]},
	# 下面三项是 Godot 版独有的，不属于任何档位（换档不会动它们）
	{"id": "upscale", "label": "超分方式", "hint": "清晰度低于 100% 时用哪种办法放大", "choices": [["fsr2", "FSR2"], ["fsr1", "FSR1"], ["off", "关"]]},
	{"id": "vsync", "label": "垂直同步", "choices": [["off", "关"], ["on", "开"], ["adaptive", "自适应"]]},
	{"id": "fps", "label": "显示帧数", "hint": "左上角显示帧数、每帧毫秒和 1% 低帧；F3 是详细浮层", "choices": [[false, "关"], [true, "开"]]},
]
const NORMAL := {"clarity": 1.0, "auto": true, "sharp": 0.8, "cap": 0, "shadow": "normal", "contact": true, "beams": true, "reflect": "normal", "plants": 1.0, "clouds": 4096, "upscale": "fsr2", "vsync": "on", "fps": false}
const PERSONAL := ["upscale", "vsync", "fps"]
const PRESET_LABELS := {"smooth": "流畅", "normal": "推荐", "high": "高", "best": "极致", "custom": "自定义"}
const VSYNC := {"off": DisplayServer.VSYNC_DISABLED, "on": DisplayServer.VSYNC_ENABLED, "adaptive": DisplayServer.VSYNC_ADAPTIVE}
const PRESETS := {
	"smooth": {"clarity": 0.67, "shadow": "low", "contact": false, "beams": false, "reflect": "low", "plants": 0.5, "clouds": 1024},
	"normal": {},
	"high": {"shadow": "high", "plants": 1.5},
	"best": {"auto": false, "shadow": "high", "plants": 1.5},
}
const SHADOWS := {
	"low": {"size": 2048, "reach": 70.0, "splits": DirectionalLight3D.SHADOW_PARALLEL_2_SPLITS, "filter": RenderingServer.SHADOW_QUALITY_SOFT_LOW},
	"normal": {"size": 4096, "reach": 80.0, "splits": DirectionalLight3D.SHADOW_PARALLEL_4_SPLITS, "filter": RenderingServer.SHADOW_QUALITY_SOFT_HIGH},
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


## 现在的值正好是哪一档，都不是就是 "custom"
static func preset_of(v: Dictionary) -> String:
	for id: String in PRESETS:
		var p := preset(id)
		if OPTIONS.all(func(o): return o.id in PERSONAL or match_choice(o.id, v.get(o.id)) == p[o.id]):
			return id
	return "custom"


## 把读来的值对到选项里的某一项（存档里的 60.0 算 60），对不上返回 null
static func match_choice(id: String, v: Variant) -> Variant:
	var number := [TYPE_INT, TYPE_FLOAT]
	for o in OPTIONS:
		if o.id != id:
			continue
		for c in o.choices:
			var same: bool = typeof(c[0]) == typeof(v) or typeof(c[0]) in number and typeof(v) in number
			if same and c[0] == v:
				return c[0]
	return null


## 只传要改的几项也行，例如 apply({"shadow": "low"})
func apply(settings: Dictionary) -> void:
	for o in OPTIONS:
		var v: Variant = match_choice(o.id, settings.get(o.id))
		if v != null:
			values[o.id] = v
	_set_clarity(values.clarity)
	get_viewport().fsr_sharpness = 2.0 * (1.0 - float(values.sharp)) # Godot 里 0 最锐，2 最软
	_set_sharpen()
	Engine.max_fps = values.cap
	if DisplayServer.window_get_vsync_mode() != VSYNC[values.vsync]:
		DisplayServer.window_set_vsync_mode(VSYNC[values.vsync])
	_set_shadow(SHADOWS[values.shadow])
	var env := daylight.env
	env.ssao_enabled = values.contact
	env.ssil_enabled = values.contact
	env.volumetric_fog_enabled = values.beams
	env.ssr_enabled = false # 引擎的 SSR 在这里逐像素比过，看不出来：湿路、水面、玻璃都有自己的倒影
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
	_sharpen.visible = _own_sharpen()
	_sharpen.material.set_shader_parameter("amount", values.sharp)


func _set_clarity(scale: float) -> void:
	_live_clarity = scale
	if _sharpen:
		_sharpen.visible = _own_sharpen()
	var vp := get_viewport()
	var full := scale >= 1.0
	var how: String = "" if full else values.upscale
	var mode := {"fsr2": Viewport.SCALING_3D_MODE_FSR2, "fsr1": Viewport.SCALING_3D_MODE_FSR}
	vp.scaling_3d_mode = mode.get(how, Viewport.SCALING_3D_MODE_BILINEAR)
	vp.scaling_3d_scale = scale
	# FSR2 自带抗锯齿；另外几种要自己加
	vp.msaa_3d = Viewport.MSAA_4X if full else Viewport.MSAA_DISABLED if how == "fsr2" else Viewport.MSAA_2X
	vp.screen_space_aa = Viewport.SCREEN_SPACE_AA_DISABLED if how == "fsr2" else Viewport.SCREEN_SPACE_AA_SMAA
	# 描边最细是一个渲染像素，放大后会变粗，按比例调淡
	outline.set_shader_parameter("strength", 0.72 * scale)


## FSR1 / FSR2 自带锐化；其余情况用自己那张全屏的
func _own_sharpen() -> bool:
	return (_live_clarity >= 1.0 or values.upscale == "off") and values.sharp > 0.0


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
