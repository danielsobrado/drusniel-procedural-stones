#!/usr/bin/env python3
"""play.py OUT --preset K --view az,el,d,x,y,z --do "script"   script: ; separated:
 hit x,y | sim n | shot name | view az,el,d,x,y,z | tool t | js code | film n [everyN sim=2] | wait"""
import argparse,base64,io,time,json,os,subprocess,shutil,sys
from PIL import Image
from playwright.sync_api import sync_playwright
p=argparse.ArgumentParser();p.add_argument('out');p.add_argument('--preset',default='red-basin');p.add_argument('--size',default='640x360');p.add_argument('--js',default='');p.add_argument('--view',default='');p.add_argument('--do',default='');p.add_argument('--quality',default='high');p.add_argument('--repl',default='');p.add_argument('--start',type=int,default=0)
a=p.parse_args();W,H=map(int,a.size.split('x'))
HELP="""()=>{const lab=window.stoneLab,R=lab.renderer;window.M=()=>lab.mining.running;R.onUpdate=()=>{};R.updateListener=null;R.controls.enableDamping=false;R.controls.minDistance=.1;R.controls.maxPolarAngle=3.1;
 window.sim=(n,dt=1/60)=>{for(let i=0;i<n;i++)M().update(dt)};
 window.shot=(j)=>{const c=R.camera;R.controls.update();c.near=.05;c.updateProjectionMatrix();R.renderer.shadowMap.needsUpdate=true;R.tick();return R.renderer.domElement.toDataURL(j?'image/jpeg':'image/png',.93)};
 window.say=[];const m=M();const s=m.reports.onSay;m.reports.onSay=(t)=>{say.push(t);s(t)};
 window.aim=(x,y)=>{const m=M();m.pointer.set(x,y);R.camera.updateMatrixWorld();m.strikeAtPointer()};
 window.caim=(x,y)=>{const m=M(),c=m.chunks,k=new Map(c);R.camera.updateMatrixWorld();c.clear();const v=m.pointer.clone().set(x,y),h=m.look(v);k.forEach((e,i)=>c.set(i,e));if(h)m.hit(h);return !!h};
 window.whit=(x,y,z)=>{const c=R.camera;c.updateMatrixWorld();const v=c.position.clone().set(x,y,z).project(c);return caim(v.x,v.y)};
 window.busy=()=>[...M().chunks.values()].some(c=>c.feed?.busy||c.waiting)||M().cliffBlows.some(b=>!b.result);
 window.view=([az,el,d,x,y,z])=>{R.controls.target.set(x,y,z);az*=Math.PI/180;el*=Math.PI/180;R.camera.position.set(x+d*Math.cos(el)*Math.sin(az),y+d*Math.sin(el),z+d*Math.cos(el)*Math.cos(az));R.camera.lookAt(x,y,z);R.controls.update();R.camera.updateMatrixWorld()};}"""
with sync_playwright() as pw:
  b=pw.chromium.launch(args=['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--ignore-gpu-blocklist'])
  g=b.new_context(viewport={'width':W,'height':H}).new_page();g.on('pageerror',lambda e:print('PAGEERROR',str(e)[:1500],flush=True));g.on('console',lambda m:print('CONSOLE',m.text[:1200],flush=True) if m.type in('error','warning') and 'GPU stall' not in m.text and 'KHR_par' not in m.text else None)
  g.add_init_script('window.WebSocket=class{addEventListener(){}send(){}close(){}}')
  t=time.time()
  def load():
    g.goto('http://localhost:5205/');g.wait_for_function('window.stoneLab',timeout=120000)
    g.evaluate("()=>{const s=window.stoneLab.renderer;s.renderer.setPixelRatio(1);s.renderer.setAnimationLoop(null);s.start=()=>{};window.iv=setInterval(()=>s.tick(),900)}")
    g.evaluate("k=>document.querySelector(`[data-preset=\"${k}\"]`).click()",a.preset);g.wait_for_timeout(900)
    g.evaluate("async(s)=>{const lab=window.stoneLab;await (new (Object.getPrototypeOf(async function(){}).constructor)('lab',s))(lab)}",f"lab.state.update('x',d=>{{d.surface.quality='{a.quality}';d.surface.figure=false;d.source.kind='procedural';{a.js}}});")
    g.wait_for_timeout(1200);g.wait_for_function('window.stoneLab.settled',timeout=300000);print('loaded',round(time.time()-t),flush=True)
    g.evaluate("clearInterval(window.iv)");g.evaluate("()=>document.querySelector('[data-mode=\"mine\"]').click()");g.evaluate(HELP)
    for _ in range(400):
      if g.evaluate("()=>{sim(1);return M().counts.ready&&M().cliffState!=='opening'}"): break
      g.wait_for_timeout(150)
    if a.view: g.evaluate("view",[float(v) for v in a.view.split(',')])
    g.evaluate('()=>{shot()}');print('ready',round(time.time()-t),json.dumps(g.evaluate("()=>({state:M().cliffState,...M().scene,mat:M().stage.material,view:stoneLab.camera.view()})")),flush=True)
  load()
  n=a.start;D=a.out+'-frames'
  def save(name):
    Image.open(io.BytesIO(base64.b64decode(g.evaluate('()=>shot()').split(',')[1]))).convert('RGB').save(f'{a.out}-{name}.png')
  def ready():
    for _ in range(600):
      if not g.evaluate("()=>{sim(1,.0004);return busy()}"): return
      g.wait_for_timeout(40)
  def steps():
    yield from [s.strip() for s in a.do.split(';') if s.strip()]
    if a.repl:
      print('REPL',flush=True)
      while True:
        with open(a.repl) as f:
          for l in f:
            yield from [s.strip() for s in l.split(';') if s.strip()]
  for step in steps():
   try:
    if step=='quit': break
    if step.startswith('load'):
      if ' ' in step: a.preset=step.split(' ',1)[1]
      t=time.time();load();continue
    if step.startswith('echo'): print(step,flush=True);continue
    c,_,r=step.partition(' ')
    if c=='hit':
      x,y=map(float,r.split(','));q=time.time();g.evaluate("([x,y])=>aim(x,y)",[x,y]);ready();dt=time.time()-q
      g.evaluate("()=>sim(70)");ready();g.evaluate("()=>sim(2)")
      print('hit',r,round(dt,2),'s',g.evaluate("()=>JSON.stringify([say.splice(0),M().counts])"),flush=True)
    elif c=='sim': g.evaluate("n=>sim(n)",int(r))
    elif c=='shot': save(r)
    elif c=='view': g.evaluate("view",[float(v) for v in r.split(',')])
    elif c=='tool': g.evaluate("t=>stoneLab.mining.change({tool:t})",r)
    elif c=='js': print('js',g.evaluate(r),flush=True)
    elif c=='chit':
      x,y=map(float,r.split(','));q=time.time();ok=g.evaluate('([x,y])=>caim(x,y)',[x,y]);ready();dt=time.time()-q
      g.evaluate('()=>sim(80)');ready();g.evaluate('()=>sim(2)');print('chit',r,ok,round(dt,2),'s',g.evaluate('()=>say.splice(0).join("|")+" "+M().counts.pieces'),flush=True)
    elif c=='whit': print('whit',g.evaluate('([x,y,z])=>whit(x,y,z)',list(map(float,r.split(',')))),flush=True)
    elif c=='caim': g.evaluate('([x,y])=>caim(x,y)',list(map(float,r.split(','))))
    elif c=='aim': g.evaluate("([x,y])=>aim(x,y)",list(map(float,r.split(','))))
    elif c=='wait': ready()
    elif c=='film':
      os.makedirs(D,exist_ok=True)
      for _ in range(int(r)):
        g.evaluate("()=>sim(2)");ready()
        if g.evaluate("()=>!!window.cam"): g.evaluate("()=>{window.camT=(window.camT||0)+1/30;view(cam(camT))}")
        open(f'{D}/{n:04d}.jpg','wb').write(base64.b64decode(g.evaluate('()=>shot(1)').split(',')[1]));n+=1
      print('film',n,round(time.time()-t),flush=True)
   except Exception as e: print('ERR',str(e)[:600],flush=True)
  b.close()
