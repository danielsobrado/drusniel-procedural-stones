#!/usr/bin/env python3
"""pair.py ID OURS REF : size-matched, re-encoded, randomly lettered pair; key kept apart.
Writes pairs/ID-A.jpg, pairs/ID-B.jpg and keys/ID.json under $GAUNTLET_DIR (default /tmp/gauntlet)."""
import json,os,secrets,sys
from PIL import Image
i,o,r=sys.argv[1:4];o=Image.open(o).convert('RGB');r=Image.open(r).convert('RGB')
W,H=r.size;s=min(1,900/max(W,H));W,H=int(W*s),int(H*s)
k=max(W/o.width,H/o.height);o=o.resize((round(o.width*k),round(o.height*k)),Image.LANCZOS)
x,y=(o.width-W)//2,(o.height-H)//2;o=o.crop((x,y,x+W,y+H));r=r.resize((W,H),Image.LANCZOS)
n=secrets.randbelow(2);d=os.environ.get('GAUNTLET_DIR','/tmp/gauntlet')+'/';os.makedirs(d+'pairs',exist_ok=True);os.makedirs(d+'keys',exist_ok=True)
for l,im in zip('AB',(o,r) if n==0 else (r,o)): im.save(f'{d}pairs/{i}-{l}.jpg',quality=88)
json.dump({'ours':'A' if n==0 else 'B','ref':sys.argv[3]},open(f'{d}keys/{i}.json','w'));print('pairs/',i,W,H)
