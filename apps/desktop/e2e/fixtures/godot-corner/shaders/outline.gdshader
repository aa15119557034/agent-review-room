// 全屏描边：深度和法线的突变处乘一层暗色。粗糙度为 1 的植物不描。
shader_type spatial;
render_mode unshaded, blend_mul, fog_disabled, depth_test_disabled, depth_draw_never, cull_disabled, shadows_disabled;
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
	float c = inv_depth(SCREEN_UV, INV_PROJECTION_MATRIX);
	vec4 nr = textureLod(normal_tex, SCREEN_UV, 0.0);
	vec3 n = normalize(nr.xyz * 2.0 - 1.0);
	float sum = 0.0, crease = 0.0;
	float leafy = step(0.98, nr.w);
	for (int i = 0; i < 4; i++) {
		vec2 uv = SCREEN_UV + o[i] * px;
		sum += inv_depth(uv, INV_PROJECTION_MATRIX);
		vec4 q = textureLod(normal_tex, uv, 0.0);
		crease = max(crease, 1.0 - dot(n, normalize(q.xyz * 2.0 - 1.0)));
		leafy = max(leafy, step(0.98, q.w));
	}
	// 1/深度 在平面上是线性的，二阶差只在轮廓处不为零
	float rel = abs(sum - 4.0 * c) / max(c, 1e-6);
	float edge = max(smoothstep(0.02, 0.07, rel), 0.6 * smoothstep(0.25, 0.7, crease));
	float dist = 1.0 / max(c, 1e-6);
	edge *= (1.0 - leafy) * (1.0 - smoothstep(18.0, 80.0, dist)) * strength;
	ALBEDO = mix(vec3(1.0), ink, edge);
}
