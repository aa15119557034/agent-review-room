// 只给影子用的树冠：不透明的小方片，没有贴图、没有逐像素计算。看得见的花叶自己不投影（tools/build.gd 的 _tree_caster）。
// CUSTOM0：xyz 是这一片的中心（模型坐标），w 是满风时能摆的米数；负的是枝干，不打洞。
shader_type spatial;
render_mode unshaded, cull_disabled;
#include "res://shaders/common.gdshaderinc"
#include "res://shaders/wind.gdshaderinc"
uniform float gaps = 0.515; // 噪声高过它的整片收起来，漏下光斑；越小洞越多

void vertex() {
	vec3 at = (MODEL_MATRIX * vec4(CUSTOM0.xyz, 1.0)).xyz;
	if (CUSTOM0.w >= 0.0 && at.y > 2.6) {
		// 顺着光的方向打穿整个树冠，和画面里树影的光斑同一张图
		vec2 across_sun = (mat3(VIEW_MATRIX) * at).xy;
		if (soft_noise(across_sun * 1.9) * 0.62 + soft_noise(across_sun * 5.3 + 3.0) * 0.38 > gaps) VERTEX = CUSTOM0.xyz;
	}
	if (wind.z > 0.0) VERTEX += bend_plant(at, abs(CUSTOM0.w));
}
