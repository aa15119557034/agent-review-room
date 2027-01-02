#!/bin/bash
# q.sh file.js : run file as a JS body in the page. q.sh -e 'code'
if [ "$1" = -e ]; then curl -s --max-time 3000 --data-binary "$2" 127.0.0.1:8799/; else curl -s --max-time 3000 --data-binary "@$1" 127.0.0.1:8799/; fi; echo
