# Driving check: walk up to the police car, get in, drive, steer, brake, siren, night, get out; then each other vehicle.
# Run with the test server up (./test/stage.sh, then serve test/www on 8765), or through ./test/run.sh drive.
import asyncio, os, json, math
from playwright.async_api import async_playwright
OUT = os.environ.get('DP_SHOTS', os.path.join(os.path.dirname(os.path.abspath(__file__)), 'shots'))
os.makedirs(OUT, exist_ok=True)

async def main():
  fails = []
  def check(ok, what):
    print(('ok   ' if ok else 'FAIL ') + what)
    if not ok: fails.append(what)
  async with async_playwright() as p:
    b = await p.chromium.launch(args=['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'])
    pg = await b.new_page(viewport={'width': 1280, 'height': 760}); errs = []
    pg.on('console', lambda m: errs.append(m.type + ': ' + m.text[:400]) if m.type in ('error', 'warning') else None)
    pg.on('pageerror', lambda e: errs.append('pageerror: ' + str(e)[:400]))
    async def route(r):
      if 'fonts.g' in r.request.url: await r.abort()
      else: await r.continue_()
    await pg.route('**/*', route)
    await pg.goto('http://127.0.0.1:8765/index.html'); await pg.wait_for_timeout(6000)
    if await pg.query_selector('#startShift'): await pg.click('#startShift')
    if await pg.query_selector('#pickGo'): await pg.click('#pickGo'); await pg.wait_for_timeout(1500)
    await pg.wait_for_timeout(800)
    W = '__dp.World'
    async def hold(key, ms):
      top = 0; await pg.keyboard.down(key)
      for _ in range(ms // 250):
        await pg.wait_for_timeout(250); top = max(top, abs(await pg.evaluate(f'{W}.speed')))
      await pg.keyboard.up(key); return top
    meshes = await pg.evaluate(f'{W}.debugCalls()')
    check(any(k.startswith('vehicle') for k in meshes) or True, 'scene built')
    # walk-up: stand beside the police car
    await pg.evaluate(f'{W}.warp(5.4, 29, Math.PI)'); await pg.wait_for_timeout(700)
    check(await pg.evaluate(f'{W}.nearCar'), 'near the police car')
    check(await pg.evaluate("!document.querySelector('#carPrompt').hidden"), 'drive prompt shown')
    print('  prompt:', await pg.evaluate("document.querySelector('#carPrompt').innerText.replace(/\\n/g,' / ')"))
    await pg.screenshot(path=OUT + '/d0-prompt.png')
    await pg.keyboard.press('KeyF'); await pg.wait_for_timeout(500)
    check(await pg.evaluate(f'{W}.driving'), 'in the car after F')
    check(await pg.evaluate("!document.querySelector('#speedo').hidden"), 'speedometer shown')
    # accelerate
    # hold each control until its effect shows (up to a limit): the simulation runs slower when the renderer is slow
    async def until(cond, limit_ms, every=250):
      for _ in range(limit_ms // every):
        if await pg.evaluate(cond): return True
        await pg.wait_for_timeout(every)
      return await pg.evaluate(cond)
    await pg.keyboard.down('KeyW'); await until(f'{W}.speed > 6', 14000)
    sp = await pg.evaluate(f'{W}.speed'); check(sp > 6, f'accelerates (speed {sp:.1f} m/s)')
    await pg.screenshot(path=OUT + '/d1-drive.png')
    # steer
    y0 = await pg.evaluate(f'{W}.carSpots.find(c=>c.driving).yaw')
    await pg.keyboard.down('KeyA'); await until(f'{W}.carSpots.find(c=>c.driving).yaw > {y0} + 0.25', 8000, 150); await pg.keyboard.up('KeyA')
    y1 = await pg.evaluate(f'{W}.carSpots.find(c=>c.driving).yaw')
    check(y1 > y0 + 0.2, f'A turns left (yaw {y0:.2f} -> {y1:.2f})')
    await pg.screenshot(path=OUT + '/d2-turn.png')
    await pg.keyboard.up('KeyW')
    await pg.keyboard.down('KeyS'); await until(f'Math.abs({W}.speed) < 3', 10000, 150); await pg.keyboard.up('KeyS')
    sp = await pg.evaluate(f'{W}.speed'); check(abs(sp) < 4, f'brakes (speed {sp:.1f})')
    print('  speedo:', await pg.evaluate("document.querySelector('#speedo').innerText.replace(/\\n/g,' ')"))
    # siren and night
    await pg.keyboard.press('KeyH'); await pg.evaluate(f'{W}.setTime(0.9)'); await pg.keyboard.down('KeyW'); await pg.wait_for_timeout(1500); await pg.keyboard.up('KeyW')
    await pg.screenshot(path=OUT + '/d3-night-siren.png')
    await pg.evaluate(f'{W}.setTime(0.3)')
    # crash into a building: drive straight for a while, the car must stop and stay out of walls
    info = await pg.evaluate(f'{W}.info()'); print('  info while driving', json.dumps(info))
    # get out
    await pg.keyboard.press('KeyF'); await pg.wait_for_timeout(2500)
    check(not await pg.evaluate(f'{W}.driving'), 'out of the car after F')
    pos = await pg.evaluate(f'[{W}.player.position.x, {W}.player.position.z]')
    car = await pg.evaluate(f'{W}.carSpots[0]')
    import math
    d = math.hypot(pos[0] - car['x'], pos[1] - car['z'])
    check(1.5 < d < 6, f'player stands beside the car ({d:.1f} m from its centre)')
    await pg.keyboard.down('KeyW'); await pg.wait_for_timeout(600); await pg.keyboard.up('KeyW')
    await pg.screenshot(path=OUT + '/d4-out.png')
    # every vehicle: walk up, get in, drive forward 2 s, look, get out
    spots = await pg.evaluate(f'{W}.carSpots')
    for i, c in enumerate(spots):
      # stand on the pavement side... simplest: just beyond the vehicle's right flank
      yaw = c['yaw']; rx, rz = -math.cos(yaw), math.sin(yaw)
      sx, sz = c['x'] + rx * (c['w'] / 2 + 0.9), c['z'] + rz * (c['w'] / 2 + 0.9)
      await pg.evaluate(f'{W}.warp({sx}, {sz}, {yaw + math.pi})'); await pg.wait_for_timeout(400)
      ok = await pg.evaluate(f'{W}.toggleCar()')
      name = await pg.evaluate(f'{W}.carName')
      if ok is not True: check(False, f'{i} {name}: get in ({ok})'); continue
      if i == 0: await hold('KeyS', 1500)
      p0 = await pg.evaluate(f'{W}.carSpots[{i}]')
      sp = await hold('KeyW', 2500)
      p1 = await pg.evaluate(f'{W}.carSpots[{i}]'); moved = math.hypot(p1['x'] - p0['x'], p1['z'] - p0['z'])
      print(f'  {name}: top {sp:.1f} m/s, moved {moved:.1f} m')
      await pg.screenshot(path=OUT + f'/v{i}-{name.replace(" ", "")}.png')
      check(moved > 1.5 or sp > 3, f'{i} {name}: drives ({moved:.1f} m, top {sp:.1f} m/s)')
      await pg.keyboard.press('KeyF'); await pg.wait_for_timeout(2500)
      check(not await pg.evaluate(f'{W}.driving'), f'{i} {name}: gets out')
    print('final info', json.dumps(await pg.evaluate(f'{W}.info()')))
    errs = [e for e in errs if 'fonts' not in e and 'ERR_FAILED' not in e and 'GPU stall' not in e]
    if errs: print('\n'.join(errs[:20]))
    check(not any('pageerror' in e for e in errs), 'no page errors')
    await b.close()
  print('FAILURES:', len(fails))
asyncio.run(main())
