// 水面。池塘：清浅、有折射、越深越绿，倒影先在屏幕上找，找不到用反射探头；海：几层慢慢走的浪。
// 溪流和瀑布用同一个着色器，只是颜色不同。
shader_type spatial;
render_mode cull_disabled, depth_draw_always;
#include "res://shaders/common.gdshaderinc"
uniform vec3 deep : source_color = vec3(0.07, 0.30, 0.30);
uniform vec3 shallow : source_color = vec3(0.62, 0.80, 0.72);
uniform float clarity = 0.8;    // 看得见多深（米）
uniform float ripple = 1.0;
uniform bool is_sea = false;
uniform sampler2D screen_tex : hint_screen_texture, filter_linear, repeat_disable;
uniform sampler2D depth_tex : hint_depth_texture, filter_nearest, repeat_disable;
varying vec3 world_position;

void vertex() {
	world_position = (MODEL_MATRIX * vec4(VERTEX, 1.0)).xyz;
}

// 有方向的正弦波加起来，只取坡度；波长和走的快慢按重力波的关系
vec2 waves(vec2 p, float scale, float footprint) {
	vec2 s = vec2(0.0);
	vec4 w[5] = vec4[5](vec4(0.92, 0.39, 5.1, 0.012), vec4(-0.55, 0.83, 8.3, 0.008), vec4(0.21, -0.98, 13.7, 0.0045), vec4(-0.87, -0.49, 21.0, 0.0025), vec4(0.70, -0.71, 3.1, 0.014));
	vec2 warp = vec2(soft_noise(p * 0.9 * scale + TIME * 0.05), soft_noise(p * 0.9 * scale + 40.0 - TIME * 0.04)) * 0.9 / scale;
	for (int i = 0; i < 5; i++) {
		float k = w[i].z * scale;
		s += w[i].xy * (w[i].w * w[i].z * cos(dot(w[i].xy, p + warp) * k + TIME * sqrt(9.8 * k) * 0.45)) * (1.0 - smoothstep(0.6, 2.5, k * footprint));
	}
	return s;
}

// 池底的光网
float caustic(vec2 p) {
	float t = TIME * 0.35, a = 0.0;
	for (int i = 0; i < 3; i++) {
		p += vec2(sin(p.y * 1.7 + t * 1.3), cos(p.x * 1.6 - t)) * 0.45;
		p = mat2(vec2(0.8, 0.6), vec2(-0.6, 0.8)) * p * 1.25;
		a += 1.0 - abs(sin(p.x + t) + sin(p.y - t * 0.7)) * 0.5;
	}
	return pow(a / 3.0, 5.0);
}

// 沿反射方向在屏幕上找倒影：粗走 24 步，碰到后对半细分 5 次，起点错开半步，不会出一圈圈的纹
vec4 mirror(vec3 from, vec3 dir, float jitter, mat4 proj, mat4 inv) {
	float size = 0.18, t = 0.03 + size * (0.3 + 0.4 * jitter), last = 0.0;
	for (int i = 0; i < 24; i++) {
		vec3 q = from + dir * t;
		vec4 c = proj * vec4(q, 1.0);
		vec2 uv = c.xy / c.w * 0.5 + 0.5;
		if (c.w <= 0.0 || any(lessThan(uv, vec2(0.0))) || any(greaterThan(uv, vec2(1.0)))) break;
		vec4 v = inv * vec4(uv * 2.0 - 1.0, textureLod(depth_tex, uv, 0.0).r, 1.0);
		float behind = v.z / v.w - q.z;
		if (behind > 0.0 && behind < size * 2.0 + 0.25) {
			float lo = last, hi = t;
			for (int k = 0; k < 5; k++) {
				float mid = (lo + hi) * 0.5;
				q = from + dir * mid;
				c = proj * vec4(q, 1.0);
				uv = c.xy / c.w * 0.5 + 0.5;
				v = inv * vec4(uv * 2.0 - 1.0, textureLod(depth_tex, uv, 0.0).r, 1.0);
				if (v.z / v.w > q.z) hi = mid; else lo = mid;
			}
			vec2 edge = smoothstep(vec2(0.0), vec2(0.12), uv) * smoothstep(vec2(0.0), vec2(0.08), 1.0 - uv);
			return vec4(min(textureLod(screen_tex, uv, 0.0).rgb, vec3(4.0)), edge.x * edge.y);
		}
		last = t;
		t += size;
		size *= 1.17;
	}
	return vec4(0.0);
}

void fragment() {
	float footprint = length(fwidth(world_position.xz));
	vec2 s;
	float breeze = 0.2 + 1.3 * wind.z;
	if (is_sea) {
		s = (waves(world_position.xz, 0.05, footprint) * 1.6 + waves(world_position.xz + 90.0, 0.17, footprint) * 1.2 + waves(world_position.zx, 0.9, footprint)) * (0.6 + 0.8 * wind.z);
	} else {
		s = waves(world_position.xz, 1.0, footprint) * breeze * ripple;
		if (weather.z > 0.0) s += rain_rings(world_position.xz, weather.z, TIME, footprint) * 0.5;
	}
	vec3 wn = normalize(vec3(-s.x, 1.0, -s.y));
	vec3 n = normalize((VIEW_MATRIX * vec4(wn, 0.0)).xyz);
	float facing = clamp(dot(n, VIEW), 0.0, 1.0);
	float fres = 0.02 + 0.98 * pow(1.0 - facing, 5.0);
	vec3 day = day_air.rgb + sky_weather.rgb * 0.0;
	float bright = dot(day, vec3(0.3, 0.5, 0.2));
	if (is_sea) {
		float far = smoothstep(200.0, 5000.0, length(VERTEX));
		vec3 body = mix(vec3(0.02, 0.17, 0.27), vec3(0.05, 0.30, 0.42), clamp(0.5 + s.x * 2.0 + s.y, 0.0, 1.0)) * (0.25 + bright * 1.3);
		ALBEDO = vec3(0.0);
		EMISSION = mix(body, day, clamp(fres * 0.75, 0.0, 0.7) + far * 0.25);
		float crest = smoothstep(0.62, 0.95, soft_noise(world_position.xz * vec2(0.05, 0.12) + TIME * 0.12) * (0.6 + 0.6 * soft_noise(world_position.xz * 0.6 - TIME * 0.3)));
		EMISSION += crest * (0.25 + wind.z) * bright * 0.5 * (1.0 - smoothstep(60.0, 500.0, length(VERTEX)));
	} else {
		// 折射：越深偏得越多；偏到水面以上的东西就不偏
		vec4 v = INV_PROJECTION_MATRIX * vec4(SCREEN_UV * 2.0 - 1.0, textureLod(depth_tex, SCREEN_UV, 0.0).r, 1.0);
		float straight = max(VERTEX.z - v.z / v.w, 0.0);
		vec2 uv = SCREEN_UV + (n.xy - (VIEW_MATRIX * vec4(0.0, 1.0, 0.0, 0.0)).xy) * 0.14 * min(straight, 0.5) / max(-VERTEX.z * 0.35, 0.6);
		v = INV_PROJECTION_MATRIX * vec4(uv * 2.0 - 1.0, textureLod(depth_tex, uv, 0.0).r, 1.0);
		float thick = VERTEX.z - v.z / v.w;
		if (thick < 0.0) {
			uv = SCREEN_UV;
			thick = straight;
			v = INV_PROJECTION_MATRIX * vec4(uv * 2.0 - 1.0, textureLod(depth_tex, uv, 0.0).r, 1.0);
		}
		vec3 bed = (INV_VIEW_MATRIX * vec4(v.xyz / v.w, 1.0)).xyz;
		float down = max(world_position.y - bed.y, 0.0);
		vec3 below = textureLod(screen_tex, uv, 0.0).rgb;
		float net = caustic(bed.xz * 3.2) * smoothstep(0.02, 0.2, down) * (1.0 - sky_weather.w);
		below *= 1.0 + net * 0.9;
		float path = min(thick, down * 3.0);
		float murk = 1.0 - exp(-path / clarity);
		below = mix(below * mix(vec3(1.0), shallow, clamp(path * 1.4, 0.0, 1.0)), deep * (0.10 + bright * 0.75), murk * 0.8);
		float share = clamp(fres * 1.25 + 0.05, 0.0, 1.0);
		vec3 dir = reflect(-VIEW, n);
		vec4 seen = mirror(VERTEX, dir, fract(52.9829189 * fract(dot(FRAGCOORD.xy, vec2(0.06711056, 0.00583715)))), PROJECTION_MATRIX, INV_PROJECTION_MATRIX);
		// 找不到倒影的部分交给反射探头：当成金属，反照率就是反射的份额
		METALLIC = 1.0;
		ALBEDO = vec3(share * (1.0 - seen.a));
		EMISSION = below * (1.0 - share) + seen.rgb * share * seen.a;
		// 岸边一圈细细的浮沫和亮线
		float lap = soft_noise(world_position.xz * 5.0 + TIME * 0.25) * 0.6 + soft_noise(world_position.xz * 13.0 - TIME * 0.2) * 0.4;
		float foam = (1.0 - smoothstep(0.0, 0.05 + 0.05 * lap, down)) * smoothstep(0.35, 0.65, lap) * 0.45;
		EMISSION = mix(EMISSION, vec3(0.9, 0.95, 1.0) * (0.06 + bright * 0.75), foam);
		if (storm.x > 0.001) EMISSION += vec3(0.4, 0.5, 0.75) * storm.x * share;
	}
	NORMAL = n;
	ROUGHNESS = 0.03;
	SPECULAR = 0.0;
}

// 只要太阳的碎光点，近处的灯不在水面上打高光
void light() {
	if (LIGHT_IS_DIRECTIONAL) {
		float g = pow(clamp(dot(NORMAL, normalize(LIGHT + VIEW)), 0.0, 1.0), is_sea ? 260.0 : 900.0);
		SPECULAR_LIGHT += min(g, 1.0) * ATTENUATION * LIGHT_COLOR * 0.6;
	}
}
