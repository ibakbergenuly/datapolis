#!/bin/sh
# Stage the artifact for local tests: full-document wrapper around the fragment, served over HTTP.
set -e; cd "$(dirname "$0")/.."; rm -rf test/www; mkdir -p test/www; cp artifact/game.js artifact/people.glb.js artifact/vehicles.glb.js artifact/citykit.glb.js artifact/citizens.glb.js artifact/furniture.glb.js artifact/workanims.glb.js test/www/
[ -d artifact/characters ] && cp -r artifact/characters test/www/
[ -d artifact/portraits ] && cp -r artifact/portraits test/www/
true
python3 -c "
s=open('artifact/index.html').read()
open('test/www/index.html','w').write('<!doctype html><html><head><meta charset=\"utf-8\"><meta name=\"viewport\" content=\"width=device-width, initial-scale=1, viewport-fit=cover\"></head><body>'+s+'</body></html>')"
