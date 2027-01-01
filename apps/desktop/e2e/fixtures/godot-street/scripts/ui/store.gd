extends RefCounted
## 设置的存取（user://settings.cfg）和接入 main.gd 的两个入口：startup() 在建场景时并入存档，attach() 挂上界面。
## 带出图 / 测量参数的命令行运行：不读不写存档，不显示界面（--menu=页名 除外，给界面出图用）。

const CLI := ["view", "batch", "out", "bench", "walk", "quality", "at", "live", "collide"]
const PAGES := ["quality", "time", "weather", "view", "help", "closed"]
const FLOW := 0.02 ## 时间流动时每秒走几小时：20 分钟一天

var path := "user://settings.cfg"
var interactive := true
var menu_page := ""

var quality := Quality.preset("normal")
var glass_off := false
var clear := 50.0          ## 通透度 0–100
var hour := -1.0           ## 小于 0 是没存过
var flow := false
var weather := ""


func _init(args := {}) -> void:
	interactive = not CLI.any(func(k): return args.has(k) and str(args[k]) != "")
	var page := str(args.get("menu", ""))
	if args.has("menu"):
		menu_page = page if page in PAGES else "quality"


## 读存档。没有、坏了、值不认识，一律退回推荐
func load_file() -> void:
	if not FileAccess.file_exists(path):
		return
	var f := ConfigFile.new()
	if f.load(path) != OK:
		push_warning("设置文件读不出来，用推荐设置：%s" % path)
		return
	for o in Quality.OPTIONS:
		var v: Variant = Quality.match_choice(o.id, f.get_value("quality", o.id, ""))
		if v != null:
			quality[o.id] = v
	var v: Variant = f.get_value("ui", "glass_off", false)
	glass_off = v if v is bool else false
	clear = _number(f.get_value("ui", "clear", ""), 0.0, 100.0, 50.0)
	hour = _number(f.get_value("time", "hour", ""), 0.0, 24.0, -1.0)
	v = f.get_value("time", "flow", false)
	flow = v if v is bool else false
	v = f.get_value("weather", "preset", "")
	weather = v if v is String and Weather.PRESETS.has(v) else ""


static func _number(v: Variant, lo: float, hi: float, other: float) -> float:
	if not (v is int or v is float) or not is_finite(v) or v < lo or v > hi:
		return other
	return float(v)


func save_file() -> void:
	if not interactive:
		return
	var f := ConfigFile.new()
	for k: String in quality:
		f.set_value("quality", k, quality[k])
	f.set_value("ui", "glass_off", glass_off)
	f.set_value("ui", "clear", clear)
	if hour >= 0.0:
		f.set_value("time", "hour", hour)
	f.set_value("time", "flow", flow)
	if weather != "":
		f.set_value("weather", "preset", weather)
	var err := f.save(path)
	if err != OK:
		push_warning("设置没存上（错误 %d）：%s" % [err, path])


## 把存档并进 main 的参数和画质。命令行里明写了的项以命令行为准
func startup(args: Dictionary, chosen: Dictionary, given := OS.get_cmdline_user_args()) -> void:
	if not interactive:
		return
	load_file()
	var said := {}
	for a in given:
		said[a.trim_prefix("--").get_slice("=", 0)] = true
	for k: String in quality:
		if not (k == "clouds" and said.has("clouds")) and not (k == "clarity" and said.has("fsr2")):
			chosen[k] = quality[k]
	if hour >= 0.0 and not said.has("hour"):
		args.hour = str(hour)
	if flow and not said.has("flow"):
		args.flow = str(FLOW)
	if weather != "" and not said.has("weather"):
		args.weather = weather


func attach(main: Node) -> void:
	if not interactive and menu_page == "":
		return
	var menu: CanvasLayer = load("res://scripts/ui/menu.gd").new()
	menu.name = "SettingsMenu"
	if interactive:
		quality = main.quality.values.duplicate()
	menu.setup(main.daylight, main.weather, main.quality, main.player, main.reflections, self)
	main.add_child(menu)
