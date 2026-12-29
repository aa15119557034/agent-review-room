#!/bin/bash
# run.sh [json options]  - export inside the loaded page and wait for the end
cd "$(dirname "$0")"; N=$(grep -c "EXPORT \(DONE\|ERR\)" driver.log); L=$(wc -l < driver.log)
./q.sh -e "window.__opts=${1:-{\}}; return 1" >/dev/null; ./q.sh rx.js >/dev/null
for i in $(seq 114); do sleep 5; [ "$(grep -c 'EXPORT \(DONE\|ERR\)' driver.log)" -gt "$N" ] && break; done
tail -n +$((L+1)) driver.log | grep "\[export\]\|EXPORT\|Error" | grep -v "instances/\|meshes" | cut -c1-500
