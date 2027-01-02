// 新樱花（PETAL）和常绿树的叶片卡。模型自己带往外的法线和烘好的明暗，着色器只管颜色、透光、风和阴影。
#include "res://shaders/common.gdshaderinc"
#include "res://shaders/wind.gdshaderinc"
#define CROWN
const vec3 PETAL_WARM = vec3(1.04, 0.98, 0.93); // 和 toon_body 一样：天光里的蓝收掉一点，阴面才是粉的
uniform sampler2D leaf_map : source_color, filter_linear_mipmap_anisotropic, repeat_enable;
instance uniform vec4 handover = vec4(0.0); // xyz 树冠中心（模型坐标），w 远近两档在几米处交接，近的为正、远的为负，0 是不交接
varying vec3 world_position;

void vertex() {
	if (handover.w != 0.0) { // UV2.x 是每片的随机数：交接的 5 米里近的一片片收起来，远的一片片长出来
		float gone = clamp((distance((MODEL_MATRIX * vec4(handover.xyz, 1.0)).xyz, CAMERA_POSITION_WORLD) - abs(handover.w)) / 5.0 + 0.5, 0.0, 1.0);
		if (handover.w > 0.0 ? UV2.x < gone : UV2.x >= gone) VERTEX = vec3(0.0);
	}
	world_position = (MODEL_MATRIX * vec4(VERTEX, 1.0)).xyz;
	if (wind.z > 0.0 && UV2.y > 0.0) {
		vec3 push = bend_plant(world_position, UV2.y);
		VERTEX += push; // 树的节点只有平移
		world_position += push;
	}
}

void fragment() {
	vec4 t = texture(leaf_map, UV);
#ifdef SEGMENT
	const float cut = 0.4; // 叶形是实边，按一半裁
	if (UV.y > 0.2 || UV.x < 0.37) t.a = 1.0; // 图集里只有这一条是镂空的叶片，暗芯一律不裁
#else
	const float cut = 0.08;
#endif
	if (t.a < cut) discard; // 和下面的 ALPHA_SCISSOR_THRESHOLD 一样，早点丢掉，卡片空白处不用算后面那些
	vec3 n = FRONT_FACING ? NORMAL : -NORMAL; // 引擎会把背面的法线翻过来，这里翻回去：正反面都朝冠外
	vec3 wn = normalize((INV_VIEW_MATRIX * vec4(n, 0.0)).xyz);
	float deep = clamp(1.0 - pow(COLOR.g, 2.2), 0.0, 1.0); // 0 外层，约 0.65 冠心
	vec3 c = t.rgb;
#ifdef SEGMENT
	c *= 1.0 + 1.5 * (1.0 - smoothstep(0.02, 0.16, c.g)); // 叶缝和暗芯提亮，别是一团黑绿
	c = mix(c, vec3(0.20, 0.34, 0.11), 0.2);
	vec2 side = vec2(world_position.x + world_position.z, world_position.y * 1.3);
	float tuft = soft_noise(side * 4.5) * 0.6 + soft_noise(side * 13.0) * 0.4; // 一丛一丛的新叶老叶，远看才不是一面平墙
	c *= mix(vec3(0.72, 0.84, 0.95), vec3(1.75, 1.6, 1.2), smoothstep(0.25, 0.75, tuft));
#endif
#ifdef PETAL
	c *= mix(vec3(1.0), vec3(0.80, 0.52, 0.62), deep * 1.25); // 冠心往玫粉走，不灰不褐
	c *= mix(vec3(0.95, 0.80, 0.86), vec3(1.0), smoothstep(-0.7, 0.5, wn.y));
	c *= PETAL_WARM * vec3(0.90, 0.80, 0.83); // 向阳面留住淡粉，不冲成白
#else
#ifdef SEGMENT
	wn.y = wn.y * 0.6 + 0.25; // 修剪过的平面：明暗跟着整面走，单片叶子别太跳
#endif
	c *= mix(vec3(0.62, 0.80, 0.92), vec3(1.22, 1.16, 0.92), smoothstep(-0.35, 0.75, wn.y)) * mix(1.0, 0.55, deep); // 顶上黄绿，底下蓝绿
#endif
	float sky_open = weather.x + weather.y > 0.001 ? open_sky(world_position + wn * 0.12) : 0.0;
	c *= 1.0 - 0.2 * weather.x * (1.0 - weather.y) * sky_open;
	float lie = smoothstep(-0.05, 0.5, wn.y + (soft_noise(world_position.xz * 7.0) - 0.5) * 0.9) * 0.9 * sky_open * smoothstep(0.0, 0.4, weather.y);
	c = mix(c, vec3(0.62, 0.665, 0.745), lie);
#ifdef PETAL
	if (IN_SHADOW_PASS && world_position.y > 2.6) {
		// 树影里漏下来的光斑：顺着光的方向打穿整个树冠的小洞
		vec2 across_sun = (mat3(VIEW_MATRIX) * world_position).xy;
		t.a *= step(soft_noise(across_sun * 1.9) * 0.62 + soft_noise(across_sun * 5.3 + 3.0) * 0.38, 0.52);
	}
#endif
	ALPHA = t.a;
	ALPHA_SCISSOR_THRESHOLD = cut;
	ALPHA_ANTIALIASING_EDGE = cut + 0.14; // 交给 MSAA 抹平花瓣边
	ALPHA_TEXTURE_COORDINATE = vec2(0.0); // 贴图的小图已经保过覆盖率，不要引擎再加粗
	vec4 glow = glow_at(world_position + wn * 0.4);
	ALBEDO = c;
	EMISSION = c * (day_fill.rgb + glow.rgb * day_lamp.z * 0.5);
#ifdef PETAL
	EMISSION += c * (day_fill.w * 4.4 + day_fill.rgb * 1.8);
	BACKLIGHT = c * 0.6;
#else
	EMISSION += c * day_fill.rgb * 1.2;
	BACKLIGHT = c * 0.35;
#endif
	if (storm.x > 0.001) EMISSION += c * vec3(0.55, 0.65, 0.95) * storm.x * (0.25 + 0.75 * max(wn.y, 0.0)) * glow.a;
	AO = mix(1.0, glow.a, sky_cover);
	SPECULAR = 0.2;
	ROUGHNESS = 1.0; // 1 留给植物，描边据此跳过
	NORMAL = n;
}

#include "res://shaders/toon_light.gdshaderinc"
