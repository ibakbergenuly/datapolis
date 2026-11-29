#!/bin/sh
cd "$(dirname "$0")/.." && ./test/stage.sh && (cd test/www && python3 -m http.server 8765 >/dev/null 2>&1 &) && sleep 1 && timeout 900 python3 -u test/play.py; pkill -f "http.server 8765"
