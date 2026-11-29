# Convert .fbx files to .glb with three.js in headless Chromium. Serve the repo root on :8799 first
# (python3 -m http.server 8799) and put the .fbx files under scratch-view/fbx/.
# Usage: python3 scripts/dev/fbx2glb.py <out dir> <name>=<fbx url path> ...
import asyncio, base64, json, sys
from playwright.async_api import async_playwright
async def main():
  out = sys.argv[1]
  async with async_playwright() as p:
    b = await p.chromium.launch(args=['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'])
    pg = await b.new_page(); pg.on('console', lambda m: print('  console:', m.text[:200]) if m.type in ('error',) else None)
    await pg.goto('http://127.0.0.1:8799/scripts/dev/fbx2glb.html'); await pg.wait_for_function('window.ready')
    for arg in sys.argv[2:]:
      name, url = arg.split('=', 1)
      r = await pg.evaluate('([u, n]) => convert(u, n)', [url, name])
      open(f'{out}/{name}.glb', 'wb').write(base64.b64decode(r['b64']))
      print(name, json.dumps(r['info']))
    await b.close()
asyncio.run(main())
