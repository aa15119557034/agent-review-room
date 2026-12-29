// 把云画进一张全景图（横向方位角一圈，纵向高度角 -0.05 到 1.35 弧度），换钟点时才重画。
shader_type canvas_item;
render_mode unshaded, blend_disabled;
#include "res://shaders/clouds.gdshaderinc"

uniform vec2 strip = vec2(0.0, 1.0); // 这一次画图上哪一段：起点、宽度

vec4 over(vec4 a, vec4 b) { // b 盖在 a 上，颜色已乘透明度
	return vec4(a.rgb * (1.0 - b.a) + b.rgb * b.a, a.a * (1.0 - b.a) + b.a);
}

vec4 clouds(vec2 p, vec3 d) {
	vec3 right = normalize(cross(d, vec3(0.0, 1.0, 0.0)));
	vec3 up = cross(right, d);
	vec2 sun2 = vec2(dot(sun_dir, right), dot(sun_dir, up));
	float front = 0.35 - dot(sun_dir, d) * 0.5;
	vec4 col = vec4(0.0);
	vec4 c = cloud_layer(p, sun2, front, 4.0, 1.3, 0.24 + cloud_cover);
	col = over(col, vec4(mix(c.rgb, middle, 0.22), c.a));
	c = cloud_layer(p, sun2, front, 9.0, 2.0, 0.13 + cloud_cover * 0.4);
	col = over(col, vec4(mix(c.rgb, horizon, 0.10), c.a));
	c = cloud_layer(p, sun2, front, 2.0, 3.6, 0.05);
	return over(col, vec4(mix(c.rgb, horizon, 0.25), c.a));
}

void fragment() {
	float az = (strip.x + UV.x * strip.y - 0.5) * TAU, el = mix(1.35, -0.05, UV.y);
	vec3 d = vec3(sin(az) * cos(el), sin(el), -cos(az) * cos(el));
	vec4 c = clouds(vec2(az, el), d);
	// 图的左右边接上：靠近接缝的一段和另一头的云混在一起
	float seam = smoothstep(2.5, PI, az);
	if (seam > 0.0) {
		c = mix(c, clouds(vec2(az - TAU, el), d), seam);
	}
	COLOR = c;
}
