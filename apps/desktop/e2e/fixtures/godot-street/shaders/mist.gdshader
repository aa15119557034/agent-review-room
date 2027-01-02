// 雾：贴地浓，往上按指数变薄，一团团顺着风慢慢流。光柱由体积雾自己按太阳影子算出来。
shader_type fog;
#include "res://shaders/common.gdshaderinc"
uniform float thickness = 0.0;
uniform float ground = 0.5;
uniform vec3 to_sun = vec3(0.3, 0.8, 0.4);
uniform vec3 beam = vec3(0.0);   // 光柱的颜色和强弱
uniform float roll = 0.0;       // 雾被风带走的路程

float puff(vec3 p) {
	float a = soft_noise(p.xz + floor(p.y) * 17.0), b = soft_noise(p.xz + (floor(p.y) + 1.0) * 17.0);
	return mix(a, b, smoothstep(0.0, 1.0, fract(p.y)));
}

void fog() {
	vec3 p = WORLD_POSITION;
	float y = max(p.y - ground, 0.0);
	vec2 q = vec2(dot(p.xz, wind.xy) - roll, dot(p.xz, vec2(-wind.y, wind.x)));
	float banks = puff(vec3(q.x / 17.0, y / 5.0, q.y / 13.0)) * 0.65 + puff(vec3(q.x / 7.0, y / 2.4 + 9.0, q.y / 6.0)) * 0.35;
	float top = 1.8 + 5.0 * banks;
	DENSITY = thickness * (0.034 * (1.0 - smoothstep(top - 1.8, top + 3.0, y)) * (0.3 + 1.1 * banks) + 0.014 * exp(-y / 12.0));
	ALBEDO = vec3(0.84, 0.93, 1.0);
	// 树冠漏下来的光柱：从这一点逆着太阳走到花冠那么高，落在哪棵大樱花里、是不是花间的空隙。只在树下有，不会横过天空
	vec3 q3 = p + to_sun * ((6.0 - p.y) / max(to_sun.y, 0.25));
	float under = max(smoothstep(8.5, 4.5, length(q3.xz - vec2(-9.0, 8.0))), smoothstep(10.0, 5.0, length(q3.xz - vec2(-8.0, -31.0))));
	// 每 3 米最多一道，粗细不一
	vec2 cell = floor(q3.xz / 3.0), f = fract(q3.xz / 3.0) - 0.5;
	float h = cell_hash(cell + 5.0), wide = 0.08 + 0.17 * fract(h * 31.0);
	float gap = step(0.4, h) * smoothstep(wide * 1.6, wide * 0.4, length(f - (vec2(fract(h * 17.0), fract(h * 71.0)) - 0.5) * 0.5));
	EMISSION = 1.4 * beam * under * gap * smoothstep(7.0, 4.0, p.y) * smoothstep(-0.2, 0.8, p.y - ground);
}
