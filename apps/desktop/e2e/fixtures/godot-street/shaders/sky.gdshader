// 天空：渐变底色、太阳光晕，加体积云。云的形状来自 scripts/clouds.gd 画的全景图（R 明暗、G 不透明度、B 厚薄），颜色在这里上。
shader_type sky;
#include "res://shaders/common.gdshaderinc"
global uniform vec4 cloud_show;    // x 两张图的淡入，y 跟风转了几圈
uniform vec3 zenith;
uniform vec3 middle;
uniform vec3 horizon;
uniform vec3 halo;
uniform vec3 ground;
uniform vec3 sun_dir = vec3(0.0, 1.0, 0.0);
uniform sampler2D sheet_a : filter_linear, repeat_enable;
uniform sampler2D sheet_b : filter_linear, repeat_enable;
// 云：受光色、背对低太阳那一侧的受光色、背光色、明暗交界透出来的颜色
uniform vec3 lit;
uniform vec3 anti;
uniform vec3 shade;
uniform vec3 bleed;
uniform float rim = 1.0;           // 薄边透光有多亮
uniform vec3 bounce = vec3(1.0);   // 天光照到物体上时乘的颜色，决定阴影偏什么色
uniform float again = 0.0;         // 改一下就重算环境光

vec4 clouds(vec3 d, float el) {
	vec2 uv = vec2(atan(d.z, d.x) / TAU + 0.5 + cloud_show.y, sqrt(max(el, 0.0) / (PI * 0.5)));
	uv.y = min(uv.y, 0.9995);
	vec3 s = mix(textureLod(sheet_a, uv, 0.0).rgb, textureLod(sheet_b, uv, 0.0).rgb, cloud_show.x);
	float mu = max(dot(d, sun_dir), 0.0);
	float side = smoothstep(-0.7, 0.8, dot(normalize(d.xz + 1e-4), normalize(sun_dir.xz + 1e-4)));
	// 光在云里转了几圈，明暗交界处带颜色，靠太阳那侧最重
	vec3 col = mix(shade, mix(anti, lit, side), s.r) + bleed * (4.0 * s.r * (1.0 - s.r)) * mix(0.45, 1.0, side);
	// 薄边透光，太阳附近最亮：银边
	float edge = s.g * (1.0 - smoothstep(0.35, 0.95, s.b));
	col += halo * rim * (edge * (0.10 + 0.9 * pow(mu, 6.0)) + 0.25 * pow(mu, 24.0));
	col = mix(col, horizon, 0.85 * exp(-el * 6.0));
	return vec4(col, s.g * mix(1.0, smoothstep(0.0, 0.06, el), 0.35));
}

void sky() {
	vec3 d = normalize(EYEDIR);
	float y = max(d.y, 0.0);
	vec3 col = mix(horizon, middle, smoothstep(0.0, 0.30, y));
	col = mix(col, zenith, smoothstep(0.16, 0.95, y));
	float s = max(dot(d, sun_dir), 0.0);
	col += halo * (0.10 * pow(s, 8.0) + 0.5 * pow(s, 60.0)) * rim;
	float el = asin(clamp(d.y, -1.0, 1.0));
	vec4 c = clouds(d, el);
	col = mix(col, c.rgb, c.a);
	// 雾天：低处的天和雾一个颜色，远楼才会化进去，往上慢慢透出天色
	float fogged = smoothstep(0.12, 0.8, storm.y);
	if (fogged > 0.0) col = mix(col, sky_weather.rgb, fogged * exp(-max(d.y, 0.0) * mix(7.0, 1.3, fogged)));
	if (storm.x > 0.001) {
		float toward = max(dot(d.xz / max(length(d.xz), 0.01), storm.zw), 0.0);
		col += vec3(0.42, 0.5, 0.74) * storm.x * (0.12 + pow(toward, 14.0) * (0.35 + c.r)) * smoothstep(-0.02, 0.3, d.y);
	}
	col = mix(col, horizon * 0.8, smoothstep(0.0, -0.08, d.y));
	col += again * 0.0;
	if (AT_CUBEMAP_PASS) {
		// 照到物体上的天光单独定色；地平线以下按地面算
		float g = dot(col, vec3(0.2126, 0.7152, 0.0722));
		col = mix(vec3(g), col, 0.35) * bounce;
		col = mix(col, ground * bounce, smoothstep(0.02, -0.15, d.y));
	}
	COLOR = col;
}
