// 只投影子的替身网格（tools/proxy.py）：不透明、没有贴图、布和草叶两面都投，引擎会用最省的那条影子管线。
shader_type spatial;
render_mode unshaded, cull_disabled;
