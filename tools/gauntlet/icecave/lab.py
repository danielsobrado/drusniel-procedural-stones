import sys,json,base64,io,time
from PIL import Image
from playwright.sync_api import sync_playwright
# lab.py OUT W H PRESET [js]  ; several separated by --
jobs=[];cur=[]
for x in sys.argv[1:]+['--']:
    if x=='--':
        if cur: jobs.append(cur)
        cur=[]
    else: cur.append(x)
with sync_playwright() as p:
    b=p.chromium.launch(args=['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--ignore-gpu-blocklist'])
    g=b.new_page(viewport={'width':320,'height':180});g.set_default_timeout(900000)
    g.on('console',lambda m:print('CON',m.text[:900]) if m.type in('error','warning') and 'GPU stall' not in m.text else None);g.on('pageerror',lambda e:print('ERR',str(e)[:900]))
    g.goto('http://localhost:5206/');g.wait_for_function('window.stoneLab')
    g.evaluate("()=>{const s=window.stoneLab.renderer;s.renderer.setPixelRatio(1);s.start=()=>{};s.renderer.setAnimationLoop(null)}")
    for j in jobs:
        t=time.time()
        g.evaluate("k=>document.querySelector(`[data-preset=\"${k}\"]`).click()",j[3]);g.wait_for_timeout(1500)
        g.wait_for_function('window.stoneLab.settled')
        t1=time.time()
        r=g.evaluate("""async([w,h,js])=>{const lab=window.stoneLab,s=lab.renderer;s.renderer.setAnimationLoop(null);s.renderer.setPixelRatio(1);
          s.camera.clearViewOffset();s.renderer.setSize(w,h,false);s.camera.aspect=w/h;s.camera.updateProjectionMatrix();s.controls.enableDamping=false;
          const out=js?await (new (Object.getPrototypeOf(async function(){}).constructor)('lab',js))(lab):null;
          s.tick();s.tick();return {url:s.renderer.domElement.toDataURL('image/png'),out,eye:s.camera.position.toArray(),fov:s.camera.fov,tris:s.renderer.info.render.triangles,calls:s.renderer.info.render.calls}}""",[int(j[1]),int(j[2]),j[4] if len(j)>4 else None])
        if isinstance(r.get('out'),dict) and 'glb' in r['out']: open(j[0].replace('.png','.glb'),'wb').write(base64.b64decode(r['out'].pop('glb')))
        for i,u in enumerate((r.get('out') or {}).pop('shots',[]) if isinstance(r.get('out'),dict) else []): Image.open(io.BytesIO(base64.b64decode(u.split(',')[1]))).convert('RGB').save(j[0].replace('.png',f'-{i}.png'))
        Image.open(io.BytesIO(base64.b64decode(r.pop('url').split(',')[1]))).convert('RGB').save(j[0]);print(j[0],round(t1-t,1),round(time.time()-t1,1),json.dumps(r),flush=True)
    b.close()
