#!/bin/bash
# verify.sh view...  - own browser with only the exported files; writes out-street/verify-<view>.png
cd "$(dirname "$0")"; VERIFY=1 NODE_PATH=/usr/local/lib/node_modules_global node driver.cjs > verify.log 2>&1 &
sleep 1; for i in $(seq 40); do grep -q "EVAL LISTENING" "$(dirname "$0")/verify.log" && break; sleep 1; done
curl -s --max-time 580 -d "$*" 127.0.0.1:8799/verify; curl -s -d x 127.0.0.1:8799/quit; wait; grep "\[verify\]" "$(dirname "$0")/verify.log" | grep -v loaded | sort | uniq -c | head
