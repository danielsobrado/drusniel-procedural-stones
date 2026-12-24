import base64,io,json,time
from PIL import Image
from playwright.sync_api import sync_playwright
ARGS=['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--ignore-gpu-blocklist']
HELP="""()=>{const lab=window.stoneLab,R=lab.renderer;window.M=()=>lab.mining.running;R.onUpdate=()=>{};R.updateListener=null;R.controls.enableDamping=false;
 window.sim=(n,dt=1/60)=>{for(let i=0;i<n;i++)M().update(dt)};
 window.shot=()=>{R.controls.update();R.tick();return R.renderer.domElement.toDataURL('image/jpeg',.93)};
 window.V3=R.camera.position.constructor;
 window.view=(az,el,d,x,y,z)=>{R.controls.target.set(x,y,z);az*=Math.PI/180;el*=Math.PI/180;R.camera.position.set(x+d*Math.cos(el)*Math.sin(az),y+d*Math.sin(el),z+d*Math.cos(el)*Math.cos(az));R.controls.update()};
 window.strike=(x,y)=>{const m=M();m.pointer.set(x,y);R.camera.updateMatrixWorld();m.strikeAtPointer()};
 window.busy=()=>[...M().chunks.values()].some(c=>c.feed?.busy||c.waiting);
 window.wait=ms=>new Promise(r=>setTimeout(r,ms));
 // Work a rock until it gives way, without drawing.
 window.breakIt=async(tool='pickaxe',x=0,y=.1,keep=0)=>{lab.mining.change({tool});const m=M();for(let n=0;n<400;n++){if([...m.chunks.values()].some(c=>c.shard)&&![...m.chunks.values()].some(c=>!c.shard))return n;if(m.aimed===null&&(m.swing===null||m.swing.ready))strike(x+((n%3)-1)*.04,y);sim(6);if(busy())await wait(30)}return -1};}"""
class Lab:
  def __init__(s,W=640,H=360,port=5204,mobile=False):
    s.pw=sync_playwright().start();s.b=s.pw.chromium.launch(args=ARGS);c=s.b.new_context(viewport={'width':W,'height':H},**({'is_mobile':True,'has_touch':True} if mobile else {}));g=s.g=c.new_page();s.errors=[]
    def err(m):
      s.errors.append(m);print('ERR',m[:1200],flush=True)
    g.on('pageerror',lambda e:err(str(e)));g.on('console',lambda m:err(m.text) if m.type=='error' else None)
    g.add_init_script('window.WebSocket=class{addEventListener(){}send(){}close(){}}')
    g.goto(f'http://localhost:{port}/');g.wait_for_function('window.stoneLab',timeout=120000)
    g.evaluate("()=>{const s=window.stoneLab.renderer;s.renderer.setPixelRatio(1);s.renderer.setAnimationLoop(null);s.start=()=>{};window.iv=setInterval(()=>s.tick(),900)}")
  def scene(s,preset,js='',quality='low',mode='single',mine=True):
    g=s.g
    g.evaluate("()=>{if(stoneLab.mining?.running)document.querySelector('[data-mode=\"single\"]').click();clearInterval(window.iv);window.iv=setInterval(()=>stoneLab.renderer.tick(),900)}")
    g.evaluate("k=>document.querySelector(`[data-preset=\"${k}\"]`).click()",preset);g.wait_for_timeout(700)
    g.evaluate("async(s)=>{const lab=window.stoneLab;await (new (Object.getPrototypeOf(async function(){}).constructor)('lab',s))(lab)}",f"lab.state.update('x',d=>{{d.surface.quality='{quality}';d.surface.figure=false;d.floor.cover=0;"+(f"d.mode='{mode}';" if mode else '')+js+"});")
    g.wait_for_timeout(700);g.wait_for_function('window.stoneLab.settled',timeout=300000)
    if mine:
      g.evaluate("clearInterval(window.iv)");g.evaluate("()=>document.querySelector('[data-mode=\"mine\"]').click()");g.wait_for_function('stoneLab.mining?.running',timeout=30000);g.evaluate(HELP)
      for _ in range(300):
        if g.evaluate("()=>{sim(3);return M().counts.ready}"): break
        g.wait_for_timeout(100)
  def ev(s,js,a=None): return s.g.evaluate(js,a)
  def shot(s): return Image.open(io.BytesIO(base64.b64decode(s.g.evaluate('()=>shot()').split(',')[1]))).convert('RGB')
  def close(s): s.b.close();s.pw.stop()
def sheet(ims,cols,out):
  W,H=ims[0].size;S=Image.new('RGB',(W*cols,H*-(-len(ims)//cols)))
  for i,m in enumerate(ims): S.paste(m,((i%cols)*W,(i//cols)*H))
  S.save(out,quality=92)
