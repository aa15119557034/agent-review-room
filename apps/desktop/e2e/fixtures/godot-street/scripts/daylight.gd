class_name Daylight
extends Node3D
## 钟点：0-24 连续。太阳、天空、雾、调色、灯的强弱都在这里算，其他脚本只听 hour_changed。

signal hour_changed(hour: float)
signal repainted   ## 天空或云重画完

## 三种时段的布光；其他钟点按 scene.json 的 periodWeights 混合。
## own 是太阳用 DAY_SUN 而不用导出颜色的程度；gain、light 是调色里亮部的倍数和加色，白天必须接近中性；crown 是花冠受光时不管影子的程度
const LOOKS := {
	"day": {"own": 1.0, "gain": Vector3(1.03, 1.05, 1.05), "crown": 0.0, "sun": 1.8, "tint": Color(1, 1, 1), "sky": 1.35, "lamp": 0.3, "glow": 0.25, "leaf": 0.08, "fill": Vector3(0.115, 0.115, 0.13), "beam": 0.0015, "exposure": 0.92, "disc": 0.3,
		"contrast": 0.5, "saturation": 0.42, "shade": Vector3(0.012, 0.006, 0.018), "light": Vector3(0, 0.002, 0.004), "cloud_warm": Vector3(1, 1, 1), "cover": 0.1, "haze": 0.5},
	"dusk": {"own": 0.0, "gain": Vector3(1.06, 1.02, 0.98), "crown": 0.35, "sun": 3.7, "tint": Color(1, 0.84, 0.72), "sky": 1.2, "lamp": 1.1, "glow": 0.8, "leaf": 0.05, "fill": Vector3(0.05, 0.045, 0.07), "beam": 0.003, "exposure": 0.92, "disc": 0.3,
		"contrast": 0.5, "saturation": 0.35, "shade": Vector3(0.012, 0.01, 0.026), "light": Vector3(0.025, -0.012, -0.05), "cloud_warm": Vector3(0.62, 0.6, 1.25), "cover": 0.06, "haze": 0.5},
	"night": {"own": 0.0, "gain": Vector3(1, 1, 1), "crown": 0.0, "sun": 0.42, "tint": Color(1, 1, 1), "sky": 1.45, "lamp": 1.9, "glow": 1.0, "leaf": 0.0, "fill": Vector3(0.028, 0.032, 0.05), "beam": 0.004, "exposure": 1.15, "disc": 2.0,
		"contrast": 0.3, "saturation": 0.35, "shade": Vector3(0.022, 0.014, 0.045), "light": Vector3(0.02, 0.0, -0.01), "cloud_warm": Vector3(0.32, 0.32, 0.4), "cover": 0.0, "haze": 0.42},
}
const DAY_SUN := Color("fff8f0")
## 傍晚的太阳往西南转一点，横街漏进来的光才扫得到路面、店面和车站正面
const DUSK_SUN := [-0.851, 0.48, 0.213]
const DUSK_SKY := {"uSkyZenith": [0.07, 0.07, 0.27], "uSkyMid": [0.36, 0.18, 0.46], "uSkyHorizon": [1.05, 0.5, 0.42]}
## 时间在走时，天空、调色隔这么多秒才换一次（每次都要重算环境光）；云再慢一些
const SKY_TICK := 0.5
const SKY_KEYS := {"zenith": "uSkyZenith", "middle": "uSkyMid", "horizon": "uSkyHorizon", "halo": "uSunHalo", "ground": "uAmbGround"}

var hour := 14.0
var flow := 0.0          ## 每秒走几小时，0 是停住
var look := {}
var air_colour := Vector3.ONE   ## 地平线附近天空的颜色（线性）
var env := Environment.new()
var sun := DirectionalLight3D.new()
var _keys: Array[Dictionary] = []
var _sky := ShaderMaterial.new()
var _cloud_mat := ShaderMaterial.new()
var _cloud_view := SubViewport.new()
var _cloud_colours: Dictionary
var _lut := ImageTexture3D.new()
var _lut_task := -1
var _lut_slices: Array[Image] = []
var _painted_hour := -99.0
var _sky_wait := 0.0
var _cloud_wait := 0.0
var _cloud_rect := ColorRect.new()
var _strip := -1
const STRIPS := 16


func setup(data: Dictionary) -> void:
	for h: String in data.hours:
		var k: Dictionary = data.hours[h].duplicate()
		k.at = float(h)
		if h == "17.3":
			k.directional = k.directional.merged({"directionToLight": DUSK_SUN}, true)
			k.islandSkyUniforms = k.islandSkyUniforms.merged(DUSK_SKY, true)
		_keys.append(k)
	_keys.sort_custom(func(a, b): return a.at < b.at)
	_cloud_colours = data.skyTable.clear
	_make_sun()
	_make_sky()
	_make_environment()


func _process(delta: float) -> void:
	_sky_wait -= delta
	_cloud_wait -= delta
	if flow != 0.0:
		set_hour(hour + flow * delta)
	if _strip >= 0:
		_paint_strip()
	if _lut_task >= 0 and WorkerThreadPool.is_task_completed(_lut_task):
		WorkerThreadPool.wait_for_task_completion(_lut_task)
		_lut_task = -1
		_lut.update(_lut_slices)


func set_hour(h: float) -> void:
	hour = fposmod(h, 24.0)
	var i := _keys.size() - 1
	while i > 0 and _keys[i].at > hour:
		i -= 1
	var a := _keys[i]
	var b := _keys[(i + 1) % _keys.size()]
	if hour < _keys[0].at:
		a = _keys[-1]; b = _keys[0]
	var t := fposmod(hour - a.at, 24.0) / fposmod(b.at - a.at, 24.0)
	_mix_look(a, b, t)
	_apply_sun(a, b, t)
	var slow := flow == 0.0 or _sky_wait <= 0.0
	if slow:
		_sky_wait = SKY_TICK
		_apply_sky(a, b, t)
	env.ambient_light_energy = look.sky
	env.tonemap_exposure = look.exposure
	env.volumetric_fog_density = look.beam
	env.fog_density = look.haze
	RenderingServer.global_shader_parameter_set("day_fill", Vector4(look.fill.x, look.fill.y, look.fill.z, look.leaf))
	RenderingServer.global_shader_parameter_set("day_lamp", Vector4(0.8 + look.lamp * 0.4, 0.35 + look.lamp * 0.25, look.glow, minf(0.95, 0.55 + look.lamp * 0.35)))
	RenderingServer.global_shader_parameter_set("day_air", Vector4(air_colour.x, air_colour.y, air_colour.z, look.crown))
	if slow:
		_grade()
	hour_changed.emit(hour)


func _mix_look(a: Dictionary, b: Dictionary, t: float) -> void:
	look = {}
	for p: String in LOOKS:
		var w := lerpf(a.periodWeights[p], b.periodWeights[p], t)
		for k: String in LOOKS[p]:
			look[k] = LOOKS[p][k] * w + look[k] if look.has(k) else LOOKS[p][k] * w


func _vec(v: Array) -> Vector3:
	return Vector3(v[0], v[1], v[2])


# ---- 太阳和月亮 ----

func _make_sun() -> void:
	sun.shadow_enabled = true
	sun.directional_shadow_split_1 = 0.07
	sun.directional_shadow_split_2 = 0.18
	sun.directional_shadow_split_3 = 0.42
	sun.directional_shadow_blend_splits = true
	sun.shadow_blur = 1.7
	sun.shadow_bias = 0.04
	sun.shadow_normal_bias = 1.0
	add_child(sun)


func _apply_sun(a: Dictionary, b: Dictionary, t: float) -> void:
	var da := _vec(a.directional.directionToLight).normalized()
	var db := _vec(b.directional.directionToLight).normalized()
	var dir := da.slerp(db, t)
	var dim := 1.0
	if a.directional.isMoon != b.directional.isMoon:
		# 日月交接：中点最暗，在那里换方向
		dir = da if t < 0.5 else db
		dim = smoothstep(0.0, 0.35, absf(t - 0.5))
	var c := _vec(a.directional.color).lerp(_vec(b.directional.color), t)
	c = c.lerp(Vector3(DAY_SUN.srgb_to_linear().r, DAY_SUN.srgb_to_linear().g, DAY_SUN.srgb_to_linear().b), look.own)
	sun.light_color = Color(c.x, c.y, c.z).linear_to_srgb() * Color(look.tint, 1.0)
	sun.light_energy = look.sun * dim
	sun.light_angular_distance = look.disc
	sun.look_at_from_position(dir * 50.0, Vector3.ZERO)


# ---- 天空和云 ----

func _make_sky() -> void:
	_sky.shader = load("res://shaders/sky.gdshader")
	_cloud_mat.shader = load("res://shaders/cloud_bake.gdshader")
	_cloud_view.use_hdr_2d = true
	_cloud_view.transparent_bg = true
	_cloud_view.disable_3d = true
	_cloud_view.render_target_update_mode = SubViewport.UPDATE_DISABLED
	_cloud_rect.material = _cloud_mat
	_cloud_view.add_child(_cloud_rect)
	add_child(_cloud_view)
	_sky.set_shader_parameter("clouds", _cloud_view.get_texture())


func set_cloud_size(width: int) -> void:
	var size := Vector2i(width, int(width * 1.4 / TAU / 2.0) * 2)
	if _cloud_view.size != size:
		_cloud_view.size = size
		_paint_clouds()


func _paint_clouds() -> void:
	_painted_hour = hour
	_cloud_wait = 2.0
	if flow != 0.0:
		_strip = 0
		return
	_strip = -1
	_cloud_rect.position = Vector2.ZERO
	_cloud_rect.size = _cloud_view.size
	_cloud_mat.set_shader_parameter("strip", Vector2(0, 1))
	_cloud_view.render_target_clear_mode = SubViewport.CLEAR_MODE_ALWAYS
	_cloud_view.render_target_update_mode = SubViewport.UPDATE_ONCE
	repainted.emit()


## 时间在走时，云分成竖条，一帧画一条，不会一下子卡住
func _paint_strip() -> void:
	var w := _cloud_view.size.x / float(STRIPS)
	_cloud_rect.position = Vector2(_strip * w, 0)
	_cloud_rect.size = Vector2(w, _cloud_view.size.y)
	_cloud_mat.set_shader_parameter("strip", Vector2(float(_strip) / STRIPS, 1.0 / STRIPS))
	_cloud_view.render_target_clear_mode = SubViewport.CLEAR_MODE_NEVER
	_cloud_view.render_target_update_mode = SubViewport.UPDATE_ONCE
	_strip += 1
	if _strip == STRIPS:
		_strip = -1
		repainted.emit()


func _apply_sky(a: Dictionary, b: Dictionary, t: float) -> void:
	var dir := sun.basis.z
	_sky.set_shader_parameter("sun_dir", dir)
	_cloud_mat.set_shader_parameter("sun_dir", dir)
	for k: String in SKY_KEYS:
		var v := _vec(a.islandSkyUniforms[SKY_KEYS[k]]).lerp(_vec(b.islandSkyUniforms[SKY_KEYS[k]]), t)
		_sky.set_shader_parameter(k, v)
		if k in ["middle", "horizon", "halo"]:
			_cloud_mat.set_shader_parameter(k, v)
		if k == "horizon":
			var m := _vec(a.islandSkyUniforms.uSkyMid).lerp(_vec(b.islandSkyUniforms.uSkyMid), t)
			var air := v.lerp(m, 0.45)
			air_colour = air
			env.fog_light_color = Color(air.x, air.y, air.z).linear_to_srgb()
	for k in ["lit", "shade", "bleed"]:
		var c := Vector3.ZERO
		for p: String in LOOKS:
			c += _vec(_cloud_colours[p][k]) * lerpf(a.periodWeights[p], b.periodWeights[p], t)
		_cloud_mat.set_shader_parameter("cloud_" + k, c)
	_cloud_mat.set_shader_parameter("cloud_warm", look.cloud_warm)
	_cloud_mat.set_shader_parameter("cloud_cover", look.cover)
	# 时间在走时，隔 6 分钟（游戏内）重画一次云
	if absf(hour - _painted_hour) > 0.1 and (flow == 0.0 or (_strip < 0 and _cloud_wait <= 0.0)):
		_paint_clouds()


# ---- 环境 ----

func _make_environment() -> void:
	env.background_mode = Environment.BG_SKY
	env.sky = Sky.new()
	env.sky.sky_material = _sky
	env.sky.radiance_size = Sky.RADIANCE_SIZE_128
	env.ambient_light_source = Environment.AMBIENT_SOURCE_SKY
	env.tonemap_mode = Environment.TONE_MAPPER_FILMIC
	env.tonemap_white = 6.0
	env.sdfgi_enabled = true
	env.sdfgi_use_occlusion = true
	env.sdfgi_cascades = 4
	env.sdfgi_min_cell_size = 0.15
	env.sdfgi_bounce_feedback = 0.5
	env.sdfgi_y_scale = Environment.SDFGI_Y_SCALE_100_PERCENT
	env.sdfgi_energy = 1.7
	env.ssao_radius = 0.7
	env.ssao_intensity = 2.2
	env.ssao_light_affect = 0.08
	env.ssil_radius = 3.0
	env.ssil_intensity = 0.8
	env.ssr_max_steps = 48
	env.glow_enabled = true
	env.glow_intensity = 0.5
	env.glow_bloom = 0.03
	env.glow_hdr_threshold = 1.1
	env.glow_blend_mode = Environment.GLOW_BLEND_MODE_SCREEN
	env.volumetric_fog_albedo = Color(0.95, 0.96, 1.0)
	env.volumetric_fog_anisotropy = 0.55
	env.volumetric_fog_length = 60.0
	env.volumetric_fog_sky_affect = 0.0
	# 远处的塔楼要罩一层空气：20 米起，600 米到顶，顶多盖住 haze 这么多
	env.fog_enabled = true
	env.fog_mode = Environment.FOG_MODE_DEPTH
	env.fog_depth_begin = 20.0
	env.fog_depth_end = 600.0
	env.fog_depth_curve = 0.6
	env.fog_aerial_perspective = 0.5
	env.fog_sky_affect = 0.0
	env.adjustment_enabled = true
	_lut_slices = _grade_slices(look_of("day"), 33)
	_lut.create(Image.FORMAT_RGB8, 33, 33, 33, false, _lut_slices)
	env.adjustment_color_correction = _lut
	var we := WorldEnvironment.new()
	we.environment = env
	add_child(we)


func look_of(p: String) -> Dictionary:
	return LOOKS[p]


# ---- 最后一步调色：暗部偏蓝紫，亮部偏暖 ----

func _grade() -> void:
	if _lut_task >= 0:
		return
	var l := look.duplicate()
	_lut_task = WorkerThreadPool.add_task(func(): _lut_slices = _grade_slices(l, 33))


static func _grade_slices(l: Dictionary, n: int) -> Array[Image]:
	var out: Array[Image] = []
	for b in n:
		var bytes := PackedByteArray()
		bytes.resize(n * n * 3)
		var i := 0
		for g in n:
			for r in n:
				var c := _grade_one(Vector3(r, g, b) / (n - 1.0), l)
				bytes[i] = int(clampf(c.x, 0, 1) * 255.0 + 0.5)
				bytes[i + 1] = int(clampf(c.y, 0, 1) * 255.0 + 0.5)
				bytes[i + 2] = int(clampf(c.z, 0, 1) * 255.0 + 0.5)
				i += 3
		out.append(Image.create_from_data(n, n, false, Image.FORMAT_RGB8, bytes))
	return out


static func _grade_one(c: Vector3, l: Dictionary) -> Vector3:
	var y := c.dot(Vector3(0.2126, 0.7152, 0.0722))
	var k := lerpf(y, y * y * (3.0 - 2.0 * y), l.contrast)
	c *= k / maxf(y, 1e-3)
	var sat := maxf(c.x, maxf(c.y, c.z)) - minf(c.x, minf(c.y, c.z))
	var grey := Vector3.ONE * k
	c = grey + (c - grey) * (1.0 + l.saturation * (1.0 - sat))
	# 绿色压深一点，叶子才不会发荧光
	var green := smoothstep(0.08, 0.45, (c.y - maxf(c.x, c.z)) / maxf(c.y, 0.02))
	c *= Vector3(1.0 - 0.12 * green, 1.0 - 0.3 * green, 1.0 - 0.1 * green)
	c *= Vector3.ONE.lerp(l.gain, smoothstep(0.1, 0.6, k))
	c += l.shade * (1.0 - smoothstep(0.0, 0.45, k))
	c += l.light * smoothstep(0.35, 0.9, k)
	return c
