#!/usr/bin/env python3
"""Capture the running Lab without its UI.
capture.py PORT OUT.png [--preset KEY] [--state project.json] [--js "code"] [--click SEL ...]
  [--az DEG --el DEG --dist M --target x,y,z --fov DEG] [--size 960x720] [--ui] [--wait MS] [--views N]
--js runs with `lab` = the App (private fields reachable: lab.state.update('x', d => {...}), lab.renderer ...).
--views N writes OUT-0..N-1 around the rock. --ui keeps the interface and takes a page screenshot.
The draw loop is stopped after loading, so only wanted frames are rendered."""
import argparse,asyncio,json,base64
from playwright.async_api import async_playwright
p=argparse.ArgumentParser();p.add_argument('port');p.add_argument('out')
for a in('preset','state','js','target'):p.add_argument('--'+a)
p.add_argument('--click',action='append',default=[])
for a in('az','el','dist','fov'):p.add_argument('--'+a,type=float)
p.add_argument('--size',default='960x720');p.add_argument('--ui',action='store_true');p.add_argument('--mobile',action='store_true')
p.add_argument('--wait',type=int,default=2500);p.add_argument('--views',type=int,default=1)
a=p.parse_args();w,h=map(int,a.size.split('x'))
# Scenes load in a small window; only the wanted frame is drawn at full size.
load=1 if a.ui else max(1,w/640)
CSS="body *{visibility:hidden!important}canvas{visibility:visible!important;position:fixed!important;inset:0!important;width:100vw!important;height:100vh!important;z-index:99999}"
SNAP="""(o)=>{const r=window.stoneLab.renderer,c=r.camera,t=r.controls.target;r.renderer.setAnimationLoop(null);
 if(!o.ui){r.renderer.setPixelRatio(1);r.renderer.setSize(o.w,o.h,false);c.aspect=o.w/o.h;}
 if(o.target)t.set(...o.target);if(o.fov)c.fov=o.fov;
 const d=c.position.clone().sub(t);let R=o.dist??d.length(),az=o.az!=null?o.az*Math.PI/180:Math.atan2(d.x,d.z),el=o.el!=null?o.el*Math.PI/180:Math.asin(d.y/d.length());
 az+=o.turn;c.position.set(t.x+R*Math.cos(el)*Math.sin(az),t.y+R*Math.sin(el),t.z+R*Math.cos(el)*Math.cos(az));c.lookAt(t);c.updateProjectionMatrix();c.updateMatrixWorld();
 r.renderer.shadowMap.needsUpdate=true;r.controls.enableDamping=false;r.tick(performance.now());r.tick(performance.now()+16);
 return {png:o.ui?null:r.renderer.domElement.toDataURL('image/png'),camera:{az:az*180/Math.PI,el:el*180/Math.PI,dist:R,target:t.toArray(),fov:c.fov},calls:r.renderer.info.render.calls,tris:r.renderer.info.render.triangles}}"""
async def main():
  async with async_playwright() as pw:
    b=await pw.chromium.launch(args=['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--ignore-gpu-blocklist'])
    c=await b.new_context(viewport={'width':round(w/load),'height':round(h/load)},**({'is_mobile':True,'has_touch':True} if a.mobile else {}))
    g=await c.new_page()
    g.on('console',lambda m:print('CONSOLE',m.text[:500]) if m.type in('error','warning') and 'GPU stall' not in m.text else None);g.on('pageerror',lambda e:print('PAGEERROR',str(e)[:600]))
    if a.state: await g.add_init_script("localStorage.setItem('procedural-stone-lab.project.v1',"+json.dumps(open(a.state).read())+")")
    await g.goto(f'http://localhost:{a.port}/');await g.wait_for_function("window.stoneLab",timeout=60000);await g.wait_for_timeout(1500)
    if a.preset: await g.evaluate("k=>document.querySelector(`[data-preset=\"${k}\"]`).click()",a.preset)
    for s in a.click: await g.evaluate("s=>document.querySelector(s).click()",s);await g.wait_for_timeout(600)
    if a.js: await g.evaluate("async(s)=>{const lab=window.stoneLab;await (new (Object.getPrototypeOf(async function(){}).constructor)('lab',s))(lab)}",a.js)
    await g.wait_for_function("window.stoneLab.settled ?? true",timeout=600000)
    await g.wait_for_timeout(a.wait)
    if not a.ui: await g.add_style_tag(content=CSS)
    for i in range(a.views):
      o=dict(w=w,h=h,ui=a.ui,az=a.az,el=a.el,dist=a.dist,fov=a.fov,target=[float(x) for x in a.target.split(',')] if a.target else None,turn=6.283185*i/a.views)
      if i and a.az is None: o['turn']=6.283185/a.views
      r=await g.evaluate(SNAP,o);out=a.out if a.views==1 else a.out.replace('.png',f'-{i}.png')
      if a.ui: await g.screenshot(path=out,timeout=120000)
      else: open(out,'wb').write(base64.b64decode(r['png'].split(',')[1]))
      r.pop('png');print(out,json.dumps(r))
    await b.close()
asyncio.run(main())
