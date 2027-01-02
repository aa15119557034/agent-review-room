// 锦鲤：八条实例，在顶点里算每条绕池子的路线和摆尾，不占处理器。贴图上下八条是八种花色。
shader_type spatial;
render_mode cull_disabled;
#include "res://shaders/common.gdshaderinc"
uniform sampler2D skins : source_color, filter_linear_mipmap;
uniform vec2 reach = vec2(3.6, 3.2);
varying vec3 world_position;

vec2 path(float i, float t) {
	float a = i * 2.4 + t * (0.055 + 0.012 * sin(i * 5.0)) * (mod(i, 3.0) < 1.0 ? -1.0 : 1.0);
	float r = 0.36 + 0.34 * fract(i * 0.618) + 0.07 * sin(a * 3.0 + i) + 0.04 * sin(t * 0.23 + i * 2.0);
	return vec2(cos(a), sin(a)) * reach * r;
}

void vertex() {
	float i = float(INSTANCE_ID), t = TIME + 145.8;
	vec2 at = path(i, t), way = normalize(path(i, t + 0.2) - at);
	float back = clamp(0.5 - VERTEX.x / 0.56, 0.0, 1.02);
	vec3 v = VERTEX;
	v.z += sin(t * 4.2 + i * 1.7 - back * 4.4) * 0.055 * back * back;
	v *= 0.8 + 0.45 * fract(i * 0.37);
	VERTEX = vec3(v.x * way.x - v.z * way.y + at.x, v.y + 0.02 * sin(t * 0.4 + i) - 0.03, v.x * way.y + v.z * way.x + at.y);
	NORMAL = vec3(NORMAL.x * way.x - NORMAL.z * way.y, NORMAL.y, NORMAL.x * way.y + NORMAL.z * way.x);
	UV = vec2(UV.x * 0.5, (i + clamp(UV.y, 0.02, 0.98)) / 8.0);
	world_position = (MODEL_MATRIX * vec4(VERTEX, 1.0)).xyz;
}

void fragment() {
	vec3 c = texture(skins, UV).rgb;
	vec4 glow = glow_at(world_position + vec3(0.0, 0.3, 0.0));
	ALBEDO = c;
	EMISSION = c * (day_fill.rgb + glow.rgb * day_lamp.z);
	ROUGHNESS = 1.0;
	SPECULAR = 0.0;
}
#include "res://shaders/toon_light.gdshaderinc"
