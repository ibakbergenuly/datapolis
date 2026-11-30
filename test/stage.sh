#!/bin/sh
# Stage the artifact for local tests: full-document wrapper around the fragment, served over HTTP.
set -e; cd "$(dirname "$0")/.."; rm -rf test/www; mkdir -p test/www; for f in game.js people.glb.js vehicles.glb.js citykit.glb.js citizens.glb.js furniture.glb.js workanims.glb.js nature.glb.js suburban.glb.js industrial.glb.js roadkit.glb.js; do [ -f artifact/$f ] && cp artifact/$f test/www/; done
[ -d artifact/characters ] && cp -r artifact/characters test/www/
[ -d artifact/portraits ] && cp -r artifact/portraits test/www/
true
python3 -c "
s=open('artifact/index.html').read()
open('test/www/index.html','w').write('<!doctype html><html><head><meta charset=\"utf-8\"><meta name=\"viewport\" content=\"width=device-width, initial-scale=1, viewport-fit=cover\"></head><body>'+s+'</body></html>')"
