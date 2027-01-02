// 设置页滚动区上下两端淡出（网页版的 mask）。只改透明度，不采屏幕。
shader_type canvas_item;

uniform float top = 0.0;    // 滚动区在屏幕上的上下边（像素）
uniform float bottom = 1000.0;
uniform float soft = 22.0;

void fragment() {
	// 顶上只在滚动过以后才需要淡
	COLOR.a *= smoothstep(top, top + soft, FRAGCOORD.y) * (1.0 - smoothstep(bottom - soft, bottom, FRAGCOORD.y));
}
