extends Node3D
## 桜月堂街角：读 three.js 版导出的模型、机位和灯光数据，换成卡通材质并布光。
## 命令行（写在 -- 后面）：--view=lab-wagashi --hour=14 --frames=40 --out=/tmp/a.png --size=1600x900
## 加 --sky 只画天空，调云用。加 --bench=600 量 600 帧的耗时并打印，--fsr2 用 0.67 倍 FSR2。
## --dlss=2 用 DLSS（1 DLAA，2 质量，3 平衡，4 性能），要先装 latency_upscaling 插件，见 README。

const TOON := {
	"solid": preload("res://shaders/toon.gdshader"),
	"double": preload("res://shaders/toon_double.gdshader"),
	"cutout": preload("res://shaders/toon_cutout.gdshader"),
	"glass": preload("res://shaders/toon_glass.gdshader"),
	"blend": preload("res://shaders/toon_blend.gdshader"),
}
const PRINTED := preload("res://shaders/printed.gdshader")
const LEAFY := ["vegetation", "sakura", "foliage", "plaza-plants", "citrus", "petal"]
## 每个时刻的布光。太阳方向和颜色来自 scene.json，强度按 Godot 的曝光重定。
const LOOKS := {
	"14": {"sun": 2.05, "sun_tint": Color(1, 0.95, 0.86), "sky": 1.35, "lamp": 0.3, "leaf": 0.08, "fill": Vector3(0.095, 0.08, 0.065), "card": Color(1, 1, 1), "fog": 0.0015, "exposure": 0.92,
		"contrast": 0.5, "saturation": 0.42, "shade": Vector3(0.012, 0.006, 0.018), "light": Vector3(0.035, 0.012, -0.045), "cloud_warm": Vector3(1, 1, 1)},
	"17.3": {"sun": 3.0, "sun_tint": Color(1, 0.62, 0.34), "sky": 2.0, "lamp": 1.1, "leaf": 0.05, "fill": Vector3(0.1, 0.09, 0.1), "card": Color(0.95, 0.56, 0.66), "fog": 0.003, "exposure": 0.92,
		"contrast": 0.5, "saturation": 0.35, "shade": Vector3(0.012, 0.01, 0.026), "light": Vector3(0.025, -0.012, -0.05), "cloud_warm": Vector3(1.0, 0.66, 0.85), "cloud_cover": 0.2, "far_tint": Color(1.12, 0.86, 0.86)},
	"21": {"moon_size": 2.0, "sun": 0.5, "sun_tint": Color(1, 1, 1), "sky": 2.6, "lamp": 2.0, "leaf": 0.02, "fill": Vector3(0.05, 0.05, 0.085), "card": Color(0.05, 0.08, 0.15), "fog": 0.004, "exposure": 1.15,
		"contrast": 0.3, "saturation": 0.35, "shade": Vector3(0.022, 0.014, 0.045), "light": Vector3(0.02, 0.0, -0.01), "cloud_warm": Vector3(0.32, 0.32, 0.4)},
}

const STREET_EYE := Vector3(-2.5, 2.0, 0.5)
const STREET_FRAMES := 6

var args := {"view": "lab-wagashi", "hour": "14", "frames": "40", "out": "", "size": "", "gi": "sdfgi"}
var data: Dictionary
var look: Dictionary
var materials := {}
var mipped := {}


func _ready() -> void:
	for a in OS.get_cmdline_user_args():
		var kv := a.trim_prefix("--").split("=", true, 1)
		args[kv[0]] = kv[1] if kv.size() > 1 else "1"
	data = JSON.parse_string(FileAccess.get_file_as_string("res://assets/scene.json"))
	look = LOOKS[args.hour]
	if args.size != "":
		var wh: PackedStringArray = args.size.split("x")
		get_window().size = Vector2i(int(wh[0]), int(wh[1]))
	for part in ([] if args.has("sky") else ["near", "far"]):
		var model: Node3D = load("res://assets/%s.glb" % part).instantiate()
		add_child(model)
		_dress(model, part == "near")
	_add_sea()
	_add_sun()
	_add_lamps()
	_add_environment()
	_add_probe()
	_add_street_shot()
	_add_camera()
	if args.has("bench"):
		_bench(int(args.bench))
	elif args.out != "":
		_shoot()


func _color(v: Array) -> Color:
	return Color(v[0], v[1], v[2])


func _vec(v: Array) -> Vector3:
	return Vector3(v[0], v[1], v[2])


func _hour() -> Dictionary:
	return data.hours[args.hour]


# ---- 材质 ----

func _dress(root: Node, near: bool) -> void:
	for node: MeshInstance3D in root.find_children("*", "MeshInstance3D", true, false):
		node.gi_mode = GeometryInstance3D.GI_MODE_STATIC if near else GeometryInstance3D.GI_MODE_DISABLED
		for i in node.mesh.get_surface_count():
			var src := node.mesh.surface_get_material(i) as BaseMaterial3D
			if src == null:
				continue
			if not materials.has(src):
				materials[src] = _convert(src)
			node.set_surface_override_material(i, materials[src])
			if src.resource_name == "wires":
				node.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
				materials[src].set_shader_parameter("clip_loose_wires", true)
			if materials[src].shader in [TOON.glass, TOON.blend] or src.get_meta("extras", {}).has("baked"):
				node.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
				node.gi_mode = GeometryInstance3D.GI_MODE_DISABLED


func _convert(src: BaseMaterial3D) -> ShaderMaterial:
	var extras: Dictionary = src.get_meta("extras", {})
	var id := src.resource_name.to_lower()
	var m := ShaderMaterial.new()
	m.resource_name = src.resource_name
	var transparent := src.transparency in [BaseMaterial3D.TRANSPARENCY_ALPHA, BaseMaterial3D.TRANSPARENCY_ALPHA_DEPTH_PRE_PASS]
	var cutout := src.transparency in [BaseMaterial3D.TRANSPARENCY_ALPHA_SCISSOR, BaseMaterial3D.TRANSPARENCY_ALPHA_HASH]
	m.set_shader_parameter("base_color", src.albedo_color)
	m.set_shader_parameter("has_albedo", src.albedo_texture != null)
	m.set_shader_parameter("albedo_map", _mipped(src.albedo_texture))
	m.set_shader_parameter("uv_scale", src.uv1_scale)
	m.set_shader_parameter("uv_offset", src.uv1_offset)
	if extras.get("unlit", false) and not transparent:
		m.shader = PRINTED
		var card := extras.has("baked") or extras.has("approximated")
		# 画片的透明通道存的是描边遮罩，不能拿来镂空
		m.set_shader_parameter("cutout", cutout and not card)
		m.set_shader_parameter("card", card)
		var hourly := "terrain-card" == src.resource_name
		if hourly:
			m.set_shader_parameter("albedo_map", _mipped(load("res://assets/far-card-%s.png" % args.hour)))
			m.set_shader_parameter("cutout", true)
		var tint: Color = look.get("far_tint", Color.WHITE) if hourly else look.card if card else Color(1, 1, 1) * minf(0.95, 0.55 + look.lamp * 0.35)
		m.set_shader_parameter("tint", Vector3(tint.r, tint.g, tint.b))
		return m
	if cutout:
		m.shader = TOON.cutout
	elif transparent:
		m.shader = TOON.glass if extras.has("glass") or "window" in id or "glass" in id else TOON.blend
	else:
		m.shader = TOON.double if src.cull_mode == BaseMaterial3D.CULL_DISABLED else TOON.solid
	m.set_shader_parameter("frost", float(extras.get("glass", {}).get("frost", 0.0)))
	m.set_shader_parameter("streaks", float(extras.get("glass", {}).get("streaks", 0.0)))
	m.set_shader_parameter("roughness_value", src.roughness)
	m.set_shader_parameter("metallic_value", src.metallic * 0.5)
	m.set_shader_parameter("foliage", LEAFY.any(func(k): return k in id))
	m.set_shader_parameter("has_normal", src.normal_texture != null)
	m.set_shader_parameter("normal_map", _mipped(src.normal_texture))
	if src.emission_enabled:
		m.set_shader_parameter("emission_color", src.emission)
		m.set_shader_parameter("has_emission_map", src.emission_texture != null)
		m.set_shader_parameter("emission_map", _mipped(src.emission_texture))
		m.set_shader_parameter("emission_energy", src.emission_energy_multiplier * _lamp_gain(id))
	if id == "sakura:blob":
		m.set_shader_parameter("use_vertex_color", false)
		m.set_shader_parameter("base_color", Color(0.86, 0.52, 0.60))
	m.set_shader_parameter("fill", look.fill)
	m.set_shader_parameter("leaf_glow", look.leaf)
	_add_detail(m, extras.get("detail", {}))
	if extras.has("wetRoad"):
		var c := src.albedo_color * 0.75
		c.a = 1.0
		m.set_shader_parameter("base_color", c)
		m.set_shader_parameter("wet_mask", load("res://assets/wet-road-mask.png"))
		m.set_shader_parameter("wet_bounds", Vector4(-9.6, -13.4, 8.0, 30.0))
		m.set_shader_parameter("wetness", 0.35)
		m.set_shader_parameter("map_contrast", 1.5)
	return m


## GLB 里的贴图没有 mipmap，远处会闪，这里补上。
func _mipped(tex: Texture2D) -> Texture2D:
	if tex == null or tex.get_image().has_mipmaps():
		return tex
	if not mipped.has(tex):
		var img := tex.get_image()
		img.generate_mipmaps()
		mipped[tex] = ImageTexture.create_from_image(img)
	return mipped[tex]


## 灯笼、灯串按灯处理；货架上的商品只是略微自发光，白天不能抢亮。
func _lamp_gain(id: String) -> float:
	if "lantern" in id or "bulb" in id:
		return 0.8 + look.lamp * 0.4
	return 0.35 + look.lamp * 0.25


func _add_detail(m: ShaderMaterial, detail: Dictionary) -> void:
	if detail.has("scan"):
		m.set_shader_parameter("scan_color", load("res://assets/scan-stone-color.jpg"))
		m.set_shader_parameter("scan_normal", load("res://assets/scan-stone-normal.jpg"))
		m.set_shader_parameter("scan_tone", detail.scan.tone)
		m.set_shader_parameter("scan_relief", detail.scan.relief)
		m.set_shader_parameter("scan_metres", detail.scan.metresPerTile)
		m.set_shader_parameter("map_contrast", 1.7)
		# 铺地压暗、偏暖，正午才不会发白
		m.set_shader_parameter("base_color", Color(0.86, 0.80, 0.73))
	if detail.has("surfacePaint"):
		m.set_shader_parameter("mottle_map", load("res://assets/surface-mottle.png"))
		m.set_shader_parameter("mottle_amount", detail.surfacePaint.mottle)
		m.set_shader_parameter("block_tone", detail.surfacePaint.tone)


# ---- 场景补充 ----

func _add_sea() -> void:
	var sea := MeshInstance3D.new()
	var plane := PlaneMesh.new()
	plane.size = Vector2(4000, 4000)
	sea.mesh = plane
	sea.position.y = data.seaLevel.y
	var mat := StandardMaterial3D.new()
	mat.albedo_color = Color(0.10, 0.42, 0.62)
	mat.roughness = 0.12
	sea.material_override = mat
	sea.gi_mode = GeometryInstance3D.GI_MODE_DISABLED
	add_child(sea)


func _add_sun() -> void:
	var d: Dictionary = _hour().directional
	var sun := DirectionalLight3D.new()
	sun.light_color = _color(d.color).linear_to_srgb() * look.sun_tint
	sun.light_energy = look.sun
	sun.light_angular_distance = look.get("moon_size", 0.3)
	sun.shadow_enabled = true
	sun.directional_shadow_mode = DirectionalLight3D.SHADOW_PARALLEL_4_SPLITS
	sun.directional_shadow_max_distance = 90.0
	sun.directional_shadow_split_1 = 0.09
	sun.directional_shadow_split_2 = 0.22
	sun.directional_shadow_split_3 = 0.5
	sun.directional_shadow_blend_splits = true
	sun.shadow_bias = 0.04
	sun.shadow_normal_bias = 1.0
	add_child(sun)
	sun.look_at_from_position(_vec(d.directionToLight) * 50.0, Vector3.ZERO)


## three.js 版没有真灯，只有烘好的灯光；这里放几盏真灯代替。
func _add_lamps() -> void:
	var warm := Color(1.0, 0.72, 0.42)
	for p in [Vector3(-0.6, 2.75, -0.17), Vector3(-0.6, 2.75, 2.35), Vector3(-0.6, 2.75, 4.05)]:
		_lamp(p, warm, 0.28 * look.lamp, 3.5, false)
	for p in [Vector3(2.0, 2.5, -1.3), Vector3(2.4, 2.5, 1.2)]:
		_lamp(p, Color(1.0, 0.86, 0.66), 0.9 + 0.6 * look.lamp, 5.0, true)
	for p in [Vector3(2.4, 2.5, -7.0), Vector3(2.4, 2.5, -10.5)]:
		_lamp(p, Color(1.0, 0.86, 0.66), 0.8 + 0.6 * look.lamp, 6.0, true)


func _lamp(pos: Vector3, color: Color, energy: float, reach: float, shadow: bool) -> void:
	var l := OmniLight3D.new()
	l.position = pos
	l.light_color = color
	l.light_energy = energy
	l.omni_range = reach
	l.light_size = 0.12
	l.shadow_enabled = shadow
	add_child(l)


func _add_environment() -> void:
	var u: Dictionary = _hour().islandSkyUniforms
	var c: Dictionary = _hour().lightSkyClear.cloudColours
	var sky_mat := ShaderMaterial.new()
	sky_mat.shader = load("res://shaders/sky.gdshader")
	for pair in [["zenith", u.uSkyZenith], ["middle", u.uSkyMid], ["horizon", u.uSkyHorizon], ["halo", u.uSunHalo], ["ground", u.uAmbGround],
			["cloud_lit", c.lit], ["cloud_shade", c.shade], ["cloud_bleed", c.bleed], ["sun_dir", _hour().directional.directionToLight]]:
		sky_mat.set_shader_parameter(pair[0], _vec(pair[1]))
	sky_mat.set_shader_parameter("cloud_warm", look.cloud_warm)
	sky_mat.set_shader_parameter("cloud_cover", look.get("cloud_cover", 0.0))
	var env := Environment.new()
	env.background_mode = Environment.BG_SKY
	env.sky = Sky.new()
	env.sky.sky_material = sky_mat
	env.sky.radiance_size = Sky.RADIANCE_SIZE_128
	env.ambient_light_source = Environment.AMBIENT_SOURCE_SKY
	env.ambient_light_energy = look.sky
	env.tonemap_mode = Environment.TONE_MAPPER_FILMIC
	env.tonemap_exposure = look.exposure
	env.tonemap_white = 6.0
	if args.gi == "sdfgi":
		env.sdfgi_enabled = true
		env.sdfgi_use_occlusion = true
		env.sdfgi_cascades = 4
		env.sdfgi_min_cell_size = 0.1
		env.sdfgi_bounce_feedback = 0.5
		env.sdfgi_y_scale = Environment.SDFGI_Y_SCALE_100_PERCENT
		env.sdfgi_energy = 1.7
	env.ssao_enabled = true
	env.ssao_radius = 0.7
	env.ssao_intensity = 2.2
	env.ssao_light_affect = 0.08
	env.ssil_enabled = true
	env.ssil_radius = 3.0
	env.ssil_intensity = 0.8
	env.ssr_enabled = true
	env.ssr_max_steps = 64
	env.glow_enabled = true
	env.glow_intensity = 0.5
	env.glow_bloom = 0.03
	env.glow_hdr_threshold = 1.1
	env.glow_blend_mode = Environment.GLOW_BLEND_MODE_SCREEN
	env.volumetric_fog_enabled = true
	env.volumetric_fog_density = look.fog
	env.volumetric_fog_albedo = Color(0.95, 0.96, 1.0)
	env.volumetric_fog_anisotropy = 0.55
	env.volumetric_fog_length = 60.0
	env.volumetric_fog_sky_affect = 0.0
	env.fog_enabled = true
	env.fog_light_color = _color(u.uSkyHorizon).linear_to_srgb()
	env.fog_density = 0.0035
	env.fog_aerial_perspective = 0.5
	env.fog_sky_affect = 0.0
	env.adjustment_enabled = true
	env.adjustment_color_correction = _grade_lut()
	var we := WorldEnvironment.new()
	we.environment = env
	add_child(we)


## 最后一步调色：暗部偏蓝紫，亮部偏暖，提一点饱和度和反差。
func _grade_lut() -> ImageTexture3D:
	const N := 33
	var slices: Array[Image] = []
	for b in N:
		var img := Image.create_empty(N, N, false, Image.FORMAT_RGB8)
		for g in N:
			for r in N:
				img.set_pixel(r, g, _grade(Vector3(r, g, b) / (N - 1.0)))
		slices.append(img)
	var tex := ImageTexture3D.new()
	tex.create(Image.FORMAT_RGB8, N, N, N, false, slices)
	return tex


func _grade(c: Vector3) -> Color:
	var y := c.dot(Vector3(0.2126, 0.7152, 0.0722))
	var k := lerpf(y, y * y * (3.0 - 2.0 * y), look.contrast)
	c *= k / maxf(y, 1e-3)
	var sat := maxf(c.x, maxf(c.y, c.z)) - minf(c.x, minf(c.y, c.z))
	var grey := Vector3.ONE * k
	c = grey + (c - grey) * (1.0 + look.saturation * (1.0 - sat))
	c += look.shade * (1.0 - smoothstep(0.0, 0.45, k))
	c += look.light * smoothstep(0.35, 0.9, k)
	return Color(clampf(c.x, 0, 1), clampf(c.y, 0, 1), clampf(c.z, 0, 1))


## 给橱窗和车窗的反射：在马路中间拍一次街景。
func _add_probe() -> void:
	var probe := ReflectionProbe.new()
	probe.position = Vector3(-4.0, 2.2, -1.0)
	probe.size = Vector3(26, 14, 40)
	probe.max_distance = 700.0
	probe.box_projection = true
	probe.enable_shadows = true
	probe.ambient_mode = ReflectionProbe.AMBIENT_DISABLED
	add_child(probe)


## 朝西的橱窗反射：对街拍一张清楚的照片，玻璃着色器按反射方向去查。只拍一次。
func _add_street_shot() -> void:
	var shot := SubViewport.new()
	shot.size = Vector2i(1536, 768)
	shot.world_3d = get_world_3d()
	shot.render_target_update_mode = SubViewport.UPDATE_ALWAYS
	add_child(shot)
	var cam := Camera3D.new()
	cam.position = STREET_EYE
	cam.rotation = Vector3(0, PI / 2, 0)
	cam.fov = 80.0
	cam.near = 0.1
	cam.far = 2000.0
	shot.add_child(cam)
	cam.make_current()
	for m: ShaderMaterial in materials.values():
		if m.shader == TOON.glass:
			m.set_shader_parameter("street_shot", shot.get_texture())
			m.set_shader_parameter("street_eye", STREET_EYE)
	# 等全局光收敛再定格
	for i in STREET_FRAMES:
		await RenderingServer.frame_post_draw
	shot.render_target_update_mode = SubViewport.UPDATE_DISABLED


func _add_camera() -> void:
	var v: Dictionary = data.cameras[args.view]
	var cam := Camera3D.new()
	cam.position = _vec(v.position)
	cam.quaternion = Quaternion(v.quaternion[0], v.quaternion[1], v.quaternion[2], v.quaternion[3])
	cam.fov = v.fovVerticalDeg
	cam.near = 0.1
	cam.far = 2000.0
	add_child(cam)
	cam.make_current()
	var quad := MeshInstance3D.new()
	var mesh := QuadMesh.new()
	mesh.size = Vector2(2, 2)
	quad.mesh = mesh
	var mat := ShaderMaterial.new()
	mat.shader = load("res://shaders/outline.gdshader")
	mat.render_priority = 127
	quad.material_override = mat
	quad.extra_cull_margin = 16384.0
	quad.position.z = -0.2
	quad.sorting_offset = 1000.0
	quad.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	quad.gi_mode = GeometryInstance3D.GI_MODE_DISABLED
	cam.add_child(quad)
	# 装了插件时 DLSS 默认是开的，不测它的那几组要关掉
	if Engine.has_singleton("LatencyUpscaling"):
		var upscaler := Engine.get_singleton("LatencyUpscaling")
		upscaler.set("reflex_mode", 0)
		upscaler.set("dlss_enabled", args.has("dlss"))
		if args.has("dlss"):
			upscaler.set("dlss_quality", int(args.dlss))
	if args.has("fsr2") or args.get("dlss", "1") != "1":
		# 描边最细是一个渲染像素，放大后会变粗，按比例调淡
		mat.set_shader_parameter("strength", 0.72 * 0.67)
	if args.has("dlss"):
		pass
	elif args.has("fsr2"):
		get_viewport().scaling_3d_mode = Viewport.SCALING_3D_MODE_FSR2
		get_viewport().scaling_3d_scale = 0.67
	else:
		get_viewport().msaa_3d = Viewport.MSAA_4X
		get_viewport().screen_space_aa = Viewport.SCREEN_SPACE_AA_SMAA


func _shoot() -> void:
	var t := Time.get_ticks_msec()
	for i in int(args.frames):
		await RenderingServer.frame_post_draw
	get_viewport().get_texture().get_image().save_png(args.out)
	print("saved %s after %d ms, dlss %s" % [args.out, Time.get_ticks_msec() - t, _dlss_status()])
	# 软件显卡上正常退出会卡在释放资源，直接结束进程
	OS.kill(OS.get_process_id())


## 先跑一段让 SDFGI 收敛，再量每帧耗时。gpu 是显卡时间，frame 是相邻两帧的间隔。
func _bench(count: int) -> void:
	DisplayServer.window_set_vsync_mode(DisplayServer.VSYNC_DISABLED)
	var rid := get_viewport().get_viewport_rid()
	RenderingServer.viewport_set_measure_render_time(rid, true)
	for i in int(args.frames):
		await RenderingServer.frame_post_draw
	var gpu: Array[float] = []
	var frame: Array[float] = []
	var last := Time.get_ticks_usec()
	for i in count:
		await RenderingServer.frame_post_draw
		var now := Time.get_ticks_usec()
		gpu.append(RenderingServer.viewport_get_measured_render_time_gpu(rid))
		frame.append((now - last) / 1000.0)
		last = now
	print("bench ", JSON.stringify({"view": args.view, "hour": args.hour, "size": get_viewport().get_visible_rect().size,
		"adapter": RenderingServer.get_video_adapter_name(), "fsr2": args.has("fsr2"), "dlss": _dlss_status(), "gpu_ms": _stats(gpu), "frame_ms": _stats(frame)}))
	OS.kill(OS.get_process_id())


func _stats(v: Array[float]) -> Dictionary:
	v.sort()
	return {"median": v[v.size() / 2], "p95": v[ceili(v.size() * 0.95) - 1], "max": v[-1]}


func _dlss_status() -> String:
	if not Engine.has_singleton("LatencyUpscaling"):
		return "no plugin"
	return Engine.get_singleton("LatencyUpscaling").call("get_dlss_status")
