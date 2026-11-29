# Performance and look baseline: fixed camera views at each quality preset, day and night.
# Needs the test server from ./test/stage.sh on port 8765. Usage: python3 test/perf.py [out_dir]
import asyncio, json, os, sys
from playwright.async_api import async_playwright
BASE = os.environ.get('DP_BASE', 'http://127.0.0.1:8765/index.html')
OUT = sys.argv[1] if len(sys.argv) > 1 else os.path.join(os.path.dirname(os.path.abspath(__file__)), 'shots', 'perf')
os.makedirs(OUT, exist_ok=True)
VIEWS = {
  'plaza': ([-6, 5, 30], [2, 2, 0]),
  'street': ([-56, 4, -18], [-60, 3, -80]),
  'westbrook': ([-146, 7, 24], [-176, 2, -50]),
  'overview': ([40, 55, 95], [-50, 0, -40]),
}
TIMES = {'day': 0.2, 'golden': 0.62, 'night': 0.85}
async def run(p, quality, rows, errs):
  b = await p.chromium.launch(args=['--use-gl=swiftshader', '--enable-webgl', '--ignore-gpu-blocklist'])
  pg = await b.new_page(viewport={'width': 1280, 'height': 720})
  pg.on('pageerror', lambda e: errs.append(f'{quality}: {e}'))
  pg.on('console', lambda m: errs.append(f'{quality} console: {m.text}') if m.type == 'error' else None)
  await pg.route('**/*', lambda r: r.abort() if 'fonts.g' in r.request.url else r.continue_())
  save = {'v': 1, 'intro': True, 'character': 'analyst', 'settings': {'quality': quality, 'reduceMotion': False, 'analytics': False, 'sound': False}}
  await pg.add_init_script(f"localStorage.setItem('datapolis.save.v1', {json.dumps(json.dumps(save))})")
  await pg.goto(BASE); await pg.wait_for_function('window.__dp && __dp.World.info', timeout=60000); await pg.wait_for_timeout(2500)
  await pg.evaluate("document.querySelector('#overlay').hidden = true; __dp.World.S.paused = false")
  for tname, t in TIMES.items():
    for v, (f, to) in VIEWS.items():
      if tname != 'day' and v not in ('plaza', 'street'): continue
      # reduce motion pins the clock to midday, so it stays off; the clock moves 0.4% of a day per 2 s
      await pg.evaluate(f"__dp.World.S.reduceMotion = false; __dp.World.setTime({t}); __dp.World.warp({to[0]}, {to[2]}); __dp.World.shot({f}, {to})")
      await pg.wait_for_timeout(2000)
      i = await pg.evaluate('__dp.World.info()')
      rows.append({'quality': quality, 'time': tname, 'view': v, **i})
      await pg.screenshot(path=f'{OUT}/{quality}-{tname}-{v}.png')
  await b.close()
async def main():
  rows, errs = [], []
  async with async_playwright() as p:
    for q in ['high', 'medium', 'low']: await run(p, q, rows, errs)
  print('| Quality | Time | View | Draw calls | Triangles | Textures | Programs | CPU ms |')
  print('| --- | --- | --- | --- | --- | --- | --- | --- |')
  for r in rows: print(f"| {r['quality']} | {r['time']} | {r['view']} | {r['calls']} | {r['tris']:,} | {r['textures']} | {r['programs']} | {r['cpuMs']} |")
  json.dump(rows, open(f'{OUT}/perf.json', 'w'), indent=1)
  print('ERRORS', json.dumps(errs, indent=1))
asyncio.run(main())
