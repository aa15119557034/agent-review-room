// 整条街共用的卡通材质。顶点 CUSTOM0.x 是材质编号，颜色、贴图层、发光都从 params 查，
// 所以几百种材质只要一个着色器、一次绘制。变体只在外面定义开关：
// CUTOUT 镂空  BLEND 半透明  GLASS 玻璃  PLANT 植物  SCAN 铺地细节  ROAD 路面  NORMALS 有法线贴图
#include "res://shaders/common.gdshaderinc"

uniform sampler2D params : filter_nearest, repeat_disable;
uniform sampler2DArray maps_2048 : source_color, filter_linear_mipmap_anisotropic, repeat_enable;
uniform sampler2DArray maps_1024 : source_color, filter_linear_mipmap_anisotropic, repeat_enable;
uniform sampler2DArray maps_512 : source_color, filter_linear_mipmap_anisotropic, repeat_enable;
uniform sampler2DArray maps_256 : source_color, filter_linear_mipmap_anisotropic, repeat_enable;
#ifdef NORMALS
uniform sampler2DArray normal_maps : filter_linear_mipmap, repeat_enable;
#endif
#if defined(SCAN) || defined(ROAD)
uniform sampler2D mottle_map : filter_linear_mipmap, repeat_enable;
uniform float mottle_amount = 0.6;
uniform float map_contrast = 1.5;
#ifdef ROAD
uniform vec3 ground_tint = vec3(0.36, 0.375, 0.385);
#else
uniform vec3 ground_tint = vec3(0.92, 0.88, 0.84);
#endif
#endif
#ifdef SCAN
uniform sampler2D scan_color : source_color, filter_linear_mipmap_anisotropic, repeat_enable;
uniform sampler2D scan_normal : filter_linear_mipmap_anisotropic, repeat_enable;
uniform float scan_tone = 0.55;
uniform float scan_relief = 0.7;
uniform float scan_metres = 1.6;
uniform float block_tone = 0.8;
#endif
#ifdef ROAD
uniform sampler2D wet_mask : filter_linear, repeat_disable; // R 湿，G 积水
uniform vec4 wet_bounds = vec4(-9.6, -13.4, 8.0, 30.0);
uniform float wetness = 0.35;
uniform float road_lift = 3.5; // 路面阴影里再亮一点
#endif
#ifdef GLASS
// 街两侧橱窗的倒影：站在路中间朝西、朝东各拍一张（竖向 80 度，宽是高的两倍）
uniform sampler2D shot_west : source_color, filter_linear_mipmap, repeat_disable;
uniform sampler2D shot_east : source_color, filter_linear_mipmap, repeat_disable;
uniform vec3 shot_eye = vec3(-5.6, 2.0, 0.5);
uniform float shot_on = 0.0;
#endif

varying vec3 world_position;
varying flat vec4 p_color;
varying flat vec4 p_emit;
varying flat vec4 p_tex;   // x 贴图，y 法线层，z 标记，w 发光种类
varying flat vec4 p_surf;  // x 粗糙，y 金属，z 镂空阈值，w 磨砂

void vertex() {
	int id = int(CUSTOM0.x + 0.5);
	p_color = texelFetch(params, ivec2(id, 0), 0);
	p_emit = texelFetch(params, ivec2(id, 1), 0);
	p_tex = texelFetch(params, ivec2(id, 2), 0);
	p_surf = texelFetch(params, ivec2(id, 3), 0);
	world_position = (MODEL_MATRIX * vec4(VERTEX, 1.0)).xyz;
#ifdef PLANT
	// 风：UV2 是（离根的高度，满风时能摆的米数）。强度为 0 时不动，由 scripts/wind.gd 接手
	if (wind.z > 0.0) {
		float ph = wind.w * 1.7 + dot(world_position.xz, vec2(0.35, 0.27));
		vec2 sway = wind.xy * (0.6 + 0.4 * sin(ph)) + vec2(sin(ph * 2.3 + world_position.y * 2.0), cos(ph * 1.9)) * 0.25;
		vec3 push = vec3(sway.x, 0.0, sway.y) * UV2.y * wind.z;
		VERTEX += (inverse(MODEL_MATRIX) * vec4(push, 0.0)).xyz;
	}
#endif
}

float hash21(vec2 p) {
	p = fract(p * vec2(123.34, 456.21));
	p += dot(p, p + 45.32);
	return fract(p.x * p.y);
}

vec4 map_at(float code, vec2 uv, vec2 dx, vec2 dy) {
	float kind = floor(code / 1000.0);
	vec3 q = vec3(uv, code - kind * 1000.0);
	if (kind < 0.5) return textureGrad(maps_2048, q, dx, dy);
	if (kind < 1.5) return textureGrad(maps_1024, q, dx, dy);
	if (kind < 2.5) return textureGrad(maps_512, q, dx, dy);
	return textureGrad(maps_256, q, dx, dy);
}

// 不依赖切线，由屏幕导数求贴图坐标系
vec3 bump(vec3 n, vec3 pos, vec2 uv, vec3 texel, float depth) {
	vec3 dp1 = dFdx(pos), dp2 = dFdy(pos);
	vec2 du1 = dFdx(uv), du2 = dFdy(uv);
	vec3 p2 = cross(dp2, n), p1 = cross(n, dp1);
	vec3 t = p2 * du1.x + p1 * du2.x;
	vec3 b = p2 * du1.y + p1 * du2.y;
	float len = max(dot(t, t), dot(b, b));
	if (len < 1e-14) {
		return n;
	}
	vec3 m = texel * 2.0 - 1.0;
	m.xy *= depth;
	float s = inversesqrt(len);
	float flip = sign(dot(cross(dp1, dp2), n)); // 屏幕 y 向下，叉积方向随之翻转
	return normalize(t * s * m.x * flip + b * s * m.y * flip + n * max(m.z, 0.05));
}

void fragment() {
	int flags = int(p_tex.z + 0.5);
	bool unlit = (flags & 1) != 0;
	// 长条贴图在数组里是重复铺满的，坐标按比例缩回去
	vec2 fold = 1.0 / vec2(float(1 << ((flags >> 4) & 7)), float(1 << ((flags >> 7) & 7)));
	vec2 dx = dFdx(UV) * fold, dy = dFdy(UV) * fold;
	vec2 uv = UV;
	if ((flags & 2) != 0) uv.x = clamp(uv.x, 0.001, 0.999);
	if ((flags & 4) != 0) uv.y = clamp(uv.y, 0.001, 0.999);
	uv *= fold;
	vec4 c = p_color * vec4(pow(max(COLOR.rgb, vec3(0.0)), vec3(2.2)), COLOR.a);
	vec4 t = vec4(1.0);
	if (p_tex.x >= 0.0) {
		t = map_at(p_tex.x, uv, dx, dy);
#if defined(SCAN) || defined(ROAD)
		vec3 mean = max(map_at(p_tex.x, uv, vec2(0.25, 0.0), vec2(0.0, 0.25)).rgb, vec3(0.02));
		t.rgb = mean * pow(max(t.rgb / mean, vec3(0.02)), vec3(map_contrast));
#endif
		c *= t;
	}
#if defined(PLANT) && defined(CUTOUT)
	// 花蕊和花瓣描边远看是一片红点：颜色取糊一些的贴图，边缘仍按原图裁
	if (p_tex.x >= 0.0 && c.r > c.g) {
		vec3 soft = map_at(p_tex.x, uv, dx * 4.0, dy * 4.0).rgb;
		c.rgb *= mix(vec3(1.0), soft / max(t.rgb, vec3(0.05)), 0.75);
	}
#endif
#ifndef PLANT
	c.rgb = clean_white(c.rgb);
#endif
	vec3 n = dot(NORMAL, NORMAL) > 0.5 ? NORMAL : VIEW; // 远处简化过的细管子，法线会抵消成零
#ifdef NORMALS
	if (p_tex.y >= 0.0) {
		n = bump(n, VERTEX, UV, texture(normal_maps, vec3(UV, p_tex.y)).xyz, 1.0);
	}
#endif
	float rough = p_surf.x;
#ifdef SCAN
	vec2 suv = UV2 / scan_metres;
	vec3 scan = texture(scan_color, suv).rgb;
	vec3 smean = max(textureLod(scan_color, suv, 9.0).rgb, vec3(0.02));
	float tone = dot(scan, vec3(0.333)) / dot(smean, vec3(0.333));
	c.rgb *= mix(1.0, tone, scan_tone);
	n = bump(n, VERTEX, suv, texture(scan_normal, suv).xyz, scan_relief);
	rough = clamp(rough - (tone - 1.0) * 0.25, 0.35, 0.95);
	c.rgb *= 1.0 + (hash21(floor(UV2 / 0.6)) - 0.5) * 0.16 * block_tone * vec3(1.15, 1.0, 0.8);
#endif
#if defined(SCAN) || defined(ROAD)
	float mo = texture(mottle_map, UV2 / 7.0).r - textureLod(mottle_map, UV2 / 7.0, 9.0).r;
	c.rgb *= max(1.0 + mo * mottle_amount * 1.6, 0.72) * ground_tint;
	rough = clamp(rough - smoothstep(0.0, 0.25, -mo) * 0.35, 0.3, 0.95);
#endif
#ifdef ROAD
	vec2 wuv = (world_position.xz - wet_bounds.xy) / wet_bounds.zw;
	vec2 inside = step(vec2(0.0), wuv) * step(wuv, vec2(1.0));
	vec2 w = texture(wet_mask, wuv).rg * wetness * inside.x * inside.y;
	w = max(w, vec2(weather.x, weather.x * smoothstep(0.1, 0.3, -mo))); // 下雨时整条路都湿，低处积水
	c.rgb *= mix(vec3(1.0), vec3(0.54, 0.57, 0.61), w.r);
	rough = mix(rough, 0.45, w.r);
	rough = mix(rough, 0.06, smoothstep(0.35, 0.8, w.g));
	n = normalize(mix(n, NORMAL, smoothstep(0.35, 0.8, w.g)));
#endif
#ifdef CUTOUT
	ALPHA = c.a;
	ALPHA_SCISSOR_THRESHOLD = p_surf.z;
#endif
#ifdef BLEND
	ALPHA = c.a;
#endif
	vec3 wn = normalize((INV_VIEW_MATRIX * vec4(n, 0.0)).xyz);
	vec4 glow = glow_at(world_position + wn * 0.4);
#if !defined(PLANT) && !defined(BLEND) && !defined(GLASS)
	// 朝天的白地砖（广场）压暗一点，不然中午是一片死白，看不见砖缝
	c.rgb *= 1.0 - 0.32 * smoothstep(0.35, 0.6, c.b) * smoothstep(0.9, 0.98, wn.y);
#endif
	// 发光：灯具随夜晚变亮，商品和窗户另算
	float kind = p_tex.w;
	vec3 e = p_emit.rgb * (kind > 0.5 && kind < 1.5 ? day_lamp.x : kind < 0.5 ? day_lamp.y : kind < 2.5 ? 0.25 + max(day_lamp.x - 0.92, 0.0) * 3.5 : day_lamp.y * 0.8);
	if (p_emit.w >= 0.0) {
		e *= map_at(p_emit.w, uv, dx, dy).rgb;
	}
	vec3 lamp = glow.rgb * day_lamp.z;
#ifdef PLANT
	lamp *= 0.5;
#endif
	SPECULAR = 0.35;
	METALLIC = p_surf.y * 0.5;
#ifdef GLASS
	float frost = p_surf.w;
	// 底色按透明度盖住后面，反射整份加上去
	float facing = clamp(abs(dot(n, VIEW)), 0.0, 1.0);
	float haze = clamp(c.a * mix(0.22, 1.0, frost), 0.0, 0.85);
	// 斜向的反光带，新海诚式的玻璃
	float along = (world_position.x + world_position.z) * 0.9 + world_position.y * 0.75;
	float streak = smoothstep(0.42, 0.5, sin(along * 2.1) * 0.6 + sin(along * 5.3 + 1.0) * 0.4);
	float mirror = (0.30 + 0.45 * pow(1.0 - facing, 3.0) + streak * 0.22) * (1.0 - frost);
	ALPHA = clamp(haze + mirror * 0.55, 0.0, 0.9);
	PREMUL_ALPHA_FACTOR = 1.0;
	c.rgb *= haze;
	rough = 0.0;
	SPECULAR = 1.0;
	vec3 view_dir = normalize(world_position - CAMERA_POSITION_WORLD);
	vec3 r = reflect(view_dir, FRONT_FACING ? wn : -wn);
	float side = sign(r.x) * max(abs(r.x), 0.05);
	vec3 seen = world_position + r * ((side < 0.0 ? -10.4 - world_position.x : -0.8 - world_position.x) / side) - shot_eye;
	float dist = max(abs(seen.x), 0.5);
	vec2 at = 0.5 + vec2(side < 0.0 ? -seen.z : seen.z, -seen.y) / (dist * 2.0 * tan(radians(40.0))) * vec2(0.5, 1.0);
	float to_street = smoothstep(0.85, 0.95, abs(wn.x)) * step(0.05, abs(r.x)) * shot_on * (1.0 - smoothstep(16.0, 26.0, abs(world_position.z - shot_eye.z)));
	vec3 street = side < 0.0 ? texture(shot_west, clamp(at, 0.002, 0.998)).rgb : texture(shot_east, clamp(at, 0.002, 0.998)).rgb;
	METALLIC = 1.0 - frost;
	ALBEDO = mix(c.rgb, vec3(0.94, 0.97, 1.0) * mirror * (1.0 - to_street), 1.0 - frost);
	EMISSION = c.rgb * (day_fill.rgb + lamp) + street * mirror * to_street * 0.8;
#else
	if (unlit) {
		// 印刷招牌、远景画片：不受光，只按时刻变亮暗
		ALBEDO = vec3(0.0);
		SPECULAR = 0.0;
		METALLIC = 0.0;
		EMISSION = c.rgb * ((flags & 8) != 0 ? 1.0 : day_lamp.w) * (1.0 + lamp * 0.3);
	} else {
		ALBEDO = c.rgb;
		EMISSION = e + c.rgb * (day_fill.rgb + lamp);
#ifdef ROAD
		EMISSION += c.rgb * dot(day_fill.rgb, vec3(0.333)) * vec3(1.02, 1.0, 0.98) * road_lift;
#endif
#ifdef PLANT
		EMISSION += c.rgb * day_fill.w * step(c.g, c.r);
		BACKLIGHT = c.rgb * mix(0.3, 0.6, step(c.g, c.r)); // 花瓣比叶子透光
#endif
	}
	AO = mix(1.0, glow.a, glow_box.w);
#endif
	NORMAL = n;
#ifdef PLANT
	ROUGHNESS = 1.0; // 粗糙度 1 留给植物，后面的描边据此跳过
#else
	ROUGHNESS = min(rough, 0.95);
#endif
}

#if defined(PLANT) && defined(CUTOUT)
#define CROWN
#endif
#include "res://shaders/toon_light.gdshaderinc"
