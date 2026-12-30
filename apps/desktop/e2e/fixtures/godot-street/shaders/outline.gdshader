// 全屏描边：深度和法线的突变处乘一层暗色。粗糙度为 1 的植物不描。
shader_type spatial;
render_mode unshaded, blend_mul, fog_disabled, depth_test_disabled, depth_draw_never, cull_disabled, shadows_disabled;
#include "res://shaders/common.gdshaderinc"
uniform sampler2D depth_tex : hint_depth_texture, filter_nearest, repeat_disable;
uniform sampler2D normal_tex : hint_normal_roughness_texture, filter_nearest, repeat_disable;
uniform float width = 1.2;
uniform float strength = 0.72;
uniform vec3 ink : source_color = vec3(0.30, 0.27, 0.38);

void vertex() {
	POSITION = vec4(VERTEX.xy, 1.0, 1.0);
}

float inv_depth(vec2 uv, mat4 ip) {
	vec4 v = ip * vec4(uv * 2.0 - 1.0, textureLod(depth_tex, uv, 0.0).r, 1.0);
	return v.w / max(-v.z, 1e-6);
}

void fragment() {
	vec2 px = width / VIEWPORT_SIZE;
	vec2 o[4] = vec2[](vec2(1, 0), vec2(-1, 0), vec2(0, 1), vec2(0, -1));
	vec4 ray = INV_PROJECTION_MATRIX * vec4(SCREEN_UV * 2.0 - 1.0, 0.5, 1.0);
	vec3 view_ray = ray.xyz / -ray.z;
	float c = inv_depth(SCREEN_UV, INV_PROJECTION_MATRIX);
	vec4 nr = textureLod(normal_tex, SCREEN_UV, 0.0);
	vec3 n = normalize(nr.xyz * 2.0 - 1.0);
	float sum = 0.0, slant = 0.0, crease = 0.0;
	float leafy = step(0.98, nr.w);
	for (int i = 0; i < 4; i++) {
		vec2 uv = SCREEN_UV + o[i] * px;
		sum += inv_depth(uv, INV_PROJECTION_MATRIX);
		vec4 q = textureLod(normal_tex, uv, 0.0);
		crease += 0.25 * smoothstep(0.25, 0.7, 1.0 - dot(n, normalize(q.xyz * 2.0 - 1.0)));
		slant += inv_depth(SCREEN_UV + vec2(o[i].x + o[i].y, o[i].x - o[i].y) * px * 0.7, INV_PROJECTION_MATRIX);
		leafy = max(leafy, step(0.98, q.w));
	}
	// 1/深度 在平面上是线性的，二阶差只在轮廓处不为零
	// 正交和斜向各算一次取平均，线条才是渐变的，斜线不会断成一截一截
	float rel = 0.5 * (smoothstep(0.02, 0.07, abs(sum - 4.0 * c) / max(c, 1e-6)) + smoothstep(0.02, 0.07, abs(slant - 4.0 * c) / max(c, 1e-6)));
	float edge = max(rel, 0.8 * min(crease * 2.0, 1.0));
	float dist = 1.0 / max(c, 1e-6);
	edge *= (1.0 - leafy) * (1.0 - smoothstep(18.0, 80.0, dist)) * strength;
	// 池塘水面以下的石头、鱼不描（水是透明的，这里看见的是池底）
	vec3 at = (INV_VIEW_MATRIX * vec4(view_ray * dist, 1.0)).xyz;
	vec2 to_pond = at.xz - pond_box.xy;
	edge *= 1.0 - (1.0 - smoothstep(pond_box.w - 0.005, pond_box.w + 0.03, at.y)) * step(dot(to_pond, to_pond), pond_box.z * pond_box.z);
	// 雾里和积雪时线条变淡
	edge *= exp(-dist * storm.y * storm.y * 0.09) * (1.0 - 0.35 * weather.y);
	ALBEDO = mix(vec3(1.0), ink, edge);
}
