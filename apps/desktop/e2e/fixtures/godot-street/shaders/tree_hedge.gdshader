// 绿篱的叶片卡和里面的暗芯，一段一个实例
shader_type spatial;
render_mode cull_disabled, alpha_to_coverage;
#define SEGMENT
#include "res://shaders/tree_body.gdshaderinc"
