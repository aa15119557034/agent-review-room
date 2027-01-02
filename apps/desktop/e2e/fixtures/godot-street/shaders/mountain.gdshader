// 雪山（assets/mountain.scn）：底色带积雪、法线两张图，空气感自己算，和 toon_terrain 接得上。
// 白天要远、要透：山脚化进天色，山影偏蓝，雪脊留住受光的白。
shader_type spatial;
render_mode cull_back, fog_disabled;
#include "res://shaders/common.gdshaderinc"
uniform sampler2D map_color : source_color, filter_linear_mipmap_anisotropic, repeat_disable;
uniform sampler2D map_normal : filter_linear_mipmap_anisotropic, repeat_disable;
uniform float relief = 1.0;       // 法线贴图的强弱
uniform vec3 haze_low = vec3(0.62, 0.30, 0.0); // 空气：山脚、山顶各盖住多少
varying vec3 world_position;
varying vec3 world_normal;

void vertex() {
	world_position = (MODEL_MATRIX * vec4(VERTEX, 1.0)).xyz;
	world_normal = normalize((MODEL_MATRIX * vec4(NORMAL, 0.0)).xyz);
}

void fragment() {
	vec3 m = texture(map_normal, UV).xyz * 2.0 - 1.0;
	vec3 wn = normalize(normalize(world_normal) + vec3(m.x, 0.0, -m.y) * relief);
	float y = world_position.y;
	vec4 t = texture(map_color, UV); // A 是积雪
	vec3 c = t.rgb;
	// 雪：图里白的是常年雪；下雪时雪线一路压到山脚，只有最陡的岩壁还露着
	float s = t.a;
	float n = soft_noise(world_position.xz / 23.0) * 0.6 + soft_noise(world_position.xz / 7.0) * 0.4;
	float fresh = smoothstep(0.0, 0.35, wn.y - 0.42 + 0.3 * smoothstep(200.0, 380.0, y) + (n - 0.5) * 0.35) * smoothstep(430.0, 120.0, mix(1000.0, y * -0.6 + 260.0, smoothstep(0.0, 0.5, weather.y)));
	s = max(smoothstep(0.25, 0.75, s), fresh * smoothstep(0.0, 0.3, weather.y));
	c = mix(c * vec3(0.82, 0.95, 1.12), vec3(0.84, 0.88, 0.94), s);
	float dist = length(world_position - CAMERA_POSITION_WORLD);
	float air = smoothstep(150.0, 1500.0, dist) * mix(haze_low.x, haze_low.y, smoothstep(0.0, 330.0, y)) * 1.5;
	air = clamp(mix(air, max(air, haze_at(dist)), sky_weather.w), 0.0, 1.0);
	ALBEDO = c * (1.0 - air);
	EMISSION = day_air.rgb * air + c * day_fill.rgb * (1.0 - air) * vec3(1.35, 1.6, 2.0);
	NORMAL = normalize((VIEW_MATRIX * vec4(wn, 0.0)).xyz);
	ROUGHNESS = 1.0; // 不描边
	SPECULAR = 0.0;
}

// 远山不分色阶
void light() {
	float l = clamp(dot(NORMAL, LIGHT), 0.0, 1.0);
	DIFFUSE_LIGHT += mix(l, smoothstep(0.05, 0.75, l), 0.5) * ATTENUATION * LIGHT_COLOR / PI;
}
