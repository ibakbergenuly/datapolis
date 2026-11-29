# Renders a portrait of every player choice in the running game and saves them to public/portraits/<id>.webp.
# Serve the staged game first (./test/stage.sh, then python3 -m http.server 8765 in test/www).
import asyncio, base64, os, sys
from playwright.async_api import async_playwright
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..', 'public', 'portraits')
async def main():
  os.makedirs(OUT, exist_ok=True)
  async with async_playwright() as p:
    b = await p.chromium.launch(args=['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'])
    pg = await b.new_page(); pg.on('console', lambda m: print('  console:', m.text[:200]) if m.type == 'error' else None)
    await pg.goto('http://127.0.0.1:8765/index.html'); await pg.wait_for_function('window.__dp && __dp.World && __dp.World.playerChoices', timeout=90000); await pg.wait_for_timeout(4000)
    ids = await pg.evaluate('__dp.World.playerChoices.map(c => c.id)')
    for i in (sys.argv[1:] or ids):
      url = await pg.evaluate('(id) => __dp.World.portrait(id, 240, 300)', i)
      if not url.startswith('data:image/webp'): print('no portrait for', i, url[:40]); continue
      open(os.path.join(OUT, i + '.webp'), 'wb').write(base64.b64decode(url.split(',', 1)[1])); print('saved', i)
    await b.close()
asyncio.run(main())
