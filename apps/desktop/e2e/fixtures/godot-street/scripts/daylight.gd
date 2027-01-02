class_name Daylight
extends Node3D
## 钟点：0-24 连续。太阳、天空、雾、调色、灯的强弱都在这里算，其他脚本只听 hour_changed。

signal hour_changed(hour: float)

## 三种时段的布光；其他钟点按 scene.json 的 periodWeights 混合。
## 数值的意思：受光的纯白约等于 1，所以颜色几乎原样落到屏幕上，纹理不会被冲掉；sun 和 sky 之比决定影子多深。
## own 是太阳用 DAY_SUN 而不用导出颜色的程度；bounce 是天光颜色（影子偏什么色）；cover 是烘好的天空遮挡用几成（檐下、墙角变暗）；
## crown 是花冠受光时不管影子的程度；contrast 是暗部再压深多少；light 是亮部加色，白天必须接近中性
static var LOOKS := {
	"day": {"own": 1.0, "sun": 1.36, "tint": Color(1, 1, 1), "sky": 1.3, "bounce": Vector3(0.85, 0.94, 1.11), "gi": 1.15, "cover": 0.65, "lamp": 0.3, "glow": 0.16, "leaf": 0.08, "fill": Vector3(0.04, 0.045, 0.065), "beam": 0.0012, "exposure": 1.0, "disc": 0.25, "crown": 0.0,
		"contrast": 0.28, "saturation": 0.20, "shade": Vector3(0.0, 0.0, 0.012), "light": Vector3(0, 0, 0), "gain": Vector3(1, 1, 1), "haze": 0.6},
	"dusk": {"own": 0.0, "sun": 2.5, "tint": Color(1, 0.84, 0.72), "sky": 0.72, "bounce": Vector3(0.90, 0.84, 1.42), "gi": 1.6, "cover": 0.65, "lamp": 1.1, "glow": 0.5, "leaf": 0.05, "fill": Vector3(0.022, 0.02, 0.036), "beam": 0.003, "exposure": 1.0, "disc": 0.27, "crown": 0.8,
		"contrast": 0.28, "saturation": 0.32, "shade": Vector3(0.004, 0.0, 0.016), "light": Vector3(0.01, 0.0, -0.01), "gain": Vector3(1, 1, 1), "haze": 0.5},
	"night": {"own": 0.0, "sun": 0.5, "tint": Color(1, 1, 1), "sky": 2.0, "bounce": Vector3(0.9, 0.95, 1.2), "gi": 1.6, "cover": 0.6, "lamp": 1.9, "glow": 0.85, "leaf": 0.0, "fill": Vector3(0.010, 0.012, 0.02), "beam": 0.004, "exposure": 1.0, "disc": 1.0, "crown": 0.0,
		"contrast": 0.1, "saturation": 0.2, "shade": Vector3(0.006, 0.006, 0.022), "light": Vector3(0.0, 0.0, 0.0), "gain": Vector3(1, 1, 1), "haze": 0.42},
}
const DAY_SUN := Color("fff0df")
## 傍晚的太阳往西南转一点，横街漏进来的光才扫得到路面、店面和车站正面
const DUSK_SUN := [-0.851, 0.48, 0.213]
const DUSK_SKY := {"uSkyZenith": [0.05, 0.075, 0.30], "uSkyMid": [0.36, 0.20, 0.56], "uSkyHorizon": [0.95, 0.42, 0.48]}
## 白天天空比导出的蓝一点，地平线不发白
const DAY_SKY := {"uSkyZenith": [0.018, 0.10, 0.50], "uSkyMid": [0.09, 0.36, 0.86], "uSkyHorizon": [0.40, 0.68, 0.95]}
## 天气对应哪几套天空（assets/sky-table.json），和 three.js 版 light-looks.js 一样
const SKIES := ["clear", "breeze", "overcast", "mist", "snow", "rain", "storm"]
## 时间在走时，天空、调色隔这么多秒才换一次（每次都要重算环境光）；云再慢一些
const SKY_TICK := 0.5
const SKY_KEYS := {"zenith": "uSkyZenith", "middle": "uSkyMid", "horizon": "uSkyHorizon", "halo": "uSunHalo", "ground": "uAmbGround"}

var hour := 14.0
## 天气，scripts/weather.gd 写进来，都是 0–1：cloud 云、rain、fog、snowfall
var air := {"cloud": 0.0, "rain": 0.0, "fog": 0.0, "snowfall": 0.0, "wind": 0.16}
var overcast := 0.0             ## 天空有多阴
var grey := Vector3.ONE         ## 阴天的天色（线性），雾和雨丝也用它
var flow := 0.0          ## 每秒走几小时，0 是停住
var look := {}
var air_colour := Vector3.ONE   ## 地平线附近天空的颜色（线性）
var env := Environment.new()
var sun := DirectionalLight3D.new()
var _keys: Array[Dictionary] = []
var _sky := ShaderMaterial.new()
var _lut := ImageTexture3D.new()
var _lut_task := -1
var _lut_again := false
var _lut_slices: Array[Image] = []
var _sky_wait := 0.0
var _sun_energy := 1.0
var _horizon := Vector3.ONE
var _middle := Vector3.ONE
var _clear_sky := {}
var _again := 0.0
var clouds := Clouds.new()
var _skies: Dictionary
var _period := {}
var _fog_tint := Vector3.ONE


func setup(data: Dictionary) -> void:
	for h: String in data.hours:
		var k: Dictionary = data.hours[h].duplicate()
		k.at = float(h)
		if float(k.periodWeights.day) > 0.0:
			var sky: Dictionary = k.islandSkyUniforms.duplicate()
			for id: String in DAY_SKY:
				sky[id] = Array(PackedFloat32Array(sky[id])).map(func(x): return x)
				for i in 3:
					sky[id][i] = lerpf(sky[id][i], DAY_SKY[id][i], k.periodWeights.day)
			k.islandSkyUniforms = sky
		if h == "17.3":
			k.directional = k.directional.merged({"directionToLight": DUSK_SUN}, true)
			k.islandSkyUniforms = k.islandSkyUniforms.merged(DUSK_SKY, true)
		_keys.append(k)
	_keys.sort_custom(func(a, b): return a.at < b.at)
	_skies = JSON.parse_string(FileAccess.get_file_as_string("res://assets/sky-table.json"))
	_make_sun()
	_make_sky()
	_make_environment()


func _process(delta: float) -> void:
	_sky_wait -= delta
	if flow != 0.0:
		set_hour(hour + flow * delta)
	if _lut_task >= 0 and WorkerThreadPool.is_task_completed(_lut_task):
		WorkerThreadPool.wait_for_task_completion(_lut_task)
		_lut_task = -1
		_lut.update(_lut_slices)
		if _lut_again:
			_lut_again = false
			_grade()


var beam := Color.BLACK    ## 雾里光柱的颜色，weather.gd 转给雾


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
	env.tonemap_exposure = look.exposure
	apply_weather()
	if slow:
		_grade()
	hour_changed.emit(hour)


## 天气每变一点就调一次；只改数值，不新建东西，每帧调也不贵。天空照到物体上的光要另外叫 relight()
func apply_weather() -> void:
	clouds.drift = air.wind
	var cloudy := smoothstep(0.2, 0.85, float(air.cloud))
	overcast = clampf(maxf(maxf(cloudy, air.rain * 1.6), maxf(air.fog * 1.1, air.snowfall * 1.7)), 0.0, 1.0)
	var open := _horizon.lerp(_middle, 0.35)
	var light := open.dot(Vector3(0.3, 0.6, 0.1)) * (1.0 - 0.12 * cloudy) * (1.0 - 0.36 * pow(air.rain, 0.7)) * (1.0 + 0.45 * maxf(air.snowfall * 0.7, air.fog * (1.0 - air.rain)))
	var pale := maxf(air.snowfall, air.fog * (1.0 - air.rain))
	grey = Vector3(0.90, 0.985, 1.10).lerp(Vector3(0.70, 0.96, 1.26), air.rain).lerp(Vector3(0.91, 0.99, 1.09), pale) * light + Vector3(0.014, 0.013, 0.016)
	RenderingServer.global_shader_parameter_set("sky_weather", Vector4(grey.x, grey.y, grey.z, overcast))
	var blocked := maxf(maxf(cloudy, minf(air.rain * 1.6, 1.0)), air.snowfall * 1.5) * (1.0 - 0.45 * float(air.fog) * (1.0 - float(air.rain)))
	sun.light_energy = _sun_energy * (1.0 - 0.95 * minf(blocked, 1.0))
	# 晴天天光少给：SDFGI 收敛以后比刚开场亮一倍，地面会蓝得发紫。阴天没有太阳，全靠它，补回来
	env.sdfgi_energy = look.gi * (1.0 + 1.0 * overcast * float(look.own))
	RenderingServer.global_shader_parameter_set("sky_cover", look.cover)
	env.ambient_light_energy = look.sky * (1.0 + 0.12 * overcast) * (1.0 - 0.06 * air.rain) * (1.0 - 0.16 * air.snowfall * air.snowfall)
	env.adjustment_saturation = 1.0 - 0.22 * overcast * (1.0 - 0.8 * float(air.rain))
	var tint := air_colour.lerp(grey, overcast)
	_fog_tint = tint
	env.fog_light_color = Color(tint.x, tint.y, tint.z).linear_to_srgb()
	var thick := minf(pow(float(air.fog), 0.6) + 0.30 * float(air.rain) + 0.18 * float(air.snowfall), 1.0)
	env.fog_aerial_perspective = 0.5 * (1.0 - overcast) # 阴天的雾一个颜色，远楼不能比天还深
	env.fog_depth_begin = lerpf(20.0, 0.0, thick)
	env.fog_depth_end = lerpf(600.0, 95.0, thick)
	env.fog_depth_curve = lerpf(0.6, 0.85, thick)
	env.fog_density = lerpf(look.haze, 0.97, smoothstep(0.0, 0.5, air.fog + air.rain * 0.2))
	RenderingServer.global_shader_parameter_set("fog_shape", Vector4(env.fog_depth_begin, env.fog_depth_end, env.fog_depth_curve, env.fog_density))
	env.volumetric_fog_density = look.beam * (1.0 + 1.5 * overcast)
	# 晨雾里太阳还在：让光柱比四周的雾亮出一截
	var misty := smoothstep(0.4, 0.86, float(air.fog)) * (1.0 - minf(float(air.rain) * 3.0 + float(air.snowfall) * 2.0, 1.0))
	env.volumetric_fog_ambient_inject = overcast * 0.4
	env.volumetric_fog_sky_affect = 0.9 * smoothstep(0.3, 0.8, float(air.fog)) # 雾天天空也要罩进去，不然楼比天还亮
	beam = sun.light_color * (misty * sun.light_energy * 7.0)
	sun.light_volumetric_fog_energy = 1.0 + 3.0 * misty
	var fill: Vector3 = look.fill * (1.0 - 0.15 * overcast)
	var lamp: float = look.lamp + 0.55 * overcast * clampf(1.2 - look.lamp, 0.0, 1.0)
	RenderingServer.global_shader_parameter_set("day_fill", Vector4(fill.x, fill.y, fill.z, look.leaf))
	RenderingServer.global_shader_parameter_set("day_lamp", Vector4(0.5 + lamp * 0.4, 0.35 + lamp * 0.25, minf(look.glow + 0.35 * overcast, 1.0), minf(0.95, 0.55 + look.lamp * 0.35) * (1.0 - 0.3 * overcast * float(look.own))))
	RenderingServer.global_shader_parameter_set("day_air", Vector4(tint.x, tint.y, tint.z, look.crown * (1.0 - overcast)))


## 闪电那一下雾也跟着亮，不然远楼是一块黑的
func flash(k: float) -> void:
	var c := _fog_tint + Vector3(0.14, 0.17, 0.25) * k
	env.fog_light_color = Color(c.x, c.y, c.z).linear_to_srgb()


## 让天空重算照到物体上的光（分几帧算完）
func relight() -> void:
	_paint_sky(clouds.at_once)
	_again += 1.0
	_sky.set_shader_parameter("again", _again)


func _mix_look(a: Dictionary, b: Dictionary, t: float) -> void:
	look = {}
	for p: String in LOOKS:
		var w := lerpf(a.periodWeights[p], b.periodWeights[p], t)
		_period[p] = w
		for k: String in LOOKS[p]:
			look[k] = LOOKS[p][k] * w + look[k] if look.has(k) else LOOKS[p][k] * w


func _vec(v: Array) -> Vector3:
	return Vector3(v[0], v[1], v[2])


# ---- 太阳和月亮 ----

func _make_sun() -> void:
	sun.shadow_enabled = true
	sun.shadow_caster_mask = 0xFFFFFFFF & ~(1 << 19) # 第 20 层是给 SDFGI 看的替身，不投影
	sun.directional_shadow_split_1 = 0.06
	sun.directional_shadow_split_2 = 0.17
	sun.directional_shadow_split_3 = 0.42
	sun.directional_shadow_blend_splits = true
	sun.shadow_blur = 1.6
	sun.shadow_bias = 0.03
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
	_sun_energy = look.sun * dim
	sun.light_angular_distance = look.disc
	sun.look_at_from_position(dir * 50.0, Vector3.ZERO)


# ---- 天空和云 ----

func _make_sky() -> void:
	_sky.shader = load("res://shaders/sky.gdshader")
	clouds.name = "Clouds"
	add_child(clouds)
	clouds.setup(_sky)


func set_cloud_size(width: int) -> void:
	clouds.set_width(width)


## 每套天空占多少，加起来是 1；排在后面的盖住前面的
func _sky_shares() -> Dictionary:
	var amount := {
		"breeze": smoothstep(0.04, 0.2, air.cloud), "overcast": smoothstep(0.35, 0.8, air.cloud), "mist": smoothstep(0.4, 0.85, air.fog),
		"snow": smoothstep(0.04, 0.4, air.snowfall), "rain": smoothstep(0.02, 0.28, air.rain), "storm": smoothstep(0.86, 0.99, air.rain) * smoothstep(0.66, 0.9, air.wind),
	}
	var out := {"clear": 1.0}
	for id: String in SKIES.slice(1):
		for k: String in out:
			out[k] *= 1.0 - amount[id]
		out[id] = amount[id]
	return out


func _apply_sky(a: Dictionary, b: Dictionary, t: float) -> void:
	for k: String in SKY_KEYS:
		_clear_sky[k] = _vec(a.islandSkyUniforms[SKY_KEYS[k]]).lerp(_vec(b.islandSkyUniforms[SKY_KEYS[k]]), t)
	_paint_sky(flow == 0.0)


## 按天气和钟点把天色、云色、云形交给天空。换钟点或天气时才调
func _paint_sky(jump: bool) -> void:
	if _clear_sky.is_empty():
		return
	var shares := _sky_shares()
	var c := {"lit": Vector3.ZERO, "anti": Vector3.ZERO, "shade": Vector3.ZERO, "bleed": Vector3.ZERO, "zenith": Vector3.ZERO, "horizon": Vector3.ZERO}
	var shape := {}
	for k: String in Clouds.KEYS:
		shape[k] = 0.0
	var own := 0.0
	var rim := 0.0
	var direct := 0.0
	for id: String in shares:
		var w: float = shares[id]
		if w <= 0.0:
			continue
		for k: String in Clouds.KEYS:
			shape[k] += float(_skies[id].cloud[k]) * w
		rim += float(_skies[id].rim) * w
		direct += float(_skies[id].sun) * w
		for p: String in _period:
			var k: float = w * _period[p]
			var set_: Dictionary = _skies[id][p]
			for n in ["lit", "shade"]:
				c[n] += _vec(set_[n]) * k
			c.anti += _vec(set_.get("anti", set_.lit)) * k
			if set_.has("bleed"):
				c.bleed += _vec(set_.bleed) * k
			if set_.has("zenith"):
				c.zenith += _vec(set_.zenith) * k
				c.horizon += _vec(set_.horizon) * k
				own += k
	var zenith: Vector3 = _clear_sky.zenith * (1.0 - own) + c.zenith
	var horizon: Vector3 = _clear_sky.horizon * (1.0 - own) + c.horizon
	var middle: Vector3 = _clear_sky.middle * (1.0 - own) + c.zenith.lerp(c.horizon, 0.45)
	var bright: float = 1.16 + 0.35 * _period.night
	var halo: Vector3 = _clear_sky.halo * minf(1.0, direct * 1.4)
	var dir := sun.basis.z
	for pair: Array in [["zenith", zenith], ["middle", middle], ["horizon", horizon], ["halo", halo], ["ground", _clear_sky.ground], ["sun_dir", dir],
			["lit", c.lit * bright], ["anti", c.anti * bright], ["shade", c.shade], ["bleed", c.bleed], ["rim", rim], ["bounce", look.bounce.lerp(Vector3.ONE, own * 0.7)]]:
		_sky.set_shader_parameter(pair[0], pair[1])
	_horizon = horizon
	_middle = middle
	air_colour = horizon.lerp(middle, 0.55)
	clouds.want(shape, dir, jump)


# ---- 环境 ----

func _make_environment() -> void:
	env.background_mode = Environment.BG_SKY
	env.sky = Sky.new()
	env.sky.sky_material = _sky
	env.sky.radiance_size = Sky.RADIANCE_SIZE_128
	env.sky.process_mode = Sky.PROCESS_MODE_INCREMENTAL # 环境光分几帧重算
	env.ambient_light_source = Environment.AMBIENT_SOURCE_SKY
	env.tonemap_mode = Environment.TONE_MAPPER_FILMIC
	env.tonemap_white = 6.0
	env.sdfgi_enabled = true
	env.sdfgi_use_occlusion = true
	# 走动时每挪 8 格就要重算一层体素，一次几毫秒。格子 0.3 米、三层：看得一样远，重算的次数少一半
	env.sdfgi_cascades = 3
	env.sdfgi_min_cell_size = 0.3
	env.sdfgi_bounce_feedback = 0.5
	env.sdfgi_y_scale = Environment.SDFGI_Y_SCALE_100_PERCENT
	env.sdfgi_energy = 1.7
	env.ssao_radius = 0.9
	env.ssao_intensity = 3.0
	env.ssao_power = 1.6
	env.ssao_light_affect = 0.2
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
	if _lut_task >= 0: # 上一张还没算完：记下来，算完再补一张
		_lut_again = true
		return
	var l := look.duplicate()
	_lut_task = WorkerThreadPool.add_task(func(): _lut_slices = _grade_slices(l, 33))


static func _grade_slices(l: Dictionary, n: int) -> Array[Image]:
	var out: Array[Image] = []
	# 引擎的 filmic 曲线把半亮以上压得很平，砖缝、抹灰都糊成一片。这里先还原成场景里的亮度，再走自己的曲线
	var scene := PackedFloat32Array()
	for i in n:
		scene.append(_unfilm(i / (n - 1.0)))
	for b in n:
		var bytes := PackedByteArray()
		bytes.resize(n * n * 3)
		var i := 0
		for g in n:
			for r in n:
				var c := _grade_one(Vector3(scene[r], scene[g], scene[b]), l)
				bytes[i] = int(clampf(c.x, 0, 1) * 255.0 + 0.5)
				bytes[i + 1] = int(clampf(c.y, 0, 1) * 255.0 + 0.5)
				bytes[i + 2] = int(clampf(c.z, 0, 1) * 255.0 + 0.5)
				i += 3
		out.append(Image.create_from_data(n, n, false, Image.FORMAT_RGB8, bytes))
	return out


static func _film(x: float) -> float:
	return (x * (0.88 * x + 0.06) + 0.002) / (x * (0.88 * x + 0.6) + 0.06) - 0.01 / 0.3


## 屏幕值（sRGB，filmic、白点 6）对应的场景亮度
static func _unfilm(v: float) -> float:
	var goal := (v / 12.92 if v <= 0.04045 else pow((v + 0.055) / 1.055, 2.4)) * _film(6.0)
	var lo := 0.0
	var hi := 6.0
	for i in 28:
		var m := (lo + hi) * 0.5
		if _film(m) < goal:
			lo = m
		else:
			hi = m
	return (lo + hi) * 0.5


## 0.65 以下原样，往上慢慢收到 1
static func _shoulder(x: float) -> float:
	return x if x < 0.65 else 0.65 + 0.35 * (1.0 - exp(-(x - 0.65) / 0.35))


static func _to_srgb(x: float) -> float:
	return x * 12.92 if x <= 0.0031308 else 1.055 * pow(x, 1.0 / 2.4) - 0.055


## c 是场景亮度，返回屏幕值
static func _grade_one(c: Vector3, l: Dictionary) -> Vector3:
	c *= l.gain
	c = Vector3(_to_srgb(_shoulder(c.x)), _to_srgb(_shoulder(c.y)), _to_srgb(_shoulder(c.z)))
	var y := c.dot(Vector3(0.2126, 0.7152, 0.0722))
	# 只压暗部：0.5 以下往下弯，亮部不动
	var k := y if y > 0.5 else lerpf(y, y * y * 2.0, l.contrast * (1.0 - y))
	c *= k / maxf(y, 1e-3)
	var sat := maxf(c.x, maxf(c.y, c.z)) - minf(c.x, minf(c.y, c.z))
	var grey := Vector3.ONE * k
	c = grey + (c - grey) * (1.0 + l.saturation * (1.0 - sat))
	# 绿色压深一点，叶子才不会发荧光
	var green := smoothstep(0.08, 0.45, (c.y - maxf(c.x, c.z)) / maxf(c.y, 0.02))
	c *= Vector3(1.0 - 0.08 * green, 1.0 - 0.2 * green, 1.0 - 0.06 * green)
	c += l.shade * (1.0 - smoothstep(0.0, 0.45, k))
	c += l.light * smoothstep(0.35, 0.9, k)
	return c
