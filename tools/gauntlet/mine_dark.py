#!/usr/bin/env python3
"""Break a rock of every material in the running Lab and look for patches of black on the pieces.
mine_dark.py PORT OUT [--materials a,b] [--preset KEY] [--most SHARE]
Looks at the pile from three sides and measures the black share of what the pieces cover.
Dark materials seen against the light reach 0.08; a patch of black goes far beyond."""
import argparse,base64,io,sys
import numpy as np
from PIL import Image,ImageDraw
from playwright.sync_api import sync_playwright
p=argparse.ArgumentParser();p.add_argument('port');p.add_argument('out');p.add_argument('--materials');p.add_argument('--preset',default='alpine-granite-block');p.add_argument('--most',type=float,default=.1);a=p.parse_args()
W,H=320,220
HELP="""()=>{const R=stoneLab.renderer;R.onUpdate=()=>{};R.updateListener=null;R.controls.enableDamping=false;window.M=()=>stoneLab.mining.running;
 window.sim=n=>{for(let i=0;i<n;i++)M().update(1/60)};window.wait=ms=>new Promise(r=>setTimeout(r,ms));
 window.work=async(most)=>{const m=M(),all=()=>[...m.chunks.values()];for(let n=0;n<most;n++){if(all().length&&all().every(c=>c.shard))return true;if(m.aimed===null&&(m.swing===null||m.swing.ready)){m.pointer.set(((n%3)-1)*.04,.1);R.camera.updateMatrixWorld();m.strikeAtPointer()}sim(6);if(all().some(c=>c.feed?.busy||c.waiting))await wait(25)}return false};
 window.look=(el,turn)=>{const r=[...M().rocks.values()][0],b=r.box,s=r.breadth,e=el*Math.PI/180,z=(turn+30)*Math.PI/180;R.controls.target.set((b.min.x+b.max.x)/2,b.min.y+s*.2,(b.min.z+b.max.z)/2);const t=R.controls.target;R.camera.position.set(t.x+s*2*Math.cos(e)*Math.sin(z),t.y+s*2*Math.sin(e),t.z+s*2*Math.cos(e)*Math.cos(z));R.controls.update();
  const shot=()=>{R.tick();return R.renderer.domElement.toDataURL('image/png')};const on=shot();M().group.visible=false;stoneLab.renderer.renderer.shadowMap.needsUpdate=true;const off=shot();M().group.visible=true;return [on,off]}}"""
bad=[]
with sync_playwright() as pw:
  b=pw.chromium.launch(args=['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--ignore-gpu-blocklist']);g=b.new_page(viewport={'width':W,'height':H})
  g.add_init_script('window.WebSocket=class{addEventListener(){}send(){}close(){}}');g.on('pageerror',lambda e:bad.append(str(e)[:300]));g.on('console',lambda m:bad.append(m.text[:300]) if m.type=='error' else None)
  g.goto(f'http://localhost:{a.port}/');g.wait_for_function('window.stoneLab',timeout=120000)
  g.evaluate("()=>{const s=stoneLab.renderer;s.renderer.setPixelRatio(1);s.renderer.setAnimationLoop(null);s.start=()=>{};window.beat=()=>{clearInterval(window.iv);window.iv=setInterval(()=>s.tick(),700)};beat()}")
  g.evaluate("k=>document.querySelector(`[data-preset=\"${k}\"]`).click()",a.preset);g.wait_for_timeout(1200)
  import yaml,pathlib
  known=list(yaml.safe_load(open(pathlib.Path(__file__).parents[2]/'config/materials.yaml'))['materials'])
  tiles=[]
  for key in (a.materials.split(',') if a.materials else known):
    g.evaluate("k=>{if(M_open())document.querySelector('[data-mode=\"single\"]').click();beat()}".replace('M_open()','stoneLab.mining?.running'),key);g.evaluate("k=>document.querySelector(`[data-preset=\"${k}\"]`).click()",a.preset);g.wait_for_timeout(700)
    g.evaluate("k=>{stoneLab.state.update('x',d=>{d.mode='single';d.surface.quality='low';d.surface.figure=false;d.floor.cover=0;d.material={key:k}})}",key)
    g.wait_for_timeout(800);g.wait_for_function('window.stoneLab.settled',timeout=300000);g.evaluate('clearInterval(window.iv)')
    g.evaluate("()=>document.querySelector('[data-mode=\"mine\"]').click()");g.wait_for_function('stoneLab.mining?.running',timeout=60000);g.evaluate(HELP)
    for _ in range(400):
      if g.evaluate('()=>{sim(3);return M().counts.ready}'): break
      g.wait_for_timeout(60)
    for tool in ('pickaxe','beam'):
      g.evaluate("t=>stoneLab.mining.change({tool:t})",tool);done=g.evaluate("async n=>work(n)",150 if tool=='pickaxe' else 500)
      if done: break
    if not done: bad.append(f'{key} did not break');print('FAIL',key,'did not break',flush=True);continue
    g.evaluate("()=>{sim(300)}")
    shares=[];pics=[]
    for el,turn in ((38,0),(30,120),(30,240)):
      on,off=[np.asarray(Image.open(io.BytesIO(base64.b64decode(u.split(',')[1]))).convert('RGB')).astype(int) for u in g.evaluate('([e,t])=>look(e,t)',[el,turn])]
      over=np.abs(on-off).max(axis=2)>6;dark=over&(on.max(axis=2)<9)
      shares.append(dark.sum()/max(1,over.sum()));pics.append(Image.fromarray(on.astype('uint8')))
    row=Image.new('RGB',(W*3,H));[row.paste(m,(i*W,0)) for i,m in enumerate(pics)];ImageDraw.Draw(row).text((6,4),f'{key} '+' '.join(f'{s:.3f}' for s in shares),fill='white');tiles.append(row)
    ok=max(shares)<=a.most;print('ok  ' if ok else 'FAIL',key,'black share '+' '.join(f'{s:.3f}' for s in shares),flush=True)
    if not ok: bad.append(key)
    S=Image.new('RGB',(W*6,H*-(-len(tiles)//2)));[S.paste(t,((i%2)*W*3,i//2*H)) for i,t in enumerate(tiles)];S.save(a.out)
  b.close()
print('bad:',bad);sys.exit(1 if bad else 0)
