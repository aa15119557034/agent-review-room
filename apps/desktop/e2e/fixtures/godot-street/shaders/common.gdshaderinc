// 全街共用的全局量，由 scripts/daylight.gd、weather.gd 写入（project.godot 的 shader_globals）
global uniform vec4 day_fill;      // rgb 背光处的底光，w 叶子透光
global uniform vec4 day_lamp;      // x 灯具自发光倍数，y 商品和窗户倍数，z 烘好的夜灯强度，w 招牌亮度
global uniform vec4 day_air;       // rgb 地平线附近天空的颜色，w 花冠受光时不管影子的程度
global uniform vec4 weather;       // x 湿，y 积雪，z 雨量，w 下雪量
global uniform vec4 sky_weather;   // rgb 阴天的天色（雾、雨丝也用它），w 阴的程度
global uniform vec4 fog_shape;     // 全局雾的起点、终点（米）、曲线、最浓多少，和 daylight.gd 里写给环境的一样
global uniform vec4 storm;         // x 闪电亮度，y 雾，zw 闪电方向 xz
global uniform vec4 wind;          // xy 风向，z 强度 0-1，w 风走过的路程
global uniform sampler2D gust_map : filter_linear, repeat_enable;
global uniform sampler2D cover_map : filter_linear, repeat_disable; // 从上往下看，每格最高的实物有多高
global uniform vec4 cover_box;     // xy 起点（世界 xz），zw 1/尺寸
global uniform vec4 pond_box;      // xy 池心 xz，z 半径，w 水面高度
global uniform sampler3D glow_volume : filter_linear, repeat_disable;
global uniform vec4 glow_box;      // xyz 起点，w 开天空遮挡的程度
global uniform float sky_cover;   // 烘好的天空遮挡用几成：檐下、墙角变暗
global uniform vec4 glow_size;     // xyz 尺寸（米），w 峰值

// 头顶最高的实物有多高；图外当作露天
float cover_at(vec2 p) {
	vec2 uv = (p - cover_box.xy) * cover_box.zw;
	vec2 e = step(vec2(0.0), uv) * step(uv, vec2(1.0));
	return mix(-100.0, textureLod(cover_map, uv, 0.0).r, e.x * e.y);
}

// 1 露天，0 头顶有遮挡
float open_sky(vec3 p) {
	return smoothstep(-0.4, -0.14, p.y - cover_at(p.xz));
}

float haze_at(float dist) {
	return pow(smoothstep(fog_shape.x, fog_shape.y, dist), fog_shape.z) * fog_shape.w;
}

float cell_hash(vec2 p) {
	vec3 a = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973));
	a += dot(a, a.yzx + 33.33);
	return fract((a.x + a.y) * a.z);
}

float soft_noise(vec2 p) {
	vec2 i = floor(p), f = fract(p);
	f = f * f * (3.0 - 2.0 * f);
	return mix(mix(cell_hash(i), cell_hash(i + vec2(1, 0)), f.x), mix(cell_hash(i + vec2(0, 1)), cell_hash(i + vec2(1, 1)), f.x), f.y);
}

// 雨点落在水面上的圈：三层错开的格子，每格一个慢慢放大的圈。返回坡度
vec2 rain_rings(vec2 p, float rain, float time, float footprint) {
	vec2 s = vec2(0.0);
	float fade = 1.0 - smoothstep(0.012, 0.05, footprint);
	if (fade <= 0.0) return s;
	for (int layer = 0; layer < 3; layer++) {
		if (rain <= float(layer) * 0.3) break;
		vec2 q = p * (3.0 + float(layer) * 0.9) + float(layer) * 17.31;
		vec2 cell = floor(q);
		float h = cell_hash(cell);
		float life = time * (1.1 + 0.5 * h) + h * 7.0, turn = floor(life), age = life - turn;
		vec2 jump = vec2(cell_hash(cell + turn * 3.1), cell_hash(cell + turn * 5.7 + 9.0));
		vec2 from = fract(q) - 0.5 - (jump - 0.5) * 0.5;
		float r = length(from), band = r - age * 0.4;
		float ring = sin(band * 46.0) * exp(-band * band * 260.0) * (1.0 - age) * smoothstep(0.5, 0.35, r);
		s += from / max(r, 0.02) * ring * min(1.0, rain * 1.8);
	}
	return s * fade;
}

// 白漆、白底招牌：导出的颜色偏奶黄，又亮又淡的收回到中性白。墙上的奶油色不够亮，不受影响
vec3 clean_white(vec3 c) {
	float pale = smoothstep(0.42, 0.68, min(c.r, min(c.g, c.b)));
	return mix(c, (c.r + c.g) * 0.5 * vec3(0.985, 0.985, 0.98), pale * 0.85);
}

// rgb 附近灯具的光，a 能看见多少天空
vec4 glow_at(vec3 p) {
	vec3 q = (p - glow_box.xyz) / glow_size.xyz;
	vec3 e = step(vec3(0.0), q) * step(q, vec3(1.0));
	vec4 g = texture(glow_volume, q);
	g.rgb = g.rgb * g.rgb * glow_size.w;
	return mix(vec4(0.0, 0.0, 0.0, 1.0), g, e.x * e.y * e.z);
}

// 便利店、花店里白天也开着灯：烘好的灯光在屋里照样有（便利店 0.7，花店暖灯 0.42），外面照旧跟着 day_lamp.z
float shop_lights(vec3 p) {
	vec3 a = step(abs(p - vec3(-17.72, 1.8, -8.4)), vec3(4.57, 1.62, 5.9));
	vec3 b = step(abs(p - vec3(-17.3, 2.0, 1.6)), vec3(4.25, 1.62, 3.0));
	float want = max(0.7 * a.x * a.y * a.z, 0.42 * b.x * b.y * b.z);
	return max(want / max(day_lamp.z, 0.01), 1.0);
}
