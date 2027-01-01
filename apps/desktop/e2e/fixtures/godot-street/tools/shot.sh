#!/bin/bash
# 用法：street-shot.sh [--view=.. --hour=.. --frames=.. --size=.. --out=绝对路径 ...]
G=/home/user/godot-dl/Godot_v4.7.1-stable_linux.x86_64
xvfb-run -a -s "-screen 0 1920x1080x24" timeout ${T:-570} $G --path /home/user/godot-corner/godot-street --rendering-driver vulkan --audio-driver Dummy $GODOT_ARGS -- "$@" 2>&1 | grep --line-buffered -vE "^$|Vulkan API|Godot Engine|Leaked instance|utilities.cpp:56|^\[godot-cpu-note"
