class_name Clouds
extends Node
## 体积云：把天空全景切成小块，每帧步进一点点（约 0.3–0.5 毫秒显卡时间），一整圈画完再和上一圈交叉淡入，
## 所以云一直在慢慢长、慢慢飘，又不会卡顿。云形由 want() 给，颜色在 shaders/sky.gdshader 里上。

signal repainted            ## 新的一圈画完，天空贴图换了

const KEYS := ["cover", "size", "base", "top", "density", "detail", "tower", "cirrus", "ambient", "relief", "heap"]
const TILE := 128
const CYCLE := 4.5          ## 天气稳定时画一整圈的秒数
const HURRY := 24           ## 一下子换了钟点：这么多帧内画完
const NOISE := 96
const HEAP := Vector3i(192, 36, 192)

var at_once := false        ## 出图用：要变就在一帧里整张画完
var turn := 0.0             ## 云跟着风转了多少圈
var drift := 0.16           ## 风力，weather.gd 的风
var sky: ShaderMaterial
var _views: Array[SubViewport] = []
var _rects: Array[ColorRect] = []
var _mats: Array[ShaderMaterial] = []
var _from := 0
var _to := 0
var _next := 0
var _shape := {}
var _sun := Vector3.UP
var _drawn := {}            ## 正在画的这一圈用的云形
var _drawn_sun := Vector3.ZERO
var _width := 0
var _done := 0
var _tiles := 1
var _credit := 0.0
var _clock := 0.0
var _ready_once := false
var _rush := false
var _swap := 0              ## 最后一块刚交给显卡，下一帧才换


func setup(sky_material: ShaderMaterial) -> void:
	sky = sky_material
	var bytes := FileAccess.get_file_as_bytes("res://assets/clouds.bin")
	var each := NOISE * NOISE * 4
	var noise := _volume(bytes, 0, Vector3i(NOISE, NOISE, NOISE), 4, Image.FORMAT_RGBA8)
	var heap := _volume(bytes, each * NOISE, HEAP, 1, Image.FORMAT_R8)
	for i in 3:
		var v := SubViewport.new()
		v.name = "Sheet%d" % i
		v.disable_3d = true
		v.transparent_bg = true
		v.render_target_clear_mode = SubViewport.CLEAR_MODE_NEVER
		v.render_target_update_mode = SubViewport.UPDATE_DISABLED
		var m := ShaderMaterial.new()
		m.shader = load("res://shaders/cloud_march.gdshader")
		m.set_shader_parameter("tNoise", noise)
		m.set_shader_parameter("tHeap", heap)
		var r := ColorRect.new()
		r.material = m
		v.add_child(r)
		add_child(v)
		_views.append(v)
		_rects.append(r)
		_mats.append(m)


func _volume(bytes: PackedByteArray, at: int, d: Vector3i, wide: int, format: Image.Format) -> ImageTexture3D:
	var slices: Array[Image] = []
	var each := d.x * d.y * wide
	for z in d.z:
		slices.append(Image.create_from_data(d.x, d.y, false, format, bytes.slice(at + z * each, at + (z + 1) * each)))
	var t := ImageTexture3D.new()
	t.create(format, d.x, d.y, d.z, false, slices)
	return t


func set_width(width: int) -> void:
	if width == _width:
		return
	_width = width
	_tiles = (width / TILE) * (width / 4 / TILE)
	for i in 3:
		_views[i].size = Vector2i(width, width / 4)
		_mats[i].set_shader_parameter("sheet", Vector2(width, width / 4))
	if _shape.size():
		_whole()


## 想要的云形和太阳方向。jump 是一下子换了钟点或天气
func want(shape: Dictionary, sun: Vector3, jump: bool) -> void:
	_shape = shape
	_sun = sun
	if _width == 0:
		return
	if not _ready_once:
		_whole()
	elif jump and _gap() > 0.02:
		if at_once:
			_whole()
		else:
			_begin()
			_rush = true


func _gap() -> float:
	var m := 0.0
	for k: String in KEYS:
		m = maxf(m, absf(_shape[k] - _drawn[k]) / maxf(0.3, absf(_shape[k])))
	return m + _sun.distance_to(_drawn_sun)


func _begin() -> void:
	_next = 0
	while _next == _from or _next == _to:
		_next += 1
	var m := _mats[_next]
	for k: String in KEYS:
		m.set_shader_parameter(k, _shape[k])
	# 全景图会整张转动，光要按转回来的方向算
	m.set_shader_parameter("uSun", _sun.rotated(Vector3.UP, -turn * TAU))
	m.set_shader_parameter("uTime", _clock)
	_drawn = _shape.duplicate()
	_drawn_sun = _sun
	_done = 0


## 整张一次画完（开场、改画质、出图）
func _whole() -> void:
	_begin()
	_draw(Rect2(0, 0, _width, _width / 4))
	_from = _next
	_to = _next
	_ready_once = true
	_rush = false
	_swap = 0
	_show()
	_begin()


## 出图用：跳到这么多秒以后的云
func skip(seconds: float) -> void:
	_clock += seconds * 1.6
	turn = fposmod(turn - seconds * (0.00012 + 0.0009 * drift), 1.0)
	_whole()


func _draw(r: Rect2) -> void:
	_rects[_next].position = r.position
	_rects[_next].size = r.size
	_views[_next].render_target_update_mode = SubViewport.UPDATE_ONCE


func _show() -> void:
	sky.set_shader_parameter("sheet_a", _views[_from].get_texture())
	sky.set_shader_parameter("sheet_b", _views[_to].get_texture())
	repainted.emit()


func _process(delta: float) -> void:
	delta = clampf(delta, 0.0, 0.1)
	if _width == 0 or not _ready_once:
		return
	_clock += delta * 1.6
	turn = fposmod(turn - delta * (0.00012 + 0.0009 * drift), 1.0)
	if _swap:
		_swap = 0
		_from = _to
		_to = _next
		_rush = false
		_show()
		_begin()
	var across := _width / TILE
	var n := 0
	if _rush:
		n = ceili(_tiles / float(HURRY))
	else:
		_credit = minf(_credit + delta * _tiles / (CYCLE - 2.5 * minf(1.0, _gap() * 2.0)), 6.0)
		n = mini(int(_credit), 3)
		_credit -= n
	if n > 0 and _done < _tiles:
		n = mini(n, across - _done % across)
		_draw(Rect2((_done % across) * TILE, _done / across * TILE, n * TILE, TILE))
		_done += n
		if _done >= _tiles:
			_swap = 1
	RenderingServer.global_shader_parameter_set("cloud_show", Vector4(float(_done) / _tiles if _from != _to else 1.0, turn, 0, 0))


## 退出时先松开天空材质里的视口贴图，不然引擎报贴图没释放
func _exit_tree() -> void:
	for k in ["sheet_a", "sheet_b"]:
		sky.set_shader_parameter(k, null)
	for m in _mats:
		m.set_shader_parameter("tNoise", null)
		m.set_shader_parameter("tHeap", null)
