import sys,json,base64,io,copy
from PIL import Image
from playwright.sync_api import sync_playwright
# shoot.py OUT W H [json overrides...] ; several shots: separate with --
BASE=json.load(open('/home/claude/gauntlet/icecave/base.json'))
def merge(a,b):
    for k,v in b.items():
        if isinstance(v,dict) and isinstance(a.get(k),dict): merge(a[k],v)
        else: a[k]=v
jobs=[];cur=[]
for x in sys.argv[1:]+['--']:
    if x=='--':
        if cur: jobs.append(cur)
        cur=[]
    else: cur.append(x)
with sync_playwright() as p:
    b=p.chromium.launch(args=['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--ignore-gpu-blocklist'])
    g=b.new_page(viewport={'width':320,'height':200})
    g.on('console',lambda m:print('CON',m.text[:1500]) if m.type in('error','warning') and 'GPU stall' not in m.text else None);g.on('pageerror',lambda e:print('ERR',str(e)[:600]))
    g.goto('http://localhost:5206/cave-dev.html');g.wait_for_function('window.ready',timeout=60000)
    g.set_default_timeout(600000)
    for j in jobs:
        o=copy.deepcopy(BASE);o['w'],o['h']=int(j[1]),int(j[2])
        for s in j[3:]: merge(o,json.loads(s))
        r=g.evaluate('o=>window.shoot(o)',o)
        Image.open(io.BytesIO(base64.b64decode(r.pop('url').split(',')[1]))).convert('RGB').save(j[0]);print(j[0],json.dumps(r))
    b.close()
