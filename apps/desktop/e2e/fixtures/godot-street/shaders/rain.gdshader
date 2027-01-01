// 雨丝。小雨又细又短，大雨长而密，跟着阵风斜扫。
shader_type spatial;
#include "res://shaders/fall.gdshaderinc"
varying float k;
varying vec3 lamp;

void vertex() {
	vec4 seed = seed4(INSTANCE_ID);
	float heavy = smoothstep(0.12, 0.85, amount);
	float speed = mix(3.6, 9.5, heavy) * (0.8 + 0.4 * seed.w);
	vec3 span = vec3(20.0, 12.0, 20.0), eye = CAMERA_POSITION_WORLD;
	vec3 d = seed.xyz * span;
	d.y -= path.z * (0.8 + 0.4 * seed.w);
	d.xz += path.xy * (0.8 + 0.2 * seed.w);
	vec3 at = wrap_box(d, eye, span);
	float gust = gust_at(at.xz);
	vec2 push = wind.xy * (gust + 0.35 * wind.z) * mix(3.0, 3.8, heavy);
	float far = length(at - eye);
	k = smoothstep(0.5, 2.0, far) * (1.0 - smoothstep(7.0, 10.0, far)) * (1.0 - smoothstep(4.6, 6.0, abs(at.y - eye.y)));
	float sheet = mix(1.0, 0.55 + 0.7 * soft_noise(at.xz * 0.23 + path.xy * 0.11), heavy) * (1.0 + 0.5 * gust * heavy);
	k *= step(seed.w, sheet * min(1.0, 0.35 + 0.75 * amount)) * step(cover_at(at.xz), at.y) * smoothstep(0.0, 0.05, amount);
	float stroke = speed * mix(0.045, 0.055, heavy) * (0.5 + 0.9 * seed.x * seed.x), wide = mix(0.0022, 0.0036, heavy) * (0.6 + 0.8 * seed.w);
	float blur = 1.0 - smoothstep(1.2, 3.2, far); // 贴着镜头的虚一点、宽一点、淡一点
	wide *= 1.0 + 0.3 * blur;
	k *= 1.0 - 0.7 * blur;
	vec4 v = VIEW_MATRIX * vec4(at, 1.0);
	float pixel = -v.z * 1.2 / (abs(PROJECTION_MATRIX[1][1]) * VIEWPORT_SIZE.y); // 不比一个像素细，但相应变淡
	k *= min(1.0, wide / pixel * 2.0);
	lamp = glow_at(at).rgb * day_lamp.z; // 灯旁边的雨丝被照亮
	wide = max(wide, pixel);
	vec2 along = (VIEW_MATRIX * vec4(normalize(vec3(push.x, -speed, push.y)), 0.0)).xy;
	float show = length(along);
	along = show > 0.01 ? along / show : vec2(0.0, 1.0);
	v.xy += along * VERTEX.y * stroke * max(show, 0.1) + vec2(along.y, -along.x) * VERTEX.x * wide * 2.0;
	POSITION = k > 0.004 && v.z < -0.3 ? PROJECTION_MATRIX * v : GONE;
}

void fragment() {
	vec2 q = UV * 2.0 - 1.0;
	ALBEDO = sky_weather.rgb * vec3(1.45, 1.55, 1.7) + vec3(0.03) + lamp * 2.2 + vec3(0.3, 0.35, 0.5) * storm.x;
	ALPHA = (1.0 - q.x * q.x) * smoothstep(1.0, 0.5, abs(q.y)) * min(k, 1.0) * (0.42 + 0.35 * min(dot(lamp, vec3(0.5)), 1.0));
}
