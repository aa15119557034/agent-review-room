// 液态玻璃：全场只有这一块会采屏幕。圆角矩形内部磨砂、提饱和、盖一层底色；靠边一圈把里面的画面往边上折；
// 左上和右下一道高光细边；外面一圈投影。数值同网页版 kit/src/glass.js、style.css。
shader_type canvas_item;
render_mode unshaded;

uniform sampler2D screen : hint_screen_texture, filter_linear_mipmap, repeat_disable;
uniform vec2 area = vec2(100.0);   // 这个节点多大（像素），比玻璃大一圈好画投影
uniform vec4 glass = vec4(20.0, 20.0, 60.0, 60.0); // 玻璃在节点里的 x y 宽 高
uniform float radius = 30.0;
uniform float rim = 30.0;          // 弯曲边缘多宽
uniform float depth = 46.0;        // 最多折进来多远
uniform float sigma = 14.0;        // 磨砂模糊（像素）
uniform vec4 tint = vec4(0.96, 0.97, 0.99, 0.52);
uniform float dark = 0.0;
uniform float unit = 1.0;          // 界面尺寸系数

float box(vec2 p, vec2 half_size, float r) {
	vec2 q = abs(p) - half_size + r;
	return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r;
}

// 黄金角螺旋取样的高斯模糊，配合 mipmap，半径大也不花
vec3 blurred(vec2 uv, vec2 px, float s, float turn) {
	if (s < 0.6) {
		return textureLod(screen, uv, 0.0).rgb;
	}
	const int N = 32;
	float lod = max(0.0, log2(s * 2.2 / sqrt(float(N))));
	vec3 sum = vec3(0.0);
	float all = 0.0;
	for (int i = 0; i < N; i++) {
		float k = (float(i) + 0.5) / float(N);
		float r = sqrt(k) * 2.2 * s;
		float a = float(i) * 2.39996 + turn;
		float w = exp(-r * r / (2.0 * s * s));
		sum += textureLod(screen, uv + vec2(cos(a), sin(a)) * r * px, lod).rgb * w;
		all += w;
	}
	return sum / all;
}

void fragment() {
	vec2 half_size = glass.zw * 0.5;
	vec2 p = UV * area - glass.xy - half_size;
	float r = min(radius, min(half_size.x, half_size.y));
	float d = box(p, half_size, r);
	if (d > 0.5) {
		// 投影和外圈细线
		float soft = 1.0 - smoothstep(-22.0 * unit, 26.0 * unit, box(p - vec2(0.0, 10.0 * unit), half_size, r));
		float near = 1.0 - smoothstep(-4.0 * unit, 8.0 * unit, box(p - vec2(0.0, 2.0 * unit), half_size, r));
		float line = 1.0 - smoothstep(0.5, 1.5, d);
		float a = max(soft * 0.26 + near * 0.12, line * mix(0.24, 0.5, dark));
		COLOR = vec4(0.04, 0.08, 0.18, a);
	} else {
		// 向外的法线
		vec2 q = abs(p) - half_size + r;
		vec2 n = (q.x > 0.0 && q.y > 0.0) ? normalize(q) : (q.x > q.y ? vec2(1.0, 0.0) : vec2(0.0, 1.0));
		n *= sign(p);
		float inside = max(-d, 0.0);
		float slope = 1.0 - clamp(inside / rim, 0.0, 1.0);
		float bend = slope * slope * (1.6 - 0.6 * slope) * depth;
		vec2 px = SCREEN_PIXEL_SIZE;
		vec2 uv = SCREEN_UV - n * bend * px;
		// 边上那一圈清楚些，往里才磨砂
		float frost = smoothstep(0.0, rim * 0.9, inside);
		float turn = fract(sin(dot(floor(FRAGCOORD.xy), vec2(12.9898, 78.233))) * 43758.5453) * 0.9;
		vec3 c = blurred(uv, px, sigma * mix(0.1, 1.0, frost), turn);
		float grey = dot(c, vec3(0.2126, 0.7152, 0.0722));
		c = clamp(mix(vec3(grey), c, 1.7), 0.0, 1.0);
		c = mix(c, tint.rgb, tint.a * mix(0.45, 1.0, frost));
		// 内侧的一层柔光
		float glow = exp(-inside / (5.0 * unit));
		c = mix(c, vec3(1.0), glow * mix(0.18, 0.06, dark));
		// 高光细边：左上最亮，右下次之
		float edge = 1.0 - smoothstep(0.6 * unit, 2.4 * unit, inside);
		vec2 light = normalize(vec2(-0.6, -0.8));
		float lit = pow(max(dot(n, light), 0.0), 1.5) * 0.95 + pow(max(dot(n, -light), 0.0), 1.5) * 0.65 + 0.12;
		c = mix(c, vec3(1.0), clamp(edge * lit * mix(1.0, 0.6, dark), 0.0, 1.0));
		float cover = 1.0 - smoothstep(-0.5, 0.5, d);
		COLOR = vec4(mix(vec3(0.04, 0.08, 0.18), c, cover), mix(0.3, 1.0, cover));
	}
}
