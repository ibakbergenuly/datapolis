import asyncio, sys, json
from playwright.async_api import async_playwright
BASE='http://127.0.0.1:8765/index.html'
import os
OUT=os.environ.get('DP_SHOTS', os.path.join(os.path.dirname(os.path.abspath(__file__)), 'shots'))
import os; os.makedirs(OUT, exist_ok=True)
errs=[]; logs=[]; prediction_answers=[]
async def main():
  async with async_playwright() as p:
    b=await p.chromium.launch(args=['--use-gl=swiftshader','--enable-webgl','--ignore-gpu-blocklist'])
    pg=await b.new_page(viewport={'width':1400,'height':860})
    pg.on('console', lambda m: logs.append(m.text) if m.text.startswith('PERF') else None)
    pg.on('console', lambda m: errs.append('console:'+m.text) if m.type=='error' else None)
    pg.on('pageerror', lambda e: errs.append('pageerror:'+str(e)))
    async def route(r):
      u=r.request.url
      if 'fonts.g' in u: await r.abort()
      else: await r.continue_()
    await pg.route('**/*', route)
    await pg.goto(BASE); await pg.wait_for_timeout(2500)
    await pg.screenshot(path=OUT+'/01-intro.png')
    await pg.click('#startShift'); await pg.wait_for_timeout(300)
    # character picker: shot, then pick Kate (a model loaded on demand) to cover the swap
    await pg.screenshot(path=OUT+'/01b-picker.png')
    # Kate is a Mixamo model (artifact/characters, not in the public repo); without it, pick Alex
    who = 'kate' if os.path.isdir(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'www', 'characters')) else 'analyst'
    await pg.click(f'.pick-card[data-id="{who}"]'); await pg.click('#pickGo'); await pg.wait_for_function('!document.querySelector("#pickGo")', timeout=60000); await pg.wait_for_timeout(500)
    assert await pg.evaluate('__dp.World.playerCharacter') == who, 'character not applied'
    await pg.keyboard.down('KeyW'); await pg.wait_for_timeout(1200); await pg.keyboard.up('KeyW')
    await pg.screenshot(path=OUT+'/02-city.png')
    print('info', await pg.evaluate('__dp.World.info()'))
    ev=pg.evaluate
    async def nxt(): await pg.click('#nextStep'); await pg.wait_for_timeout(150)
    async def answer_prediction(i=0, check_locked=False):
      await pg.wait_for_selector(f'#teach-answer-{i}', timeout=90000)
      if check_locked:
        for key in ['Escape', 'KeyM', 'KeyJ']:
          await pg.keyboard.press(key); await pg.wait_for_timeout(100)
          assert await pg.is_visible('[data-teach]'), f'{key} dismissed the prediction modal'
        await pg.evaluate("document.querySelector('#btnMap').click()")
        assert await pg.is_visible('[data-teach]'), 'showMap replaced the prediction modal'
        await pg.evaluate("document.querySelector('#btnJournal').click()")
        assert await pg.is_visible('[data-teach]'), 'showJournal replaced the prediction modal'
        await pg.locator('#overlay').click(position={'x': 2, 'y': 2})
        assert await pg.is_visible('[data-teach]'), 'backdrop click dismissed the prediction modal'
      await pg.click(f'#teach-answer-{i}')
      prediction_answers.append(i)
    # the dossier slides in with a CSS animation; on a slow renderer it is still moving when we read plot positions
    async def settled(): await pg.wait_for_function("document.getAnimations().every(a => a.playState !== 'running')", timeout=10000)
    async def concept():
      await pg.click('#caseStart'); await pg.wait_for_timeout(200)
      if await pg.query_selector('#conceptDone'):
        await pg.click('#chk-0'); await pg.click('#conceptDone'); await pg.wait_for_timeout(200)
    async def decide(i=0, num=None):
      if num is not None: await pg.fill('#decNum', str(num))
      await pg.click(f'#dec-{i}'); await pg.fill('#decWhy','Because the base rate is rare and the posterior interval and validation show it clearly'); await pg.click('#decSubmit'); await pg.wait_for_timeout(100); await nxt()
    async def setrange(sel, v): await ev(f"(()=>{{const e=document.querySelector('{sel}'); e.value={v}; e.dispatchEvent(new Event('input'));}})()")
    # field work: play the case step in the city, as a player would (walk up, press E), with quick animations
    async def field_claw():
      await pg.click('#fieldGo'); await pg.wait_for_timeout(300); await ev('__dp.World.S.reduceMotion = true')
      await ev('__dp.World.warp(72.8, -33.3, 0)'); await pg.wait_for_timeout(600)
      assert await ev('__dp.World.field.near') == 0, 'not in reach of the claw machine'
      await pg.keyboard.press('KeyE')
      for k in range(5):
        await pg.click('#fieldBatch'); await pg.wait_for_function(f'!__dp.World.field || __dp.World.field.count >= {(k+1)*10}', timeout=240000)
        if k == 2: await pg.screenshot(path=OUT+'/06a-claw-field.png')
      await pg.wait_for_function("!document.querySelector('#overlay').hidden", timeout=60000); await pg.wait_for_timeout(300)
      ok = await ev('(()=>{const r=__dp.RUN(); return r.field.log.length === 50 && r.field.log.every((x,i)=>!!x.win === !!r.st.plays[i])})()')
      print('claw field: 50 plays recorded, matching the case data:', ok); assert ok
      await ev('__dp.World.S.reduceMotion = false')
    async def field_survey():
      await pg.click('#fieldGo'); await pg.wait_for_timeout(300)
      for x, z in [[-6.6,-71.5],[-6.6,-64.6],[-6.4,-59],[6.6,-70.8],[2.6,-67.2],[-2.3,-61.8],[1.9,-57.4],[-3.6,-74.6],[4.9,-62.4],[-0.4,-77.6]]:
        await ev(f'__dp.World.warp({x+0.9}, {z+0.9}, 0)'); await pg.wait_for_timeout(450); await pg.keyboard.press('KeyE'); await pg.wait_for_timeout(250)
      await pg.screenshot(path=OUT+'/08a-boot-field.png')
      await pg.wait_for_function("!document.querySelector('#overlay').hidden", timeout=60000); await pg.wait_for_timeout(300)
      ok = await ev('(()=>{const r=__dp.RUN(); return r.field.log.length === 10 && r.field.log.map(x=>x.value).sort().join() === [...r.st.s10].sort().join()})()')
      print('survey field: 10 shoppers asked, answers match the case data:', ok); assert ok
    async def field_sky():
      await pg.click('#fieldGo'); await pg.wait_for_timeout(300); await ev('__dp.World.S.reduceMotion = true')
      await ev('__dp.World.warp(-270, 36.9, 0)'); await pg.wait_for_timeout(600)
      assert await ev('__dp.World.field.near') == 0, 'not in reach of the telescope'
      await pg.keyboard.press('KeyE'); await pg.wait_for_function('__dp.World.field && __dp.World.field.count >= 1', timeout=60000)
      await pg.click('#fieldBatch'); await pg.wait_for_function('!__dp.World.field || __dp.World.field.count >= 10', timeout=120000)
      await ev('__dp.World.shot([-262, 12, 52], [-270, 40, -60])'); await pg.wait_for_timeout(1200); await pg.screenshot(path=OUT+'/18a-gauss-field.png'); await ev('__dp.World.endShot()')
      await pg.wait_for_function("!document.querySelector('#overlay').hidden", timeout=60000); await pg.wait_for_timeout(300)
      ok = await ev('(()=>{const r=__dp.RUN(); return r.field.log.length === 10 && r.field.log.every((x,i)=>x.value === r.st.nights[i].lam)})()')
      print('sky field: 10 nights recorded, matching the case data:', ok); assert ok
      await ev('__dp.World.S.reduceMotion = false')
    async def finish(name):
      await pg.screenshot(path=OUT+f'/{name}-debrief.png'); sc=await ev("document.querySelector('h2.step').textContent"); print(name,'score',sc); await pg.click('#toCity'); await pg.wait_for_timeout(300)
    # BANK
    await ev("__dp.World.teleport(__dp.DISTRICTS[0])"); await pg.wait_for_timeout(1200); await pg.screenshot(path=OUT+'/03a-near-marta.png'); await pg.keyboard.press('KeyE'); await pg.wait_for_timeout(1800); await pg.screenshot(path=OUT+'/03-bank-brief.png'); await concept()
    await pg.click('#opt-frame-1'); await nxt()
    st=await ev("(()=>{const s=__dp.RUN().st; return {fraud:s.fraudN, legit:s.legitN, tp:s.tp, fp:s.fp, post:s.post}})()")
    for k in ['fraud','legit','tp','fp']: await pg.fill('#tree-'+k, str(round(st[k])))
    await pg.click('#treeCheck'); await pg.screenshot(path=OUT+'/04-bank-tree.png'); await nxt()
    await pg.fill('#postEst', str(round(st['post']*100,1))); await pg.click('#postSubmit'); await setrange('#baseSlider', -1.5); await pg.screenshot(path=OUT+'/05-bank-post.png'); await nxt()
    await decide(1); await finish('bank')
    # CLAW
    await ev("__dp.openCase('claw')"); await concept(); await pg.click('#opt-frame-0'); await nxt(); await pg.click('#opt-prior-0'); await nxt(); await field_claw(); await nxt()
    for i in range(5): await pg.click('#playBatch')
    await pg.screenshot(path=OUT+'/06-claw.png'); await pg.click('#lockCI'); await nxt()
    pm=await ev("(()=>{const P=__dp.RUN().st.post; return 10*P.a/(P.a+P.b)})()"); await pg.fill('#predWins', str(round(pm,1))); await pg.click('#predSubmit'); await pg.click('#opt-mle-0'); await pg.screenshot(path=OUT+'/07-claw-pred.png'); await nxt()
    await decide(1); await finish('claw')
    await ev('__dp.World.shot([79, 5, -27], [73, 3, -37])'); await pg.wait_for_timeout(1500); await pg.screenshot(path=OUT+'/07b-claw-consequence.png'); await ev('__dp.World.endShot()')
    # BOOT
    await ev("__dp.openCase('boot')"); await concept(); await pg.click('#opt-frame-0'); await nxt(); await field_survey(); await nxt(); await pg.click('#opt-shape-0'); await nxt(); await pg.click('#opt-method-0'); await nxt()
    await pg.click('#rs1'); await pg.click('#rs1000'); await pg.screenshot(path=OUT+'/08-boot.png'); await pg.click('#lockBoot'); await nxt()
    await pg.click('#opt-width-0'); await pg.click('#opt-max-0'); await pg.screenshot(path=OUT+'/09-boot-val.png'); await nxt(); await decide(0); await finish('boot')
    # RENT
    await ev("__dp.openCase('rent')"); await concept(); await pg.click('#opt-frame-0'); await nxt(); await settled()
    xy=await ev("""(()=>{const s=__dp.RUN().st; const c=document.querySelector('#caseMain canvas.plot'); const r=c.getBoundingClientRect(); const ys=s.train.map(p=>p[1]); const y0=Math.min(...ys)-200,y1=Math.max(...ys)+300; const pt=s.train[s.oi]; const X=r.left+54+(pt[0]/3.1)*(r.width-68); const Y=r.top+250-38-((pt[1]-y0)/(y1-y0))*(250-50); return [X,Y]})()""")
    await pg.mouse.click(xy[0], xy[1]); await pg.wait_for_timeout(100); await pg.screenshot(path=OUT+'/10-rent-typo.png'); await nxt()
    await pg.click('#lockEye'); await nxt()
    await pg.click('#gdRun'); await answer_prediction(check_locked=True); await pg.wait_for_timeout(2500); await pg.screenshot(path=OUT+'/11-rent-diverge.png')
    await setrange('#lrSlider', -0.8); await pg.click('#gdReset'); await pg.click('#gdRun'); await answer_prediction(); await pg.wait_for_timeout(7000); await pg.screenshot(path=OUT+'/12-rent-gd.png')
    print('gd ready', await ev("!document.querySelector('#nextStep').disabled")); await nxt()
    await setrange('#degSlider', 1); await pg.click('#lockPoly'); await answer_prediction(); await pg.screenshot(path=OUT+'/13-rent-poly.png'); await nxt()
    b_=await ev("__dp.RUN().st.fit.b"); await decide(0, round(b_)); await finish('rent')
    # CAMERA
    await ev("__dp.openCase('camera')"); await pg.wait_for_timeout(200); await pg.screenshot(path=OUT+'/14-pass.png'); await pg.click('#passContinue'); await pg.wait_for_timeout(200); await concept()
    await pg.click('#opt-why-0'); await nxt(); await pg.click('#opt-metric-0'); await nxt(); await setrange('#thrSlider', 0.5); await pg.screenshot(path=OUT+'/15-cam-thr.png'); await pg.click('#lockThr'); await answer_prediction(); await nxt()
    await pg.click('#opt-curves-0'); await pg.click('#opt-leak-0'); await nxt(); await decide(1); await finish('camera')
    if os.environ.get('DP_STOP_AFTER_CAMERA') == '1':
      assert len(prediction_answers) == 4, f'expected 4 prediction modals, answered {len(prediction_answers)}'
      print('prediction modals answered', len(prediction_answers))
      await b.close()
      return
    # DOCKS
    await ev("__dp.openCase('docks')"); await concept(); await pg.click('#opt-frame-0'); await nxt(); await setrange('#epsSlider', 0.06); await pg.screenshot(path=OUT+'/16-docks-db.png'); await pg.click('#dropNoise'); await nxt()
    K=await ev("__dp.RUN().st.K")
    await settled()
    xy=await ev(f"(()=>{{const c=document.querySelector('#caseMain canvas.plot'); const r=c.getBoundingClientRect(); return [r.left+54+(({K}-0.5)/9)*(r.width-68), r.top+100]}})()")
    await pg.mouse.click(xy[0], xy[1]); await pg.wait_for_timeout(100); await pg.screenshot(path=OUT+'/17-docks-elbow.png'); await nxt()
    await pg.click('#kmPP'); await pg.click('#kmRun'); await pg.screenshot(path=OUT+'/18-docks-km.png'); await pg.click('#kmLock'); await nxt(); await decide(0); await finish('docks')
    # GAUSS
    await ev("__dp.openCase('gauss')"); await concept(); await pg.click('#opt-frame-0'); await nxt(); await field_sky(); await nxt()
    await pg.click('#fitLine'); await pg.screenshot(path=OUT+'/18b-gauss-line.png'); await nxt(); await pg.click('#opt-pattern-0'); await nxt()
    await pg.click('#deg-2'); await pg.click('#lockDeg'); await pg.screenshot(path=OUT+'/18c-gauss-val.png'); await nxt(); await pg.screenshot(path=OUT+'/18d-gauss-pred.png'); await nxt()
    pr=await ev("__dp.RUN().st.pred"); await decide(0, round(pr, 2)); await finish('gauss')
    await ev('__dp.World.shot([-262, 12, 52], [-270, 40, -60])'); await pg.wait_for_timeout(1800); await pg.screenshot(path=OUT+'/18e-gauss-consequence.png'); await ev('__dp.World.endShot()')
    # MARKET
    await ev("__dp.World.teleport(__dp.DISTRICTS.find(d=>d.id==='exchange'))"); await pg.wait_for_timeout(1200); await pg.screenshot(path=OUT+'/18f-near-hana.png')
    await ev("__dp.openCase('market')"); await concept(); await pg.click('#opt-frame-0'); await nxt()
    for i in range(3): await pg.click(f'#tk-{i}'); await pg.wait_for_timeout(100)
    await pg.screenshot(path=OUT+'/18g-market-explore.png'); await nxt(); await pg.click('#opt-mult-0'); await nxt()
    m_=await ev("__dp.RUN().st.m"); await pg.click(f'#flag-{m_}'); await pg.click('#lockFlags'); await pg.screenshot(path=OUT+'/18h-market-test.png'); await nxt()
    await pg.screenshot(path=OUT+'/18i-market-vr.png'); await nxt()
    rho=await ev("__dp.RUN().st.rhoM"); await decide(0, round(rho, 2)); await finish('market')
    await ev('__dp.World.shot([-90, 9, -112], [-90, 11.5, -134])'); await pg.wait_for_timeout(1500); await pg.screenshot(path=OUT+'/18j-market-ticker.png'); await ev('__dp.World.endShot()')
    await ev("__dp.World.teleport(__dp.DISTRICTS.find(d=>d.id==='cove'))"); await pg.wait_for_timeout(600); await pg.screenshot(path=OUT+'/19-cove.png')
    await pg.keyboard.press('KeyJ'); await pg.wait_for_timeout(200); await pg.screenshot(path=OUT+'/20-journal.png'); await pg.keyboard.press('Escape')
    await pg.keyboard.press('KeyM'); await pg.wait_for_timeout(200); await pg.screenshot(path=OUT+'/21-map.png'); await pg.keyboard.press('Escape')
    assert len(prediction_answers) == 4, f'expected 4 prediction modals, answered {len(prediction_answers)}'
    print('prediction modals answered', len(prediction_answers))
    # phone (close the desktop page first: two WebGL pages at once are too slow on a software renderer)
    await pg.close()
    m=await b.new_page(viewport={'width':390,'height':844}, has_touch=True, is_mobile=True); m.set_default_timeout(90000)
    m.on('pageerror', lambda e: errs.append('m-pageerror:'+str(e)))
    await m.route('**/*', route); await m.goto(BASE); await m.wait_for_timeout(2500); await m.screenshot(path=OUT+'/22-phone-intro.png')
    await m.click('#startShift'); await m.wait_for_timeout(300); await m.screenshot(path=OUT+'/22b-phone-picker.png'); await m.click('#pickGo'); await m.wait_for_timeout(800); await m.screenshot(path=OUT+'/23-phone-city.png')
    await m.evaluate("__dp.openCase('bank')"); await m.wait_for_timeout(300); await m.screenshot(path=OUT+'/24-phone-case.png')
    sw=await m.evaluate("document.documentElement.scrollWidth"); print('phone scrollWidth', sw)
    await b.close()
asyncio.run(main())
print('ERRORS', json.dumps(errs, indent=1)); print('\n'.join(logs[-5:]))
