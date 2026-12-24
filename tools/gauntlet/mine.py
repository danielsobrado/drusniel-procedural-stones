#!/usr/bin/env python3
"""Mine a rock in the running Lab and check that it breaks, breaks again, can be picked up and leaves nothing behind.
mine.py PORT [--preset KEY] [--tool KEY] [--mobile] [--out PREFIX]
Everything is done with real clicks on the page; exits with 1 when something is wrong."""
import argparse,json,sys
from playwright.sync_api import sync_playwright
p=argparse.ArgumentParser();p.add_argument('port');p.add_argument('--preset',default='alpine-granite-block');p.add_argument('--tool',default='hammer');p.add_argument('--mobile',action='store_true');p.add_argument('--out')
a=p.parse_args()
size={'width':390,'height':700} if a.mobile else {'width':640,'height':420}
SETUP="""()=>{const lab=window.stoneLab,r=lab.renderer;r.renderer.setPixelRatio(1);
 // The page keeps its own loop; the picture is drawn now and then, as there is no graphics card.
 const draw=r.draw.bind(r);let last=0;window.drawAlways=false;r.draw=()=>{const now=performance.now();if(window.drawAlways||now-last>1500){last=now;draw()}};
 window.memory=()=>{draw();const {geometries,textures}=r.renderer.info.memory;return {geometries,textures,programs:r.renderer.info.programs.length}};
 window.mine=()=>lab.mining.running;window.longest=0;window.watched=0;
 const update=()=>{const m=mine();if(m&&!m.timed){m.timed=true;const own=m.update.bind(m);m.update=(s)=>{const t=performance.now();own(s);const ms=performance.now()-t;window.spent.push(ms);if(ms>window.longest){window.longest=ms;window.when=JSON.stringify(m.counts)+' '+m.ledger.events.length+' blows'}}}};window.spent=[];setInterval(update,50);}"""
errors=[]
def check(ok,what,more=''):
  print('ok  ' if ok else 'FAIL',what,more,flush=True)
  if not ok: errors.append(what)
with sync_playwright() as pw:
  b=pw.chromium.launch(args=['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--ignore-gpu-blocklist'])
  c=b.new_context(viewport=size,**({'is_mobile':True,'has_touch':True} if a.mobile else {}));g=c.new_page()
  g.on('pageerror',lambda e:errors.append(str(e)[:400]));g.on('console',lambda m:errors.append(m.text[:400]) if m.type=='error' else None)
  # Edits to the source must not reload the page half way.
  g.add_init_script('window.WebSocket=class{addEventListener(){}send(){}close(){}}')
  g.goto(f'http://localhost:{a.port}/');g.wait_for_function('window.stoneLab',timeout=120000);g.evaluate(SETUP)
  g.evaluate("k=>document.querySelector(`[data-preset=\"${k}\"]`).click()",a.preset);g.wait_for_timeout(1000)
  g.evaluate("()=>lab=stoneLab.state.update('x',d=>{d.mode='single';d.surface.figure=false;d.surface.quality='low'})");g.wait_for_timeout(1500)
  g.wait_for_function('window.stoneLab.settled',timeout=300000)
  project=g.evaluate('JSON.stringify(stoneLab.state.state)')
  before=g.evaluate('memory()')
  g.click('[data-mode="mine"]');g.wait_for_function('mine()?.counts.ready',timeout=60000);g.click(f'[data-mine-tool="{a.tool}"]')
  spot=g.evaluate("()=>{const r=stoneLab.renderer,v=r.controls.target.clone().project(r.camera),b=r.canvas.getBoundingClientRect();return [b.left+(v.x+1)/2*b.width,b.top+(1-v.y)/2*b.height]}")
  tap=(lambda x,y:g.touchscreen.tap(x,y)) if a.mobile else (lambda x,y:g.mouse.click(x,y))
  # The tools and the dust are uploaded when they are first seen, and stay.
  tap(*spot);g.wait_for_timeout(900);g.evaluate('drawAlways=true');g.wait_for_timeout(1500);g.evaluate('drawAlways=false')
  g.click('[data-mine="reset"]');g.wait_for_function('mine().counts.ready',timeout=60000);started=g.evaluate('memory()')
  for blow in range(60):
    if g.evaluate('mine().counts.pieces>4'): break
    tap(spot[0]+(blow%3-1)*6,spot[1]+(blow%2)*8);g.wait_for_timeout(700);g.evaluate('()=>{for(let n=0;n<40;n++)mine().update(1/60)}');g.wait_for_timeout(150)
  check(g.evaluate('mine().counts.pieces')>4,'the rock breaks',f'after {blow} blows '+json.dumps(g.evaluate('mine().counts')))
  # Without a graphics card frames are too rare to wait for, so time is run ahead by hand.
  rest="()=>{let n=0;while(!mine().rubble.settled&&n<900){mine().update(1/60);n++}return n/60}"
  took=g.evaluate(rest);check(took<12,'the pieces come to rest','%.1f s after they were looked at'%took)
  if a.out: g.evaluate('drawAlways=true');g.wait_for_timeout(1500);g.screenshot(path=a.out+'-broken.png',timeout=120000);g.evaluate('drawAlways=false')
  whole=g.evaluate('mine().ledger.events.length');generation="()=>Math.max(...mine().ledger.keys().map(k=>mine().ledger.entry(k).solid.generation))"
  for blow in range(60):
    if g.evaluate(generation)>1: break
    place=g.evaluate("""()=>{const m=mine(),r=stoneLab.renderer;const c=[...m.chunks.values()].filter(c=>c.shard&&!c.pickup).sort((a,b)=>a.volume-b.volume).map(c=>{const v=c.position.clone().project(r.camera);return {k:c.key,h:m.look(m.pointer.clone().set(v.x,v.y)),v}}).find(({k,h,v})=>h&&h.key===k&&v.y>-.3);
      if(!c)return null;const b=r.canvas.getBoundingClientRect();return [b.left+(c.v.x+1)/2*b.width,b.top+(1-c.v.y)/2*b.height]}""")
    if place is None: break
    tap(*place);g.wait_for_timeout(800);g.evaluate(rest)
  check(g.evaluate(generation)>1,'a piece breaks again')
  g.keyboard.press('c');g.evaluate('()=>{for(let n=0;n<240;n++)mine().update(1/60)}');g.wait_for_timeout(300)
  won=g.evaluate('mine().ledger.tally');check(sum(won.values())>0,'something is won',json.dumps(won))
  check(g.evaluate('mine().counts.pickups')==0,'every pickup is gathered',g.inner_text('.mine-words strong'))
  spent=sorted(g.evaluate('spent'));print('     longest at',g.evaluate('when'));print('     work of mining per frame: median %.1f ms, 99th %.1f ms, longest %.1f ms of %d'%(spent[len(spent)//2],spent[int(len(spent)*.99)],spent[-1],len(spent)))
  g.click('[data-mine="reset"]');g.wait_for_function('mine().counts.ready',timeout=60000);g.wait_for_timeout(2500)
  after=g.evaluate('memory()');check(after['geometries']<=started['geometries'] and after['textures']<=started['textures'],'reset frees what was made',f'{started} -> {after}')
  g.click('[data-mode="single"]');g.wait_for_timeout(2500);left=g.evaluate('memory()')
  check(left['geometries']==before['geometries'] and left['textures']==before['textures'],'leaving frees the rest',f'{before} -> {left}')
  check(g.evaluate('JSON.stringify(stoneLab.state.state)')==project,'the project is untouched')
  check(not errors,'no errors on the page',' | '.join(errors))
  b.close()
sys.exit(1 if errors else 0)
