#!/bin/bash
# 从 out-street 重新生成 assets/。贴图和网格要真的渲染器才能存，所以不能用 --headless。
# 用法：tools/build.sh [--only=tex,mat,static,props,moving,plants,trees,proxy,water,collision]
cd "$(dirname "$0")/.." || exit 1
G=${GODOT:-/home/user/godot-dl/Godot_v4.7.1-stable_linux.x86_64}
xvfb-run -a -s "-screen 0 640x480x24" $G --path . --rendering-driver vulkan --audio-driver Dummy --script res://tools/build.gd -- "$@" 2>&1 | grep --line-buffered -vE "^$|Vulkan API|Godot Engine|Leaked instance|utilities.cpp:56|^\[godot-cpu-note"
