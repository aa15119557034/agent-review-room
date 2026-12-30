// 岛上的远山。导出的地形贴图只剩一层雾色，不能用；颜色在这里按高度和坡度算：草坡、灰蓝岩石、雪顶。
// 空气感也自己算，全局雾会把雪和山影一起冲白。
shader_type spatial;
render_mode cull_back, fog_disabled;
#include "res://shaders/common.gdshaderinc"
uniform vec3 grass : source_color = vec3(0.30, 0.42, 0.33);
uniform vec3 rock : source_color = vec3(0.22, 0.29, 0.42);
uniform vec3 snow : source_color = vec3(0.80, 0.86, 0.95);
uniform float snow_line = 130.0;
uniform vec2 summit = vec2(642.0, -885.0);
uniform float air_amount = 0.32;
varying vec3 world_position;
varying vec3 world_normal;

void vertex() {
	world_position = (MODEL_MATRIX * vec4(VERTEX, 1.0)).xyz;
	world_normal = normalize((MODEL_MATRIX * vec4(NORMAL, 0.0)).xyz);
}

// 山脊：把噪声折起来，折痕就是尖的脊线；一层比一层细，越往下越被脊线带着走
float ridges(vec2 p) {
	float h = 0.0, amp = 0.5, last = 1.0;
	for (int i = 0; i < 4; i++) {
		float n = 1.0 - abs(soft_noise(p) * 2.0 - 1.0);
		n *= n * last;
		last = clamp(n * 1.6, 0.0, 1.0);
		h += n * amp;
		amp *= 0.5;
		p = mat2(vec2(0.8, 0.6), vec2(-0.6, 0.8)) * p * 2.13 + 9.7;
	}
	return h;
}

void fragment() {
	vec2 p = world_position.xz;
	float dist = length(world_position - CAMERA_POSITION_WORLD);
	float high = smoothstep(20.0, 140.0, world_position.y);
	vec3 wn = normalize(world_normal);
	float h = 0.0;
	if (high > 0.0) {
		// 沿山坡往下拉长的脊和沟，在法线里凿出起伏，明暗交给真的太阳
		vec2 away = p - summit;
		float ang = atan(away.y, away.x), r = length(away);
		vec2 q = p / 210.0 + vec2(ang * 1.1, -r / 900.0);
		float e = max(dist * 0.0012, 2.0);
		h = ridges(q);
		vec2 g = vec2(ridges(q + vec2(e / 210.0, 0.0)) - h, ridges(q + vec2(0.0, e / 210.0)) - h) / e;
		wn = normalize(wn + vec3(-g.x, 0.0, -g.y) * 62.0 * high);
	}
	float n = soft_noise(p / 90.0) * 0.5 + soft_noise(p / 31.0) * 0.3 + soft_noise(p / 11.0) * 0.2 - 0.5;
	float steep = 1.0 - wn.y;
	float up = world_position.y + n * 80.0;
	vec3 turf = grass * (0.85 + 0.3 * soft_noise(p / 6.0)) * (0.8 + 0.4 * mix(0.5, soft_noise(p * 1.7), 1.0 - smoothstep(15.0, 70.0, dist)));
	vec3 stone = rock * (0.75 + 0.5 * h + 0.2 * soft_noise(p / 9.0));
	vec3 c = mix(turf, stone, smoothstep(40.0, 150.0, up + steep * 110.0));
	// 雪停在缓坡和沟里，陡的岩壁和脊尖露出来；越高盖得越满
	float cover = smoothstep(-28.0, 40.0, up - snow_line - steep * 210.0 - h * 60.0 + smoothstep(230.0, 430.0, world_position.y) * 120.0);
	c = mix(c, snow * (0.92 + 0.1 * h), cover * 0.94);
	c = mix(c, vec3(0.80, 0.84, 0.90), weather.y * (1.0 - high) * 0.95); // 下雪时山脚和草地也白
	float air = air_amount * smoothstep(60.0, 1100.0, dist) * mix(1.25, 0.8, smoothstep(0.0, 260.0, world_position.y));
	air = mix(air, max(air, haze_at(dist)), sky_weather.w);
	ALBEDO = c * (1.0 - air);
	EMISSION = day_air.rgb * air + c * day_fill.rgb * (1.0 - air) * vec3(1.35, 1.5, 1.75);
	NORMAL = normalize((VIEW_MATRIX * vec4(wn, 0.0)).xyz);
	ROUGHNESS = 1.0; // 不描边
	SPECULAR = 0.0;
}

// 远山不分色阶，明暗平缓，才像真的山体
void light() {
	float l = clamp(dot(NORMAL, LIGHT), 0.0, 1.0);
	DIFFUSE_LIGHT += mix(l, smoothstep(0.05, 0.75, l), 0.5) * ATTENUATION * LIGHT_COLOR / PI;
}
