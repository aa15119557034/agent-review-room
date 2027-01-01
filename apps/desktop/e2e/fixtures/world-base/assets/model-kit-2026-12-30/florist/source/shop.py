from pathlib import Path
import sys, random
out=Path(__file__).resolve().parents[1]
sys.path.insert(0,str(out.parent/'towers/source'))
from parts import *

colors='563d35 995c39 c18b5b e2bd85 322f36 586265 acb7ac e6dfcd b74938 d8714a f2ae37 fff0c9 19493a 488050 89ad49 b4cd77 c83457 fc7785 ffc2b7 fff1ed 427579 203852 7566b0 f4cf55'.split()
atlas=Image.new('RGB',(512,512))
draw=ImageDraw.Draw(atlas)
for i,c in enumerate(colors):
    x,y=i%8*64,i//8*64
    draw.rectangle((x,y,x+63,y+63),'#'+c)
def uv(i):return ((i%8+.5)/8,(i//8+.5)/8)
def beam(m,p,size,c,b=.004,a=0):box(m,p,size,uv(c),b,a)
def pipe(m,pts,r,c,k=8):m.tube(pts,r,k,(*uv(c),0,0))
def arc(m,p,r,w,c,plane='xy',start=0,end=tau,count=24,k=6):
    pts=[]
    for a in np.linspace(start,end,count+1):
        x,y=r*cos(a),r*sin(a)
        pts.append(p+{'xy':V(x,y,0),'xz':V(x,0,y),'yz':V(0,x,y)}[plane])
    pipe(m,pts,w,c,k)
def blade(m,p,d,w,c,bend=.01):
    u,v=frame(d)
    q=p+d*.55+v*bend
    for sign in [-1,1]:
        m.face([p,q+u*w*sign,p+d,q],[uv(c)]*4,.94,[0,.55,1,.55])
