// 雪花和花瓣：慢慢飘，左右晃。petal 为真时画花瓣，会翻身。
shader_type spatial;
#include "res://shaders/fall.gdshaderinc"
uniform bool petal = false;
varying float k;
varying float shade;
varying float soft;
varying vec3 lamp;

void vertex() {
	vec4 seed = seed4(INSTANCE_ID + (petal ? 90000 : 70000));
	vec3 span = petal ? vec3(34.0, 11.0, 34.0) : vec3(28.0, 14.0, 28.0), eye = CAMERA_POSITION_WORLD;
	vec3 d = seed.xyz * span;
	float slow = 0.7 + 0.6 * seed.w;
	d.y -= path.z * slow;
	d.xz += path.xy * (0.75 + 0.5 * seed.x);
	vec2 sway = vec2(sin(TIME * (0.9 + seed.y) + seed.z * 40.0), cos(TIME * (0.7 + seed.x) + seed.w * 40.0));
	d.xz += sway * (petal ? 0.35 : 0.16);
	vec3 at = wrap_box(d, eye + vec3(0.0, petal ? 1.5 : 0.0, 0.0), span);
	float far = length(at - eye), top = cover_at(at.xz);
	// 花瓣只从附近的树冠下来，稀稀落落；雪花随量变密
	k = smoothstep(0.35, 1.3, far) * (1.0 - smoothstep(span.x * 0.36, span.x * 0.5, far)) * step(seed.w * 0.98, petal ? amount : min(amount * 1.1, 1.0)) * step(top, at.y);
	float size = petal ? 0.022 * (0.75 + 0.5 * seed.x) : mix(0.007, 0.024, seed.x * seed.x * seed.x) * mix(1.0, 1.2, amount);
	vec4 v = VIEW_MATRIX * vec4(at, 1.0);
	float pixel = -v.z * 1.4 / (abs(PROJECTION_MATRIX[1][1]) * VIEWPORT_SIZE.y);
	k *= min(1.0, size / pixel * 1.3);
	size = max(size, pixel);
	soft = clamp(size / pixel / 6.0, 0.0, 1.0) * (1.0 - smoothstep(0.4, 2.2, far));
	lamp = glow_at(at).rgb * day_lamp.z;
	vec2 c = VERTEX.xy * 2.0 * size;
	shade = 1.0;
	if (petal) {
		float turn = TIME * (1.6 + 2.2 * seed.y) + seed.z * 40.0, spin = TIME * (0.8 + seed.w) + seed.x * 40.0;
		c = vec2(c.x * (0.35 + 0.65 * abs(cos(turn))), c.y * (0.6 + 0.4 * abs(sin(turn * 0.7))));
		c = mat2(vec2(cos(spin), sin(spin)), vec2(-sin(spin), cos(spin))) * c;
		shade = 0.82 + 0.18 * cos(turn);
	} else {
		// 风大时拉长一点
		vec2 along = (VIEW_MATRIX * vec4(wind.x, 0.0, wind.y, 0.0)).xy;
		c += along * dot(c, along) * min(gust_at(at.xz), 1.3) * 2.2;
	}
	v.xy += c;
	POSITION = k > 0.01 && v.z < -0.2 ? PROJECTION_MATRIX * v : GONE;
}

void fragment() {
	vec2 q = UV * 2.0 - 1.0;
	float a;
	if (petal) {
		float wide = 0.62 * sqrt(max(1.0 - q.y * q.y, 0.0)) * (1.0 - 0.35 * q.y);
		a = smoothstep(0.12, 0.0, abs(q.x) - wide) * (1.0 - smoothstep(0.0, 0.1, -q.y - 0.72 - abs(q.x) * 0.9));
		ALBEDO = mix(vec3(0.95, 0.62, 0.72), vec3(1.0, 0.86, 0.90), smoothstep(0.6, -0.8, q.y)) * shade * (dot(day_air.rgb, vec3(0.35, 0.55, 0.1)) * 1.15 + 0.04);
	} else {
		float r = length(q);
		a = mix(smoothstep(1.0, 0.45, r), 0.55 * smoothstep(1.0, 0.0, r), soft);
		ALBEDO = sky_weather.rgb * 1.7 + vec3(0.08) + lamp * 1.3;
	}
	ALPHA = a * min(k, 1.0) * (petal ? 1.0 : 0.92);
}
