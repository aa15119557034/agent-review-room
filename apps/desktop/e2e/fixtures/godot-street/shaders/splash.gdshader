// 地上、屋顶上的水花：一圈小皇冠加几粒溅起来的水珠。落点从遮挡图取高度。
shader_type spatial;
#include "res://shaders/fall.gdshaderinc"
varying float age;
varying float k;
varying float pick;
varying vec3 lamp;

void vertex() {
	vec4 seed = seed4(INSTANCE_ID + 50000);
	float life = TIME * (2.3 + 1.1 * seed.z) + seed.w * 7.0, turn = floor(life);
	age = life - turn;
	pick = fract(seed.x * 17.0 + turn * 0.618);
	vec3 eye = CAMERA_POSITION_WORLD;
	vec2 span = vec2(22.0), d = fract(seed.xy + fract(turn * vec2(0.7549, 0.5698))) * span;
	vec2 xz = mod(d - eye.xz + 0.5 * span, span) - 0.5 * span + eye.xz;
	float h = cover_at(xz), far = length(xz - eye.xz);
	float edge = max(abs(cover_at(xz + vec2(0.15, 0.0)) - h), abs(cover_at(xz + vec2(0.0, 0.15)) - h));
	vec2 to_pond = xz - pond_box.xy;
	k = smoothstep(0.8, 2.0, far) * (1.0 - smoothstep(7.0, 11.0, far)) * step(edge, 0.06) * step(-50.0, h) * smoothstep(0.0, 0.05, amount) * step(seed.y, 0.25 + amount * 0.8);
	h = max(h, dot(to_pond, to_pond) < 12.0 ? pond_box.w : h);
	float size = mix(0.04, 0.10, smoothstep(0.15, 1.0, amount)) * (0.45 + 1.1 * pick * pick) * (0.55 + 0.45 * smoothstep(0.0, 0.3, age));
	lamp = glow_at(vec3(xz.x, h + 0.2, xz.y)).rgb * day_lamp.z;
	vec4 v = VIEW_MATRIX * vec4(xz.x, h + size * 0.52, xz.y, 1.0);
	v.xy += VERTEX.xy * vec2(size * 1.5, size);
	v.z += 0.03;
	POSITION = k > 0.01 && v.z < -0.4 ? PROJECTION_MATRIX * v : GONE;
}

void fragment() {
	vec2 at = vec2(UV.x * 2.0 - 1.0, 1.0 - UV.y);
	float a = 0.0;
	for (int i = 0; i < 5; i++) {
		float n = float(i) - 2.0, spread = n * 0.3 + 0.2 * sin(pick * 40.0 + n * 9.0);
		vec2 drop = vec2(spread * (0.3 + 1.1 * age), 0.06 + 2.6 * (0.75 + 0.25 * sin(pick * 70.0 + n * 5.0)) * age * (1.0 - age));
		a += smoothstep(0.09, 0.02, length((at - drop) * vec2(1.5, 1.0))) * 0.7 * step(0.35, fract(pick * 13.0 + n * 0.37));
	}
	float ring = length(vec2(at.x, (at.y - 0.06) * 4.0)) - 0.15 - 0.7 * age;
	a += smoothstep(0.12, 0.0, abs(ring)) * 0.35;
	ALBEDO = sky_weather.rgb * 1.5 + vec3(0.02) + lamp * 1.5 + vec3(0.3, 0.35, 0.5) * storm.x;
	ALPHA = min(a, 1.0) * k * (1.0 - age * age) * 0.55;
}
