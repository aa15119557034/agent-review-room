#!/bin/bash
# shot.sh view hour preset outname [camera json name from scene.json]
cd "$(dirname "$0")"; ./q.sh -e "return JSON.stringify(window.__shot('$1',$2,'$3'))" | tr -d '\n'; curl -s -d "three-$4.png" 127.0.0.1:8799/shot >/dev/null; echo " $4 $(date +%T)"
