import os,subprocess,sys,shutil
from lib import *
Q=sys.argv[1] if len(sys.argv)>1 else 'medium';D='s/clip';shutil.rmtree(D,ignore_errors=True);os.makedirs(D)
l=Lab(960,540);n=0;t0=time.time()
def cap():
  global n
  open(f'{D}/{n:04d}.jpg','wb').write(base64.b64decode(l.ev('()=>shot()').split(',')[1]));n+=1
def seg(preset,js,view,at,tool,after,beside=None,slow=None,turn=0):
  l.scene(preset,js=js,quality=Q,mine=False)
  if beside: l.ev('''([x,z,t,s])=>{const l=stoneLab,m=l.stonesOnStage()[0],c=m.clone();c.geometry=m.geometry.clone();c.position.set(x,l.renderer.floor.landAt(x,z)-.05,z);c.rotation.y=t;c.scale.multiplyScalar(s);l.renderer.addStoneMesh(c);c.updateMatrixWorld(true)}''',beside)
  l.ev("clearInterval(window.iv)");l.ev("()=>document.querySelector('[data-mode=\"mine\"]').click()");l.g.wait_for_function('stoneLab.mining?.running');l.ev(HELP)
  for _ in range(400):
    if l.ev("()=>{sim(3);return M().counts.ready}"): break
    l.g.wait_for_timeout(60)
  l.ev("t=>stoneLab.mining.change({tool:t})",tool);l.ev("a=>view(...a)",view);x,y=at
  whole="()=>{const m=M();return m.lastTarget===null?0:m.ledger.progress(m.lastTarget)}"
  k=0
  while True: # work ahead, off screen, until two blows are left
    p=l.ev(whole)
    if p>.80 or k>80: break
    l.ev("([x,y])=>{const m=M();if(m.aimed===null&&(m.swing===null||m.swing.ready))strike(x,y);sim(10)}",[x+((k%3)-1)*.03,y+(k%2)*.03]);k+=1
    for _ in range(80):
      if not l.ev("()=>{sim(1,.0005);return busy()}"): break
      l.g.wait_for_timeout(40)
  l.ev("()=>sim(90)");print(preset,js,'worked',k,'at',round(p,2),round(time.time()-t0),flush=True)
  gone=-1;f=0;az,el,d,*c=view
  while f<150 or gone>=0:
    if gone<0: l.ev("([x,y])=>{const m=M();if(m.aimed===null&&(m.swing===null||m.swing.ready))strike(x,y)}",[x,y])
    if slow and gone>=0: l.ev("s=>stoneLab.mining.change({slow:s})",.18 if slow[0]<=f-gone<slow[1] else 1)
    if turn: l.ev("a=>view(...a)",[az+turn*f/100,el,d,*c])
    l.ev("()=>sim(2)")
    if l.ev("()=>[...M().chunks.values()].some(c=>c.waiting)"):
      for _ in range(100):
        if not l.ev("()=>{sim(1,.0005);return busy()}"): break
        l.g.wait_for_timeout(40)
    cap();f+=1
    if gone<0 and l.ev("()=>M().counts.pieces>8"): gone=f;print(' broke at',f,l.ev("()=>JSON.stringify(M().counts)"),round(time.time()-t0),flush=True)
    if gone>=0 and f-gone>=after: break
    if f%20==0: print(n,round(time.time()-t0),flush=True)
  print(' end',n,l.ev("()=>JSON.stringify({...M().counts,settled:M().rubble.settled})"),round(time.time()-t0),flush=True)
def keep(): 
  subprocess.run(['ffmpeg','-y','-loglevel','error','-framerate','30','-i',D+'/%04d.jpg','-c:v','libx264','-crf','17','-pix_fmt','yuv420p','clip.mp4'])
seg('alpine-granite-block','',[28,20,4.6,-.25,.55,.4],(.1,.16),'pickaxe',95,beside=[-.95,1.95,2.4,.5]);keep()
seg('alpine-granite-block',"d.material={key:'ice'};",[34,17,4.5,0,.6,.2],(0,.1),'hammer',105,slow=(4,42));keep()
seg('alpine-granite-block',"d.material={key:'crystal'};",[24,22,4.5,0,.6,.2],(0,.1),'hammer',85,turn=6);keep()
ims=[l.shot()]
l.ev("()=>{stoneLab.mining.change({hulls:true});sim(2)}");ims.append(l.shot());l.ev("()=>{stoneLab.mining.change({hulls:false,explode:.6});sim(60)}");ims.append(l.shot());l.ev("()=>{stoneLab.mining.change({explode:0});sim(60)}");ims.append(l.shot())
sheet(ims,2,'s/views.jpg')
print('crystals on pieces',l.ev("()=>[...M().chunks.values()].filter(c=>c.extra).length"))
try:
  with l.g.expect_download(timeout=90000) as d: l.g.evaluate("()=>document.querySelector('[data-mine=\"export\"]').click()")
  d.value.save_as('s/broken.glb');print('export',d.value.suggested_filename,os.path.getsize('s/broken.glb'))
except Exception as e: print('export failed',str(e)[:300])
print(l.errors);l.close()
