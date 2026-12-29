// 岛上的远山。导出的地形贴图只剩一层雾色，不能用；颜色在这里按高度和坡度算：草坡、灰蓝岩石、雪顶。
// 空气感也自己算，全局雾会把雪和山影一起冲白。
shader_type spatial;
render_mode cull_back, fog_disabled;
#include "res://shaders/common.gdshaderinc"
uniform vec3 grass : source_color = vec3(0.30, 0.42, 0.33);
uniform vec3 rock : source_color = vec3(0.22, 0.29, 0.42);
uniform vec3 snow : source_color = vec3(0.80, 0.86, 0.95);
uniform float snow_line = 130.0;
uniform vec2 summit = vec2(642.0, -885.0);
uniform float air_amount = 0.32;
varying vec3 world_position;
varying vec3 world_normal;

void vertex() {
	world_position = (MODEL_MATRIX * vec4(VERTEX, 1.0)).xyz;
	world_normal = normalize((MODEL_MATRIX * vec4(NORMAL, 0.0)).xyz);
}

float h2(vec2 p) {
	vec3 a = fract(vec3(p.xyx) * 0.1031);
	a += dot(a, a.yzx + 33.33);
	return fract((a.x + a.y) * a.z);
}

float noise(vec2 p) {
	vec2 i = floor(p), f = fract(p);
	f = f * f * (3.0 - 2.0 * f);
	return mix(mix(h2(i), h2(i + vec2(1, 0)), f.x), mix(h2(i + vec2(0, 1)), h2(i + vec2(1, 1)), f.x), f.y);
}

void fragment() {
	vec2 p = world_position.xz;
	float n = noise(p / 90.0) * 0.5 + noise(p / 31.0) * 0.3 + noise(p / 11.0) * 0.2 - 0.5;
	float steep = 1.0 - world_normal.y;
	float up = world_position.y + n * 90.0;
	// 从山顶放射下来的沟，越往下分得越细
	vec2 out_dir = p - summit;
	float r = length(out_dir);
	float ang = atan(out_dir.y, out_dir.x) + (noise(p / 120.0) - 0.5) * 0.35;
	float gully = noise(vec2(ang * 9.0 + 40.0, r / 260.0)) * 0.55 + noise(vec2(ang * 23.0 + 90.0, r / 130.0)) * 0.3 + noise(p / 28.0) * 0.15;
	vec3 c = mix(grass, rock, smoothstep(40.0, 130.0, up + steep * 120.0));
	// 雪停在缓坡上，沟和陡坎露出岩石；越高盖得越满
	float cover = smoothstep(-20.0, 25.0, up - snow_line - steep * 200.0 - smoothstep(0.46, 0.62, gully) * 190.0 + smoothstep(300.0, 460.0, world_position.y) * 60.0);
	c = mix(c, snow, cover);
	float dist = length(world_position - CAMERA_POSITION_WORLD);
	float air = air_amount * smoothstep(60.0, 1100.0, dist) * mix(1.25, 0.8, smoothstep(0.0, 260.0, world_position.y));
	ALBEDO = c * (1.0 - air);
	EMISSION = day_air.rgb * air + c * day_fill.rgb * (1.0 - air) * 1.5;
	ROUGHNESS = 1.0; // 不描边
	SPECULAR = 0.0;
}
#include "res://shaders/toon_light.gdshaderinc"
