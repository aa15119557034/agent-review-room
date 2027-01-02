#!/bin/bash
# 调色常驻模式。开：tools/live.sh start  发命令：tools/live.sh run 脚本.gd（里面写 func run(main, live)）  关：tools/live.sh stop
D=/tmp/godot-live; mkdir -p $D; cd "$(dirname "$0")/.." || exit 1
case $1 in
start) rm -f $D/*; shift; T=${T:-20000} setsid nohup tools/shot.sh --view=art-a-street --live=$D "$@" > $D/log 2>&1 & 
  while [ ! -f $D/ready ]; do sleep 1; done; grep -iE "error|warn" $D/log | head -20; echo ready;;
run) rm -f $D/done; : > $D/log; cp "$2" $D/new && mv $D/new $D/cmd.gd
  while [ ! -f $D/done ]; do sleep 0.3; [ -z "$(pgrep -f live=$D)" ] && echo "进程没了" && break; done; cat $D/log;;
stop) pkill -f -- "--live=$D";;
esac
