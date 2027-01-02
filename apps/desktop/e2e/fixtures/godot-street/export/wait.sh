#!/bin/bash
# waits (≤ 9 min) until the driver listens, then stops the page's frame loop
for i in $(seq 100); do grep -q "EVAL LISTENING" "$(dirname "$0")/driver.log" && break; sleep 5; done
"$(dirname "$0")/q.sh" -e 'window.__raf ??= window.requestAnimationFrame.bind(window); window.requestAnimationFrame=(f)=>{window.__cb=f;return 0}; await new Promise(r=>setTimeout(r,2000)); return [worldBase.errors, window.__src?.length]'
