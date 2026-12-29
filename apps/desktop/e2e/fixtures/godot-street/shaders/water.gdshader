// 水面占位：静止的反光水。以后的水面模拟替换这个着色器（顶点 UV 是流向，CUSTOM0 是流速和岸距）。
shader_type spatial;
render_mode cull_disabled, depth_draw_always;
#include "res://shaders/common.gdshaderinc"
uniform vec3 deep : source_color = vec3(0.05, 0.23, 0.27);
uniform vec3 shallow : source_color = vec3(0.30, 0.42, 0.38);
uniform float clarity = 0.55;   // 每米吸收多少
uniform float ripple = 0.035;
uniform bool opaque_water = false;
uniform vec3 sky_colour = vec3(0.3, 0.5, 0.8); // 倒影找不到东西时用，随钟点更新
uniform sampler2D screen_tex : hint_screen_texture, filter_linear, repeat_disable;
uniform sampler2D depth_tex : hint_depth_texture, filter_nearest, repeat_disable;
varying vec3 world_position;

void vertex() {
	world_position = (MODEL_MATRIX * vec4(VERTEX, 1.0)).xyz;
}

vec2 slope(vec2 p) {
	vec2 s = vec2(0.0);
	s += vec2(0.8, 0.6) * cos(dot(p, vec2(0.8, 0.6)) * 3.1 + sin(p.y * 1.3));
	s += vec2(-0.5, 0.87) * cos(dot(p, vec2(-0.5, 0.87)) * 5.3 + 1.7 + sin(p.x * 2.1));
	s += vec2(0.26, -0.97) * cos(dot(p, vec2(0.26, -0.97)) * 9.7 + 0.6) * 0.6;
	return s;
}

// 沿反射方向在屏幕上找倒影（墙、树、天都行），找不到就退回反射探头
vec4 mirror(vec3 from, vec3 dir, mat4 proj, mat4 inv) {
	float step_len = 0.12;
	float t = 0.05;
	for (int i = 0; i < 36; i++) {
		t += step_len;
		step_len *= 1.13;
		vec3 q = from + dir * t;
		vec4 c = proj * vec4(q, 1.0);
		vec2 uv = c.xy / c.w * 0.5 + 0.5;
		if (c.w <= 0.0 || uv.x < 0.0 || uv.x > 1.0 || uv.y < 0.0 || uv.y > 1.0) break;
		vec4 v = inv * vec4(uv * 2.0 - 1.0, textureLod(depth_tex, uv, 0.0).r, 1.0);
		float behind = v.z / v.w - q.z;
		if (behind > 0.0 && behind < step_len * 3.0 + 0.3) {
			vec2 edge = smoothstep(vec2(0.0), vec2(0.06), uv) * smoothstep(vec2(0.0), vec2(0.06), 1.0 - uv);
			return vec4(textureLod(screen_tex, uv, 0.0).rgb, edge.x * edge.y);
		}
	}
	return vec4(0.0);
}

void fragment() {
	vec2 s = slope(world_position.xz) * ripple;
	vec3 wn = normalize(vec3(-s.x, 1.0, -s.y));
	vec3 n = normalize((VIEW_MATRIX * vec4(wn, 0.0)).xyz);
	vec2 uv = SCREEN_UV + n.xy * 0.012;
	vec4 v = INV_PROJECTION_MATRIX * vec4(uv * 2.0 - 1.0, textureLod(depth_tex, uv, 0.0).r, 1.0);
	float thick = max(VERTEX.z - v.z / v.w, 0.0);
	float fade = 1.0 - exp(-thick * (1.0 / max(clarity, 0.01)));
	float fres = 0.05 + 0.85 * pow(1.0 - clamp(dot(n, VIEW), 0.0, 1.0), 3.0);
	vec3 body = mix(shallow, deep, fade) * (0.35 + day_fill.rgb * 2.0);
	vec3 below = opaque_water ? body : mix(textureLod(screen_tex, uv, 0.0).rgb * mix(vec3(1.0), shallow * 1.6, clamp(thick, 0.0, 1.0)), body * 0.35, fade * 0.75);
	ALBEDO = vec3(0.0);
	vec4 seen = opaque_water ? vec4(0.0) : mirror(VERTEX, reflect(-VIEW, n), PROJECTION_MATRIX, INV_PROJECTION_MATRIX);
	EMISSION = below * (1.0 - fres) + mix(sky_colour * 0.7, seen.rgb, seen.a) * fres;
	NORMAL = n;
	ROUGHNESS = 0.04;
	METALLIC = 0.0;
	SPECULAR = 0.2;
}

// 只要倒影和一点太阳光点，近处的灯不在水面上打高光
void light() {
	if (LIGHT_IS_DIRECTIONAL) {
		float g = pow(clamp(dot(NORMAL, normalize(LIGHT + VIEW)), 0.0, 1.0), 900.0);
		SPECULAR_LIGHT += min(g, 1.0) * ATTENUATION * LIGHT_COLOR * 0.6;
	}
}
