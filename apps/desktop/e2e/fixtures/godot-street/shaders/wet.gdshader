// 下雨时盖在马路和人行道上的一层水膜：倒影、灯影、雨点圈。网格就是路面自己，不下雨时整层藏着（scripts/weather.gd 的 _make_film）。
// 倒影先在屏幕上找；找不到就用雨天的天色；屏幕外的灯在夜灯体积图里找，拉成长条。
shader_type spatial;
render_mode blend_premul_alpha, cull_back, depth_draw_never, shadows_disabled, ambient_light_disabled;
#include "res://shaders/common.gdshaderinc"
uniform sampler2D screen_tex : hint_screen_texture, filter_linear_mipmap, repeat_disable;
uniform sampler2D depth_tex : hint_depth_texture, filter_nearest, repeat_disable;
uniform sampler2D mottle_map : filter_linear_mipmap_anisotropic, repeat_enable;
uniform float paving = 0.0;   // 1 是人行道：砖缝吃水，只有一片片的亮
varying vec3 world_position;
varying float shine;

void vertex() {
	world_position = (MODEL_MATRIX * vec4(VERTEX, 1.0)).xyz;
	float lift = 0.004 + 0.0012 * distance(world_position, CAMERA_POSITION_WORLD);
	VERTEX.y += lift;
	world_position.y += lift;
}

#include "res://shaders/mirror.gdshaderinc"

// 湿沥青是糊的：取缩小过的画面，上下拉成长条。拉得越长，招牌的倒影越像一道柔的光，不会断成一截一截
vec3 smeared(vec2 uv, float lod, float reach) {
	const float share[7] = float[](0.07, 0.12, 0.19, 0.24, 0.19, 0.12, 0.07);
	vec3 a = vec3(0.0);
	for (int i = 0; i < 7; i++) a += min(textureLod(screen_tex, clamp(uv + vec2(0.0, float(i - 3) * reach), 0.002, 0.998), lod).rgb, vec3(4.0)) * share[i];
	return a;
}

// 找倒影时当路面是平的，找到以后再按波纹挪取色的位置：倒影整片地晃，不会一个像素碰到、旁边一个落空，碎成带黑边的渣
vec4 wet_mirror(vec3 from, vec3 dir, vec3 rippled, float lod, float reach, mat4 proj, mat4 inv) {
	vec3 h = mirror_hit(from, dir, 0.5, proj, inv);
	// 一路没碰到东西的，看它最后指向画面哪里：在画面里就取那里的天和花
	vec4 c = proj * vec4(from + dir * 70.0, 1.0);
	vec2 far = c.xy / max(c.w, 0.001) * 0.5 + 0.5;
	vec4 c2 = proj * vec4(from + rippled * 70.0, 1.0);
	vec2 sway = clamp(c2.xy / max(c2.w, 0.001) * 0.5 + 0.5 - far, vec2(-0.07), vec2(0.07));
	far += sway;
	h.xy += sway * vec2(0.4, 0.15); // 东西比天近，晃得少；上下几乎不晃，不然横着的招牌会被切碎
	vec2 rim = smoothstep(vec2(0.0), vec2(0.12), far) * smoothstep(vec2(0.0), vec2(0.10), 1.0 - far);
	float seen = c.w > 0.0 ? rim.x * rim.y * 0.9 : 0.0;
	vec3 away = seen > 0.0 && h.z < 0.999 ? smeared(far, lod + 1.0, reach * 1.5) : vec3(0.0);
	if (h.z <= 0.0) return vec4(away, seen);
	float all = max(h.z, seen * (1.0 - h.z));
	return vec4(mix(away, smeared(h.xy, lod + 0.35, reach), seen > 0.0 ? h.z : 1.0), all);
}

// 湿路上的灯影：顺着反射方向在夜灯体积图里走几步，走到灯旁边就亮。屏幕外的灯也照得到，实物的倒影另外由 SSR 补
vec3 wet_glow(vec3 p, vec3 dir, vec3 n) {
	vec3 r = reflect(dir, n);
	r = normalize(vec3(r.x, max(r.y, 0.03), r.z));
	vec3 sum = vec3(0.0);
	float t = 0.5;
	for (int i = 0; i < 9; i++) {
		vec3 g = glow_at(p + r * t).rgb;
		sum += g * g * (1.0 - 0.07 * float(i));
		t *= 1.42;
	}
	sum /= 1.0 + 0.45 * max(sum.r, max(sum.g, sum.b)); // 灯正下方别冲白
	return sum * (0.10 + 0.9 * pow(1.0 - clamp(dot(-dir, n), 0.0, 1.0), 4.0)) * 1.1;
}

void fragment() {
	vec3 up = normalize((INV_VIEW_MATRIX * vec4(NORMAL, 0.0)).xyz);
	vec2 p = world_position.xz;
	float wet = weather.x * (1.0 - weather.y) * open_sky(world_position + vec3(0.0, 0.1, 0.0)) * smoothstep(0.8, 0.95, up.y);
	if (wet < 0.01) discard;
	float near = length(fwidth(p));
	// 低处积水：大雨连成片，小雨一洼一洼
	float low = soft_noise(p * vec2(0.9, 0.45)) * 0.7 + soft_noise(p * 2.7 + 11.0) * 0.3 - (texture(mottle_map, p * (0.9 / 64.0)).g - 0.5) * 0.35;
	float pool = smoothstep(0.80, 0.98, wet * 1.05 + low * 0.62 - 0.22 - paving * 0.16);
	// 水膜被雨打得微微晃，倒影跟着断开、拉长
	vec2 q = p * 4.5;
	vec2 s = (vec2(soft_noise(q + TIME * vec2(0.7, 1.1)), soft_noise(q + 31.0 - TIME * vec2(0.9, 0.6))) - 0.5) * 0.036 * (0.3 + weather.z);
	s += (vec2(soft_noise(q * 3.7 - TIME * 1.3), soft_noise(q * 3.7 + 17.0 + TIME * 1.7)) - 0.5) * 0.016 * weather.z;
	s *= 1.0 - smoothstep(0.012, 0.09, near); // 远处一个像素盖住好几道波纹，留着只会变成噪点
	if (weather.z > 0.0) s += rain_rings(p, weather.z, TIME, near) * mix(0.08, 0.2, pool);
	vec3 wn = normalize(up + vec3(s.x, 0.0, s.y));
	vec3 look = normalize(world_position - CAMERA_POSITION_WORLD);
	float graze = pow(1.0 - clamp(dot(-look, wn), 0.0, 1.0), 2.6);
	float film = wet * mix(mix(0.34, 0.16, paving), 1.0, pool);
	shine = film;
	float share = clamp(film * (0.07 + 0.86 * graze), 0.0, 0.9);
	vec3 n = normalize((VIEW_MATRIX * vec4(wn, 0.0)).xyz);
	vec3 dir = reflect(-VIEW, n);
	float texel = log2(VIEWPORT_SIZE.y / 900.0 + 1e-3);
	float lod = max(mix(3.4, 1.7, pool) + 0.8 * smoothstep(3.0, 25.0, length(VERTEX)) + texel, 0.0);
	vec4 seen = wet_mirror(VERTEX, reflect(-VIEW, normalize((VIEW_MATRIX * vec4(up, 0.0)).xyz)), dir, lod, mix(0.011, 0.007, pool), PROJECTION_MATRIX, INV_PROJECTION_MATRIX);
	vec3 r = reflect(look, wn);
	// 屏幕上找不到的：抬头能看见天就是天色，看不见就是暗的房子和树
	float open = glow_at(world_position + r * 2.5).a;
	vec3 sky = sky_weather.rgb * (0.25 + 0.65 * open) * mix(0.85, 1.05, smoothstep(0.0, 0.6, r.y));
	vec3 c = mix(sky, seen.rgb, seen.a) * share;
	c += wet_glow(world_position, look, wn) * film * day_lamp.z * (1.0 - 0.6 * seen.a);
	if (storm.x > 0.001) c += vec3(0.4, 0.5, 0.75) * storm.x * share * 0.5;
	ALBEDO = vec3(0.0);
	EMISSION = c;
	ALPHA = share;
	PREMUL_ALPHA_FACTOR = 1.0;
	FOG = vec4(mix(day_air.rgb, sky_weather.rgb, sky_weather.w) * ALPHA, haze_at(length(VERTEX)));
	NORMAL = n;
	ROUGHNESS = 0.2;
	SPECULAR = 0.0;
}

// 真灯在水膜上的高光：朝着人拉成长条
void light() {
	if (!LIGHT_IS_DIRECTIONAL) {
		float ndh = clamp(dot(NORMAL, normalize(LIGHT + VIEW)), 0.0, 1.0);
		SPECULAR_LIGHT += min(0.03 / pow(ndh * ndh * (0.03 - 1.0) + 1.0, 2.0), 12.0) * 0.006 * shine * ATTENUATION * LIGHT_COLOR * SPECULAR_AMOUNT;
	}
}
