// 住宅夜里亮着的窗：贴在原来的窗前 1 厘米，把暗室贴图提亮加上去。白天 scripts/trees.gd 整个藏掉。
shader_type spatial;
render_mode unshaded, blend_add, depth_draw_never, shadows_disabled;
uniform sampler2D room_map : source_color, filter_linear_mipmap_anisotropic, repeat_disable;
uniform float on = 0.0;

void fragment() {
	vec3 room = texture(room_map, UV).rgb;
	ALBEDO = (room * 0.85 + 0.2) * pow(COLOR.rgb, vec3(2.2)) * on;
	FOG = vec4(0.0);
}
