from pathlib import Path
import sys
sys.path.insert(0,str(Path(__file__).resolve().parents[2]/'florist/source'))
from shop import *
out=Path(__file__).resolve().parents[1]
items={}

colors='c5bdb0 a49c90 d6cfc1 817c73 82935a 424244 22232a fff1cf d44827 98291d 592e24 875033 b47d4e e3b878 c19749 f6ebd3 48867a 609989 335650 99934b dcc882 bd3029 e8dcc2 664b40 b7b7ae faf1de 395450 88958d 686760 474343 c7dce0 fffbe6'.split()
atlas=Image.new('RGB',(2048,2048))
draw=ImageDraw.Draw(atlas)
for i,c in enumerate(colors):
    x,y=i%8*256,i//8*256
    draw.rectangle((x,y,x+255,y+255),'#'+c)

def plaque(m,x,y,z,w,h,i,c):
    a=i/8
    draw.rectangle((256*i,1024,256*i+255,1279),'#'+colors[c])
    m.face([V(x+u*w/2,y+v*h/2,z) for u,v in [(-1,-1),(1,-1),(1,1),(-1,1)]],
           [(a+.002,.623),(a+.123,.623),(a+.123,.502),(a+.002,.502)])

def lathe(m,x,z,profile,c,n=12,angle=0):
    # profile traverses from bottom to lip, then down the inside
    rings=[[V(x+r*cos(t),y,z+r*sin(t)) for t in angle+np.arange(n)*tau/n] for y,r in profile]
    for j,(lo,hi) in enumerate(zip(rings,rings[1:])):
        for i in range(n):
            m.face([lo[i-1],hi[i-1],hi[i],lo[i]],[uv(c[j] if isinstance(c,list) else c)]*4,.95)
    for ring in [rings[0],rings[-1][::-1]]:
        m.face(ring,[uv(c[0] if isinstance(c,list) else c)]*n)

def pack(name,*parts):
    items[name]={(k,i):m for i,(k,m) in enumerate(zip(['body','trim','lamp','curtain'],parts)) if m.f}
