// 整条街共用的卡通材质。顶点 CUSTOM0.x 是材质编号，颜色、贴图层、发光都从 params 查，
// 所以几百种材质只要一个着色器、一次绘制。变体只在外面定义开关：
// DETAIL 扫描细节和手绘底纹  CUTOUT 镂空  BLEND 半透明  GLASS 玻璃  PLANT 植物  SCAN 铺地细节  ROAD 路面  NORMALS 有法线贴图
#include "res://shaders/common.gdshaderinc"
#include "res://shaders/wind.gdshaderinc"
#if defined(PLANT) && defined(CUTOUT)
#define CROWN
const vec3 PETAL_WARM = vec3(1.04, 0.98, 0.93); // 花瓣互相映红：天光里的蓝要收掉，阴面才是粉的不是紫的；阳光那边在 light() 里除回来
#endif

uniform sampler2D params : filter_nearest, repeat_disable;
uniform sampler2DArray maps_2048 : source_color, filter_linear_mipmap_anisotropic, repeat_enable;
uniform sampler2DArray maps_1024 : source_color, filter_linear_mipmap_anisotropic, repeat_enable;
uniform sampler2DArray maps_512 : source_color, filter_linear_mipmap_anisotropic, repeat_enable;
uniform sampler2DArray maps_256 : source_color, filter_linear_mipmap_anisotropic, repeat_enable;
#ifdef NORMALS
uniform sampler2DArray normal_maps : filter_linear_mipmap, repeat_enable;
#endif
#if defined(SCAN) || defined(ROAD)
#define DETAIL
#ifdef ROAD
uniform float map_contrast = 1.9;
uniform vec3 ground_tint = vec3(0.45, 0.45, 0.46);
#else
uniform float map_contrast = 1.5;
uniform vec3 ground_tint = vec3(0.89, 0.874, 0.81);
#endif
#endif
#ifdef DETAIL
// 扫描细节和手绘底纹：强度写在 params 第 5、6 行（tools/pack.py），按世界坐标平铺
uniform sampler2D mottle_map : filter_linear_mipmap_anisotropic, repeat_enable;
uniform sampler2DArray scan_color : source_color, filter_linear_mipmap_anisotropic, repeat_enable; // 0 石头，1 抹灰
uniform sampler2DArray scan_normal : filter_linear_mipmap_anisotropic, repeat_enable;
varying flat vec4 p_scan;   // x 种类*10+每块几米，y 颜色强度，z 凹凸，w 砖宽
varying flat vec4 p_paint;  // x 砖调，y 斑驳，z 砖缝，w 砖高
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
#if defined(PLANT) && defined(CUTOUT)
varying vec3 calm_position; // 没风时的位置，花球的纹理跟着它走
#endif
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
#ifdef DETAIL
	p_scan = texelFetch(params, ivec2(id, 4), 0);
	p_paint = texelFetch(params, ivec2(id, 5), 0);
#endif
#if !defined(PLANT) && !defined(GLASS) && !defined(SCAN) && !defined(ROAD)
	if (floor(UV2.x) == 2.0) p_surf.w = 2.0; // 电线不描边，不然细线会断成一截一截的黑点
#endif
	world_position = (MODEL_MATRIX * vec4(VERTEX, 1.0)).xyz;
#if defined(PLANT) && defined(CUTOUT)
	calm_position = world_position;
#endif
#if defined(SCAN) || defined(ROAD)
#else
	// 风：植物的 UV2 是（离根的高度，满风时能摆的米数），其他东西见 wind.gdshaderinc
	if (wind.z > 0.0 && UV2.y > 0.0) {
#ifdef PLANT
		vec3 push = bend_plant(world_position, UV2.y);
#else
		if (UV2.x >= 5.9 && UV2.x < 6.9) { // 风车
			float a = -wind.w * 4.0, cs = cos(a), sn = sin(a);
			VERTEX.xy = mat2(vec2(cs, sn), vec2(-sn, cs)) * VERTEX.xy;
			NORMAL.xy = mat2(vec2(cs, sn), vec2(-sn, cs)) * NORMAL.xy;
		}
		vec3 push = bend_thing(UV2, world_position, normalize((MODEL_MATRIX * vec4(NORMAL, 0.0)).xyz), MODEL_MATRIX[3].xyz);
#endif
		mat3 m = mat3(MODEL_MATRIX);
		VERTEX += (push * m) / max(vec3(dot(m[0], m[0]), dot(m[1], m[1]), dot(m[2], m[2])), vec3(1e-4));
		world_position += push;
	}
#endif
}

float hash21(vec2 p) {
	p = fract(p * vec2(123.34, 456.21));
	p += dot(p, p + 45.32);
	return fract(p.x * p.y);
}

#ifdef DETAIL
// 大片的深浅和冷暖起伏
vec3 mottled(vec2 q) {
	vec2 m = texture(mottle_map, q * (0.9 / 64.0)).rg;
	return vec3(1.0 + (m.r - 0.5) * 0.52) * (1.0 + (m.g - 0.5) * vec3(0.24, 0.0, -0.21));
}

// 错缝的砖块：每块自己的深浅，一道暗缝，一道亮边
vec3 blocks(vec2 q, vec2 size, float tone, float joint) {
	vec2 g = q / size;
	g.x += 0.5 * mod(floor(g.y), 2.0);
	vec2 cell = floor(g), at = (fract(g) - 0.5) * size;
	float aa = max(fwidth(q.x), fwidth(q.y));
	float near = 1.0 - smoothstep(0.02, 0.09, aa);
	float h = cell_hash(cell), w = cell_hash(cell + 41.0);
	vec3 m = vec3(1.0) + tone * ((h - 0.5) * 0.40 + (w - 0.5) * vec3(0.17, 0.0, -0.17)) * near;
	vec2 edge = size * 0.5 - abs(at);
	float line = 1.0 - smoothstep(0.006, 0.012 + aa, min(edge.x, edge.y));
	float lip = (1.0 - smoothstep(0.008, 0.014 + aa, abs(at.y - size.y * 0.5 + 0.028))) * (1.0 - line);
	return m * (1.0 + joint * near * (0.24 * lip - 0.34 * line));
}
#endif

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

#if defined(PLANT) && defined(CUTOUT)
// 空间里一颗颗花球：xyz 离球心的方向，w 离球心多远（0 球心，1 球与球之间的缝）。
// 按空间位置算，相邻卡片接得上，看不出一张张的边
vec4 puffs(vec3 p) {
	vec3 base = floor(p - 0.5), best = vec3(0.0);
	float near = 9.0;
	for (int i = 0; i < 8; i++) {
		vec3 cell = base + vec3(float(i & 1), float((i >> 1) & 1), float(i >> 2));
		float h = cell_hash(cell.xy + cell.z * 37.17);
		vec3 d = p - cell - 0.5 - (vec3(h, fract(h * 57.3), fract(h * 113.9)) - 0.5) * 0.7;
		float l = dot(d, d);
		if (l < near) {
			near = l;
			best = d;
		}
	}
	near = sqrt(near);
	return vec4(best / max(near, 0.01), clamp(near / 0.85, 0.0, 1.0));
}
#endif

#ifdef GLASS
// 玻璃上的雨珠：小珠停着，大珠一顿一顿往下淌，后面拖一条水痕。返回（法线偏移，亮度）
vec3 glass_drops(vec2 p, float rain) {
	vec3 sum = vec3(0.0);
	vec2 q = p * vec2(26.0, 26.0), i = floor(q);
	float h = cell_hash(i);
	vec2 d = fract(q) - 0.5 - (vec2(h, fract(h * 37.0)) - 0.5) * 0.5;
	float r = 0.10 + 0.16 * fract(h * 91.0);
	float a = smoothstep(r, r * 0.5, length(d)) * step(1.0 - rain * 0.6, fract(h * 53.0));
	sum += vec3(d / r * 0.5, 0.5 + d.y / r) * a;
	q = p * vec2(11.0, 2.6);
	float col = floor(q.x), hc = cell_hash(vec2(col, 3.0));
	float run = TIME * (0.12 + 0.35 * hc);
	run += 0.35 * sin(run * 5.0 + hc * 20.0) * 0.5;
	q.y += run + hc * 9.0;
	float hr = cell_hash(vec2(col, floor(q.y)));
	vec2 f = vec2(fract(q.x) - 0.5 - (hr - 0.5) * 0.5, fract(q.y) - 0.2);
	float on = step(1.0 - rain * 0.7, fract(hr * 17.0));
	float head = smoothstep(0.17, 0.08, length(f * vec2(1.0, 3.2)));
	float trail = smoothstep(0.07, 0.02, abs(f.x)) * smoothstep(0.0, 0.05, f.y) * smoothstep(0.75, 0.1, f.y) * 0.4;
	sum += vec3(f.x * 3.0, f.y * 6.0, 0.6 + f.y * 5.0) * head * on + vec3(f.x * 4.0, 0.0, 0.35) * trail * on;
	return sum;
}
#endif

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
	vec3 puff = vec3(0.0);
	if (c.r > c.g) {
		// 樱花：贴图原样用，花瓣边才清楚。只按一团团花球在缝里压深，压的时候往红里走，不往紫里走
		float seen = length(fwidth(calm_position));
		vec4 big = puffs(calm_position * 3.6), small = puffs(calm_position * 11.0 + 7.0);
		small.w = mix(small.w, 0.55, smoothstep(0.03, 0.09, seen));
		float gap = big.w * 0.55 + small.w * 0.45;
		c.a -= 0.75 * smoothstep(0.55, 0.85, gap);
		c.rgb *= mix(vec3(1.10, 1.16, 1.17), vec3(0.74, 0.57, 0.64), smoothstep(0.32, 0.80, gap));
		c.rgb = mix(c.rgb, max(c.r, c.g) * vec3(1.0, 0.84, 0.89), 0.35) * PETAL_WARM * 0.92; // 真樱花近白带一点粉，别是整片玫红
		puff = big.xyz * 0.7 * big.w + small.xyz * 0.35 * small.w * (1.0 - smoothstep(0.03, 0.09, seen));
	} else if (c.g > c.r) {
		// 绿叶：贴图几乎是一块平的颜色，同样按叶簇分出明暗
		vec4 clump = puffs(calm_position * 7.0);
		c.rgb *= mix(vec3(1.55, 1.45, 1.1), vec3(0.62, 0.72, 0.78), smoothstep(0.2, 0.9, clump.w));
		c.rgb += vec3(0.02, 0.035, 0.005) * (1.0 - smoothstep(0.03, 0.12, c.g));
		puff = clump.xyz * 0.6 * clump.w;
	}
#endif
#ifndef PLANT
	c.rgb = clean_white(c.rgb);
#endif
#if defined(PLANT) && defined(CUTOUT)
	// 树冠的法线是整团的朝向（tools/pack.py），正反面都用同一个，卡片才不会忽明忽暗
	vec3 n = FRONT_FACING ? NORMAL : -NORMAL;
	n = normalize(n + (VIEW_MATRIX * vec4(puff, 0.0)).xyz);
	// 每一团花上亮下暗，背阴处也看得出一球一球
	if (c.r > c.g) c.rgb *= 1.06 + 0.24 * clamp((INV_VIEW_MATRIX * vec4(n, 0.0)).y + puff.y * 0.8, -1.0, 1.0);
#else
	vec3 n = dot(NORMAL, NORMAL) > 0.5 ? NORMAL : VIEW; // 远处简化过的细管子，法线会抵消成零
#endif
#ifdef NORMALS
	if (p_tex.y >= 0.0) {
		n = bump(n, VERTEX, UV, texture(normal_maps, vec3(UV, p_tex.y)).xyz, 1.0);
	}
#endif
	vec3 flat_up = normalize((INV_VIEW_MATRIX * vec4(n, 0.0)).xyz);
	float rough = p_surf.x;
	float sky_open = 0.0, damp = 0.0;
	if (weather.x + weather.y > 0.001) sky_open = open_sky(world_position + flat_up * 0.12);
#ifdef DETAIL
	float mo = 0.0;
	if (p_scan.x + p_paint.x + p_paint.y + p_paint.z > 0.0) {
		vec3 face = normalize(cross(dFdx(world_position), dFdy(world_position)));
		bool level = abs(face.y) > 0.7;
		vec3 along = level ? vec3(1.0, 0.0, 0.0) : normalize(vec3(face.z, 0.0, -face.x) + 1e-5), across = level ? vec3(0.0, 0.0, 1.0) : vec3(0.0, 1.0, 0.0);
		if (p_scan.x > 0.0) {
			float kind = floor(p_scan.x / 10.0);
			vec3 suv = vec3(vec2(dot(world_position, along), dot(world_position, across)) / (p_scan.x - kind * 10.0), kind - 1.0);
			float tone = clamp(dot(texture(scan_color, suv).rgb, vec3(0.2126, 0.7152, 0.0722)) / (kind < 1.5 ? 0.342 : 0.459), 0.35, 1.9);
			c.rgb *= mix(1.0, tone, p_scan.y);
			vec2 relief = texture(scan_normal, suv).xy * 2.0 - 1.0;
			n = normalize(n + mat3(VIEW_MATRIX) * (along * relief.x + across * relief.y) * p_scan.z);
			rough = clamp(rough - (tone - 1.0) * 0.25, 0.35, 0.95);
		}
		vec2 q = level ? world_position.xz : vec2(abs(face.x) > abs(face.z) ? world_position.z : world_position.x, world_position.y);
		vec3 m = mottled(q);
		mo = (m.g - 1.0) * p_paint.y;
		c.rgb *= mix(vec3(1.0), m, p_paint.y);
		if (p_paint.x + p_paint.z > 0.0) c.rgb *= blocks(q, vec2(p_scan.w, p_paint.w), p_paint.x, p_paint.z);
	}
#endif
#if defined(SCAN) || defined(ROAD)
	c.rgb *= ground_tint;
	rough = clamp(rough - smoothstep(0.0, 0.25, -mo) * 0.35, 0.3, 0.95);
#endif
#ifdef ROAD
	vec2 wuv = (world_position.xz - wet_bounds.xy) / wet_bounds.zw;
	vec2 inside = step(vec2(0.0), wuv) * step(wuv, vec2(1.0));
	vec2 w = texture(wet_mask, wuv).rg * wetness * inside.x * inside.y;
	w *= 1.0 - weather.y;
	// 下雨时露天的路都湿，低处先积水，雨越大水面连得越开
	float pool = smoothstep(0.0, 0.3, weather.x * 1.15 - 0.72 + (soft_noise(world_position.xz * vec2(0.9, 0.45)) - 0.5) * 0.9 - mo * 1.4);
	float rained = weather.x * (1.0 - weather.y) * sky_open;
	w = max(w, vec2(weather.x, max(pool, 0.42 * smoothstep(0.6, 1.0, weather.x)) * step(0.05, weather.x)) * sky_open);
	c.rgb *= mix(vec3(1.0), vec3(0.54, 0.57, 0.61), w.r) * mix(vec3(1.0), vec3(0.78, 0.86, 0.96), rained);
	rough = mix(rough, 0.45, w.r);
	rough = mix(rough, 0.06, smoothstep(0.35, 0.8, w.g));
	n = normalize(mix(n, NORMAL, smoothstep(0.35, 0.8, w.g)));
	rough = mix(rough, max(rough, 0.4), smoothstep(0.0, 0.5, rained)); // 下雨时的倒影由 wet.gdshader 那层水膜画
	SPECULAR = mix(mix(0.35, 0.8, w.r), 0.35, rained);
#endif
#if !defined(ROAD) && !defined(GLASS)
	// 淋湿：朝天的面吸水变深、泛光，墙面只湿一点
	damp = weather.x * (1.0 - weather.y) * sky_open * mix(0.4, 1.0, smoothstep(0.1, 0.7, flat_up.y));
	// 池边的石头：水线上面一指宽是湿的
	vec2 to_pond = world_position.xz - pond_box.xy;
	if (dot(to_pond, to_pond) < pond_box.z * pond_box.z) {
		float line = world_position.y - pond_box.w - 0.05 * soft_noise(world_position.xz * 7.0);
		damp = max(damp, 1.0 - smoothstep(0.0, 0.035, line));
	}
#ifdef PLANT
	c.rgb *= 1.0 - 0.2 * damp;
#ifndef CUTOUT
	// 修剪成团的灌木是光面的，按叶簇大小打碎明暗，不然像一块绿泡泡
	if (c.g > c.r) {
		float leafy = soft_noise(world_position.xz * 21.0 + world_position.y * 17.0) * 0.6 + soft_noise(world_position.zy * 43.0 + world_position.x * 29.0) * 0.4;
		leafy = mix(0.5, leafy, 1.0 - smoothstep(0.02, 0.06, length(fwidth(world_position))));
		c.rgb *= (0.72 + 0.6 * leafy) * (0.8 + 0.45 * smoothstep(-0.4, 0.9, flat_up.y)) * vec3(0.92, 0.88, 0.72);
		n = normalize(n + (leafy - 0.5) * vec3(0.45, 0.35, 0.0));
	}
#endif
#else
	c.rgb *= mix(vec3(1.0), vec3(0.52, 0.57, 0.64), damp * smoothstep(0.2, 0.6, rough));
	rough = mix(rough, min(rough, 0.32), damp);
#ifdef SCAN
	rough = mix(rough, 0.2, damp * smoothstep(0.45, 0.75, soft_noise(world_position.xz * 1.7) - mo));
	n = normalize(mix(n, NORMAL, damp * 0.6));
#endif
#endif
#endif
#ifndef GLASS
	if (weather.z > 0.0 && flat_up.y > 0.9 && sky_open > 0.0) {
		float near = length(fwidth(world_position.xz));
		vec2 ring = rain_rings(world_position.xz, weather.z, TIME, near) * sky_open;
#ifdef ROAD
		ring *= 0.2 + 0.35 * smoothstep(0.35, 0.8, w.g);
#else
		ring *= 0.14;
#endif
		n = normalize(n + (VIEW_MATRIX * vec4(ring.x, 0.0, ring.y, 0.0)).xyz);
	}
	// 积雪：朝天、露天的面先白，边界让噪声打碎
	if (weather.y > 0.001 && (sky_open > 0.0 || (flags & 3072) != 0)) {
		float grain = soft_noise(world_position.xz * 3.1) * 0.6 + soft_noise(world_position.xz * 11.0 + world_position.y * 5.0) * 0.4;
#ifdef PLANT
		float lie = smoothstep(0.0, 0.7, flat_up.y + (grain - 0.5) * 0.9) * 0.8;
#else
		float lie = smoothstep(0.24, 0.6, flat_up.y + (grain - 0.5) * 0.3);
#endif
#if !defined(PLANT) && !defined(GLASS)
		if ((flags & 1024) != 0) { // 树干和粗枝：花冠挡不住雪，枝背上积一条，树干迎风一侧也沾一点
			lie = smoothstep(-0.14, 0.2, flat_up.y + (grain - 0.5) * 0.3 + 0.22 * max(dot(flat_up.xz, -wind.xy), 0.0) * step(0.55, grain));
			sky_open = max(sky_open, 0.95);
		} else if ((flags & 2048) != 0) { // 屋瓦：瓦垄的侧面也盖住，只露出檐口朝下的边；瓦全在室外，别让遮挡图误判
			lie = smoothstep(0.05, 0.4, flat_up.y + (grain - 0.5) * 0.3);
			sky_open = 1.0;
		}
#endif
		if (world_position.y < pond_box.w && distance(world_position.xz, pond_box.xy) < pond_box.z) lie = 0.0; // 池底
		lie *= sky_open * smoothstep(0.0, 0.3, weather.y * 1.5 - grain * 0.6);
		c.rgb = mix(c.rgb, vec3(0.62, 0.665, 0.745), lie);
		rough = mix(rough, 0.95, lie);
		n = normalize(mix(n, (VIEW_MATRIX * vec4(flat_up, 0.0)).xyz, lie));
	}
#endif
#ifdef CUTOUT
#ifdef CROWN
	if (IN_SHADOW_PASS && world_position.y > 2.6) {
		// 树影里漏下来的光斑：顺着光的方向打穿整个树冠的小洞
		vec2 across_sun = (mat3(VIEW_MATRIX) * world_position).xy;
		c.a *= step(soft_noise(across_sun * 1.9) * 0.62 + soft_noise(across_sun * 5.3 + 3.0) * 0.38, 0.48);
	}
#endif
	ALPHA = c.a;
	ALPHA_SCISSOR_THRESHOLD = p_surf.z;
#endif
#ifdef BLEND
	ALPHA = c.a;
#endif
	vec3 wn = normalize((INV_VIEW_MATRIX * vec4(n, 0.0)).xyz);
	vec4 glow = glow_at(world_position + wn * 0.4);
	glow.rgb *= shop_lights(world_position);
#if !defined(PLANT) && !defined(BLEND) && !defined(GLASS)
	// 朝天的白地砖（广场）压暗一点，不然中午是一片死白，看不见砖缝
	c.rgb *= 1.0 - 0.32 * smoothstep(0.35, 0.6, c.b) * smoothstep(0.9, 0.98, wn.y);
#endif
	// 发光：灯具随夜晚变亮，商品和窗户另算
	float kind = p_tex.w;
	float night = smoothstep(0.66, 1.26, day_lamp.x);
	vec3 e = kind > 3.5 ? p_emit.rgb * (kind < 4.5 ? night : (0.2 + 0.7 * night) * COLOR.a) // 4 天黑才亮的灯和远楼的窗，5 店铺二楼的窗（a=0 是没人的房间）
			: p_emit.rgb * (kind > 0.5 && kind < 1.5 ? day_lamp.x : kind < 0.5 ? day_lamp.y : kind < 2.5 ? 0.25 + max(day_lamp.x - 0.92, 0.0) * 3.5 : day_lamp.y * 0.8);
	if ((flags & 4096) != 0) e += c.rgb * 0.10; // 店里的货架、柜台：顶灯的漫光
	if (p_emit.w >= 0.0) {
		e *= map_at(p_emit.w, uv, dx, dy).rgb;
	}
	vec3 lamp = glow.rgb * day_lamp.z * (kind > 3.5 && kind < 4.5 ? night : 1.0); // 白天没亮的灯罩别被自己照黄
#ifdef ROAD
	lamp *= 1.0 + 1.5 * smoothstep(0.35, 1.1, glow.r); // 沥青太暗，高杆路灯正下方那一圈要看得出来
#endif
#ifdef PLANT
	lamp *= 0.5;
#endif
#ifndef ROAD
	SPECULAR = 0.35 + 0.35 * damp;
#ifdef SCAN
	SPECULAR -= 0.25 * damp * step(0.8, flat_up.y);
#endif
#endif
	METALLIC = p_surf.y * 0.5;
#ifdef GLASS
	float frost = p_surf.w;
	float bead = 0.0;
	if (weather.z > 0.0 && abs(flat_up.y) < 0.4) {
		vec2 on_pane = vec2(dot(world_position.xz, vec2(-flat_up.z, flat_up.x)), world_position.y);
		vec3 drop = glass_drops(on_pane, weather.z);
		drop *= open_sky(world_position + vec3(flat_up.x, 0.0, flat_up.z) * 0.7) * (1.0 - smoothstep(0.004, 0.012, fwidth(on_pane.y)));
		n = normalize(n + (VIEW_MATRIX * vec4(-flat_up.z * drop.x, drop.y, flat_up.x * drop.x, 0.0)).xyz);
		wn = normalize((INV_VIEW_MATRIX * vec4(n, 0.0)).xyz);
		bead = drop.z;
	}
	// 底色按透明度盖住后面，反射整份加上去
	float facing = clamp(abs(dot(n, VIEW)), 0.0, 1.0);
	float haze = clamp(c.a * mix(0.22, 1.0, frost), 0.0, 0.85);
	// 斜向的反光带，新海诚式的玻璃
	float along = (world_position.x + world_position.z) * 0.9 + world_position.y * 0.75;
	float streak = smoothstep(0.42, 0.5, sin(along * 2.1) * 0.6 + sin(along * 5.3 + 1.0) * 0.4);
	float mirror = (0.30 + 0.45 * pow(1.0 - facing, 3.0) + streak * 0.22) * (1.0 - frost);
	if ((flags & 4096) != 0) mirror *= 0.25; // 冷柜门在店里，不映天空和街景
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
	float to_street = smoothstep(0.85, 0.95, abs(wn.x)) * step(0.05, abs(r.x)) * shot_on * ((flags & 4096) != 0 ? 0.0 : 1.0) * (1.0 - smoothstep(16.0, 26.0, abs(world_position.z - shot_eye.z)));
	vec3 street = side < 0.0 ? texture(shot_west, clamp(at, 0.002, 0.998)).rgb : texture(shot_east, clamp(at, 0.002, 0.998)).rgb;
	METALLIC = 1.0 - frost;
	ALBEDO = mix(c.rgb, vec3(0.94, 0.97, 1.0) * mirror * (1.0 - to_street), 1.0 - frost);
	EMISSION = c.rgb * (day_fill.rgb + lamp) + street * mirror * to_street * 0.8 + sky_weather.rgb * bead * 0.35;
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
		EMISSION += c.rgb * (day_fill.w * 4.4 + day_fill.rgb * 1.8) * step(c.g, c.r); // 薄花瓣到处透光，背阴也是亮的粉
		EMISSION += c.rgb * day_fill.rgb * 1.2 * step(c.r, c.g); // 背阴的灌木别黑成一团
		BACKLIGHT = c.rgb * mix(0.3, 0.8, step(c.g, c.r)); // 花瓣比叶子透光
#endif
	}
	AO = mix(1.0, glow.a, sky_cover);
#endif
	if (storm.x > 0.001) EMISSION += c.rgb * vec3(0.55, 0.65, 0.95) * storm.x * (0.25 + 0.75 * max(flat_up.y, 0.0)) * glow.a;
#ifdef GLASS
	// 预乘透明度的玻璃，雾也要乘透明度，不然窗户在雾里会发白光
	FOG = vec4(mix(day_air.rgb, sky_weather.rgb, sky_weather.w) * ALPHA, haze_at(length(VERTEX)));
#endif
	NORMAL = n;
#ifdef PLANT
	ROUGHNESS = 1.0; // 粗糙度 1 留给植物，后面的描边据此跳过
#else
	ROUGHNESS = p_surf.w > 1.5 ? 1.0 : min(rough, 0.95);
#endif
}

#include "res://shaders/toon_light.gdshaderinc"
