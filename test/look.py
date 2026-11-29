# Quick visual check: load, start, take shots from a few vantage points, print perf.
import asyncio, sys, json
from playwright.async_api import async_playwright
import os
OUT=os.environ.get('DP_SHOTS', os.path.join(os.path.dirname(os.path.abspath(__file__)), 'shots'))
import os; os.makedirs(OUT, exist_ok=True)
async def main():
  async with async_playwright() as p:
    b=await p.chromium.launch(args=['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--ignore-gpu-blocklist'])
    pg=await b.new_page(viewport={'width':1280,'height':760}); errs=[]
    pg.on('console', lambda m: errs.append(m.type+': '+m.text[:1500]) if m.type in ('error','warning') or m.text.startswith('DBG') else None); pg.on('pageerror', lambda e: errs.append('pageerror: '+str(e)[:500]))
    async def route(r):
      if 'fonts.g' in r.request.url: await r.abort()
      else: await r.continue_()
    await pg.route('**/*', route)
    await pg.goto('http://127.0.0.1:8765/index.html'); await pg.wait_for_timeout(6000)
    if await pg.query_selector('#startShift'): await pg.click('#startShift')
    if await pg.query_selector('#pickGo'): await pg.click('#pickGo'); await pg.wait_for_timeout(1500)
    await pg.wait_for_timeout(1500); await pg.screenshot(path=OUT+'/a-start.png')
    if not await pg.evaluate('!!window.__dp'): print('BOOT FAILED'); print('\n'.join(errs)[:3000]); await b.close(); return
    shots = sys.argv[1:] or []
    for i, js in enumerate(shots):
      await pg.evaluate(js); await pg.wait_for_timeout(2500); await pg.screenshot(path=f'{OUT}/s{i}.png'); print(f's{i}', await pg.evaluate('JSON.stringify(__dp.World.info())'))
    print('INFO', await pg.evaluate('JSON.stringify(__dp.World.info())'))
    print('\n'.join(e for e in errs if 'fonts' not in e and 'ERR_FAILED' not in e)[:4000])
    await b.close()
asyncio.run(main())
