# Mixamo animation FBX files -> public/workanims.glb (one skeleton + all clips). Serve the repo root on :8799 first.
# Usage: python3 scripts/dev/fbxanims2glb.py <out.glb> <ClipName>=<fbx url path> ...
import asyncio, base64, sys
from playwright.async_api import async_playwright
async def main():
  async with async_playwright() as p:
    b = await p.chromium.launch(args=['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'])
    pg = await b.new_page(); pg.on('console', lambda m: print('  console:', m.text[:200]) if m.type == 'error' else None)
    await pg.goto('http://127.0.0.1:8799/scripts/dev/fbxanims2glb.html'); await pg.wait_for_function('window.ready')
    r = await pg.evaluate('(items) => convert(items)', [a.split('=', 1) for a in sys.argv[2:]])
    open(sys.argv[1], 'wb').write(base64.b64decode(r['b64'])); print('\n'.join(r['info']))
    await b.close()
asyncio.run(main())
