// 全场共用一个阵风场：一道道强风带顺着风向扫过街道。植物、旗、布、电线、灯笼、雨雪花瓣都从这里取值。
// 需要先包含 common.gdshaderinc。wind.w 是风走过的路程（scripts/wind.gd 累加），风停了就不再往前走。

// p 是世界坐标 xz。阵风之间约 0.3，阵风里到 1.5，乘上风力
float gust_at(vec2 p) {
	float along = dot(p, wind.xy) - wind.w * 9.0, side = dot(p, vec2(-wind.y, wind.x));
	float front = smoothstep(0.42, 0.72, textureLod(gust_map, vec2(along / 17.0, side / 30.0) / 16.0, 0.0).r);
	float eddy = textureLod(gust_map, vec2(along / 3.6, side / 4.4) / 32.0, 0.0).g;
	return wind.z * (0.22 + 0.95 * front + 0.33 * eddy);
}

// 树草花：根不动，越高摆得越多（reach 是满风时能摆的米数）
vec3 bend_plant(vec3 at, float reach) {
	float g = gust_at(at.xz), side = dot(at.xz, vec2(-wind.y, wind.x));
	float shiver = sin(TIME * 5.3 + at.x * 1.7 + at.z * 1.1) * 0.5 + sin(TIME * 8.9 + at.z * 2.9 - at.x * 0.8) * 0.3;
	vec2 d = (wind.xy * (1.0 + 0.22 * shiver) + vec2(-wind.y, wind.x) * 0.2 * sin(TIME * 2.1 + side)) * g * 1.45 * reach;
	return vec3(d.x, -dot(d, d) * 0.4, d.y);
}

// 其他会动的东西。data 是 UV2（见 tools/pack.py 的“风”），at 是世界坐标，face 是世界法线，origin 是节点原点
vec3 bend_thing(vec2 data, vec3 at, vec3 face, vec3 origin) {
	float kind = floor(data.x), rest = data.x - kind;
	if (kind < 1.5) { // 吊着的牌子和灯笼：整块摆，离支点越远越多
		float g = 0.06 + gust_at(at.xz - vec2(0.0, fract(rest * 7.0)));
		float ph = rest * 41.0;
		float swing = 0.10 * min(g, 1.4) + 0.09 * min(g, 1.2) * sin(TIME * 2.6 + ph) + 0.03 * g * sin(TIME * 5.9 + ph * 2.0);
		vec2 d = (wind.xy * swing + vec2(-wind.y, wind.x) * 0.05 * min(g, 1.2) * sin(TIME * 1.9 + ph * 1.7)) * data.y;
		return vec3(d.x, dot(d, d) / max(2.0 * data.y, 0.1), d.y);
	}
	if (kind < 2.5) { // 电线
		float g = gust_at(at.xz), ph = rest * 6.6;
		float swing = g * (0.55 + 0.4 * sin(TIME * 1.9 + ph)) + 0.10 * g * sin(TIME * 7.1 + ph * 3.0);
		return vec3(wind.x, 0.35 * swing, wind.y) * swing * data.y;
	}
	if (kind < 3.5) { // 旗：杆边和顶边不动，外下角最自由
		float u = rest / 0.9, v = data.y;
		float g = 0.10 + gust_at(origin.xz);
		float loose = u * (0.18 + 0.82 * v), ph = origin.z * 1.7 + origin.x;
		float wave = sin(u * 5.5 + v * 2.6 - TIME * 5.5 + ph) + 0.45 * sin(u * 9.5 - v * 3.1 - TIME * 11.3 + ph * 2.1);
		float with_wind = dot(face.xz, wind.xy);
		float away = (with_wind >= 0.0 ? 1.0 : -1.0) * min(0.40 * g * (0.35 + abs(with_wind)), 0.34) * loose + min(0.03 + 0.07 * g, 0.12) * wave * loose;
		return face * away + vec3(0.0, 0.8 * away * away * (0.4 + v), 0.0);
	}
	if (kind < 5.5) { // 暖帘和晾着的衣服
		float g = 0.08 + gust_at(at.xz), drop = min(data.y, 0.9), ph = rest * 30.0;
		float swing = 0.16 * min(g, 1.3) * (0.7 + 0.45 * sin(TIME * 2.1 + ph + at.x * 0.9)) + 0.06 * min(g, 1.0) * sin(TIME * 4.3 + ph * 1.7 + at.x * 3.1 + at.z * 2.3 - drop * 5.0);
		return vec3(wind.x, 0.3 * swing, wind.y) * swing * drop;
	}
	return kind > 6.5 ? bend_plant(at, data.y) : vec3(0.0);
}
