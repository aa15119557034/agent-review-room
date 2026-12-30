// 远处的雨幕：套着镜头的两层圆筒，每一格一根细丝往下走。屋檐底下的不画，被房子挡住的看不见。
shader_type spatial;
#include "res://shaders/fall.gdshaderinc"
varying vec3 at;

void vertex() {
	vec3 eye = CAMERA_POSITION_WORLD;
	at = VERTEX + eye;
	POSITION = PROJECTION_MATRIX * VIEW_MATRIX * vec4(at, 1.0);
}

void fragment() {
	vec3 d = at - CAMERA_POSITION_WORLD;
	float reach = length(d.xz);
	vec2 q = vec2(atan(d.x, d.z) * reach, at.y);
	vec2 lean = wind.xy * wind.z * 0.55;
	q.x -= q.y * dot(lean, vec2(d.z, -d.x) / reach) * -1.0;
	float cell = 0.075 * sqrt(reach), col = floor(q.x / cell), h = cell_hash(vec2(col, reach));
	float y = (q.y + path.z * (0.85 + 0.3 * h)) / (1.3 + 1.1 * h) + h * 19.0;
	float j = cell_hash(vec2(col + reach * 31.0, floor(y)));
	float wide = max(0.075, fwidth(q.x / cell) * 0.7);
	float across = abs(fract(q.x / cell) - 0.25 - 0.5 * j), down = fract(y);
	float a = smoothstep(wide, 0.0, across) * smoothstep(0.0, 0.25, down) * smoothstep(0.7, 0.3, down) * step(0.45, j) * min(1.0, 0.09 / wide);
	a *= step(cover_at(at.xz), at.y) * (1.0 - smoothstep(0.45, 0.8, abs(d.y) / reach));
	ALBEDO = sky_weather.rgb * 1.8 + vec3(0.02) + vec3(0.3, 0.35, 0.5) * storm.x;
	ALPHA = a * smoothstep(0.1, 1.0, amount) * 0.75;
}
