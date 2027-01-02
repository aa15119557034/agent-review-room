// 印刷招牌和远景画片：不受光，只按时刻乘一个颜色。
shader_type spatial;
render_mode unshaded, cull_disabled, fog_disabled;
uniform vec4 base_color : source_color = vec4(1.0);
uniform sampler2D albedo_map : source_color, filter_linear_mipmap_anisotropic, repeat_enable;
uniform bool has_albedo = false;
uniform vec3 uv_scale = vec3(1.0);
uniform vec3 uv_offset = vec3(0.0);
uniform vec3 tint = vec3(1.0);
uniform bool cutout = false;
uniform bool card = false; // 远景画片：没拍到的地方是纯黑，挖掉

void fragment() {
	vec4 c = base_color * COLOR;
	if (has_albedo) {
		c *= texture(albedo_map, UV * uv_scale.xy + uv_offset.xy);
	}
	if (cutout && c.a < 0.5) {
		discard;
	}
	if (card && max(c.r, max(c.g, c.b)) < 0.004) {
		discard;
	}
	ALBEDO = c.rgb * tint;
}
