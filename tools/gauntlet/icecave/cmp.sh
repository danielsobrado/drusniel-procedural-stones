python3 -c "
import sys
from PIL import Image
r=Image.open('/home/claude/refs/ice-cave/crop-blue-tunnel.png').convert('RGB')
a=Image.open('$1').convert('RGB');w=int(a.width*653/a.height);a=a.resize((w,653),3)
s=Image.new('RGB',(w+870,653));s.paste(a,(0,0));s.paste(r,(w,0));s.save('/tmp/pair.png')"
