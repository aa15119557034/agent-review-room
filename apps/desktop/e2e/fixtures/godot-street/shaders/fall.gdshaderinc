// 从天上往下掉的东西共用：一盒子实例跟着镜头走，走出盒子就从对面补进来；头顶有遮挡的位置不画。
// 实例没有数据，位置全从 INSTANCE_ID 算，开始下雨时不用新建任何东西。
render_mode unshaded, cull_disabled, depth_draw_never, shadows_disabled, fog_disabled;
#include "res://shaders/common.gdshaderinc"
#include "res://shaders/wind.gdshaderinc"
uniform vec3 path;     // 被风带走的 x、z 和落下的米数，scripts/weather.gd 每帧累加
uniform float amount = 0.0;

vec4 seed4(int id) {
	uvec4 v = uvec4(uint(id)) * uvec4(1597334673u, 3812015801u, 2798796415u, 1979697957u) + uvec4(911u, 417u, 77u, 5u);
	v ^= v >> 15u;
	v *= 2246822519u;
	v ^= v >> 13u;
	return vec4(v & uvec4(0xffffffu)) / 16777216.0;
}

vec3 wrap_box(vec3 p, vec3 centre, vec3 span) {
	return mod(p - centre + 0.5 * span, span) - 0.5 * span + centre;
}
const vec4 GONE = vec4(2.0, 2.0, 2.0, 1.0);
