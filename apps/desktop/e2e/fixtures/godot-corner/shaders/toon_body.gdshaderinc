// 街角共用的卡通材质。各变体（实心、双面、镂空、玻璃）只在外面定义开关。
uniform vec4 base_color : source_color = vec4(1.0);
uniform sampler2D albedo_map : source_color, filter_linear_mipmap_anisotropic, repeat_enable;
uniform sampler2D normal_map : hint_roughness_normal, filter_linear_mipmap_anisotropic, repeat_enable;
uniform sampler2D emission_map : source_color, filter_linear_mipmap, repeat_enable;
uniform bool has_albedo = false;
uniform bool has_normal = false;
uniform bool has_emission_map = false;
uniform vec3 emission_color : source_color = vec3(0.0);
uniform float emission_energy = 0.0;
uniform vec3 uv_scale = vec3(1.0);
uniform vec3 uv_offset = vec3(0.0);
uniform float roughness_value : hint_range(0.0, 1.0) = 0.85;
uniform float metallic_value : hint_range(0.0, 1.0) = 0.0;
uniform float normal_depth = 1.0;
uniform bool foliage = false;
uniform float frost = 0.0;
uniform float streaks = 0.0;
uniform float leaf_glow = 0.0;
// 背光处的底光，相当于 three.js 版 shadow-tint 的固定补光
uniform vec3 fill = vec3(0.0);
// 有的网格把顶点色用来存摆动数据，不能当颜色
uniform bool use_vertex_color = true;
// 路面湿痕：R 湿、G 积水，范围是街角坐标里的 x0 z0 宽 深
uniform sampler2D wet_mask : filter_linear, repeat_disable;
uniform vec4 wet_bounds = vec4(0.0, 0.0, 1.0, 1.0);
uniform float wetness = 0.0;

// 路面和石头的扫描细节，坐标是 UV2（米）
uniform sampler2D scan_color : source_color, filter_linear_mipmap_anisotropic, repeat_enable;
uniform sampler2D scan_normal : filter_linear_mipmap_anisotropic, repeat_enable;
uniform sampler2D mottle_map : filter_linear_mipmap, repeat_enable;
uniform float scan_tone = 0.0;
uniform float scan_relief = 0.0;
uniform float scan_metres = 1.6;
uniform float mottle_amount = 0.0;
uniform float block_tone = 0.0;
// 铺地贴图自身的反差：砖和砖的深浅、砖缝
uniform float map_contrast = 1.0;
// 对街的照片：从 street_eye 朝 -x 拍，竖向 80 度，宽是高的两倍
uniform sampler2D street_shot : source_color, filter_linear_mipmap, repeat_disable;
uniform vec3 street_eye;
uniform bool clip_loose_wires = false;

// 三段明暗，数值取自 three.js 版 toon.json
uniform float band_low = 0.16;
uniform float band_high = 0.6;
uniform float band_softness = 0.045;
uniform float band_mid_level = 0.5;
uniform float band_strength = 0.75;

varying vec3 world_normal;
varying vec3 world_position;

void vertex() {
	UV = UV * uv_scale.xy + uv_offset.xy;
	world_normal = normalize((MODEL_MATRIX * vec4(NORMAL, 0.0)).xyz);
	world_position = (MODEL_MATRIX * vec4(VERTEX, 1.0)).xyz;
}

float hash21(vec2 p) {
	p = fract(p * vec2(123.34, 456.21));
	p += dot(p, p + 45.32);
	return fract(p.x * p.y);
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
	// 屏幕 y 向下，叉积方向随之翻转
	float flip = sign(dot(cross(dp1, dp2), n));
	return normalize(t * s * m.x * flip + b * s * m.y * flip + n * max(m.z, 0.05));
}

void fragment() {
	// 导出时按范围截断的电线，断头落在店铺右侧上空
	if (clip_loose_wires && world_position.x > 0.0 && world_position.z > 1.0) {
		discard;
	}
	vec4 c = base_color * (use_vertex_color ? COLOR : vec4(1.0));
	if (has_albedo) {
		vec4 t = texture(albedo_map, UV);
		if (map_contrast != 1.0) {
			vec3 mean = max(textureLod(albedo_map, UV, 6.0).rgb, vec3(0.02));
			t.rgb = mean * pow(max(t.rgb / mean, vec3(0.02)), vec3(map_contrast));
		}
		c *= t;
	}
	vec3 n = NORMAL;
	if (has_normal) {
		n = bump(n, VERTEX, UV, texture(normal_map, UV).xyz, normal_depth);
	}
	float rough = roughness_value;
	if (scan_tone > 0.0) {
		vec2 suv = UV2 / scan_metres;
		vec3 scan = texture(scan_color, suv).rgb;
		vec3 mean = max(textureLod(scan_color, suv, 9.0).rgb, vec3(0.02));
		float tone = dot(scan, vec3(0.333)) / dot(mean, vec3(0.333));
		c.rgb *= mix(1.0, tone, scan_tone);
		n = bump(n, VERTEX, suv, texture(scan_normal, suv).xyz, scan_relief);
		rough = clamp(rough - (tone - 1.0) * 0.25, 0.35, 0.95);
	}
	if (mottle_amount > 0.0) {
		float m = texture(mottle_map, UV2 / 7.0).r - textureLod(mottle_map, UV2 / 7.0, 9.0).r;
		c.rgb *= max(1.0 + m * mottle_amount * 1.6, 0.72);
		rough = clamp(rough - smoothstep(0.0, 0.25, -m) * 0.35, 0.3, 0.95);
	}
	if (block_tone > 0.0) {
		float h = hash21(floor(UV2 / 0.6)) - 0.5;
		c.rgb *= 1.0 + h * 0.16 * block_tone * vec3(1.15, 1.0, 0.8);
	}
	if (wetness > 0.0) {
		vec2 w = texture(wet_mask, (world_position.xz - wet_bounds.xy) / wet_bounds.zw).rg * wetness;
		c.rgb *= mix(vec3(1.0), vec3(0.54, 0.57, 0.61), w.r);
		rough = mix(rough, 0.45, w.r);
		rough = mix(rough, 0.06, smoothstep(0.35, 0.8, w.g));
		n = normalize(mix(n, NORMAL, smoothstep(0.35, 0.8, w.g)));
	}
#ifdef CUTOUT
	ALPHA = c.a;
	ALPHA_SCISSOR_THRESHOLD = 0.45;
#endif
#ifdef BLEND
	ALPHA = c.a;
#endif
#ifdef GLASS
	// 底色按透明度盖住后面，反射整份加上去
	float facing = clamp(abs(dot(n, VIEW)), 0.0, 1.0);
	float haze = clamp(c.a * mix(0.22, 1.0, frost), 0.0, 0.85);
	// 斜向的反光带，新海诚式的玻璃
	float along = (world_position.x + world_position.z) * 0.9 + world_position.y * 0.75;
	float streak = smoothstep(0.42, 0.5, sin(along * 2.1) * 0.6 + sin(along * 5.3 + 1.0) * 0.4) * streaks;
	// 正对时反射三成，斜看更多；反光带里再多一些
	float mirror = (0.30 + 0.45 * pow(1.0 - facing, 3.0) + streak * 0.22) * (1.0 - frost);
	ALPHA = clamp(haze + mirror * 0.55, 0.0, 0.9);
	PREMUL_ALPHA_FACTOR = 1.0;
	c.rgb *= haze;
	rough = 0.0;
	SPECULAR = 1.0;
#else
	SPECULAR = 0.35;
#endif
	ALBEDO = c.rgb;
	NORMAL = n;
	// 粗糙度 1 留给植物，后面的描边据此跳过
	ROUGHNESS = foliage ? 1.0 : min(rough, 0.95);
#ifdef GLASS
	// 当金属算，反射量就由底色直接决定
	// 朝街的橱窗改用对街照片，不然反射糊成一片
	vec3 wn = normalize((INV_VIEW_MATRIX * vec4(n, 0.0)).xyz);
	vec3 r = reflect(normalize(world_position - CAMERA_POSITION_WORLD), wn);
	float to_street = smoothstep(0.85, 0.95, -wn.x) * step(r.x, -0.05);
	vec3 seen = world_position + r * ((-13.0 - world_position.x) / min(r.x, -0.05)) - street_eye;
	vec2 at = 0.5 + vec2(-seen.z * 0.5, -seen.y) / (-seen.x * 2.0 * tan(radians(40.0)));
	vec3 street = texture(street_shot, clamp(at, 0.002, 0.998)).rgb;
	METALLIC = 1.0 - frost;
	ALBEDO = mix(c.rgb, vec3(0.94, 0.97, 1.0) * mirror * (1.0 - to_street), 1.0 - frost);
#else
	METALLIC = metallic_value;
#endif
	vec3 e = emission_color * emission_energy;
	if (has_emission_map) {
		e *= texture(emission_map, UV).rgb;
	}
	EMISSION = e + c.rgb * fill + (foliage ? c.rgb * leaf_glow : vec3(0.0));
#ifdef GLASS
	EMISSION += street * mirror * to_street * 1.1;
#else
	if (foliage) {
		BACKLIGHT = c.rgb * 0.35;
	}
#endif
}

void light() {
	float ndl = clamp(dot(NORMAL, LIGHT), 0.0, 1.0);
	float lit = ndl * ATTENUATION;
	if (LIGHT_IS_DIRECTIONAL) {
		float w = max(fwidth(lit), band_softness);
		float banded = band_mid_level * smoothstep(band_low - w, band_low + w, lit)
				+ (1.0 - band_mid_level) * smoothstep(band_high - w, band_high + w, lit);
		lit = mix(lit, banded, band_strength);
	}
	DIFFUSE_LIGHT += lit * LIGHT_COLOR / PI;
	DIFFUSE_LIGHT += BACKLIGHT * clamp(-dot(NORMAL, LIGHT), 0.0, 1.0) * ATTENUATION * LIGHT_COLOR / PI;
	// GGX 高光
	vec3 h = normalize(LIGHT + VIEW);
	float a = max(ROUGHNESS * ROUGHNESS, 0.01);
	float ndh = clamp(dot(NORMAL, h), 0.0, 1.0);
	float d = ndh * ndh * (a * a - 1.0) + 1.0;
	float spec = a * a / (PI * d * d) * 0.25;
	SPECULAR_LIGHT += min(spec, 8.0) * 0.04 * ndl * ATTENUATION * LIGHT_COLOR * SPECULAR_AMOUNT;
}
