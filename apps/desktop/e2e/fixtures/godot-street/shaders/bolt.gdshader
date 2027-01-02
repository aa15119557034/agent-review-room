// 闪电的主干和分叉：折线条带，朝着镜头展开。CUSTOM0 是（段的方向 xy，粗细，哪一侧）。
shader_type spatial;
render_mode unshaded, blend_add, cull_disabled, depth_draw_never, shadows_disabled, fog_disabled;
#include "res://shaders/common.gdshaderinc"
varying float side;
varying float wide;

void vertex() {
	vec4 v = MODELVIEW_MATRIX * vec4(VERTEX, 1.0);
	vec2 across = normalize(vec2(-CUSTOM0.y, CUSTOM0.x));
	v.xy += across * CUSTOM0.w * (2.0 + 8.0 * CUSTOM0.z);
	side = CUSTOM0.w;
	wide = CUSTOM0.z;
	POSITION = storm.x > 0.01 ? PROJECTION_MATRIX * v : vec4(2.0, 2.0, 2.0, 1.0);
}

void fragment() {
	float glow = 1.0 - abs(side);
	ALBEDO = (vec3(5.0, 5.2, 6.0) * smoothstep(0.55, 0.1, abs(side)) + vec3(0.5, 0.55, 1.0) * glow * glow) * storm.x * (0.35 + 0.65 * wide);
}
