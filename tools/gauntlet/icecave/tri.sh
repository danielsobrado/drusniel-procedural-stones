# tri.sh NEW OLD REF : three pictures side by side, 870 wide each
python3 -c "
import sys
from PIL import Image
w=870;h=490;s=Image.new('RGB',(w*2,h*2+20))
for i,f in enumerate(sys.argv[1:4]):
    a=Image.open(f).convert('RGB');k=min(w/a.width,h/a.height);a=a.resize((int(a.width*k),int(a.height*k)),3);s.paste(a,((i%2)*w,(i//2)*(h+20)))
s.save('/tmp/tri.png')" $1 $2 $3
