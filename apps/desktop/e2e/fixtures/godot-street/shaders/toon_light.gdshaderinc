// 卡通受光：三段明暗加一点高光。所有实体材质共用。
// 三段明暗，数值取自 three.js 版 toon.json
uniform float band_low = 0.16;
uniform float band_high = 0.40; // three.js 是 0.6，那样朝南的墙只有半亮
uniform float band_softness = 0.045;
uniform float band_mid_level = 0.5;
uniform float band_strength = 0.75;

void light() {
	float ndl = clamp(dot(NORMAL, LIGHT), 0.0, 1.0);
	float lit = ndl;
	float att = ATTENUATION;
#ifdef CROWN
	// 傍晚的树冠：高处的花就算在自己的影子里，也留一部分夕阳
	if (LIGHT_IS_DIRECTIONAL) att = mix(att, 1.0, day_air.w * smoothstep(3.5, 6.0, world_position.y));
#endif
	if (LIGHT_IS_DIRECTIONAL) {
		float w = max(fwidth(lit), band_softness);
		float banded = band_mid_level * smoothstep(band_low - w, band_low + w, lit)
				+ (1.0 - band_mid_level) * smoothstep(band_high - w, band_high + w, lit);
		lit = mix(lit, banded, band_strength);
	}
#ifdef CROWN
	// 花叶不分段：光绕过去一点，背光的一侧透出暖粉
	if (LIGHT_IS_DIRECTIONAL) {
		float round_lit = smoothstep(-0.35, 0.95, dot(NORMAL, LIGHT));
		lit = mix(round_lit, 0.5 * lit + 0.5 * round_lit, 0.25);
	}
#endif
	vec3 sunlight = LIGHT_COLOR;
#ifdef CROWN
	// 花瓣本来是粉的，再乘橙色夕阳会变成砖红：让花瓣上的光淡一点，是蜜桃色
	if (LIGHT_IS_DIRECTIONAL && ALBEDO.r > ALBEDO.g) {
		sunlight = mix(sunlight, dot(sunlight, vec3(0.35, 0.5, 0.15)) * vec3(1.25, 1.0, 0.85), 0.35 * smoothstep(0.2, 0.6, 1.0 - sunlight.b / max(sunlight.r, 1e-4)));
		sunlight *= 0.86 / PETAL_WARM;
	} else if (LIGHT_IS_DIRECTIONAL) { // 绿叶在橙光里别变成土黄
		sunlight = mix(sunlight, dot(sunlight, vec3(0.3, 0.6, 0.1)) * vec3(1.15, 1.15, 0.8), 0.45);
	}
#endif
	// 先分段再乘影子，影子边缘才不会被分段切成锯齿
	lit *= att;
	DIFFUSE_LIGHT += lit * sunlight / PI;
	if (LIGHT_IS_DIRECTIONAL) DIFFUSE_LIGHT += BACKLIGHT * clamp(-dot(NORMAL, LIGHT), 0.0, 1.0) * ATTENUATION * sunlight / PI;
	vec3 h = normalize(LIGHT + VIEW);
	float a = max(ROUGHNESS * ROUGHNESS, 0.01);
	float ndh = clamp(dot(NORMAL, h), 0.0, 1.0);
	float d = ndh * ndh * (a * a - 1.0) + 1.0;
	float spec = a * a / (PI * d * d) * 0.25;
	SPECULAR_LIGHT += min(spec, 8.0) * 0.04 * ndl * ATTENUATION * LIGHT_COLOR * SPECULAR_AMOUNT;
}
