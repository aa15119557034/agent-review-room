// 屋檐滴水：小雨一滴滴，大雨连成串。实例变换的原点是滴水点，INSTANCE_CUSTOM.x 是落到多高，y 是第几滴。
shader_type spatial;
#include "res://shaders/fall.gdshaderinc"
varying float k;

void vertex() {
	vec3 from = MODEL_MATRIX[3].xyz;
	float run = max(amount, 0.16 * weather.x * (1.0 - weather.y)), seed = cell_hash(floor(from.xz * 8.0));
	float time = sqrt(max(from.y - INSTANCE_CUSTOM.x, 0.1) / 4.9);
	float rate = mix(0.35, 1.15, smoothstep(0.1, 0.9, run)) * (0.7 + 0.6 * seed);
	float t = fract(TIME * rate + seed * 9.0 + INSTANCE_CUSTOM.y * 0.27) / rate;
	vec3 at = from - vec3(0.0, 4.9 * t * t, 0.0);
	at.xz += wind.xy * gust_at(at.xz) * 0.45 * t * t;
	float pour = smoothstep(0.45, 0.9, amount) * step(seed, 0.4);
	float tall = clamp(9.8 * t * mix(0.02, 0.05, smoothstep(0.3, 1.0, amount)) * (1.0 + 1.4 * pour), 0.025, 0.6);
	vec4 v = VIEW_MATRIX * vec4(at, 1.0);
	float pixel = -v.z * 1.2 / (abs(PROJECTION_MATRIX[1][1]) * VIEWPORT_SIZE.y), wide = mix(0.004, 0.006, amount) * (1.0 + 0.6 * pour), far = -v.z;
	k = step(t, time) * step(seed * 0.8 + INSTANCE_CUSTOM.y * 0.2, run * 1.2 + 0.05) * smoothstep(0.02, 0.06, run) * smoothstep(1.6, 4.0, far) * (1.0 - smoothstep(18.0, 30.0, far)) * min(1.0, wide / pixel + 0.25);
	wide = max(wide, pixel);
	v.xy += vec2(VERTEX.x * wide * 2.0, VERTEX.y * tall);
	POSITION = k > 0.01 && v.z < -0.4 ? PROJECTION_MATRIX * v : GONE;
}

void fragment() {
	vec2 q = UV * 2.0 - 1.0;
	ALBEDO = sky_weather.rgb * 1.8 + vec3(0.03);
	ALPHA = (1.0 - q.x * q.x) * smoothstep(1.0, 0.3, abs(q.y)) * min(k, 1.0) * 0.7;
}
