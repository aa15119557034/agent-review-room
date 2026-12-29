// 天空：渐变底色、太阳光晕，云从烘好的全景图取。
shader_type sky;
uniform vec3 zenith;
uniform vec3 middle;
uniform vec3 horizon;
uniform vec3 halo;
uniform vec3 ground;
uniform vec3 sun_dir = vec3(0.0, 1.0, 0.0);
uniform sampler2D clouds : filter_linear, repeat_enable;
uniform float cloud_amount = 1.0;
uniform float cloud_drift = 0.0;   // 云慢慢转动，圈数
uniform vec3 overcast = vec3(0.6);
uniform float overcast_amount = 0.0; // 以后的阴雨天用

void sky() {
	vec3 d = normalize(EYEDIR);
	float y = max(d.y, 0.0);
	vec3 col = mix(horizon, middle, smoothstep(0.0, 0.26, y));
	col = mix(col, zenith, smoothstep(0.22, 0.95, y));
	float s = max(dot(d, sun_dir), 0.0);
	col += halo * (0.25 * pow(s, 8.0) + 0.5 * pow(s, 60.0));
	float el = asin(clamp(d.y, -1.0, 1.0));
	if (cloud_amount > 0.0 && el > -0.05) {
		vec2 uv = vec2(atan(d.x, -d.z) / TAU + 0.5 + cloud_drift, (1.35 - el) / 1.4);
		vec4 c = textureLod(clouds, clamp(uv, vec2(-9.0, 0.001), vec2(9.0, 0.999)), 0.0);
		col = mix(col, c.rgb + col * (1.0 - c.a), cloud_amount);
	}
	col = mix(col, overcast, overcast_amount);
	col = mix(col, horizon * 0.8, smoothstep(0.0, -0.08, d.y));
	if (AT_CUBEMAP_PASS) {
		// 照到物体上的天光收掉一些蓝，地平线以下按暖灰地面算
		float g = dot(col, vec3(0.2126, 0.7152, 0.0722));
		col = mix(col, vec3(g) * vec3(1.05, 1.0, 1.02), 0.45);
		col = mix(col, ground, smoothstep(0.02, -0.15, d.y));
	}
	COLOR = col;
}
