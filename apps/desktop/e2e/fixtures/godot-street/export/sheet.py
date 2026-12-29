import sys
from PIL import Image
v=sys.argv[2:]; W=Image.new('RGB',(1600,450*len(v)))
for i,x in enumerate(v):
    W.paste(Image.open(f'/home/user/godot-corner/out-street/three-{x}-14.png').convert('RGB').resize((800,450)),(0,450*i)); W.paste(Image.open(f'/home/user/godot-corner/out-street/verify-{x}.png').convert('RGB').resize((800,450)),(800,450*i))
W.save(sys.argv[1])
