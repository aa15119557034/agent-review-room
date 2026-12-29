class_name Stats
extends RefCounted
## 量帧时间和绘制量，输出格式沿用街角小样的 bench。

var gpu: Array[float] = []
var frame: Array[float] = []
var draws: Array[float] = []
var prims: Array[float] = []
var _rid: RID
var _last := 0


func start(vp: Viewport) -> void:
	_rid = vp.get_viewport_rid()
	RenderingServer.viewport_set_measure_render_time(_rid, true)
	_last = Time.get_ticks_usec()


func add() -> void:
	var now := Time.get_ticks_usec()
	gpu.append(RenderingServer.viewport_get_measured_render_time_gpu(_rid))
	frame.append((now - _last) / 1000.0)
	_last = now
	var c := counts(_rid)
	draws.append(c.draws)
	prims.append(c.primitives)


static func counts(rid: RID) -> Dictionary:
	var out := {}
	for pair in [["draws", RenderingServer.VIEWPORT_RENDER_INFO_DRAW_CALLS_IN_FRAME], ["primitives", RenderingServer.VIEWPORT_RENDER_INFO_PRIMITIVES_IN_FRAME], ["objects", RenderingServer.VIEWPORT_RENDER_INFO_OBJECTS_IN_FRAME]]:
		out[pair[0]] = RenderingServer.viewport_get_render_info(rid, RenderingServer.VIEWPORT_RENDER_INFO_TYPE_VISIBLE, pair[1])
		out["shadow_" + pair[0]] = RenderingServer.viewport_get_render_info(rid, RenderingServer.VIEWPORT_RENDER_INFO_TYPE_SHADOW, pair[1])
	return out


static func summary(v: Array[float], full := false) -> Dictionary:
	v = v.duplicate()
	v.sort()
	var out := {"median": v[v.size() / 2], "p95": v[ceili(v.size() * 0.95) - 1], "max": v[-1]}
	if full:
		out.p99 = v[ceili(v.size() * 0.99) - 1]
	return out


## 最慢 1% 的帧平均下来是多少帧每秒
func low1() -> float:
	var v := frame.duplicate()
	v.sort()
	var worst := v.slice(v.size() - maxi(1, v.size() / 100))
	return 1000.0 / (worst.reduce(func(a, b): return a + b) / worst.size())
