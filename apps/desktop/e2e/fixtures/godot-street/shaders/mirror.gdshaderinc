// 屏幕倒影，池塘和雨里的路面共用。需要 screen_tex、depth_tex 两个屏幕贴图
// 沿反射方向在屏幕上找倒影：粗走 24 步，碰到后对半细分 5 次，起点错开半步，不会出一圈圈的纹
// 返回 xy 屏幕位置、z 靠边淡出；没碰到时 z 是 0
vec3 mirror_hit(vec3 from, vec3 dir, float jitter, mat4 proj, mat4 inv) {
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
			return vec3(uv, edge.x * edge.y);
		}
		last = t;
		t += size;
		size *= 1.17;
	}
	return vec3(0.0);
}

vec4 mirror(vec3 from, vec3 dir, float jitter, mat4 proj, mat4 inv) {
	vec3 h = mirror_hit(from, dir, jitter, proj, inv);
	return h.z > 0.0 ? vec4(min(textureLod(screen_tex, h.xy, 0.0).rgb, vec3(4.0)), h.z) : vec4(0.0);
}

