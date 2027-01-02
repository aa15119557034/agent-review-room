// 抗锯齿之后的最后一步：按局部对比自适应锐化（同 AMD CAS 的思路），边缘本来就硬的地方少加，不出白边。
shader_type canvas_item;
render_mode unshaded, blend_disabled;
uniform sampler2D screen : hint_screen_texture, filter_nearest, repeat_disable;
uniform float amount = 0.0; // 0–1，画质里的“锐化”

void fragment() {
	vec2 px = SCREEN_PIXEL_SIZE;
	vec3 c = textureLod(screen, SCREEN_UV, 0.0).rgb;
	vec3 a = textureLod(screen, SCREEN_UV + vec2(px.x, 0.0), 0.0).rgb, b = textureLod(screen, SCREEN_UV - vec2(px.x, 0.0), 0.0).rgb;
	vec3 d = textureLod(screen, SCREEN_UV + vec2(0.0, px.y), 0.0).rgb, e = textureLod(screen, SCREEN_UV - vec2(0.0, px.y), 0.0).rgb;
	vec3 lo = min(c, min(min(a, b), min(d, e))), hi = max(c, max(max(a, b), max(d, e)));
	vec3 room = sqrt(clamp(min(lo, 1.0 - hi) / max(hi, vec3(0.004)), 0.0, 1.0));
	vec3 w = -room * mix(0.0, 0.125, amount);
	COLOR = vec4(clamp((c + (a + b + d + e) * w) / (1.0 + 4.0 * w), lo - 0.02, hi + 0.02), 1.0);
}
