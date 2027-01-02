#!/bin/bash
# cshot.sh name...  - original page from an extra camera of scene.json, hour 14
cd "$(dirname "$0")"; for v in "$@"; do ./q.sh -e "const c=(await(await fetch('/__x/out/scene.json')).json()).cameras['$v'];return JSON.stringify(window.__shot(null,14,'clear',c))"; curl -s -d "three-$v-14.png" 127.0.0.1:8799/shot; done
