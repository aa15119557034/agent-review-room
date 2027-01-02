// 积雪的雪面：网格由 tools/cover.py 从遮挡图铺出来，这里按积雪量往上长，边上圆下去。
// CUSTOM0 是（地面坡度 xz，厚度坡度 xz），UV.x 是厚度比例（0-1，负的是边）。
shader_type spatial;
render_mode cull_back;
#include "res://shaders/common.gdshaderinc"
uniform float full_depth = 0.24;
varying vec3 world_position;
varying float thick;

float drift(vec2 p) {
	return 0.5 + 0.27 * sin(p.x * 0.83 + 1.7 * sin(p.y * 0.51)) + 0.23 * sin(p.y * 1.27 - 1.3 * sin(p.x * 0.67));
}

void vertex() {
	float amount = full_depth * pow(weather.y, 1.35);
	float d = amount * (0.72 + 0.56 * drift(VERTEX.xz));
	vec2 e = vec2(0.2, 0.0);
	vec2 roll = vec2(drift(VERTEX.xz + e.xy) - drift(VERTEX.xz - e.xy), drift(VERTEX.xz + e.yx) - drift(VERTEX.xz - e.yx)) / 0.4;
	vec2 slope = CUSTOM0.xy * 0.8 + CUSTOM0.zw * d + amount * 0.56 * roll;
	thick = UV.x;
	VERTEX.y += UV.x * d - 0.035 * (1.0 - smoothstep(0.0, 0.05, amount)) - (UV.x < 0.0 ? 0.02 : 0.0);
	NORMAL = normalize(vec3(-slope.x, 1.0, -slope.y));
	world_position = (MODEL_MATRIX * vec4(VERTEX, 1.0)).xyz;
}

void fragment() {
	vec3 wn = normalize((INV_VIEW_MATRIX * vec4(NORMAL, 0.0)).xyz);
	float near = 1.0 - smoothstep(4.0, 14.0, length(VERTEX));
	vec2 p = world_position.xz;
	// 近看有细细的雪粒
	vec2 g = vec2(soft_noise(p * 24.0), soft_noise(p * 24.0 + 70.0)) - 0.5;
	NORMAL = normalize(NORMAL + (VIEW_MATRIX * vec4(g.x, 0.0, g.y, 0.0)).xyz * 0.12 * near);
	vec3 c = vec3(0.62, 0.665, 0.745) * (0.96 + 0.06 * soft_noise(p * 0.8));
	c *= mix(vec3(0.86, 0.91, 1.0), vec3(1.0), smoothstep(0.0, 0.7, thick)); // 边上薄，透出一点蓝
	vec4 glow = glow_at(world_position + wn * 0.4);
	ALBEDO = c;
	EMISSION = c * (day_fill.rgb * vec3(0.95, 1.0, 1.12) + glow.rgb * day_lamp.z);
	EMISSION += c * vec3(0.55, 0.65, 0.95) * storm.x * glow.a;
	EMISSION += step(0.9975, cell_hash(floor(p * 110.0))) * near * day_air.rgb * 0.5; // 闪光
	AO = mix(1.0, glow.a, sky_cover);
	ROUGHNESS = 1.0;
	SPECULAR = 0.1;
	BACKLIGHT = vec3(0.12, 0.15, 0.2);
}
#include "res://shaders/toon_light.gdshaderinc"
