// 街道零件（kits）用：普通贴图加顶点色，顶点色里烘了明暗。
shader_type spatial;
render_mode cull_back;
#include "res://shaders/common.gdshaderinc"
uniform vec4 base_color : source_color = vec4(1.0);
uniform sampler2D albedo_map : source_color, filter_linear_mipmap_anisotropic, hint_default_white;
uniform sampler2D orm_map : filter_linear_mipmap, hint_default_white; // G 粗糙，B 金属
uniform sampler2D emission_map : source_color, filter_linear_mipmap, hint_default_white;
uniform float roughness_value = 0.6;
uniform float metallic_value = 0.0;
uniform vec3 emission_color : source_color = vec3(0.0);
varying vec3 world_position;

void vertex() {
	world_position = (MODEL_MATRIX * vec4(VERTEX, 1.0)).xyz;
}

void fragment() {
	vec4 c = base_color * COLOR * texture(albedo_map, UV);
	c.rgb = clean_white(c.rgb);
	vec3 wn = normalize((INV_VIEW_MATRIX * vec4(NORMAL, 0.0)).xyz);
	vec4 glow = glow_at(world_position + wn * 0.4);
	float open = weather.x + weather.y > 0.001 ? open_sky(world_position + wn * 0.12) : 0.0;
	float damp = weather.x * (1.0 - weather.y) * open;
	c.rgb *= 1.0 - 0.15 * damp;
	float lie = open * smoothstep(0.4, 0.75, wn.y) * smoothstep(0.0, 0.4, weather.y);
	c.rgb = mix(c.rgb, vec3(0.70, 0.74, 0.81), lie);
	ALBEDO = c.rgb;
	EMISSION = emission_color * texture(emission_map, UV).rgb * day_lamp.x + c.rgb * (day_fill.rgb + glow.rgb * day_lamp.z);
	AO = mix(1.0, glow.a, sky_cover);
	vec3 orm = texture(orm_map, UV).rgb;
	ROUGHNESS = min(roughness_value * orm.g, 0.95);
	ROUGHNESS = mix(mix(ROUGHNESS, 0.2, damp * 0.7), 0.95, lie);
	METALLIC = metallic_value * orm.b * 0.5;
	SPECULAR = 0.35;
	EMISSION += c.rgb * vec3(0.55, 0.65, 0.95) * storm.x * glow.a * 0.6;
}
#include "res://shaders/toon_light.gdshaderinc"
