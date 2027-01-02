// 手绘感的天空：渐变底色，加三层由半球堆成的积云。
shader_type sky;
uniform vec3 zenith;
uniform vec3 middle;
uniform vec3 horizon;
uniform vec3 halo;
uniform vec3 ground;
uniform vec3 cloud_lit;
uniform vec3 cloud_shade;
uniform vec3 cloud_bleed;
uniform vec3 cloud_warm = vec3(1.0);
uniform vec3 sun_dir = vec3(0.0, 1.0, 0.0);
uniform float cloud_amount = 1.0;
// 云塔整体抬高多少（弧度），傍晚云盖住大半边天
uniform float cloud_cover = 0.0;

vec2 hash22(vec2 p) {
	vec3 a = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973));
	a += dot(a, a.yzx + 33.33);
	return fract((a.xx + a.yz) * a.zy);
}

float value_noise(vec2 p) {
	vec2 i = floor(p), f = fract(p);
	f = f * f * (3.0 - 2.0 * f);
	return mix(mix(hash22(i).x, hash22(i + vec2(1, 0)).x, f.x),
			mix(hash22(i + vec2(0, 1)).x, hash22(i + vec2(1, 1)).x, f.x), f.y);
}

// 每格一个半球，取最高的那个：鼓面圆、交界是硬折痕，正是积云的样子
float puffs(vec2 p) {
	vec2 i = floor(p), f = fract(p);
	float top = 0.0;
	for (int y = -1; y <= 1; y++) {
		for (int x = -1; x <= 1; x++) {
			vec2 g = vec2(float(x), float(y));
			vec2 h = hash22(i + g);
			vec2 d = g + h * 0.8 + 0.1 - f;
			float r = 0.72 + 0.28 * h.y;
			top = max(top, sqrt(max(r * r - dot(d, d), 0.0)));
		}
	}
	return top;
}

float cloud_height(vec2 p, float seed, float scale, float base, int octaves) {
	float x = p.x * scale + seed * 17.3;
	// 沿地平线排开的云塔，高矮不一
	float tower = value_noise(vec2(x, seed)) * 0.7 + value_noise(vec2(x * 2.9, seed + 5.0)) * 0.3;
	float top = base + (tower - 0.52) * 1.35 / scale;
	float h = clamp((top - p.y) * scale * 2.6, -1.5, 0.75);
	vec2 q = p * scale * 2.2 + seed * 11.0;
	float amp = 0.62;
	for (int i = 0; i < octaves; i++) {
		h += (puffs(q) - 0.62) * amp;
		// 每层转一点角度，免得排成格子
		q = mat2(vec2(0.8, 0.6), vec2(-0.6, 0.8)) * q * 2.07 + 3.7;
		amp *= 0.52;
	}
	return h;
}

vec4 cloud_layer(vec2 p, vec2 sun2, float front, float seed, float scale, float base) {
	float h = cloud_height(p, seed, scale, base, 5);
	float a = smoothstep(0.0, 0.03, h);
	if (a <= 0.0) {
		return vec4(0.0);
	}
	// 大鼓包定受光面，小鼓包只打碎交界
	float e = 0.02 / scale, f = 0.004 / scale;
	float big = cloud_height(p, seed, scale, base, 2);
	vec2 gb = vec2(cloud_height(p + vec2(e, 0.0), seed, scale, base, 2) - big, cloud_height(p + vec2(0.0, e), seed, scale, base, 2) - big) / e;
	vec2 gf = vec2(cloud_height(p + vec2(f, 0.0), seed, scale, base, 5) - h, cloud_height(p + vec2(0.0, f), seed, scale, base, 5) - h) / f;
	vec3 sun3 = normalize(vec3(sun2, front));
	float l = dot(normalize(vec3(-gb / (scale * 1.5), 1.0)), sun3) * 0.62
			+ dot(normalize(vec3(-gf / (scale * 3.0), 1.0)), sun3) * 0.38;
	float lit = smoothstep(0.0, 0.85, l);
	// 鼓包之间的凹缝压暗，云面才有体积
	vec2 q = mat2(vec2(0.8, 0.6), vec2(-0.6, 0.8)) * (p * scale * 2.2 + seed * 11.0) * 2.07 + 3.7;
	lit *= mix(0.55, 1.0, smoothstep(0.25, 0.75, puffs(q))) * mix(0.7, 1.0, smoothstep(0.2, 0.7, puffs(p * scale * 2.2 + seed * 11.0)));
	// 云底和深凹处落在自己的影子里
	lit *= mix(0.35, 1.0, smoothstep(-0.1, 0.55 / scale, p.y - base * 0.2));
	vec3 col = mix(cloud_shade * 1.7, cloud_lit * cloud_warm, lit);
	col += cloud_bleed * (1.0 - abs(lit * 2.0 - 1.0));
	// 朝太阳的边缘镶一道亮边
	col += halo * 0.35 * (1.0 - smoothstep(0.0, 0.14, h)) * smoothstep(0.1, 0.6, l);
	return vec4(col, a);
}

void sky() {
	vec3 d = normalize(EYEDIR);
	float y = max(d.y, 0.0);
	vec3 col = mix(horizon, middle, smoothstep(0.0, 0.26, y));
	col = mix(col, zenith, smoothstep(0.22, 0.95, y));
	float s = max(dot(d, sun_dir), 0.0);
	col += halo * (0.25 * pow(s, 8.0) + 0.5 * pow(s, 60.0));
	if (cloud_amount > 0.0 && d.y > -0.05) {
		vec2 p = vec2(atan(d.x, -d.z), asin(clamp(d.y, -1.0, 1.0)));
		vec3 right = normalize(cross(d, vec3(0.0, 1.0, 0.0)));
		vec3 up = cross(right, d);
		vec2 sun2 = vec2(dot(sun_dir, right), dot(sun_dir, up));
		float front = 0.35 - dot(sun_dir, d) * 0.5;
		vec4 c = cloud_layer(p, sun2, front, 4.0, 1.3, 0.24 + cloud_cover);
		col = mix(col, mix(c.rgb, middle, 0.22), c.a * cloud_amount);
		c = cloud_layer(p, sun2, front, 9.0, 2.0, 0.13 + cloud_cover * 0.4);
		col = mix(col, mix(c.rgb, horizon, 0.10), c.a * cloud_amount);
		c = cloud_layer(p, sun2, front, 2.0, 3.6, 0.05);
		col = mix(col, mix(c.rgb, horizon, 0.25), c.a * cloud_amount);
	}
	col = mix(col, horizon * 0.8, smoothstep(0.0, -0.08, d.y));
	if (AT_CUBEMAP_PASS) {
		// 照到物体上的天光收掉一些蓝，地平线以下按暖灰地面算
		float g = dot(col, vec3(0.2126, 0.7152, 0.0722));
		col = mix(col, vec3(g) * vec3(1.05, 1.0, 1.02), 0.45);
		col = mix(col, ground, smoothstep(0.02, -0.15, d.y));
	}
	COLOR = col;
}
