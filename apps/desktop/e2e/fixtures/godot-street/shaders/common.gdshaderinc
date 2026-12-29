// 全街共用的全局量，由 scripts/daylight.gd、weather.gd 写入（project.godot 的 shader_globals）
global uniform vec4 day_fill;      // rgb 背光处的底光，w 叶子透光
global uniform vec4 day_lamp;      // x 灯具自发光倍数，y 商品和窗户倍数，z 烘好的夜灯强度，w 招牌亮度
global uniform vec4 day_air;       // rgb 地平线附近天空的颜色，w 花冠受光时不管影子的程度
global uniform vec4 weather;       // x 湿，y 积雪，z 雨量，w 备用（以后的天气用）
global uniform vec4 wind;          // xy 风向，z 强度 0-1，w 相位（秒）
global uniform sampler3D glow_volume : filter_linear, repeat_disable;
global uniform vec4 glow_box;      // xyz 起点，w 开天空遮挡的程度
global uniform vec4 glow_size;     // xyz 尺寸（米），w 峰值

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
