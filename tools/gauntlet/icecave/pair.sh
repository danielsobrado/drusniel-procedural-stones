cd /home/claude/gauntlet/icecave; python3 -c "
from PIL import Image
r=Image.open('/tmp/ref.png').resize((705,540));a=Image.open('$1').convert('RGB');a=a.resize((960,540),3)
s=Image.new('RGB',(960+705,540));s.paste(a,(0,0));s.paste(r,(960,0));s.save('/tmp/pair.png')"
