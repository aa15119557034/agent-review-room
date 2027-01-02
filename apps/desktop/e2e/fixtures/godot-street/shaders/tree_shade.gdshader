// 只给影子用的树（tools/proxy.py 摆的替身）：一团团封闭的花叶加枝干，看得见的花叶自己不投影。
// 花叶团按顺着光的方向打洞，洞穿过整个树冠，落在地上是一片片碎叶影。CUSTOM0.x 是满风时能摆的米数，负的是枝干，不打洞。
shader_type spatial;
render_mode unshaded, cull_disabled;
#include "res://shaders/common.gdshaderinc"
#include "res://shaders/wind.gdshaderinc"
uniform float gaps = 0.50; // 噪声高过它的地方漏光；越小洞越多
varying vec3 crown; // xy 顺着光看的位置，z 是不是花叶

void vertex() {
	vec3 at = (MODEL_MATRIX * vec4(VERTEX, 1.0)).xyz;
	crown = vec3((mat3(VIEW_MATRIX) * at).xy, CUSTOM0.x < 0.0 ? 0.0 : 1.0);
	if (wind.z > 0.0) VERTEX += bend_plant(at, abs(CUSTOM0.x));
}

void fragment() {
	// 先把坐标搅一搅，边才是叶子那样碎的，不是圆斑
	vec2 p = crown.xy + (vec2(soft_noise(crown.xy * 9.0), soft_noise(crown.xy * 9.0 + 40.0)) - 0.5) * 0.28;
	float n = soft_noise(p * 1.9) * 0.34 + soft_noise(p * 4.3 + 3.0) * 0.42 + soft_noise(p * 11.0 + 9.0) * 0.24;
	if (crown.z > 0.5 && n > gaps) discard;
}
