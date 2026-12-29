from pathlib import Path
import sys
sys.path.insert(0,str(Path(__file__).resolve().parents[2]/'florist/source'))
from shop import *
out=Path(__file__).resolve().parents[1]
items={}

def start(name,paper=False):
    global m,f
    m,f=Mesh(),Mesh()
    items[name]={('body',0):m,('glass' if paper else 'cloth',2 if paper else 1):f}

def panel(fn,n,h,color,wind):
    for j in range(h):
        for i in range(n):
            coords=[(i,j),(i+1,j),(i+1,j+1),(i,j+1)]
            f.face([fn(a/n,b/h) for a,b in coords],[uv(color(i,j))]*4,.96,
                   [wind(a/n,b/h) for a,b in coords])

for width in [3,2]:
    start('awning-'+str(width))
    accent=8 if width==3 else 20
    for s in [-1,1]:
        x=s*(width/2-.06)
        beam(m,(x,-.41,.035),(.062,.82,.07),5)
        pipe(m,[V(x,-.8,.03),V(x,-.49,1.14),V(x,0,.03)],.02,5)
        pipe(m,[V(x,-.42,.03),V(x,-.62,.68)],.014,6)
    for y,z in [(0,.025),(-.49,1.14)]:
        pipe(m,[V(-width/2,y,z),V(width/2,y,z)],.024,0)
    count=width*5
    def stripe(i,j):return accent if (i//6)%2==0 else 11
    def sheet(u,v):
        return V(width*(u-.5),-.49*v-.085*sin(pi*v)-.026*sin(u*count*pi)**2*sin(pi*v),.025+1.115*v)
    def hem(u,v):
        return sheet(u,1)+V(0,-v*(.16+.055*abs(sin(u*count*pi))),v*.022*cos(u*count*pi))
    panel(sheet,count*6,12,stripe,lambda u,v:.34*sin(pi*v))
    panel(hem,count*6,3,stripe,lambda u,v:v)
start('noren')
pipe(m,[V(-.9,0,0),V(.9,0,0)],.017,0)
for i in range(4):
    def curtain(u,v):
        return V(-.894+.45*i+.438*u,-.583*v,.012+.027*sin(u*5*pi+i)*v+.041*v*v)
    panel(curtain,24,14,lambda a,b:11 if b in [1,12] else [20,21][i%2],lambda u,v:v)
start('wagasa')
pipe(m,[Y*0,Y*2.47],.023,1)
def canopy(u,v):
    r=.024+1.173*v
    return V(cos(tau*u)*r,2.4-.34*v-.112*v*v-.026*abs(sin(u*pi*32))*v,sin(tau*u)*r)
panel(canopy,128,10,lambda a,b:11 if b in [2,9] else (16 if a//4%2 else 8),lambda u,v:v*.15)
for i in range(32):
    pipe(m,[canopy(i/32,v)-Y*.006 for v in [0,.25,.5,.75,1]],.008,1,5)
    pipe(m,[Y*1.73,canopy(i/32,.5)],.006,2,4)
pipe(m,[Y*2.39,Y*2.46],[.08,.036],0)
for name,h,r in [('round',.46,.24),('long',.68,.174)]:
    start('lantern-'+name,True)
    def radius(t):
        return r*(.51+.49*sin(pi*t)**(.64 if name=='round' else .3))+.003*cos(t*tau*24)
    ys=np.linspace(0,1,97)
    pipe(f,[-Y*t*h for t in ys],[radius(t) for t in ys],11 if name=='round' else 9,32)
    for y in [0,-h]:
        pipe(m,[Y*(y-.025),Y*(y+.025)],r*.57,0,24)
    arc(m,V(0,0,0),.064,.005,5,'xy',0,pi)
lamp=material('lamp-paper',emissiveTexture=dict(index=0),emissiveFactor=[.85,.49,.23])
save(out/'shop-cloth.glb',items,[material('bamboo-brackets'),material('fabric',doubleSided=True),lamp],[atlas])
