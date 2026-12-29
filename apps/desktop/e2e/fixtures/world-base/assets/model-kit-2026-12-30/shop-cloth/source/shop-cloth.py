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

# Upper palette remains unchanged. Lower half carries two striped fabrics and a crest.
atlas=atlas.resize((1024,1024),Image.Resampling.NEAREST)
draw=ImageDraw.Draw(atlas)
for k,c in enumerate([8,20,11]):
    x=k*160
    draw.rectangle((x,512,x+159,1023),'#'+colors[c])
    for y in range(512,1024):
        inset=round(3+1.6*sin(y*.22)+sin(y*.045))
        draw.line((x,y,x+inset,y),'#'+colors[11 if k<2 else 3])
    for y in range(518,1019,10):
        for at in [10,149]:
            draw.line((x+at,y,x+at,y+5),'#dcb68c',2)
draw.rectangle((500,500,1023,1023),'#172d50')
draw.ellipse((604,604,924,924),outline='#fff6dc',width=13)
for a in np.arange(6)*tau/6:
    pts=[]
    for b in np.arange(30)*tau/30:
        r=73+42*cos(b)
        pts.append((764+r*cos(a)-26*sin(b)*sin(a),764+r*sin(a)+26*sin(b)*cos(a)))
    draw.polygon(pts,'#fff6dc')
draw.ellipse((745,745,783,783),'#fff6dc')

def panel(fn,n,h,color,wind,mapping=None):
    for j in range(h):
        for i in range(n):
            coords=[(i,j),(i+1,j),(i+1,j+1),(i,j+1)]
            tex=[mapping(a/n,b/h,i) for a,b in coords] if mapping else [uv(color(i,j))]*4
            f.face([fn(a/n,b/h) for a,b in coords],tex,.96,
                   [wind(a/n,b/h) for a,b in coords])
            if mapping:
                # Smooth across stripe UV boundaries but keep the hem fold sharp.
                for corner,(a,b) in enumerate(coords):
                    u,v=a/n,b/h
                    du=fn(u+.001,v)-fn(u-.001,v)
                    dv=fn(u,v+.001)-fn(u,v-.001)
                    f.n[-4+corner]=unit(np.cross(du,dv))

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

    def sheet(u,v):
        fold=.007*sin(u*count*3*pi+.75*sin(v*7))+.003*cos(19*v+u*count*5)
        return V(width*(u-.5),-.49*v+(-.085-.026*sin(u*count*pi)**2+fold)*sin(pi*v),.025+1.115*v)
    def hem(u,v):
        return sheet(u,1)+V(0,-v*(.16+.055*abs(sin(u*count*pi))),v*.022*cos(u*count*pi))
    def weave(u,v,i):
        swatch=0 if accent==8 else 1
        if i//8%2:swatch=2
        return ((swatch*160+1+157*(u*count-i//8))/1024,(514+507*v)/1024)
    panel(sheet,count*8,19,None,lambda u,v:.34*sin(pi*v),weave)
    panel(hem,count*8,4,None,lambda u,v:v,weave)
# Compensate for the taller-than-wide hanging panel when printing the roundel.
print_area=atlas.crop((509,509,1019,1019)).resize((510,383),Image.Resampling.LANCZOS)
draw.rectangle((509,509,1019,1019),'#172d50')
atlas.paste(print_area,(509,572))
for x in (517,1011):
    for y in range(517,1010,11):
        draw.line((x,y,x,y+5),'#66768c',2)
start('noren')
pipe(m,[V(-.9,0,0),V(.9,0,0)],.017,0)
for i in range(4):
    def curtain(u,v):
        return V(-.894+.45*i+.438*u,-.583*v,.012+.027*sin(u*5*pi+i)*v+.041*v*v)
    panel(curtain,24,14,None,lambda u,v:v,lambda u,v,k:((509+510*u)/1024,(509+510*v)/1024))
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
